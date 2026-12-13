const { test } = require("node:test");
const assert = require("node:assert/strict");
const { deviceBatteryLevel, batteryIcon, batteryColor } =
  require("./load-ts.cjs")("src/battery.ts");
test("battery levels retain zero and ignore unavailable or invalid percentages", () => {
  const device = { battery_entity_id: "sensor.battery" };
  const hass = {
    states: {
      "sensor.battery": {
        state: "0",
        attributes: { device_class: "battery", unit_of_measurement: "%" },
      },
    },
  };
  for (const value of [0, 1, 50, 99.5, 100]) {
    hass.states["sensor.battery"].state = String(value);
    assert.equal(deviceBatteryLevel(device, hass), value);
  }
  for (const value of ["unknown", "unavailable", "", " ", "-1", "101", "NaN"]) {
    hass.states["sensor.battery"].state = value;
    assert.equal(deviceBatteryLevel(device, hass), undefined);
  }
  assert.equal(deviceBatteryLevel({}, hass), undefined);
  hass.states["sensor.battery"].state = "3";
  hass.states["sensor.battery"].attributes.unit_of_measurement = "V";
  assert.equal(deviceBatteryLevel(device, hass), undefined);
  assert.equal(batteryIcon(0), "mdi:battery-outline");
  assert.equal(batteryIcon(54), "mdi:battery-50");
  assert.equal(batteryIcon(100), "mdi:battery");
});

test("battery icon and label use HA theme colours at native thresholds", () => {
  for (const level of [0, 29, 29.9])
    assert.equal(batteryColor(level), "var(--state-sensor-battery-low-color)");
  for (const level of [30, 69, 69.9])
    assert.equal(
      batteryColor(level),
      "var(--state-sensor-battery-medium-color)",
    );
  for (const level of [70, 100])
    assert.equal(batteryColor(level), "var(--state-sensor-battery-high-color)");
});

const { deviceBatteryLabel } = require("./load-ts.cjs")("src/battery.ts");
test("battery labels use the original entity and native HA formatting in every language", () => {
  for (const language of [
    "da",
    "de",
    "en-GB",
    "en-US",
    "es",
    "fi",
    "fr",
    "hu",
    "nb",
    "nl",
    "pt",
    "sv",
  ]) {
    const state = {
      entity_id: "sensor.battery",
      state: "52.3456",
      attributes: { device_class: "battery", unit_of_measurement: "%" },
    };
    let calls = 0;
    const hass = {
      locale: { language },
      states: { "sensor.battery": state },
      formatEntityState: (source) => {
        calls++;
        assert.equal(source, state);
        return `${language}: native precision and unit`;
      },
    };
    const device = { battery_entity_id: "sensor.battery" };
    assert.equal(
      deviceBatteryLabel(device, hass),
      `${language}: native precision and unit`,
    );
    assert.equal(deviceBatteryLevel(device, hass), 52.3456);
    assert.equal(state.state, "52.3456");
    for (const value of ["0", "100"]) {
      state.state = value;
      assert.equal(
        deviceBatteryLabel(device, hass),
        `${language}: native precision and unit`,
      );
    }
    const before = calls;
    for (const value of ["unknown", "unavailable", "", "NaN", "-1", "101"]) {
      state.state = value;
      assert.equal(deviceBatteryLabel(device, hass), undefined);
    }
    assert.equal(calls, before);
  }
});
