const { test } = require("node:test");
const assert = require("node:assert/strict");
const load = require("./load-ts.cjs");
const { withCloudLinks } = load("src/cloud-link.ts", {
  "./home-assistant-link": load("src/home-assistant-link.ts"),
});
const { areaGraph } = load("src/area-graph.ts");
const { arrangeNetwork } = load("src/layout.ts", {
  "./pie-layout": load("src/pie-layout.ts", {
    "./device-appearance": load("src/device-appearance.ts"),
    "./area-spacing": load("src/area-spacing.ts"),
  }),
  "./device-appearance": load("src/device-appearance.ts"),
});
const graph = {
  nodes: [
    { id: 0, group: "Controller", label: "Hub", x: 0, y: 0 },
    {
      id: -1000000000021,
      group: "EVSE",
      label: "Charger",
      connection_type: "cloud",
      x: 0,
      y: 0,
    },
  ],
  edges: [],
};
test("cloud equipment branches from HA through Cloud with no fabricated radio route", () => {
  const result = withCloudLinks(graph, "Cloud", "Home Assistant");
  const cloud = result.nodes.find((n) => n.group === "Cloud");
  const ha = result.nodes.find((n) => n.group === "HomeAssistant");
  assert.equal(
    result.edges.find((e) => e.from === graph.nodes[1].id).to,
    cloud.id,
  );
  assert.equal(result.edges.find((e) => e.from === cloud.id).to, ha.id);
  assert.equal(result.edges.find((e) => e.from === 0).to, ha.id);
  assert.equal(
    result.edges.find((e) => e.from === graph.nodes[1].id).label,
    "Unknown",
  );
  assert.equal(graph.nodes.length, 2);
  const grouped = areaGraph(result, "Unassigned");
  assert.equal(grouped.nodes.filter((n) => n.group === "Area").length, 1);
  for (const orientation of ["horizontal", "vertical", "pie"]) {
    const laid = arrangeNetwork(grouped, orientation, undefined, "area");
    assert.ok(
      laid.nodes.every((n) => Number.isFinite(n.x) && Number.isFinite(n.y)),
    );
    assert.deepEqual(laid.edges, grouped.edges);
  }
});
