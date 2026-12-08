const assert = require("node:assert/strict");
const load = require("./load-ts.cjs");
const { withDeviceAreas } = load("src/areas.ts", {
  "./device-info": load("src/device-info.ts"),
});
const entities = ["a", "b"].map((id) => ({
  entity_id: "sensor." + id,
  device_id: id,
  platform: "wiser",
}));
entities.push({
  entity_id: "sensor.hub_a",
  device_id: "hub-a",
  platform: "wiser",
});
const devices = [
  { id: "hub-a", identifiers: [["wiser", "A"]] },
  { id: "hub-b", identifiers: [["wiser", "B"]] },
  {
    id: "a",
    via_device_id: "hub-a",
    identifiers: [],
    area_id: "kitchen",
    name: "Wiser Thermostat",
  },
  {
    id: "b",
    via_device_id: "hub-b",
    identifiers: [],
    area_id: "office",
    name: "Wiser Thermostat",
    name_by_user: "Office Thermostat",
  },
];
let calls = 0;
const hass = {
  states: Object.fromEntries(
    ["a", "b"].map((id) => [
      "sensor." + id,
      {
        attributes: {
          node_id: 12,
          product_type: "RoomStat",
          displayed_signal_strength: "Good",
        },
      },
    ]),
  ),
  callWS: async ({ type }) => {
    calls++;
    return {
      "config/entity_registry/list": entities,
      "config/device_registry/list": devices,
      "config/area_registry/list": [
        {
          area_id: "kitchen",
          name: "Kitchen",
          icon: "mdi:silverware-fork-knife",
        },
        { area_id: "office", name: "Office" },
      ],
      "wiser/hubs": ["A", "B"],
    }[type];
  },
};
(async () => {
  const data = {
    nodes: [
      { id: 0, label: "Wiser Hub", group: "Controller" },
      { id: 12, label: "Room", group: "RoomStat" },
      { id: 99, label: "Unknown", group: "RoomStat" },
    ],
    edges: [],
  };
  hass.states["sensor.hub_a"] = {
    attributes: {
      node_id: 0,
      displayed_signal_strength: "VeryGood",
      wifi_strength_percent: 92,
    },
  };
  for (const id of ["a", "b"]) {
    entities.push({
      entity_id: `sensor.${id}_battery`,
      device_id: id,
      platform: "wiser",
    });
    hass.states[`sensor.${id}_battery`] = {
      state: id === "a" ? "0" : "88",
      attributes: { device_class: "battery", unit_of_measurement: "%" },
    };
  }
  const a = await withDeviceAreas(hass, data, "A");
  assert.equal(a.nodes[0].entity_id, "sensor.hub_a");
  assert.equal(a.nodes[0].connection_label, "VeryGood (92%)");
  assert.equal(a.nodes[1].battery_entity_id, "sensor.a_battery");
  assert.equal(a.nodes[0].battery_entity_id, undefined);
  assert.equal(a.nodes[2].battery_entity_id, undefined);
  assert.equal(a.nodes[1].area_id, "kitchen");
  assert.equal(a.nodes[1].area_icon, "mdi:silverware-fork-knife");
  assert.equal(a.nodes[1].device_name, "Wiser Thermostat");
  assert.equal(a.nodes[2].area_id, undefined);
  assert.equal(data.nodes[1].area_id, undefined);
  assert.equal(calls, 3, "Registries fetched once, not per node");
  const b = await withDeviceAreas(hass, data, "B");
  assert.equal(
    b.nodes[1].area_id,
    "office",
    "Duplicate node IDs are scoped to their hub",
  );
  assert.equal(b.nodes[1].battery_entity_id, "sensor.b_battery");
  assert.equal(b.nodes[1].device_name, "Office Thermostat");
  assert.equal(calls, 3, "Registry data is shared across hub refreshes");
  devices.push({
    id: "charger-a",
    identifiers: [["wiser", "A device -21"]],
    area_id: "kitchen",
    name: "Charger",
  });
  devices.push({
    id: "charger-b",
    identifiers: [["wiser", "B device -21"]],
    area_id: "office",
    name: "Other charger",
  });
  for (const hub of ["a", "b"]) {
    entities.push({
      entity_id: `switch.charger_${hub}`,
      device_id: `charger-${hub}`,
      platform: "wiser",
    });
    hass.states[`switch.charger_${hub}`] = {
      state: hub === "a" ? "off" : "unavailable",
      attributes: {},
    };
  }
  const cloudGraph = {
    nodes: [
      {
        id: -1000000000021,
        group: "EVSE",
        label: "Charger",
        device_id: -21,
        connection_type: "cloud",
      },
    ],
    edges: [],
  };
  const cloudA = await withDeviceAreas(hass, cloudGraph, "A");
  const cloudB = await withDeviceAreas(hass, cloudGraph, "B");
  assert.equal(cloudA.nodes[0].entity_id, "switch.charger_a");
  assert.equal(cloudA.nodes[0].area_id, "kitchen");
  assert.equal(
    cloudA.nodes[0].connection_label,
    "Unknown",
    "Charging disabled does not mean offline",
  );
  assert.equal(cloudB.nodes[0].entity_id, "switch.charger_b");
  assert.equal(cloudB.nodes[0].connection_label, "Offline");
  console.log("HA area assignment and hub isolation passed.");
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
