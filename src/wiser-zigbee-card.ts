import type { HomeAssistant } from "custom-card-helpers";
import { withCloudLinks, CLOUD_NODE_IMAGE } from "./cloud-link";
import {
  deviceBatteryLevel,
  deviceBatteryLabel,
  batteryIcon,
  batteryColor,
} from "./battery";
import { buttonConfirmation } from "./action-confirmation";
import { exportSettings, importSettings } from "./settings-transfer";
import { MapMagnifier } from "./map-magnifier";
import { saveCardConfig } from "./save-config";
import {
  disconnectedDevice,
  statusImage,
  areaDeviceMapLabel,
  deviceDetailsLabel,
  sharedAreaDeviceIds,
  ungroupedDeviceMapLabel,
} from "./device-appearance";
import { separateAreas } from "./area-spacing";
import { signalColor, signalPalette } from "./signal-color";
import {
  LitElement,
  html,
  TemplateResult,
  PropertyValues,
  css,
  unsafeCSS,
} from "lit";
import { themeMode, ThemeMode, THEME_MODE_STYLES } from "./theme-mode";
import { ifDefined } from "lit/directives/if-defined.js";
import { state, eventOptions, property } from "lit/decorators.js";
import {
  LovelaceCardEditor,
  LovelaceCard,
  fireEvent,
} from "custom-card-helpers";
import { UnsubscribeFunc } from "home-assistant-js-websocket";
import { Network } from "vis-network";
import { is_preview } from "./is-preview";
import type {
  WiserEventData,
  WiserZigbeeCardConfig,
  zigbeeData,
  node as ZigbeeNode,
} from "./types";
import {
  deviceImage,
  loadDeviceImages,
  FALLBACK_DEVICE_IMAGE,
} from "./device-images";
import { CARD_VERSION, OPTIONS } from "./const";
import {
  areaGraph,
  visibleAreaGraph,
  AREA_NODE_IMAGE,
  portablePositions,
  restoredPosition,
  anchorMissingAreaHeaders,
} from "./area-graph";
import { withDeviceAreas } from "./areas";
import { arrangeNetwork } from "./layout";
import { fetchZigbeeData } from "./data/websockets";
import { SubscribeMixin } from "./components/subscribe-mixin";
import {
  localize,
  localizeCount,
  formatNumberForHass,
  localizeSignal,
  compactSignal,
  languageFor,
} from "./localize/localize";
import { actionButton, expansionPanel, watchNativeElements } from "./native-ui";
import "./editor";
import "./wiser-zigbee-panel.js";
import { containedView } from "./fit";
import { placeLinkLabels, LinkLabel } from "./link-labels";
import { deviceInfoEntity, receptionMetrics } from "./device-info";
import {
  HOME_ASSISTANT_NODE_IMAGE,
  withHomeAssistantLink,
} from "./home-assistant-link";

console.info(
  `%c WISER-ZIGBEE-CARD %c ${CARD_VERSION} `,
  "color:#000;background:#3dcd58;font-weight:bold;padding:2px 6px;border-radius:4px 0 0 4px;",
  "color:#3dcd58;background:#000;font-weight:bold;padding:2px 6px;border-radius:0 4px 4px 0;",
);

(window as any).customCards = (window as any).customCards || [];
if (
  !(window as any).customCards.some(
    (card: { type: string }) => card.type === "wiser-zigbee-card",
  )
)
  (window as any).customCards.push({
    type: "wiser-zigbee-card",
    name: "Wiser Zigbee Card",
    description: localize("card.description"),
  });

declare global {
  interface HASSDomEvents {
    "wiser-zigbee-save-layout": {
      layout_data: any;
      layout_view?: {
        position: { x: number; y: number };
        scale: number;
      };
      show_labels?: boolean;
      map_only?: boolean;
      preferences_only?: boolean;
      hub?: string;
      name?: string;
      orientation?: "horizontal" | "vertical" | "pie";
      layout_id?: string;
      group_by?: "none" | "area";
    };
  }
}

