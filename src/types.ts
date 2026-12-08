import {
  LovelaceCard,
  LovelaceCardConfig,
  LovelaceCardEditor,
} from "custom-card-helpers";

declare global {
  interface HTMLElementTagNameMap {
    "wiser-zigbee-card-editor": LovelaceCardEditor;
    "hui-error-card": LovelaceCard;
  }
}

export type NetworkOrientation = "vertical" | "horizontal" | "pie";
export interface WiserZigbeeCardConfig extends LovelaceCardConfig {
  type: string;
  name?: string;
  theme_mode?: "auto" | "dark" | "light";
  hub: string;
  auto_update: boolean;
  log_seed: boolean;
  layout_seed: string;
  map_only?: boolean;
  group_by?: "none" | "area";
  layout_group_by?: "none" | "area";
  map_height?: number | null | "";
  show_device_list?: boolean;
  show_home_assistant?: boolean;
  show_labels?: boolean;
  show_battery_levels?: boolean;
  link_status?: "links" | "icons" | "both" | "none";
  orientation?: NetworkOrientation;
  layout_orientation?: NetworkOrientation;
  layout_id?: string;
  layout_data?: Record<string, { x: number; y: number }> | "";
  layout_view?: {
    position: { x: number; y: number };
    scale: number;
  };
}

export interface node {
  connection_type?: "cloud";
  device_id?: number;
  equipment_id?: number;
  area_id?: string;
  area_name?: string;
  area_icon?: string;
  device_name?: string;
  entity_id?: string;
  battery_entity_id?: string;
  connection_label?: string;
  id: number;
  label: string;
  group: string;
  x: number;
  y: number;
}

export interface edge {
  connection_type?: "cloud";
  id: string;
  from: number;
  to: number;
  label: string;
}

export interface zigbeeData {
  nodes: node[];
  edges: edge[];
}

enum WiserEvent {
  WiserUpdated = "wiser_updated",
}

export interface WiserEventData {
  event: WiserEvent;
}
