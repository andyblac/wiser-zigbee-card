import type { zigbeeData } from "./types";
import { withHomeAssistantLink } from "./home-assistant-link";

export const CLOUD_NODE_IMAGE =
  "data:image/svg+xml," +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path fill="#90a4ae" d="M19.35 10.04C18.67 6.59 15.64 4 12 4 9.11 4 6.6 5.64 5.35 8.04 2.34 8.36 0 10.91 0 14c0 3.31 2.69 6 6 6h13c2.76 0 5-2.24 5-5 0-2.64-2.05-4.78-4.65-4.96Z"/></svg>',
  );

export function withCloudLinks(
  data: zigbeeData,
  cloudLabel: string,
  haLabel: string,
): zigbeeData {
  const devices = data.nodes.filter((node) => node.connection_type === "cloud");
  if (!devices.length) return data;
  const graph = withHomeAssistantLink(data, haLabel);
  const ha = graph.nodes.find((node) => node.group === "HomeAssistant");
  if (!ha) return graph;
  const used = new Set(graph.nodes.map((node) => node.id));
  let id = Number.MIN_SAFE_INTEGER + 1;
  while (used.has(id)) id++;
  return {
    nodes: [
      ...graph.nodes,
      { id, group: "Cloud", label: cloudLabel, x: 0, y: 0 },
    ],
    edges: [
      ...graph.edges,
      {
        id: `cloud-${id}-ha`,
        from: id,
        to: ha.id,
        label: devices.every((node) => node.connection_label === "Offline")
          ? "Offline"
          : "Unknown",
        connection_type: "cloud",
      },
      ...devices.map((node) => ({
        id: `cloud-device-${node.id}`,
        from: node.id,
        to: id,
        label: node.connection_label ?? "Unknown",
        connection_type: "cloud" as const,
      })),
    ],
  };
}