export class WiserZigbeeCard
  extends SubscribeMixin(LitElement)
  implements LovelaceCard
{
  static panelApiVersion = 1;
  @property({ type: Boolean, reflect: true, attribute: "auto-height" })
  private autoHeight = true;
  @property({ attribute: "theme-mode", reflect: true })
  private themeMode: ThemeMode = "auto";
  @state() private config?: WiserZigbeeCardConfig;
  @state() private zigbeeData?: zigbeeData;
  @state() private loading = false;
  @state() private error = "";
  @state() private showLabels = false;
  @state() private hoveredDevice?: number;
  private hoveredEdge?: string;
  private suppliedConfig?: WiserZigbeeCardConfig;
  private savingConfig = false;
  @state() private importingSettings = false;
  private magnifier = new MapMagnifier();
  @state() private magnifierEnabled = false;
  private magnifierHoldTimer?: ReturnType<typeof setTimeout>;
  private magnifierHeld = false;
  @state() private activeIcon?: string;
  private activeIconTimer?: ReturnType<typeof setTimeout>;
  @state() private selected?: number;
  @state() private selectedEntity?: string;
  @state() private layoutStatus = "";
  private textColor = "";
  private statusPalette = "";
  private displayLanguage = "";
  private displayNumberFormat?: string;
  private signalTranslationsLanguage?: string;
  private appearanceState = "";
  private tooltipBackground = "#fff";
  private tooltipForeground = "#273448";
  private tooltipRadius = 4;
  private t(key: string): string {
    return localize(key, this.hass);
  }
  private deviceName(node?: ZigbeeNode): string {
    if (!node) return this.t("card.unknown_device");
    return node.group === "Controller" && node.label === "Wiser Hub"
      ? this.t("card.hub")
      : node.group === "Cloud"
        ? this.t("card.cloud")
        : node.group === "HomeAssistant"
          ? this.t("card.home_assistant")
          : deviceDetailsLabel(node);
  }
  private appearanceSignature(): string {
    const themes = this.hass?.themes as
      | { default_theme?: string; darkMode?: boolean }
      | undefined;
    return JSON.stringify([
      languageFor(this.hass),
      this.hass?.locale?.number_format,
      this.themeMode,
      this.hass?.selectedTheme ?? "",
      themes?.default_theme ?? "",
      themes?.darkMode ?? "",
      this.themeMode === "auto" &&
      typeof window !== "undefined" &&
      window.matchMedia
        ? window.matchMedia("(prefers-color-scheme: dark)").matches
        : false,
    ]);
  }
  private imageFingerprint(image: string): number {
    let fingerprint = this.imageFingerprints.get(image);
    if (fingerprint === undefined) {
      fingerprint = this.nextImageFingerprint++;
      this.imageFingerprints.set(image, fingerprint);
    }
    return fingerprint;
  }
  private infoReturnView?: {
    position: { x: number; y: number };
    scale: number;
    zoomReturnView?: { position: { x: number; y: number }; scale: number };
  };
  private zoomReturnView?: {
    position: { x: number; y: number };
    scale: number;
  };
  private initialLayoutView?: {
    position: { x: number; y: number };
    scale: number;
  };
  private savedLayoutView?: {
    position: { x: number; y: number };
    scale: number;
  };
  network?: Network;
  private mapData?: zigbeeData;
  private collapsedAreas = new Set<string>();
  private restoredAreaHeaders = new Set<number>();
  private areaPositions: Record<string, { x: number; y: number }> = {};
  private areaBoundsCache?: {
    key: string;
    bounds: Array<{ left: number; right: number; top: number; bottom: number }>;
  };
  private get visibleData(): zigbeeData | undefined {
    const data = this.mapData ?? this.zigbeeData;
    return data && this.config?.group_by === "area"
      ? visibleAreaGraph(data, this.collapsedAreas)
      : data;
  }
  private areaDrag?: {
    headerId: number;
    origin: { x: number; y: number };
    members: Record<string, { x: number; y: number }>;
    dx: number;
    dy: number;
  };
  private infoRequest = 0;
  private deviceTapTimer?: ReturnType<typeof setTimeout>;
  private fitAfterHeightChange = false;
  private requestId = 0;
  private pendingLoad = true;
  private refreshTimer?: ReturnType<typeof setTimeout>;
  private refreshInProgress = false;
  private refreshQueued = false;
  private renderFingerprint = "";
  private imageFingerprints = new Map<string, number>();
  private nextImageFingerprint = 1;

  public static async getConfigElement(): Promise<LovelaceCardEditor> {
    return document.createElement("wiser-zigbee-card-editor");
  }
  public static getStubConfig(): Record<string, unknown> {
    return {};
  }
  public setConfig(config: WiserZigbeeCardConfig, restoreLayout = false): void {
    if (!config) throw new Error(this.t("common.invalid_configuration"));
    this.magnifier.hide();
    this.suppliedConfig = config;
    const next = { ...config, auto_update: config.auto_update ?? true };
    const previous = this.config;
    const previousHeight = this.mapHeight;
    const onlyAppearanceChanged =
      !restoreLayout &&
      previous &&
      this.network &&
      [...new Set([...Object.keys(previous), ...Object.keys(next)])]
        .filter((key) => key !== "map_height" && key !== "theme_mode")
        .every(
          (key) => JSON.stringify(previous[key]) === JSON.stringify(next[key]),
        );
    this.config = next;
    this.autoHeight = this.mapHeight === null;
    this.themeMode = themeMode(config.theme_mode);
    this.showLabels = config.show_labels ?? false;
    if (config.map_only === undefined) {
      try {
        const saved = localStorage.getItem(`${this.layoutKey}:map-only`);
        if (saved !== null) this.config.map_only = saved === "true";
      } catch {}
    }
    if (config.show_labels === undefined) {
      try {
        this.showLabels =
          localStorage.getItem(`${this.layoutKey}:labels`) === "true";
      } catch {}
    }
    if (onlyAppearanceChanged) {
      this.fitAfterHeightChange ||= previousHeight !== this.mapHeight;
      return;
    }
    this.cancelDeviceInfo();
    this.areaDrag = undefined;
    this.mapData = undefined;
    this.hoveredDevice = undefined;
    this.collapsedAreas.clear();
    this.areaPositions = {};
    this.restoredAreaHeaders.clear();
    this.fitAfterHeightChange = false;
    this.network?.destroy();
    this.network = undefined;
    this.renderFingerprint = "";
    this.infoReturnView = undefined;
    this.zoomReturnView = undefined;
    this.initialLayoutView = undefined;
    this.savedLayoutView = undefined;
    this.layoutStatus = "";
    this.pendingLoad = true;
    this.requestId++;
  }
  private get orientation(): "horizontal" | "vertical" | "pie" {
    return this.config?.orientation === "pie"
      ? "pie"
      : this.config?.orientation === "horizontal"
        ? "horizontal"
        : "vertical";
  }
  private get mapHeight(): number | null {
    const height = this.config?.map_height;
    if (height == null || height === "") return null;
    return typeof height === "number" && Number.isFinite(height)
      ? Math.min(2000, Math.max(100, Math.round(height)))
      : null;
  }
  public getGridOptions() {
    return this.mapHeight === null
      ? { columns: 12, rows: this.config?.map_only ? 6 : 9, min_rows: 3 }
      : { columns: 12 };
  }
  public getCardSize(): number {
    if (this.config?.map_only) return this.orientation === "vertical" ? 6 : 8;
    return this.orientation === "vertical" ? 7 : 9;
  }
  public hassSubscribe(): Promise<UnsubscribeFunc>[] {
    return [
      this.hass!.connection.subscribeMessage(
        (ev: WiserEventData) => {
          if (
            ev.event === "wiser_updated" &&
            this.config?.auto_update &&
            !this.hidden &&
            !is_preview(this)
          )
            this.queueRefresh();
        },
        { type: "wiser_updated" },
      ),
    ];
  }
  public connectedCallback(): void {
    super.connectedCallback();
    watchNativeElements(this);
    this.pendingLoad = true;
    this.requestUpdate();
  }
  public disconnectedCallback(): void {
    clearTimeout(this.magnifierHoldTimer);
    this.magnifier.hide();
    this.magnifierEnabled = false;
    clearTimeout(this.activeIconTimer);
    clearTimeout(this.refreshTimer);
    this.refreshTimer = undefined;
    this.refreshQueued = false;
    this.activeIcon = undefined;
    this.cancelDeviceInfo();
    super.disconnectedCallback();
    this.requestId++;
    this.network?.destroy();
    this.network = undefined;
    this.renderFingerprint = "";
    this.areaDrag = undefined;
    this.infoReturnView = undefined;
    this.zoomReturnView = undefined;
    this.initialLayoutView = undefined;
    this.savedLayoutView = undefined;
  }
  private loadSignalTranslations(): void {
    const hass = this.hass as HomeAssistant & {
      loadBackendTranslation?: (
        category: string,
        integrations: string[],
      ) => Promise<((key: string, ...args: any[]) => string) | void>;
    };
    const language = hass?.locale?.language || hass?.language;
    if (
      !hass?.loadBackendTranslation ||
      language === this.signalTranslationsLanguage
    )
      return;
    this.signalTranslationsLanguage = language;
    // Wiser owns these protocol states in its HA entity translations, not the panel.
    void hass
      .loadBackendTranslation("entity", ["wiser"])
      .then((localize) => {
        if (language !== (this.hass?.locale?.language || this.hass?.language))
          return;
        if (typeof localize === "function")
          this.hass = { ...this.hass!, localize };
        this.requestUpdate();
        if (this.network) this.drawNetwork(true);
      })
      .catch((error) => {
        if (this.signalTranslationsLanguage === language)
          this.signalTranslationsLanguage = undefined;
        console.error("Unable to load Wiser signal entity translations", error);
      });
  }
  protected updated(changed: PropertyValues): void {
    super.updated(changed);
    if (changed.has("hass")) this.loadSignalTranslations();
    this.positionBatteryLevels();
    if (changed.has("zigbeeData") || changed.has("config"))
      this.positionAreaIcons();
    const appearance = this.appearanceSignature();
    if (
      (changed.has("hass") || changed.has("themeMode")) &&
      this.network &&
      appearance !== this.appearanceState
    ) {
      const color =
        getComputedStyle(this)
          .getPropertyValue("--primary-text-color")
          .trim() || "#273448";
      if (
        color !== this.textColor ||
        signalPalette(getComputedStyle(this)) !== this.statusPalette ||
        languageFor(this.hass) !== this.displayLanguage ||
        this.hass?.locale?.number_format !== this.displayNumberFormat
      )
        this.drawNetwork(true);
      else this.appearanceState = appearance;
    }
    if (this.fitAfterHeightChange && this.network) {
      this.fitAfterHeightChange = false;
      // Lit has applied the new height; update vis's canvas before fitting.
      this.network.setSize("100%", "100%");
      this.fitNetwork();
    }
    if (
      changed.has("selected") ||
      changed.has("selectedEntity") ||
      changed.has("config")
    )
      this.focusAboveInfo();
    if (this.pendingLoad && this.hass && this.config) {
      this.pendingLoad = false;
      void this.loadData();
    }
  }
  private queueRefresh(): void {
    clearTimeout(this.refreshTimer);
    this.refreshTimer = setTimeout(() => {
      this.refreshTimer = undefined;
      if (this.isConnected && !this.hidden) void this.loadData();
    }, 250);
  }
  private async loadData(): Promise<void> {
    if (!this.hass || !this.config) return;
    if (this.refreshInProgress) {
      this.refreshQueued = true;
      return;
    }
    this.refreshInProgress = true;
    this.loading = true;
    try {
      do {
        this.refreshQueued = false;
        await this.loadDataOnce();
      } while (this.refreshQueued && this.isConnected && !this.hidden);
    } finally {
      this.refreshInProgress = false;
      this.loading = false;
    }
  }
  private async loadDataOnce(): Promise<void> {
    if (!this.hass || !this.config) return;
    const request = ++this.requestId;
    this.error = "";
    try {
      let source = await fetchZigbeeData(this.hass, this.config.hub);
      source = await withDeviceAreas(this.hass, source, this.config.hub);
      if (this.config.show_home_assistant)
        source = withHomeAssistantLink(source, this.t("card.home_assistant"));
      source = withCloudLinks(
        source,
        this.t("card.cloud"),
        this.t("card.home_assistant"),
      );
      const data = arrangeNetwork(
        this.config.group_by === "area"
          ? areaGraph(source, this.t("card.unassigned_area"))
          : source,
        this.orientation,
        undefined,
        this.config.group_by,
      );
      await loadDeviceImages(data.nodes.map((node) => node.group));
      if (request !== this.requestId || !this.isConnected) return;
      const compatibleLayout =
        (this.config.layout_orientation ?? this.orientation) ===
          this.orientation &&
        (this.config.layout_group_by ?? this.config.group_by ?? "none") ===
          (this.config.group_by ?? "none");
      let saved = compatibleLayout ? this.config.layout_data : undefined;
      let savedView = compatibleLayout
        ? this.validView(this.config.layout_view)
        : undefined;
      // Dashboard configuration is shared across browsers. Local positions
      // are only a fallback for cards without a compatible configured layout.
      if (!saved || typeof saved !== "object" || Array.isArray(saved)) {
        try {
          const stored = JSON.parse(
            localStorage.getItem(this.layoutKey) || "null",
          );
          if (stored && typeof stored === "object" && !Array.isArray(stored)) {
            saved = stored;
            savedView = this.validView(
              JSON.parse(
                localStorage.getItem(`${this.layoutKey}:view`) || "null",
              ),
            );
          }
        } catch {
          /* The automatic layout remains available. */
        }
      }
      const positions = {
        ...this.areaPositions,
        ...this.network?.getPositions(),
      };
      const positioned = new Set<number>();
      data.nodes = data.nodes.map((node) => {
        const restored =
          saved && typeof saved === "object"
            ? restoredPosition(data, node, saved)
            : undefined;
        if (node.group === "Area" && restored)
          this.restoredAreaHeaders.add(node.id);
        const position = positions[node.id] ?? restored;
        if (position) positioned.add(node.id);
        return { ...node, ...position };
      });
      anchorMissingAreaHeaders(data, positioned);
      this.zigbeeData = this.config.group_by === "area" ? source : data;
      this.mapData = data;
      if (!this.network) {
        this.initialLayoutView = savedView;
        this.savedLayoutView = savedView;
      }
      await this.updateComplete;
      this.drawNetwork();
    } catch (error) {
      if (request === this.requestId) this.error = "card.load_error";
    }
  }
  private drawNetwork(preservePositions = false): void {
    if (!this.zigbeeData) return;
    const positions = preservePositions
      ? { ...this.areaPositions, ...this.network?.getPositions() }
      : undefined;
    const visible = this.visibleData!;
    if (preservePositions && this.config?.group_by === "area")
      this.areaPositions = positions ?? {};
    const textColor =
      getComputedStyle(this).getPropertyValue("--primary-text-color").trim() ||
      "#273448";
    this.textColor = textColor;
    const theme = getComputedStyle(this);
    this.statusPalette = signalPalette(theme);
    const themeColor = (name: string) => theme.getPropertyValue(name).trim();
    this.tooltipBackground =
      themeColor("--ha-tooltip-background-color") ||
      themeColor("--ha-color-surface-default") ||
      themeColor("--card-background-color") ||
      "#fff";
    this.tooltipForeground = themeColor("--ha-tooltip-text-color") || textColor;
    this.tooltipRadius =
      parseFloat(
        themeColor("--ha-tooltip-border-radius") ||
          themeColor("--ha-border-radius-md"),
      ) || 4;
    const mode = this.config?.link_status ?? "links";
    const colorLinks = mode === "links" || mode === "both";
    const colorIcons = mode === "icons" || mode === "both";
    this.displayLanguage = languageFor(this.hass);
    this.displayNumberFormat = this.hass?.locale?.number_format;
    this.appearanceState = this.appearanceSignature();
    const sharedAreaDevices =
      this.config?.group_by === "area"
        ? new Set<number>()
        : sharedAreaDeviceIds(visible.nodes);
    const data = {
      nodes: visible.nodes.map((node) => {
        const offline = disconnectedDevice(node, this.zigbeeData!);
        const status = offline
          ? "Offline"
          : this.zigbeeData!.edges.find((edge) => edge.from === node.id)?.label;
        const tint =
          !node.connection_type &&
          colorIcons &&
          node.group !== "Area" &&
          node.group !== "Controller" &&
          node.group !== "HomeAssistant" &&
          node.group !== "Cloud"
            ? signalColor(status, true, theme)
            : undefined;
        const artwork =
          node.group === "Area"
            ? AREA_NODE_IMAGE
            : node.group === "Cloud"
              ? CLOUD_NODE_IMAGE
              : node.group === "HomeAssistant"
                ? HOME_ASSISTANT_NODE_IMAGE
                : deviceImage(node.group);
        return {
          ...node,
          ...(positions?.[node.id] ?? {}),
          shape: "image",
          image: statusImage(artwork, tint, offline),
          brokenImage: statusImage(FALLBACK_DEVICE_IMAGE, tint, offline),
          size:
            node.group === "HomeAssistant" || node.group === "Cloud" ? 29 : 32,
          label:
            node.group === "Area"
              ? `${node.label} ${this.collapsedAreas.has(node.area_id ?? "") ? "▸" : "▾"}`
              : node.group === "Controller" ||
                  node.group === "HomeAssistant" ||
                  node.group === "Cloud"
                ? this.deviceName(node)
                : this.config?.group_by === "area"
                  ? areaDeviceMapLabel(node)
                  : ungroupedDeviceMapLabel(
                      node,
                      sharedAreaDevices.has(node.id),
                    ),
          font: { color: textColor },
        };
      }),
      edges: visible.edges.map((edge) => {
        const color =
          edge.connection_type && edge.label === "Unknown"
            ? this.textColor
            : signalColor(edge.label, colorLinks, theme);
        return {
          ...edge,
          label: "",
          ...(edge.connection_type
            ? { dashes: true, arrows: { to: { enabled: false } } }
            : {}),
          color: { color, highlight: color, hover: color, inherit: false },
        };
      }),
    };
    const fingerprint = JSON.stringify([
      data.nodes.map((node) => [
        node.id,
        node.group,
        node.x,
        node.y,
        node.label,
        node.font.color,
        this.imageFingerprint(node.image),
        this.imageFingerprint(node.brokenImage),
      ]),
      data.edges.map((edge) => [edge.id, edge.from, edge.to, edge.color.color]),
      this.showLabels ? visible.edges.map((edge) => edge.label) : undefined,
      this.tooltipBackground,
      this.tooltipForeground,
      this.tooltipRadius,
    ]);
    if (this.network) {
      if (fingerprint === this.renderFingerprint) return;
      // setData triggers vis-network's initial fit even with physics disabled.
      // Capture at redraw time so interactions during the fetch are preserved.
      const view = {
        position: this.network.getViewPosition(),
        scale: this.network.getScale(),
      };
      this.hoveredDevice = undefined;
      this.hoveredEdge = undefined;
      this.network.setData(data);
      this.network.moveTo({ ...view, animation: false });
      if (
        this.selected !== undefined &&
        data.nodes.some((node) => node.id === this.selected)
      )
        this.network.selectNodes([this.selected]);
      else this.selected = undefined;
    } else {
      this.network = new Network(
        this.shadowRoot!.getElementById("zigbee-network")!,
        data,
        {
          ...OPTIONS,
          edges: {
            ...OPTIONS.edges,
            smooth: {
              enabled: true,
              type: "cubicBezier",
              forceDirection:
                this.orientation === "pie" ? "none" : this.orientation,
              roundness: 0.45,
            },
          },
        },
      );
      this.network.on("hoverNode", (event) => {
        this.hoveredDevice = event.node;
      });
      this.network.on("blurNode", () => {
        this.hoveredDevice = undefined;
      });
      this.network.on("hoverEdge", (event) => this.hoverLink(event.edge));
      this.network.on("blurEdge", () => this.hoverLink());
      this.network.on("click", (event) => this.deviceClick(event.nodes[0]));
      this.network.on("hold", (event) => this.deviceHold(event.nodes[0]));
      this.network.on("doubleClick", (event) => {
        this.cancelDeviceInfo();
        this.toggleDeviceZoom(event.nodes[0], event.pointer?.canvas);
      });
      this.network.on("beforeDrawing", (ctx) => {
        this.moveAreaDevices();
        this.drawAreaGroups(ctx);
      });
      this.network.on("afterDrawing", (ctx) => {
        this.positionAreaIcons();
        this.positionBatteryLevels();
        this.drawLinkLabels(ctx);
        this.magnifier.refresh();
      });
      this.network.on("dragStart", (event) =>
        this.startAreaDrag(event.nodes[0]),
      );
      this.network.on("dragEnd", () => {
        this.moveAreaDevices();
        this.areaDrag = undefined;
      });
      this.network.on("resize", () => this.restoreViewAfterResize());
      this.fitNetwork();
      this.requestUpdate();
    }
    this.renderFingerprint = fingerprint;
  }
  private startAreaDrag(nodeId?: number): void {
    this.closeDeviceInfo(false);
    this.areaDrag = undefined;
    if (!this.network || this.config?.group_by !== "area") return;
    const header = this.mapData?.nodes.find(
      (node) => node.id === nodeId && node.group === "Area",
    );
    if (!header) return;
    const positions = this.currentPositions()!;
    const members: Record<string, { x: number; y: number }> = {};
    for (const node of this.mapData!.nodes) {
      if (
        node.group !== "Area" &&
        node.group !== "Controller" &&
        node.group !== "HomeAssistant" &&
        node.group !== "Cloud" &&
        (node.area_id ?? "") === (header.area_id ?? "") &&
        positions[node.id]
      )
        members[node.id] = { ...positions[node.id] };
    }
    this.areaDrag = {
      headerId: header.id,
      origin: { ...positions[header.id] },
      members,
      dx: 0,
      dy: 0,
    };
  }
  private moveAreaDevices(): void {
    const drag = this.areaDrag;
    if (!drag || !this.network) return;
    const visible = this.network.getPositions();
    const header = visible[drag.headerId];
    if (!header) return;
    const dx = header.x - drag.origin.x,
      dy = header.y - drag.origin.y;
    if (dx === drag.dx && dy === drag.dy) return;
    drag.dx = dx;
    drag.dy = dy;
    this.areaPositions[drag.headerId] = { ...header };
    for (const [id, origin] of Object.entries(drag.members)) {
      const position = { x: origin.x + dx, y: origin.y + dy };
      this.areaPositions[id] = position;
      if (visible[id])
        this.network.moveNode(Number(id), position.x, position.y);
    }
  }
  private areaBounds(ctx?: CanvasRenderingContext2D): Array<{
    left: number;
    right: number;
    top: number;
    bottom: number;
  }> {
    if (!this.network || this.config?.group_by !== "area") return [];
    const nodes = this.visibleData?.nodes ?? [];
    const measure = ctx ?? document.createElement("canvas").getContext("2d");
    const positions = this.network.getPositions();
    const scale = nodes.some((node) => node.connection_type === "cloud")
      ? this.network.getScale()
      : 1;
    const keys = new Set(
      nodes
        .filter((node) => node.group === "Area")
        .map((node) => node.area_id ?? ""),
    );
    const grouped = new Map([...keys].map((key) => [key, [] as ZigbeeNode[]]));
    for (const node of nodes) {
      if (
        node.group === "Controller" ||
        node.group === "HomeAssistant" ||
        node.group === "Cloud"
      )
        continue;
      grouped.get(node.area_id ?? "")?.push(node);
    }
    const label = (node: ZigbeeNode) =>
      node.group === "Area"
        ? `${node.label} ${this.collapsedAreas.has(node.area_id ?? "") ? "▸" : "▾"}`
        : areaDeviceMapLabel(node);
    const cacheKey = [
      this.orientation,
      scale,
      this.areaDrag ? "drag" : "idle",
      ...nodes.map((node) => {
        const position = positions[node.id];
        return `${node.id}:${node.group}:${node.connection_type ?? ""}:${this.restoredAreaHeaders.has(node.id)}:${node.area_id ?? ""}:${position?.x ?? ""}:${position?.y ?? ""}:${label(node)}`;
      }),
    ].join("|");
    if (this.areaBoundsCache?.key === cacheKey)
      return this.areaBoundsCache.bounds;
    const bounds = [...grouped.values()].map((members) => {
      const boxes = members.map((node) => {
        const position = positions[node.id];
        if (!position) return this.network!.getBoundingBox(node.id);
        // vis caches label bounds from the previous draw, which can span
        // old and new positions after a layout change. Use current positions.
        const box = {
          left: position.x - 32,
          right: position.x + 32,
          top: position.y - 32,
          bottom: position.y + 60,
        };
        // The cloud badge is a fixed 30×26 CSS-pixel overlay next to the icon.
        // Convert its extent to graph coordinates, including when zoomed out.
        if (node.connection_type === "cloud") {
          box.right = Math.max(box.right, position.x + 34 + 30 / scale);
          box.bottom = Math.max(box.bottom, position.y - 32 + 26 / scale);
        }
        if (!measure) return box;
        const text = label(node);
        // Image bounds can omit labels before vis has drawn them. Measure
        // explicitly so the first frame, dragging and fit include the text.
        measure.save();
        measure.font = "bold 14px system-ui, sans-serif";
        const lines = text.split("\n");
        const halfWidth =
          Math.max(...lines.map((line) => measure.measureText(line).width)) / 2;
        measure.restore();
        box.left = Math.min(box.left, position.x - halfWidth);
        box.right = Math.max(box.right, position.x + halfWidth);
        box.bottom = Math.max(
          box.bottom,
          position.y + 32 + 14 * (lines.length + 1),
        );
        return box;
      });
      const headerIndex = members.findIndex((node) => node.group === "Area");
      const header = members[headerIndex];
      const position = header && positions[header.id];
      const deviceCenters = members
        .filter((_, index) => index !== headerIndex)
        .map((node) => positions[node.id]?.x)
        .filter((x): x is number => x !== undefined);
      if (
        position &&
        deviceCenters.length &&
        !this.areaDrag &&
        this.orientation === "vertical" &&
        !this.restoredAreaHeaders.has(header.id)
      ) {
        // Centre the room header over its devices, not their labels. A long
        // device name still expands the outline but must not pull the icon
        // away from the visual centre of the device row.
        // vis-network rounds values returned by getPositions(). Keep the
        // target integral or a fractional centre requests another redraw on
        // every frame without ever appearing to reach its destination.
        const center = Math.round(
          (Math.min(...deviceCenters) + Math.max(...deviceCenters)) / 2,
        );
        const dx = center - position.x;
        if (Math.abs(dx) > 0.01) {
          // Move the actual node so its label and drag target follow the icon.
          this.network!.moveNode(header.id, center, position.y);
          this.areaPositions[header.id] = { x: center, y: position.y };
          boxes[headerIndex].left += dx;
          boxes[headerIndex].right += dx;
        }
      }
      return {
        left: Math.min(...boxes.map((box) => box.left)) - 18,
        right: Math.max(...boxes.map((box) => box.right)) + 18,
        top: Math.min(...boxes.map((box) => box.top)) - 18,
        bottom: Math.max(...boxes.map((box) => box.bottom)) + 18,
      };
    });
    this.areaBoundsCache = { key: cacheKey, bounds };
    return bounds;
  }
  private drawAreaGroups(ctx: CanvasRenderingContext2D): void {
    const bounds = this.areaBounds(ctx);
    if (!bounds.length || !this.network) return;
    const color = this.textColor;
    ctx.save();
    for (const box of bounds) {
      ctx.beginPath();
      ctx.roundRect(
        box.left,
        box.top,
        box.right - box.left,
        box.bottom - box.top,
        14,
      );
      ctx.fillStyle = color;
      ctx.globalAlpha = 0.04;
      ctx.fill();
      ctx.strokeStyle = color;
      ctx.lineWidth = 1 / this.network.getScale();
      ctx.globalAlpha = 0.22;
      ctx.stroke();
    }
    ctx.restore();
  }
  private batteryLevels(): TemplateResult {
    return html`<div class="battery-levels">
      ${(this.visibleData?.nodes ?? [])
        .filter((node) => node.connection_type === "cloud")
        .map(
          (node) =>
            html`<span
              class="battery-level cloud-badge"
              data-node=${node.id}
              title=${this.t("card.cloud")}
              aria-label=${this.t("card.cloud")}
              ><ha-icon
                .icon=${"mdi:cloud-outline"}
                aria-hidden="true"
              ></ha-icon
            ></span>`,
        )}
      ${(this.visibleData?.nodes ?? []).map((node) => {
        if (!this.config?.show_battery_levels && this.hoveredDevice !== node.id)
          return "";
        const level = deviceBatteryLevel(node, this.hass);
        if (level === undefined) return "";
        const percent = deviceBatteryLabel(node, this.hass);
        return html`<span class="battery-level" data-node=${node.id}>
          <ha-icon
            .icon=${batteryIcon(level)}
            style=${`color: ${batteryColor(level)}`}
            aria-hidden="true"
          ></ha-icon>
          <span>${percent}</span>
        </span>`;
      })}
    </div>`;
  }
  private positionBatteryLevels(): void {
    if (!this.network) return;
    const positions = this.network.getPositions();
    const scale = this.network.getScale();
    const map = this.shadowRoot?.getElementById("zigbee-network");
    this.shadowRoot
      ?.querySelectorAll?.<HTMLElement>(".battery-level")
      .forEach((badge) => {
        const position = positions[Number(badge.dataset.node)];
        badge.hidden = !position;
        if (!position || !map) return;
        const point = this.network!.canvasToDOM(position);
        const left = Math.max(
          0,
          Math.min(map.clientWidth - badge.offsetWidth, point.x + 34 * scale),
        );
        const top = Math.max(
          0,
          Math.min(map.clientHeight - badge.offsetHeight, point.y - 32 * scale),
        );
        badge.style.left = `${left}px`;
        badge.style.top = `${top}px`;
      });
  }
  private positionAreaIcons(): void {
    if (!this.network || this.config?.group_by !== "area") return;
    const positions = this.network.getPositions();
    const size = 64 * this.network.getScale();
    this.shadowRoot
      ?.querySelectorAll<HTMLElement>(".area-icons ha-icon")
      .forEach((icon) => {
        const position = positions[Number(icon.dataset.node)];
        if (!position) return;
        const point = this.network!.canvasToDOM(position);
        const left = `${point.x}px`,
          top = `${point.y}px`,
          dimension = `${size}px`;
        if (icon.style.left !== left) icon.style.left = left;
        if (icon.style.top !== top) icon.style.top = top;
        if (icon.style.width !== dimension) icon.style.width = dimension;
        if (icon.style.height !== dimension) icon.style.height = dimension;
        if (icon.style.getPropertyValue("--mdc-icon-size") !== dimension)
          icon.style.setProperty("--mdc-icon-size", dimension);
        if (icon.style.getPropertyValue("--ha-icon-size") !== dimension)
          icon.style.setProperty("--ha-icon-size", dimension);
      });
  }
  private cancelDeviceInfo(): void {
    clearTimeout(this.deviceTapTimer);
    this.deviceTapTimer = undefined;
    this.infoRequest++;
    this.selectedEntity = undefined;
  }
  private closeDeviceInfo(restore = true): void {
    this.cancelDeviceInfo();
    this.selected = undefined;
    const view = this.infoReturnView;
    this.infoReturnView = undefined;
    if (restore) {
      this.network?.unselectAll();
      if (view && this.network) {
        this.zoomReturnView = view.zoomReturnView;
        this.network.moveTo({
          position: view.position,
          scale: view.scale,
          animation: false,
        });
      }
    }
  }
  private deviceClick(nodeId?: number): void {
    clearTimeout(this.deviceTapTimer);
    if (nodeId === undefined) {
      this.closeDeviceInfo();
      return;
    }
    // Wait for the double-click gesture before opening and centring details.
    this.deviceTapTimer = setTimeout(() => {
      const node = this.mapData?.nodes.find((item) => item.id === nodeId);
      if (node?.group === "Area") this.toggleArea(node.area_id ?? "");
      else this.showDeviceDetails(nodeId);
    }, 300);
  }
  private toggleArea(area: string): void {
    this.closeDeviceInfo(false);
    this.areaPositions = {
      ...this.areaPositions,
      ...this.network?.getPositions(),
    };
    if (this.collapsedAreas.has(area)) this.collapsedAreas.delete(area);
    else this.collapsedAreas.add(area);
    this.drawNetwork(true);
  }
  private async deviceHold(nodeId?: number): Promise<void> {
    this.closeDeviceInfo();
    const node = this.zigbeeData?.nodes.find((item) => item.id === nodeId);
    if (!node || !this.hass) return;
    if (node.entity_id) {
      fireEvent(this, "hass-more-info", { entityId: node.entity_id });
      return;
    }
    const request = this.infoRequest;
    try {
      const entityId = await deviceInfoEntity(
        this.hass,
        node,
        this.config?.hub,
      );
      if (entityId && request === this.infoRequest && this.isConnected)
        fireEvent(this, "hass-more-info", { entityId });
    } catch {
      // A normal tap still provides map details if the entity is unavailable.
    }
  }
  private showDeviceDetails(nodeId?: number): void {
    if (nodeId === undefined) {
      this.closeDeviceInfo();
      return;
    }
    if (!this.infoReturnView && this.network) {
      this.infoReturnView = {
        position: this.network.getViewPosition(),
        scale: this.network.getScale(),
        zoomReturnView: this.zoomReturnView,
      };
    }
    this.cancelDeviceInfo();
    this.selected = nodeId;
    if (nodeId !== undefined)
      void this.openDeviceInfo(nodeId, this.infoRequest);
  }
  private async openDeviceInfo(nodeId: number, request: number): Promise<void> {
    const node = this.zigbeeData?.nodes.find((item) => item.id === nodeId);
    if (!node || !this.hass) return;
    if (node.entity_id) {
      if (
        request === this.infoRequest &&
        this.isConnected &&
        this.selected === nodeId
      )
        this.selectedEntity = node.entity_id;
      return;
    }
    try {
      const entityId = await deviceInfoEntity(
        this.hass,
        node,
        this.config?.hub,
      );
      if (
        entityId &&
        request === this.infoRequest &&
        this.isConnected &&
        this.selected === nodeId
      ) {
        this.selectedEntity = entityId;
      }
    } catch {
      // Disabled sensors or unavailable registries leave map details accessible.
    }
  }
  private toggleDeviceZoom(
    nodeId?: number,
    position?: { x: number; y: number },
  ): void {
    if (!this.network) return;
    const animation = window.matchMedia("(prefers-reduced-motion: reduce)")
      .matches
      ? false
      : { duration: 250, easingFunction: "easeInOutQuad" as const };
    if (this.zoomReturnView) {
      this.network.moveTo({ ...this.zoomReturnView, animation });
      this.zoomReturnView = undefined;
      return;
    }
    if (
      nodeId === undefined &&
      (!position ||
        !Number.isFinite(position.x) ||
        !Number.isFinite(position.y))
    )
      return;
    this.zoomReturnView = {
      position: this.network.getViewPosition(),
      scale: this.network.getScale(),
    };
    const scale = Math.max(this.zoomReturnView.scale * 2, 1.25);
    if (nodeId !== undefined)
      this.network.focus(nodeId, { scale, locked: false, animation });
    else this.network.moveTo({ position, scale, animation });
  }
  private focusAboveInfo(): void {
    if (!this.config?.map_only || this.selected === undefined || !this.network)
      return;
    const map = this.shadowRoot?.getElementById("zigbee-network");
    const panel =
      this.shadowRoot?.querySelector<HTMLElement>("footer.map-info");
    if (!map || !panel || panel.hidden) return;
    const bounds = map.getBoundingClientRect();
    const visibleBottom = Math.min(
      bounds.bottom,
      panel.getBoundingClientRect().top - 12,
    );
    if (visibleBottom <= bounds.top) return;
    // Vis offsets use CSS pixels relative to the canvas centre.
    this.network.focus(this.selected, {
      scale: this.network.getScale(),
      offset: { x: 0, y: (visibleBottom - bounds.top - bounds.height) / 2 },
      locked: false,
      animation: false,
    });
  }
  @eventOptions({ passive: false })
  private scrollDeviceInfo(event: WheelEvent): void {
    if (!this.config?.map_only) return;
    const panel = event.currentTarget as HTMLElement;
    event.stopPropagation();
    event.preventDefault();
    if (panel.scrollHeight > panel.clientHeight) {
      const unit =
        event.deltaMode === 1
          ? 16
          : event.deltaMode === 2
            ? panel.clientHeight
            : 1;
      panel.scrollTop += event.deltaY * unit;
    }
  }
  private zoomStep(factor: number): void {
    if (!this.network) return;
    this.prepareGestureZoom();
    this.network.moveTo({
      position: this.network.getViewPosition(),
      scale: Math.min(10, Math.max(0.01, this.network.getScale() * factor)),
      animation: false,
    });
  }
  private prepareGestureZoom(): void {
    if (!this.network) return;
    this.closeDeviceInfo(false);
    this.zoomReturnView ??= {
      position: this.network.getViewPosition(),
      scale: this.network.getScale(),
    };
  }
  @eventOptions({ capture: true, passive: true })
  private touchZoomStart(event: TouchEvent): void {
    if (event.touches.length >= 2) this.prepareGestureZoom();
  }
  @eventOptions({ capture: true, passive: false })
  private panZoomedView(event: WheelEvent): void {
    if (event.ctrlKey || event.metaKey) {
      // Trackpad pinch arrives as a modified wheel; let vis zoom at its centre.
      this.prepareGestureZoom();
      return;
    }
    // Keep ordinary scrolling out of vis's wheel-zoom handler.
    event.stopPropagation();
    if (!this.network || !this.zoomReturnView) return;
    event.preventDefault();
    const container = event.currentTarget as HTMLElement;
    const scale = this.network.getScale();
    const position = this.network.getViewPosition();
    const unitX =
      event.deltaMode === 1
        ? 16
        : event.deltaMode === 2
          ? container.clientWidth
          : 1;
    const unitY =
      event.deltaMode === 1
        ? 16
        : event.deltaMode === 2
          ? container.clientHeight
          : 1;
    const dx =
      event.shiftKey && event.deltaX === 0
        ? event.deltaY * unitX
        : event.deltaX * unitX;
    const dy = event.shiftKey && event.deltaX === 0 ? 0 : event.deltaY * unitY;
    this.network.moveTo({
      position: { x: position.x + dx / scale, y: position.y + dy / scale },
      scale,
      animation: false,
    });
  }
  private fitNetwork(): void {
    this.zoomReturnView = undefined;
    if (!this.network) return;
    const map = this.shadowRoot?.getElementById("zigbee-network");
    if (!map || !map.clientWidth || !map.clientHeight) return;
    this.network.redraw();
    const view = containedView(
      [
        ...(this.visibleData?.nodes ?? []).map((node) =>
          this.network!.getBoundingBox(node.id),
        ),
        ...this.areaBounds(),
      ],
      map.clientWidth,
      map.clientHeight,
    );
    const saved = this.initialLayoutView;
    this.initialLayoutView = undefined;
    if (saved || view)
      this.network.moveTo({ ...(saved ?? view!), animation: false });
  }
  private restoreViewAfterResize(): void {
    if (!this.network) return;
    const map = this.shadowRoot?.getElementById("zigbee-network");
    if (!map || !map.clientWidth || !map.clientHeight) return;
    if (this.savedLayoutView) {
      this.network.moveTo({ ...this.savedLayoutView, animation: false });
      return;
    }
    this.fitNetwork();
  }
  private hoverLink(edgeId?: string): void {
    if (this.hoveredEdge === edgeId) return;
    this.hoveredEdge = edgeId;
    if (!this.showLabels) this.network?.redraw();
  }
  private drawLinkLabels(ctx: CanvasRenderingContext2D): void {
    if (
      (!this.showLabels && this.hoveredEdge === undefined) ||
      !this.network ||
      !this.zigbeeData
    )
      return;
    const network = this.network;
    const map = this.shadowRoot?.getElementById("zigbee-network");
    if (!map) return;
    const scale = network.getScale();
    const positions = network.getPositions();
    const obstacles = this.visibleData!.nodes.map((node) => {
      const box = network.getBoundingBox(node.id);
      const top = network.canvasToDOM({ x: box.left, y: box.top });
      const bottom = network.canvasToDOM({ x: box.right, y: box.bottom });
      return { left: top.x, top: top.y, right: bottom.x, bottom: bottom.y };
    });
    const panel = this.config?.map_only
      ? this.shadowRoot?.querySelector<HTMLElement>("footer.map-info")
      : undefined;
    if (panel && !panel.hidden) {
      const mapBounds = map.getBoundingClientRect(),
        panelBounds = panel.getBoundingClientRect();
      obstacles.push({
        left: panelBounds.left - mapBounds.left,
        right: panelBounds.right - mapBounds.left,
        top: panelBounds.top - mapBounds.top,
        bottom: panelBounds.bottom - mapBounds.top,
      });
    }
    ctx.save();
    ctx.font = `${14 / scale}px system-ui, sans-serif`;
    const labels: LinkLabel[] = [];
    for (const edge of this.visibleData!.edges) {
      if (!edge.label || (!this.showLabels && edge.id !== this.hoveredEdge))
        continue;
      if (!positions[edge.from] || !positions[edge.to]) continue;
      const text = compactSignal(edge.label, this.hass);
      labels.push({
        id: edge.id,
        text,
        width: ctx.measureText(text).width * scale,
        from: network.canvasToDOM(positions[edge.from]),
        to: network.canvasToDOM(positions[edge.to]),
      });
    }
    const placed = placeLinkLabels(
      labels,
      obstacles,
      map.clientWidth,
      map.clientHeight,
      this.orientation === "vertical",
    );
    // Theme-dependent values are cached when the network data is prepared;
    // reading computed styles in every animation frame forces browser layout.
    const background = this.tooltipBackground;
    const foreground = this.tooltipForeground;
    const radius = this.tooltipRadius;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    for (const label of placed) {
      const center = network.DOMtoCanvas(label.center),
        anchor = network.DOMtoCanvas(label.anchor);
      const top = network.DOMtoCanvas({ x: label.left, y: label.top });
      ctx.strokeStyle = this.textColor;
      ctx.lineWidth = 0.5 / scale;
      ctx.beginPath();
      ctx.moveTo(anchor.x, anchor.y);
      ctx.lineTo(center.x, center.y);
      ctx.stroke();
      ctx.fillStyle = background;
      ctx.beginPath();
      ctx.roundRect(
        top.x,
        top.y,
        (label.right - label.left) / scale,
        (label.bottom - label.top) / scale,
        Math.min(radius, (label.bottom - label.top) / 2) / scale,
      );
      ctx.fill();
      ctx.fillStyle = foreground;
      ctx.fillText(label.text, center.x, center.y);
    }
    ctx.restore();
  }
  private toggleLabels(): void {
    this.showLabels = !this.showLabels;
    this.drawNetwork(true);
    this.saveLayoutClick(true);
  }
  private tidyLayout(): void {
    if (!this.zigbeeData) return;
    this.mapData = arrangeNetwork(
      this.mapData ?? this.zigbeeData,
      this.orientation,
      this.network?.getPositions(),
      this.config?.group_by,
    );
    this.areaPositions = {};
    this.restoredAreaHeaders.clear();
    if (this.config?.group_by !== "area") this.zigbeeData = this.mapData;
    this.closeDeviceInfo(false);
    this.areaDrag = undefined;
    this.drawNetwork();
    this.spaceRenderedAreas();
    this.fitNetwork();
  }
  private spaceRenderedAreas(): void {
    if (
      !this.network ||
      this.config?.group_by !== "area" ||
      this.orientation !== "pie"
    )
      return;
    this.network.redraw();
    const source = this.visibleData!;
    const positions = this.network.getPositions();
    const nodes = source.nodes.map((node) => ({
      ...node,
      ...positions[node.id],
    }));
    const keys = [
      ...new Set(
        source.nodes
          .filter((node) => node.group === "Area")
          .map((node) => node.area_id ?? ""),
      ),
    ];
    const outlines = this.areaBounds();
    const byArea = new Map(keys.map((key, index) => [key, outlines[index]]));
    const repeaters = new Set(source.edges.map((edge) => edge.to));
    separateAreas(nodes, repeaters, (members) => {
      const first = members[0];
      const initial = positions[first.id];
      const dx = first.x - initial.x,
        dy = first.y - initial.y;
      const box =
        first.group === "Controller"
          ? this.network!.getBoundingBox(first.id)
          : byArea.get(first.area_id ?? "")!;
      return {
        left: box.left + dx,
        right: box.right + dx,
        top: box.top + dy,
        bottom: box.bottom + dy,
      };
    });
    for (const node of nodes) {
      if (node.x === positions[node.id].x && node.y === positions[node.id].y)
        continue;
      this.network.moveNode(node.id, node.x, node.y);
      this.areaPositions[node.id] = { x: node.x, y: node.y };
      const stored = this.mapData?.nodes.find((item) => item.id === node.id);
      if (stored) {
        stored.x = node.x;
        stored.y = node.y;
      }
    }
    this.network.redraw();
  }
  private get layoutKey(): string {
    const key = `wiser-zigbee-layout:${JSON.stringify([location.pathname, this.config?.hub ?? "", this.config?.name ?? "Wiser Zigbee Network", this.config?.layout_id ?? ""])}`;
    const oriented =
      this.orientation === "pie"
        ? `${key}:pie`
        : this.orientation === "vertical"
          ? `${key}:horizontal`
          : key;
    return this.config?.group_by === "area"
      ? `${oriented}:area-topology`
      : oriented;
  }
  private validPosition(value: any): { x: number; y: number } | undefined {
    return value && Number.isFinite(value.x) && Number.isFinite(value.y)
      ? { x: value.x, y: value.y }
      : undefined;
  }
  private validView(
    value: any,
  ): { position: { x: number; y: number }; scale: number } | undefined {
    return value &&
      Number.isFinite(value.position?.x) &&
      Number.isFinite(value.position?.y) &&
      Number.isFinite(value.scale) &&
      value.scale > 0
      ? {
          position: { x: value.position.x, y: value.position.y },
          scale: value.scale,
        }
      : undefined;
  }
  private currentView():
    | { position: { x: number; y: number }; scale: number }
    | undefined {
    if (!this.network) return undefined;
    return this.validView({
      position: this.network.getViewPosition(),
      scale: this.network.getScale(),
    });
  }
  private currentPositions():
    | Record<string, { x: number; y: number }>
    | undefined {
    if (!this.network) return undefined;
    const positions: Record<string, { x: number; y: number }> = {};
    for (const node of this.mapData?.nodes ?? [])
      positions[node.id] = { x: node.x, y: node.y };
    return {
      ...positions,
      ...this.areaPositions,
      ...this.network.getPositions(),
    };
  }
  private prepareConfirmation(
    action: string,
    message: "common.copied" | "common.saved",
  ): () => void {
    return buttonConfirmation(
      this.shadowRoot?.querySelector<HTMLElement>(
        `[data-action="${action}"]`,
      ) ?? null,
      this.t(message),
    );
  }
  private transferSettings(): Record<string, any> | undefined {
    const positions = this.currentPositions();
    if (!positions) return;
    return {
      // Keep implicit titles implicit when transferring settings between languages.
      ...(this.config?.name != null ? { name: this.config.name } : {}),
      auto_update: this.config?.auto_update ?? true,
      theme_mode: this.themeMode,
      map_only: this.config?.map_only ?? false,
      show_device_list: this.config?.show_device_list ?? true,
      show_home_assistant: this.config?.show_home_assistant ?? false,
      show_labels: this.showLabels,
      show_battery_levels: this.config?.show_battery_levels ?? false,
      link_status: this.config?.link_status ?? "links",
      map_height: this.mapHeight,
      orientation: this.orientation,
      group_by: this.config?.group_by ?? "none",
      layout_data: portablePositions(this.mapData, positions),
      layout_view: this.currentView(),
    };
  }
  private exportLayout(): void {
    const settings = this.transferSettings();
    if (!settings) return;
    try {
      const url = URL.createObjectURL(
        new Blob([exportSettings(settings)], {
          type: "application/json",
        }),
      );
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = "wiser-zigbee-layout.json";
      document.body.append(anchor);
      try {
        anchor.click();
      } finally {
        anchor.remove();
        // Allow the browser to start reading the download before releasing it.
        setTimeout(() => URL.revokeObjectURL(url), 1000);
      }
      this.layoutStatus = "";
    } catch {
      this.layoutStatus = "layout.export_error";
    }
  }
  private async importLayout(file?: File): Promise<void> {
    if (
      !file ||
      this.importingSettings ||
      this.savingConfig ||
      !this.suppliedConfig
    )
      return;
    const original = this.suppliedConfig;
    this.importingSettings = true;
    let changes: Record<string, any>;
    try {
      if (file.size > 1024 * 1024) throw new Error("File too large");
      changes = importSettings(await file.text());
    } catch {
      this.layoutStatus = "layout.import_error";
      this.importingSettings = false;
      return;
    }
    try {
      if (this.suppliedConfig !== original || !this.isConnected) return;
      const next = await saveCardConfig(this, original, {
        ...changes,
        layout_orientation: undefined,
        layout_group_by: undefined,
      });
      if (this.suppliedConfig !== original || !this.isConnected) return;
      this.setConfig(next as WiserZigbeeCardConfig, true);
      this.layoutStatus = "common.saved";
    } catch {
      this.layoutStatus = "layout.import_save_error";
    } finally {
      this.importingSettings = false;
    }
  }
  private settingsTransferControl(): TemplateResult {
    const label = `${this.t("layout.export")} / ${this.t("layout.import")}`;
    return html`<input
        type="file"
        id="layout-file"
        hidden
        accept=".json,application/json"
        @change=${(event: Event) => {
          const input = event.target as HTMLInputElement;
          const file = input.files?.[0];
          input.value = "";
          void this.importLayout(file);
        }}
      /><ha-dropdown
        placement="bottom-end"
        @wa-select=${(event: CustomEvent) => {
          if (event.detail.item.value === "export") this.exportLayout();
          else if (event.detail.item.value === "import")
            this.shadowRoot
              ?.querySelector<HTMLInputElement>("#layout-file")
              ?.click();
        }}
      >
        <ha-icon-button
          slot="trigger"
          class="layout-icon"
          data-action="layout.export"
          .label=${label}
          title=${label}
          .path=${"M16 17V7H14V17H11L15 21L19 17H16M9 3L5 7H8V17H10V7H13L9 3Z"}
          .disabled=${!this.config || this.importingSettings}
        ></ha-icon-button>
        <ha-dropdown-item value="export" .disabled=${!this.network}>
          ${this.t("layout.export")}
        </ha-dropdown-item>
        <ha-dropdown-item
          value="import"
          .disabled=${this.savingConfig ||
          is_preview(this) ||
          this.hass?.user?.is_admin === false}
        >
          ${this.t("layout.import")}
        </ha-dropdown-item>
      </ha-dropdown>`;
  }
  private async saveLayoutClick(preferencesOnly = false): Promise<void> {
    if (this.importingSettings) return;
    const positions = this.currentPositions();
    if (!positions || !this.config) return;
    const layout = portablePositions(this.mapData, positions);
    const view = this.currentView();
    const confirm = preferencesOnly
      ? () => {}
      : this.prepareConfirmation("card.save_layout", "common.saved");
    try {
      if (!preferencesOnly)
        localStorage.setItem(this.layoutKey, JSON.stringify(layout));
      if (!preferencesOnly && view)
        localStorage.setItem(`${this.layoutKey}:view`, JSON.stringify(view));
      localStorage.setItem(
        `${this.layoutKey}:labels`,
        JSON.stringify(this.showLabels),
      );
      localStorage.setItem(
        `${this.layoutKey}:map-only`,
        JSON.stringify(this.config.map_only ?? false),
      );
      this.layoutStatus = "";
    } catch {
      this.layoutStatus = "layout.storage_error";
    }
    if (!preferencesOnly) this.savedLayoutView = view;
    if (!preferencesOnly && !is_preview(this)) {
      if (this.savingConfig || !this.suppliedConfig) return;
      this.savingConfig = true;
      try {
        this.suppliedConfig = (await saveCardConfig(this, this.suppliedConfig, {
          show_labels: this.showLabels,
          map_only: this.config.map_only ?? false,
          layout_data: layout,
          layout_view: view,
          orientation: this.orientation,
          group_by: this.config.group_by ?? "none",
          layout_orientation: undefined,
          layout_group_by: undefined,
        })) as WiserZigbeeCardConfig;
        this.config = {
          ...this.suppliedConfig,
          auto_update: this.suppliedConfig.auto_update ?? true,
        };
        this.layoutStatus = "";
        confirm();
      } catch {
        this.layoutStatus = "layout.config_save_error";
      } finally {
        this.savingConfig = false;
      }
      return;
    }
    fireEvent(this, "wiser-zigbee-save-layout", {
      layout_data: layout,
      layout_view: view,
      show_labels: this.showLabels,
      map_only: this.config.map_only ?? false,
      preferences_only: preferencesOnly,
      hub: this.config.hub,
      name: this.config.name,
      orientation: this.orientation,
      layout_id: this.config.layout_id,
      group_by: this.config.group_by ?? "none",
    });
    if (!preferencesOnly && !this.layoutStatus) confirm();
  }
  private entityAttributeValue(
    source: HomeAssistant["states"][string] | undefined,
    key: string,
    value: unknown,
    unit = "",
  ): string | undefined {
    if (value === undefined || value === null) return;
    const hass = this.hass as HomeAssistant & {
      formatEntityAttributeValue?: (
        state: HomeAssistant["states"][string],
        key: string,
        value?: unknown,
      ) => string;
    };
    const native =
      source && hass?.formatEntityAttributeValue?.(source, key, value);
    if (
      key === "displayed_signal_strength" &&
      (!native || native === String(value))
    ) {
      return localizeSignal(String(value), this.hass);
    }
    const numeric = typeof value === "number" && Number.isFinite(value);
    const display =
      native ||
      (numeric ? formatNumberForHass(this.hass, value) : String(value));
    // HA formats custom Wiser attributes, but their protocol units are not in HA's unit map.
    return display + (numeric ? unit : "");
  }
  private renderZigbeeDetails(node: ZigbeeNode): TemplateResult {
    const source = this.selectedEntity
      ? this.hass?.states[this.selectedEntity]
      : undefined;
    const attrs = source?.attributes;
    const parent = this.zigbeeData?.edges.find(
      (edge) => edge.from === node.id,
    )?.to;
    const deviceSignal = receptionMetrics(
      attrs?.device_reception_rssi ?? attrs?.device_reception_RSSI,
      attrs?.device_reception_lqi ?? attrs?.device_reception_LQI,
    );
    const hubSignal = receptionMetrics(
      attrs?.controller_reception_rssi ?? attrs?.controller_reception_RSSI,
      attrs?.controller_reception_lqi ?? attrs?.controller_reception_LQI,
    );
    const quality = attrs?.displayed_signal_strength
      ? this.entityAttributeValue(
          source,
          "displayed_signal_strength",
          attrs.displayed_signal_strength,
        )
      : undefined;
    const networkRows: [string, unknown][] = [
      ["network.connection_quality", quality],
      [
        "network.wifi_rssi",
        this.entityAttributeValue(
          source,
          "wifi_strength",
          attrs?.wifi_strength,
          " dBm",
        ),
      ],
      [
        "network.wifi_quality",
        this.entityAttributeValue(
          source,
          "wifi_strength_percent",
          attrs?.wifi_strength_percent,
          "%",
        ),
      ],
      ["network.ssid", attrs?.wifi_ssid ?? attrs?.wifi_SSID],
      ["network.ip", attrs?.wifi_ip ?? attrs?.wifi_IP],
    ];
    const rows: [string, unknown][] =
      node.connection_type || node.group === "Cloud"
        ? [
            ["zigbee.type", node.group],
            [
              "card.cloud",
              localizeSignal(node.connection_label ?? "Unknown", this.hass),
            ],
          ]
        : node.group === "HomeAssistant" || node.group === "Cloud"
          ? networkRows
          : node.group === "Controller"
            ? [
                ["zigbee.type", node.group],
                ["zigbee.node", node.id],
                ["zigbee.channel", attrs?.zigbee_channel],
                ...networkRows,
              ]
            : [
                ["zigbee.type", node.group],
                ["zigbee.node", node.id],
                ["zigbee.parent", parent],
                ["zigbee.channel", attrs?.zigbee_channel],
                ["zigbee.signal", quality],
                [
                  "zigbee.device_rssi",
                  this.entityAttributeValue(
                    source,
                    "device_reception_rssi",
                    deviceSignal.rssi,
                    " dBm",
                  ),
                ],
                [
                  "zigbee.device_lqi",
                  this.entityAttributeValue(
                    source,
                    "device_reception_lqi",
                    deviceSignal.lqi,
                  ),
                ],
                [
                  "zigbee.hub_rssi",
                  this.entityAttributeValue(
                    source,
                    "controller_reception_rssi",
                    hubSignal.rssi,
                    " dBm",
                  ),
                ],
                [
                  "zigbee.hub_lqi",
                  this.entityAttributeValue(
                    source,
                    "controller_reception_lqi",
                    hubSignal.lqi,
                  ),
                ],
              ];
    return html`<div class="zigbee-details" aria-live="polite">
      ${rows
        .filter(([, value]) => value !== undefined && value !== null)
        .map(
          ([label, value]) =>
            html`<div class="connection">
              <span>${this.t(label)}</span><strong>${value}</strong>
            </div>`,
        )}
    </div>`;
  }
  private toggleViewMode(): void {
    if (!this.config) return;
    this.config = { ...this.config, map_only: !this.config.map_only };
    this.saveLayoutClick(true);
  }
  private async openMagnifierMenu(anchor: HTMLElement): Promise<void> {
    clearTimeout(this.magnifierHoldTimer);
    this.magnifierHeld = true;
    const menu = this.shadowRoot?.querySelector<any>("#magnifier-menu");
    if (!menu) return;
    await menu.updateComplete;
    menu.anchorElement = anchor.querySelector("ha-icon-button");
    menu.open = true;
  }
  private toggleMagnifier(): void {
    this.magnifierEnabled = !this.magnifierEnabled;
    this.magnifier.hide();
  }
  private magnifierControl(): TemplateResult {
    return html`<span
        @pointerdown=${(event: PointerEvent) => {
          if (!this.network || event.button !== 0) return;
          clearTimeout(this.magnifierHoldTimer);
          this.magnifierHeld = false;
          const anchor = event.currentTarget as HTMLElement;
          this.magnifierHoldTimer = setTimeout(
            () => void this.openMagnifierMenu(anchor),
            500,
          );
        }}
        @pointerup=${() => clearTimeout(this.magnifierHoldTimer)}
        @pointerleave=${() => clearTimeout(this.magnifierHoldTimer)}
        @pointercancel=${() => clearTimeout(this.magnifierHoldTimer)}
        @contextmenu=${(event: Event) => {
          event.preventDefault();
          if (this.network)
            void this.openMagnifierMenu(event.currentTarget as HTMLElement);
        }}
        @keydown=${(event: KeyboardEvent) => {
          if (event.key === "ArrowDown" && this.network) {
            event.preventDefault();
            void this.openMagnifierMenu(event.currentTarget as HTMLElement);
          }
        }}
        >${this.layoutIcon(
          "card.magnifier",
          "M9.5 3a6.5 6.5 0 1 0 3.98 11.64L19.85 21 21 19.85l-6.36-6.37A6.5 6.5 0 0 0 9.5 3m0 2a4.5 4.5 0 1 1 0 9 4.5 4.5 0 0 1 0-9m-1 1v2.5H6V10h2.5v2.5H10V10h2.5V8.5H10V6Z",
          () => this.toggleMagnifier(),
          this.magnifierEnabled,
        )}</span
      >
      <ha-dropdown
        id="magnifier-menu"
        placement="bottom-end"
        @wa-select=${(event: CustomEvent) => {
          this.magnifier.setZoom(Number(event.detail.item.value));
          this.requestUpdate();
        }}
        @wa-after-hide=${() => {
          const menu = this.shadowRoot?.querySelector<any>("#magnifier-menu");
          if (menu?.anchorElement)
            menu.anchorElement.selected = this.magnifierEnabled;
        }}
      >
        <div class="magnifier-options">
          <div class="magnifier-zoom-options">
            ${[2, 3, 4].map(
              (zoom) =>
                html`<ha-dropdown-item
                  .value=${String(zoom)}
                  .selected=${this.magnifier.zoom === zoom}
                  >${zoom}×</ha-dropdown-item
                >`,
            )}
          </div>
          <div
            class="lens-size-control"
            @click=${(event: Event) => event.stopPropagation()}
            @keydown=${(event: KeyboardEvent) => {
              if (event.key !== "Escape" && event.key !== "Tab")
                event.stopPropagation();
            }}
          >
            <ha-slider
              orientation="vertical"
              tooltip-placement="right"
              aria-label=${this.t("card.lens_size")}
              .min=${100}
              .max=${360}
              .step=${10}
              .value=${this.magnifier.size}
              @input=${(event: Event) => {
                this.magnifier.setSize(
                  Number((event.target as HTMLInputElement).value),
                );
                this.requestUpdate();
              }}
            ></ha-slider>
            <span>${this.magnifier.size} px</span>
          </div>
        </div>
      </ha-dropdown>`;
  }
  private layoutIcon(
    key: string,
    path: string,
    click: () => void,
    pressed?: boolean,
    disabled = !this.network,
  ): TemplateResult {
    const label = this.t(key);
    const active =
      pressed ??
      (key === "common.refresh" ? this.loading : this.activeIcon === key);
    const activate = () => {
      if (disabled) return;
      if (key === "card.magnifier" && this.magnifierHeld) {
        this.magnifierHeld = false;
        return;
      }
      if (pressed === undefined && key !== "common.refresh") {
        clearTimeout(this.activeIconTimer);
        this.activeIcon = key;
        this.activeIconTimer = setTimeout(() => {
          this.activeIcon = undefined;
        }, 500);
      }
      click();
    };
    return html`<ha-icon-button
      class="layout-icon"
      data-action=${key}
      .label=${label}
      title=${label}
      .path=${path}
      .disabled=${disabled}
      .selected=${active}
      aria-pressed=${ifDefined(
        pressed === undefined ? undefined : String(pressed),
      )}
      @click=${activate}
    ></ha-icon-button>`;
  }
  protected render(): TemplateResult {
    const nodes = this.zigbeeData?.nodes ?? [];
    const edges = this.zigbeeData?.edges ?? [];
    const selected = nodes.find((node) => node.id === this.selected);
    const savePath =
      "M17,3H5A2,2 0 0,0 3,5V19A2,2 0 0,0 5,21H19A2,2 0 0,0 21,19V7L17,3M12,19A3,3 0 0,1 9,16A3,3 0 0,1 12,13A3,3 0 0,1 15,16A3,3 0 0,1 12,19M15,9H5V5H15V9Z";
    return html`<ha-card
      class=${[
        this.config?.map_only ? "map-only" : "",
        this.mapHeight === null ? "auto-height" : "",
      ].join(" ")}
    >
      <div class="brand-row">
        <div class="eyebrow">WISER · ZIGBEE</div>
        <div
          class="layout-actions"
          role="group"
          aria-label=${this.t("card.controls")}
        >
          ${this.layoutIcon(
            "common.refresh",
            "M17.65,6.35C16.2,4.9 14.21,4 12,4A8,8 0 0,0 4,12A8,8 0 0,0 12,20C15.73,20 18.84,17.45 19.73,14H17.65C16.83,16.33 14.61,18 12,18A6,6 0 0,1 6,12A6,6 0 0,1 12,6C13.66,6 15.14,6.69 16.22,7.78L13,11H20V4L17.65,6.35Z",
            () => {
              void this.loadData();
            },
            undefined,
            this.loading,
          )}
          ${this.layoutIcon(
            "card.fit",
            "M3 3H9V5H5V9H3V3M15 3H21V9H19V5H15V3M3 15H5V19H9V21H3V15M19 15H21V21H15V19H19V15Z",
            () => this.fitNetwork(),
          )}
          ${this.layoutIcon(
            "card.zoom_in",
            "M19 13H13V19H11V13H5V11H11V5H13V11H19V13Z",
            () => this.zoomStep(1.1),
          )}
          ${this.layoutIcon("card.zoom_out", "M19 13H5V11H19V13Z", () =>
            this.zoomStep(0.8),
          )}
          ${this.layoutIcon(
            "card.tidy",
            "M3 3H10V10H3V3M14 3H21V10H14V3M3 14H10V21H3V14M14 14H21V21H14V14Z",
            () => this.tidyLayout(),
          )}
          ${this.layoutIcon(
            "card.link_labels",
            "M17.63 5.84C17.27 5.33 16.67 5 16 5H5C3.9 5 3 5.9 3 7V17C3 18.1 3.9 19 5 19H16C16.67 19 17.27 18.67 17.63 18.16L22 12L17.63 5.84Z",
            () => this.toggleLabels(),
            this.showLabels,
          )}
          ${this.magnifierControl()}
          ${this.layoutIcon(
            "card.show_detailed_view",
            "M3 3H21V21H3V3M5 5V7H19V5H5M5 9V19H19V9H5Z",
            () => this.toggleViewMode(),
            !(this.config?.map_only ?? false),
            !this.config,
          )}
          ${this.settingsTransferControl()}
          ${this.layoutIcon("card.save_layout", savePath, () =>
            this.saveLayoutClick(),
          )}
        </div>
      </div>
      ${this.layoutStatus
        ? html`<p class="save-status" role="status">
            ${this.t(this.layoutStatus)}
          </p>`
        : ""}
      <header ?hidden=${this.config?.map_only}>
        <div>
          ${this.config?.name === ""
            ? ""
            : html`<h2>${this.config?.name ?? this.t("card.title")}</h2>`}
          <p>
            ${localizeCount(
              "devices",
              nodes.filter(
                (node) =>
                  node.group !== "HomeAssistant" && node.group !== "Cloud",
              ).length,
              this.hass,
            )}
            <span>·</span> ${localizeCount(
              "connections",
              edges.length,
              this.hass,
            )}
          </p>
        </div>
      </header>
      <div class="map ${this.orientation}">
        <div
          id="zigbee-network"
          style=${this.mapHeight === null ? "" : `height: ${this.mapHeight}px`}
          @pointermove=${(event: PointerEvent) => {
            if (this.magnifierEnabled)
              this.magnifier.show(event.currentTarget as HTMLElement, event);
          }}
          @pointerleave=${() => {
            this.magnifier.hide();
            this.hoveredDevice = undefined;
          }}
          @pointerdown=${() => this.magnifier.hide()}
          @wheel=${this.panZoomedView}
          @touchstart=${this.touchZoomStart}
          role="img"
          aria-label=${this.t(
            this.config?.map_only
              ? "map.accessible_only"
              : this.config?.show_device_list !== false
                ? "map.accessible_list"
                : "map.accessible_details",
          )}
        ></div>
        ${this.config?.group_by === "area"
          ? html`
              <div class="area-icons" aria-hidden="true">
                ${(this.visibleData?.nodes ?? [])
                  .filter((node) => node.group === "Area")
                  .map(
                    (node) => html`
                      <ha-icon
                        data-node=${node.id}
                        .icon=${node.area_icon || "mdi:floor-plan"}
                      ></ha-icon>
                    `,
                  )}
              </div>
            `
          : ""}
        ${this.batteryLevels()}
        ${this.error
          ? html`<div class="message" role="alert">
              <ha-alert alert-type="error">${this.t(this.error)}</ha-alert>
            </div>`
          : this.loading
            ? html`<div class="message" role="status">
                ${this.t("card.updating")}
              </div>`
            : !nodes.length
              ? html`<div class="message">${this.t("card.empty")}</div>`
              : ""}
      </div>
      <footer
        class=${this.config?.map_only ? "map-info" : ""}
        ?hidden=${this.config?.map_only && !selected}
        @wheel=${this.scrollDeviceInfo}
        aria-label=${selected
          ? this.deviceName(selected)
          : this.t("card.controls")}
      >
        ${selected
          ? html`<div class="selection">
                <strong>${this.deviceName(selected)}</strong> ${actionButton(
                  this.t("common.close"),
                  () => {
                    this.closeDeviceInfo();
                  },
                )}
              </div>
              ${this.renderZigbeeDetails(selected)}
              ${edges
                .filter(
                  (edge) =>
                    edge.from === selected.id || edge.to === selected.id,
                )
                .map(
                  (edge) =>
                    html`<div class="connection">
                      <span
                        >${this.deviceName(
                          nodes.find(
                            (node) =>
                              node.id ===
                              (edge.from === selected.id ? edge.to : edge.from),
                          ),
                        )}</span
                      ><strong>${localizeSignal(edge.label, this.hass)}</strong>
                    </div>`,
                )}`
          : html`<p class="hint">${this.t("card.hint")}</p>`}
        ${!this.config?.map_only && this.config?.show_device_list !== false
          ? expansionPanel(
              this.t("layout.device_list"),
              html` ${nodes.map(
                (node) =>
                  html`<div class="device">
                    <strong>${this.deviceName(node)}</strong> ${edges
                      .filter((edge) => edge.from === node.id)
                      .map(
                        (edge) =>
                          html`<div class="connection">
                            <span
                              >→
                              ${this.deviceName(
                                nodes.find((peer) => peer.id === edge.to),
                              )}</span
                            ><span
                              >${localizeSignal(edge.label, this.hass)}</span
                            >
                          </div>`,
                      )}
                  </div>`,
              )}`,
            )
          : ""}
      </footer>
    </ha-card>`;
  }
  static styles = css`
    ${unsafeCSS(THEME_MODE_STYLES)}
    :host {
      display: block;
      min-width: 0;
      max-width: 100%;
      --wiser-muted: var(--secondary-text-color, #7d8795);
    }
    ha-card {
      display: block;
      overflow: hidden;
      border-radius: var(--ha-card-border-radius, 20px);
      color: var(--primary-text-color, #273448);
      background: var(--ha-card-background, var(--card-background-color, #fff));
    }
    :host([auto-height]) {
      height: 100%;
      min-height: 0;
    }
    ha-card.auto-height {
      height: 100%;
      box-sizing: border-box;
      display: flex;
      flex-direction: column;
    }
    :host([panel-mode]) ha-card {
      border-radius: 0;
      background: transparent;
      box-shadow: none;
    }
    :host([panel-mode]) ha-card.auto-height > header {
      order: -2;
    }
    :host([panel-mode]) ha-card.auto-height > .brand-row {
      order: -1;
    }
    .auto-height > .brand-row,
    .auto-height > header,
    .auto-height > .save-status {
      flex-shrink: 0;
    }
    .auto-height .map {
      flex: 1 1 340px;
      min-height: 100px;
    }
    .auto-height #zigbee-network {
      position: absolute;
      inset: 0;
      height: 100%;
    }
    .auto-height > footer:not(.map-info) {
      flex: 0 1 auto;
      min-height: 0;
      max-height: 45%;
      overflow-y: auto;
    }
    [hidden] {
      display: none !important;
    }
    .brand-row {
      display: flex;
      flex-wrap: wrap;
      gap: 4px;
      align-items: center;
      justify-content: space-between;
      padding: 12px 12px 0 24px;
    }
    .layout-actions {
      display: flex;
      flex-wrap: wrap;
      margin-left: auto;
    }
    .layout-icon {
      --ha-icon-button-size: 36px;
      --mdc-icon-button-size: 36px;
      --mdc-icon-size: 20px;
      --ha-icon-size: 20px;
      border-radius: 50%;
    }
    .brand-row .eyebrow {
      margin: 0;
    }
    .brand-row .layout-icon {
      color: var(--wiser-muted);
      --mdc-icon-button-icon-color: var(--wiser-muted);
    }
    .save-status {
      padding: 0 24px;
    }

    .map-only .map {
      margin: 4px 12px;
    }
    header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 16px;
      padding: 8px 24px 18px;
    }
    :host([panel-mode]) header {
      align-items: flex-start;
      padding: 24px clamp(12px, 3vw, 32px) 18px;
    }
    :host([panel-mode]) header h2 {
      margin: 0 0 6px;
      font-family: inherit;
      font-size: 28px;
      font-weight: 700;
      line-height: 1.2;
      letter-spacing: 0;
    }
    :host([panel-mode]) header p {
      margin: 0;
      font-family: inherit;
      font-size: 14px;
      font-weight: 400;
      line-height: normal;
    }
    :host([panel-mode]) .brand-row {
      padding: 0 clamp(12px, 3vw, 32px) 12px;
    }
    .eyebrow {
      font-size: 10px;
      letter-spacing: 1.8px;
      font-weight: 700;
      color: var(--wiser-muted);
      margin-bottom: 8px;
    }
    h2 {
      font-size: 20px;
      line-height: 1.3;
      font-weight: 600;
      margin: 0;
      letter-spacing: -0.4px;
    }
    p {
      margin: 8px 0 0;
      font-size: 12px;
      color: var(--wiser-muted);
    }
    p span {
      margin: 0 6px;
    }
    .map {
      position: relative;
      margin: 0 12px;
      background: transparent;
    }
    #zigbee-network {
      width: 100%;
      height: 340px;
    }
    .battery-levels {
      position: absolute;
      inset: 0;
      overflow: hidden;
      pointer-events: none;
    }
    .battery-level {
      position: absolute;
      display: inline-flex;
      align-items: center;
      gap: 4px;
      padding: 4px 6px;
      white-space: nowrap;
      font-size: 14px;
      color: #fff;
      background: var(
        --ha-tooltip-background-color,
        var(--ha-color-surface-default, var(--card-background-color))
      );
      border-radius: var(
        --ha-tooltip-border-radius,
        var(--ha-border-radius-md, 4px)
      );
    }
    .cloud-badge {
      background: transparent;
      box-sizing: border-box;
      width: 30px;
      height: 26px;
    }
    .battery-level ha-icon {
      --mdc-icon-size: 18px;
      --ha-icon-size: 18px;
    }
    .area-icons {
      position: absolute;
      inset: 0;
      overflow: hidden;
      pointer-events: none;
      color: var(--primary-text-color);
    }
    .area-icons ha-icon,
    .magnifier-area-icons ha-icon {
      position: absolute;
      transform: translate(-50%, -50%);
      pointer-events: none;
    }
    #magnifier-menu {
      position: absolute;
    }
    .magnifier-options {
      display: flex;
      align-items: stretch;
    }
    .magnifier-zoom-options {
      width: 64px;
      display: flex;
      flex-direction: column;
    }
    .lens-size-control {
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      gap: 4px;
      padding: 4px 8px;
      border-left: 1px solid var(--divider-color);
      color: var(--primary-text-color);
    }
    .lens-size-control ha-slider {
      display: block;
      width: 36px;
      min-width: 0;
      height: 80px;
      min-height: 0;
      flex: none;
    }
    .lens-size-control ha-slider::part(slider) {
      justify-content: center;
      padding: 8px 0;
      margin: 0;
    }
    .lens-size-control ha-slider::part(track) {
      height: 64px;
    }
    .lens-size-control span {
      font-size: 12px;
      color: var(--secondary-text-color);
    }
    .map-magnifier {
      position: absolute;
      z-index: 2;
      overflow: hidden;
      border-radius: 50%;
      outline: 2px solid var(--primary-color);
      box-shadow: 0 3px 12px rgb(0 0 0 / 35%);
      background: var(--ha-card-background, var(--card-background-color, #fff));
      pointer-events: none;
    }
    .magnifier-area-icons {
      position: absolute;
      left: 0;
      top: 0;
      transform-origin: 0 0;
      color: var(--primary-text-color);
      pointer-events: none;
    }
    .message {
      position: absolute;
      top: 12px;
      left: 12px;
      right: 12px;
      text-align: center;
      padding: 10px;
      border-radius: 8px;
      background: var(--card-background-color, #fff);
      font-size: 12px;
      pointer-events: none;
    }
    footer {
      padding: 16px 24px 20px;
    }
    ha-card.map-only {
      position: relative;
    }
    .map-only footer.map-info {
      position: absolute;
      z-index: 1;
      inset: auto 12px 12px;
      box-sizing: border-box;
      max-height: min(420px, calc(100% - 24px));
      overflow-y: auto;
      overscroll-behavior: contain;
      touch-action: pan-y;
      -webkit-overflow-scrolling: touch;
      padding: 16px;
      border: 1px solid var(--divider-color);
      border-radius: var(--ha-card-border-radius, 12px);
      background: var(--ha-card-background, var(--card-background-color, #fff));
      color: var(--primary-text-color);
      box-shadow: var(--ha-card-box-shadow, 0 2px 8px rgb(0 0 0 / 15%));
    }
    .map-info .selection {
      position: sticky;
      top: -16px;
      padding: 8px 0;
      background: var(--ha-card-background, var(--card-background-color, #fff));
    }
    .hint {
      margin: 0;
      line-height: 1.5;
    }
    .selection,
    .connection {
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 12px;
      font-size: 12px;
    }
    .connection {
      padding: 8px 0;
      color: var(--wiser-muted);
    }
    .map-info .connection {
      padding: 4px 0;
    }
    .connection strong {
      font-weight: 500;
      text-align: right;
    }
    ha-expansion-panel {
      display: block;
      margin-top: 14px;
      --ha-card-background: transparent;
    }
    .panel-content {
      padding: 0 12px 12px;
    }
    ha-textarea {
      display: block;
      width: 100%;
      margin-top: 12px;
    }
    ha-button {
      flex-shrink: 0;
    }
    .panel-content ha-button {
      margin-top: 12px;
    }
    .device {
      border-top: 1px solid var(--divider-color);
      padding: 12px 0;
    }
    @media (max-width: 400px) {
      [hidden] {
        display: none !important;
      }
      .map-brand {
        padding: 24px 24px 0;
      }
      .map-only .map {
        margin: 4px 12px;
      }
      header {
        padding: 20px 16px 16px;
      }
      :host([panel-mode]) header {
        padding: 20px 16px 16px;
      }
      footer {
        padding: 16px;
      }
      h2 {
        font-size: 18px;
      }
      :host([panel-mode]) header h2 {
        font-size: 24px;
      }
    }
  `;
}

if (!customElements.get("wiser-zigbee-card")) {
  customElements.define("wiser-zigbee-card", WiserZigbeeCard);
}
