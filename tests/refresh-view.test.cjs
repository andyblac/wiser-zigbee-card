const assert = require("node:assert/strict");
const load = require("./load-ts.cjs");
global.customElements = { get: () => class {} };
global.window = { matchMedia: () => ({ matches: true }) };
global.location = { pathname: "/test" };
global.localStorage = { getItem: () => null };
global.getComputedStyle = () => ({ getPropertyValue: () => "#ffffff" });
let resolveFetch;
let fetchCalls = 0;
let preview = true;
let savedChanges;
let failSave = false;
let clipboardText;
const confirmations = [];
let failCopy = false;
const infoEvents = [];
const decorator = () => () => {};
const { WiserZigbeeCard } = load("src/wiser-zigbee-card.ts", {
  lit: {
    LitElement: class {
      updated() {}
      isConnected = true;
      updateComplete = Promise.resolve();
    },
    html: (strings, ...values) => ({ strings, values }),
    css: () => {},
    unsafeCSS: (value) => value,
  },
  "lit/directives/if-defined.js": { ifDefined: (value) => value },
  "lit/decorators.js": {
    customElement: decorator,
    state: decorator,
    property: decorator,
    eventOptions: decorator,
  },
  "custom-card-helpers": {
    fireEvent: (target, type, detail) =>
      infoEvents.push({
        type,
        detail,
        ...(type === "hass-notification" ? { target } : {}),
      }),
  },
  "vis-network": {},
  "./is-preview": { is_preview: () => preview },
  "./map-magnifier": load("src/map-magnifier.ts"),
  "./save-config": {
    saveCardConfig: async (_, original, changes) => {
      if (failSave) throw Error("Offline");
      savedChanges = changes;
      return { ...original, ...changes };
    },
  },
  "./device-images": {
    deviceImage: () => "",
    loadDeviceImages: async () => {},
    FALLBACK_DEVICE_IMAGE: "",
  },
  "./const": { OPTIONS: {} },
  "./area-spacing": load("src/area-spacing.ts"),
  "./device-appearance": load("src/device-appearance.ts"),
  "./signal-color": load("src/signal-color.ts"),
  "./layout": { arrangeNetwork: (data) => data },
  "./data/websockets": {
    fetchZigbeeData: () => {
      fetchCalls++;
      return new Promise((resolve) => {
        resolveFetch = resolve;
      });
    },
  },
  "./components/subscribe-mixin": { SubscribeMixin: (Base) => Base },
  "./localize/localize": load("src/localize/localize.ts"),
  "./native-ui": {},
  "./action-confirmation": {
    buttonConfirmation: (_, message) => () => confirmations.push(message),
  },
  "./copy-text": {
    copyText: async (text) => {
      if (failCopy) throw Error("Denied");
      clipboardText = text;
    },
    readCopiedText: async () => navigator.clipboard.readText(),
  },
  "./settings-transfer": load("src/settings-transfer.ts"),
  "./theme-mode": load("src/theme-mode.ts"),
  "./editor": {},
  "./wiser-zigbee-panel.js": {},
  "./area-graph": load("src/area-graph.ts"),
  "./battery": load("src/battery.ts"),
  "./areas": { withDeviceAreas: async (_, data) => data },
  "./fit": load("src/fit.ts"),
  "./link-labels": load("src/link-labels.ts"),
  "./device-info": {
    ...load("src/device-info.ts"),
    deviceInfoEntity: async () => "sensor.office_signal",
  },
  "./cloud-link": load("src/cloud-link.ts", {
    "./home-assistant-link": load("src/home-assistant-link.ts"),
  }),
  "./home-assistant-link": load("src/home-assistant-link.ts"),
});
(async () => {
  const nativeLabels = new WiserZigbeeCard();
  nativeLabels.requestUpdate = () => {};
  let draws = 0;
  nativeLabels.network = {};
  nativeLabels.drawNetwork = () => {
    draws++;
  };
  for (const language of [
    "en-US",
    "en-GB",
    "da",
    "de",
    "es",
    "fi",
    "fr",
    "hu",
    "nb",
    "nl",
    "pt",
    "sv",
  ]) {
    let loads = 0;
    const fragments = [];
    nativeLabels.hass = {
      language,
      localize: () => "",
      loadFragmentTranslation: async (fragment) => {
        fragments.push(fragment);
        return (key) =>
          key.startsWith(`ui.panel.${fragment}.`)
            ? `${language}: ${key}`
            : undefined;
      },
      loadBackendTranslation: async (category, integrations) => {
        loads++;
        assert.equal(category, "entity");
        assert.deepEqual(Array.from(integrations), ["wiser"]);
        return (key) =>
          key.startsWith("component.") ? `${language}: ${key}` : undefined;
      },
    };
    nativeLabels.loadNativeTranslations();
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(
      nativeLabels.hass.localize(
        "component.wiser.entity.sensor.signal.state.good",
      ),
      `${language}: component.wiser.entity.sensor.signal.state.good`,
    );
    assert.equal(
      nativeLabels.t("editor.theme_dark"),
      `${language}: ui.panel.lovelace.editor.card.map.theme_modes.dark`,
    );
    assert.equal(
      nativeLabels.t("zigbee.type"),
      `${language}: ui.panel.config.zha.visualization.device_type`,
    );
    nativeLabels.loadNativeTranslations();
    assert.equal(loads, 1);
    assert.deepEqual(fragments, ["lovelace", "config"]);
  }
  assert.equal(draws, 12);
  let resolveOld;
  nativeLabels.hass = {
    language: "de",
    loadBackendTranslation: () =>
      new Promise((resolve) => {
        resolveOld = resolve;
      }),
  };
  nativeLabels.loadNativeTranslations();
  await Promise.resolve();
  nativeLabels.hass = {
    language: "fr",
    loadBackendTranslation: async () => () => "French",
  };
  nativeLabels.loadNativeTranslations();
  await new Promise((resolve) => setImmediate(resolve));
  resolveOld(() => "Stale German");
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(nativeLabels.hass.localize("test"), "French");

  const card = new WiserZigbeeCard();
  card.hass = { language: "en-GB" };
  card.config = { hub: "test" };
  assert.equal(
    card.deviceName({
      id: 1,
      group: "RoomStat",
      label: "RoomStat-2\n(Office)",
      device_name: "Office Wiser Thermostat",
      area_name: "Office",
    }),
    "Thermostat (Office)",
    "Device details and the expanded list use the Home Assistant device name",
  );
  let view = { position: { x: 50, y: -20 }, scale: 2 };
  let graphData;
  let setDataCalls = 0;
  let labelOptions;
  const overview = { position: { x: 0, y: 0 }, scale: 0.5 };
  card.zoomReturnView = overview;
  card.network = {
    getViewPosition: () => ({ ...view.position }),
    getScale: () => view.scale,
    getPositions: () => ({ 1: { x: 123, y: 456 } }),
    // Reproduce vis-network's automatic fit when replacing data.
    setData: (data) => {
      setDataCalls++;
      graphData = data;
      view = overview;
    },
    moveTo: (next) => {
      view = { position: next.position, scale: next.scale };
    },
    selectNodes: () => {},
    unselectAll: () => {},
    setOptions: (options) => {
      labelOptions = options;
    },
  };
  const pending = card.loadData();
  view = { position: { x: 90, y: 120 }, scale: 3 };
  resolveFetch({
    nodes: [{ id: 1, label: "Office", group: "RoomStat" }],
    edges: [{ id: "link", from: 1, to: 0, label: "Very Good (92%)" }],
  });
  await pending;
  assert.deepEqual(view, { position: { x: 90, y: 120 }, scale: 3 });
  assert.equal(graphData.nodes[0].x, 123);
  assert.equal(graphData.nodes[0].y, 456);
  const beforeIdenticalRefresh = setDataCalls;
  const identicalRefresh = card.loadData();
  resolveFetch({
    nodes: [{ id: 1, label: "Office", group: "RoomStat" }],
    edges: [{ id: "link", from: 1, to: 0, label: "Very Good (92%)" }],
  });
  await identicalRefresh;
  assert.equal(
    setDataCalls,
    beforeIdenticalRefresh,
    "An identical refresh does not replace the canvas dataset",
  );
  const burst = new WiserZigbeeCard();
  burst.hass = { language: "en-GB" };
  burst.config = { hub: "test" };
  burst.drawNetwork = () => {};
  const beforeBurst = fetchCalls;
  const burstLoad = burst.loadData();
  void burst.loadData();
  void burst.loadData();
  assert.equal(
    fetchCalls,
    beforeBurst + 1,
    "Concurrent refreshes share one load",
  );
  resolveFetch({ nodes: [], edges: [] });
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(
    fetchCalls,
    beforeBurst + 2,
    "A refresh burst schedules only one follow-up load",
  );
  resolveFetch({ nodes: [], edges: [] });
  await burstLoad;
  assert.equal(burst.refreshInProgress, false);
  assert.deepEqual(card.zoomReturnView, overview);
  card.toggleDeviceZoom(1);
  assert.deepEqual(
    view,
    overview,
    "Double-click still restores the original overview",
  );
  assert.equal(card.zoomReturnView, undefined);
  card.toggleDeviceZoom(undefined, { x: -230, y: 80 });
  assert.deepEqual(
    view,
    { position: { x: -230, y: 80 }, scale: 1.25 },
    "Empty-area double-click centers and zooms on that area",
  );
  assert.deepEqual(card.zoomReturnView, overview);
  let prevented = false;
  const wheel = {
    deltaX: 25,
    deltaY: 50,
    deltaMode: 0,
    stopPropagation() {},
    preventDefault: () => {
      prevented = true;
    },
  };
  card.panZoomedView(wheel);
  assert.equal(prevented, true);
  assert.deepEqual(
    view,
    { position: { x: -210, y: 120 }, scale: 1.25 },
    "Trackpad scroll pans both axes without changing zoom",
  );
  card.panZoomedView({ ...wheel, deltaX: 0, deltaY: 25, shiftKey: true });
  assert.deepEqual(
    view.position,
    { x: -190, y: 120 },
    "Shift-wheel pans horizontally",
  );
  card.toggleDeviceZoom(undefined, { x: 500, y: 300 });
  assert.deepEqual(
    view,
    overview,
    "Second double-click restores the previous view",
  );
  assert.equal(card.zoomReturnView, undefined);
  prevented = false;
  card.panZoomedView(wheel);
  assert.equal(prevented, false, "Overview leaves page scrolling available");
  card.deviceClick();
  await Promise.resolve();
  assert.equal(card.selected, undefined, "Empty-area tap closes details");
  assert.equal(card.selectedEntity, undefined);
  card.deviceClick(1);
  assert.equal(
    card.selected,
    undefined,
    "Tap waits for double-click recognition",
  );
  await new Promise((resolve) => setTimeout(resolve, 320));
  assert.equal(card.selected, 1, "Tap opens Zigbee details");
  assert.equal(card.selectedEntity, "sensor.office_signal");
  card.closeDeviceInfo();
  card.deviceClick(1);
  card.cancelDeviceInfo();
  await new Promise((resolve) => setTimeout(resolve, 320));
  assert.equal(
    card.selected,
    undefined,
    "Double-click cancels pending tap details",
  );
  card.deviceClick(1);
  card.closeDeviceInfo(false);
  await new Promise((resolve) => setTimeout(resolve, 320));
  assert.equal(
    card.selected,
    undefined,
    "Dragging cancels pending tap details",
  );
  card.showDeviceDetails(undefined);
  await Promise.resolve();
  assert.equal(card.selected, undefined);
  card.showDeviceDetails(1);
  card.deviceClick();
  await Promise.resolve();
  assert.equal(
    card.selectedEntity,
    undefined,
    "Dragging cancels pending details",
  );
  card.showDeviceDetails(1);
  await Promise.resolve();
  assert.equal(card.selected, 1);
  assert.equal(
    card.selectedEntity,
    "sensor.office_signal",
    "Tap resolves inline Zigbee details",
  );
  assert.deepEqual(infoEvents, [], "Normal taps do not open HA More info");
  const beforeInfo = card.infoReturnView;
  view = { position: { x: 700, y: 900 }, scale: 2 };
  card.showDeviceDetails(1);
  await Promise.resolve();
  assert.equal(
    card.infoReturnView,
    beforeInfo,
    "Switching devices preserves original return view",
  );
  card.closeDeviceInfo();
  assert.deepEqual(view, {
    position: beforeInfo.position,
    scale: beforeInfo.scale,
  });
  assert.equal(card.selected, undefined);
  assert.equal(card.infoReturnView, undefined);
  card.showDeviceDetails(1);
  view = { position: { x: 800, y: 600 }, scale: 2 };
  card.closeDeviceInfo(false);
  assert.deepEqual(
    view,
    { position: { x: 800, y: 600 }, scale: 2 },
    "Dragging dismisses without moving the canvas beneath the pointer",
  );
  const beforeLabels = { ...view };
  card.toggleLabels();
  assert.equal(card.showLabels, true);
  assert.equal(
    graphData.edges[0].label,
    "",
    "Native midpoint labels disabled in favour of collision-aware drawing",
  );
  assert.deepEqual(view, beforeLabels);
  card.toggleLabels();
  assert.equal(card.showLabels, false);
  let focused;
  card.network.focus = (id, options) => {
    focused = { id, options };
  };
  card.config.map_only = true;
  card.selected = 1;
  const infoPanel = {
    hidden: false,
    getBoundingClientRect: () => ({ top: 232 }),
  };
  card.shadowRoot = {
    getElementById: () => ({
      getBoundingClientRect: () => ({ top: 20, bottom: 420, height: 400 }),
    }),
    querySelector: () => infoPanel,
  };
  card.focusAboveInfo();
  assert.equal(focused.id, 1);
  assert.deepEqual(focused.options.offset, { x: 0, y: -100 });
  assert.equal(
    focused.options.scale,
    view.scale,
    "Info panel focus preserves current zoom",
  );
  assert.equal(focused.options.locked, false, "Map remains pannable");
  let infoWheelStopped = false;
  let infoWheelPrevented = false;
  const scrollableInfo = {
    clientHeight: 240,
    scrollHeight: 420,
    scrollTop: 0,
  };
  card.scrollDeviceInfo({
    currentTarget: scrollableInfo,
    deltaMode: 0,
    deltaY: 35,
    stopPropagation: () => {
      infoWheelStopped = true;
    },
    preventDefault: () => {
      infoWheelPrevented = true;
    },
  });
  assert.equal(scrollableInfo.scrollTop, 35);
  assert.equal(infoWheelStopped, true);
  assert.equal(infoWheelPrevented, true);
  infoWheelStopped = false;
  infoWheelPrevented = false;
  card.scrollDeviceInfo({
    currentTarget: { clientHeight: 240, scrollHeight: 240, scrollTop: 0 },
    deltaMode: 0,
    deltaY: 35,
    stopPropagation: () => {
      infoWheelStopped = true;
    },
    preventDefault: () => {
      infoWheelPrevented = true;
    },
  });
  assert.equal(infoWheelStopped, true, "Info wheel never scrolls the page");
  assert.equal(infoWheelPrevented, true, "Info wheel remains inside the card");
  focused = undefined;
  card.config.map_only = false;
  card.focusAboveInfo();
  assert.equal(focused, undefined, "Normal card selection does not recenter");
  const originalNetwork = card.network;
  const originalView = { ...view };
  card.toggleViewMode();
  assert.equal(card.config.map_only, true);
  card.toggleViewMode();
  assert.equal(card.config.map_only, false);
  assert.equal(
    card.network,
    originalNetwork,
    "Mode toggle preserves the existing graph",
  );
  assert.deepEqual(view, originalView);
  assert.equal(card.mapHeight, null);
  assert.equal(
    card.autoHeight,
    true,
    "Automatic sizing is reflected on the host",
  );
  card.config.map_height = 500;
  assert.equal(card.mapHeight, 500);
  card.config.map_height = null;
  assert.equal(card.mapHeight, null);
  assert.ok(card.getGridOptions().rows > 0);
  card.config.map_height = "";
  assert.equal(card.mapHeight, null);
  card.config.map_height = 340;
  assert.equal(card.getGridOptions().rows, undefined);
  card.config.map_height = -100;
  assert.equal(card.mapHeight, 100);
  const resizeCalls = [];
  card.config.auto_update = true;
  card.pendingLoad = false;
  card.network.setSize = (width, height) => resizeCalls.push([width, height]);
  card.shadowRoot.getElementById = () => ({
    clientWidth: 400,
    clientHeight: 600,
  });
  card.network.redraw = () => resizeCalls.push("fit");
  card.network.getBoundingBox = () => ({
    left: -100,
    right: 100,
    top: -100,
    bottom: 100,
  });
  card.setConfig({ ...card.config, map_height: 600 });
  assert.equal(
    card.autoHeight,
    false,
    "Explicit height disables host stretching",
  );
  assert.equal(
    card.network,
    originalNetwork,
    "Height change retains dragged node positions",
  );
  assert.equal(
    resizeCalls.length,
    0,
    "Wait for rendered height before fitting",
  );
  card.updated(new Map([["config", {}]]));
  assert.deepEqual(resizeCalls, [["100%", "100%"], "fit"]);
  assert.equal(card.fitAfterHeightChange, false);
  card.updated(new Map());
  assert.equal(resizeCalls.length, 2, "Ordinary updates must not refit");
  const savedViewport = { position: { x: -75, y: 40 }, scale: 0.35 };
  card.initialLayoutView = savedViewport;
  card.fitNetwork();
  assert.deepEqual(
    view,
    savedViewport,
    "Initial layout restores the saved zoom and pan instead of fitting",
  );
  view = { position: { x: 0, y: 0 }, scale: 1 };
  card.savedLayoutView = savedViewport;
  card.restoreViewAfterResize();
  assert.deepEqual(
    view,
    savedViewport,
    "Returning to a resized panel restores the saved zoom and pan",
  );
  const originalDrawNetwork = card.drawNetwork;
  const originalHass = card.hass;
  let appearanceDraws = 0;
  card.drawNetwork = () => appearanceDraws++;
  card.hass = { ...originalHass, states: {} };
  card.updated(new Map([["hass", originalHass]]));
  assert.equal(
    appearanceDraws,
    0,
    "Unrelated Home Assistant state updates do not redraw the network",
  );
  const sameLanguageHass = card.hass;
  card.hass = { ...sameLanguageHass, language: "fr" };
  card.updated(new Map([["hass", sameLanguageHass]]));
  assert.equal(appearanceDraws, 1, "Language changes still redraw labels");
  card.hass = originalHass;
  card.drawNetwork = originalDrawNetwork;
  card.appearanceState = card.appearanceSignature();
  for (const mode of ["dark", "light", "auto"]) {
    card.setConfig({ ...card.config, theme_mode: mode });
    assert.equal(card.themeMode, mode);
    assert.equal(
      card.network,
      originalNetwork,
      "Changing theme preserves the graph and dragged positions",
    );
  }
  card.zoomReturnView = undefined;
  card.touchZoomStart({ touches: [{}] });
  assert.equal(
    card.zoomReturnView,
    undefined,
    "One finger does not start pinch",
  );
  const beforePinch = structuredClone(view);
  card.touchZoomStart({ touches: [{}, {}] });
  assert.deepEqual(card.zoomReturnView, beforePinch);
  view = { position: { x: 33, y: 22 }, scale: 3 };
  card.touchZoomStart({ touches: [{}, {}] });
  assert.deepEqual(
    card.zoomReturnView,
    beforePinch,
    "Repeated pinch retains return view",
  );
  card.toggleDeviceZoom();
  assert.deepEqual(
    view,
    beforePinch,
    "Double-click restores the pre-pinch view",
  );
  let wheelStopped = false;
  card.panZoomedView({
    ...wheel,
    ctrlKey: true,
    stopPropagation() {
      wheelStopped = true;
    },
  });
  assert.equal(
    wheelStopped,
    false,
    "Trackpad pinch reaches native zoom handler",
  );
  assert.deepEqual(card.zoomReturnView, beforePinch);
  card.zoomReturnView = undefined;
  const beforeButtons = structuredClone(view);
  card.zoomStep(1.25);
  assert.equal(view.scale, beforeButtons.scale * 1.25);
  assert.deepEqual(view.position, beforeButtons.position);
  card.zoomStep(0.8);
  assert.ok(Math.abs(view.scale - beforeButtons.scale) < 1e-9);
  assert.deepEqual(card.zoomReturnView, beforeButtons);
  view.scale = 10;
  card.zoomStep(1.25);
  assert.equal(view.scale, 10, "Zoom in is bounded");
  view.scale = 0.01;
  card.zoomStep(0.8);
  assert.equal(view.scale, 0.01, "Zoom out is bounded");
  card.closeDeviceInfo();
  await card.deviceHold(1);
  assert.deepEqual(
    infoEvents.at(-1),
    {
      type: "hass-more-info",
      detail: { entityId: "sensor.office_signal" },
    },
    "Long-press opens native HA More info",
  );
  assert.equal(
    card.selected,
    undefined,
    "Long-press does not open inline details",
  );
  const eventCount = infoEvents.length;
  const pendingHold = card.deviceHold(1);
  card.closeDeviceInfo(false);
  await pendingHold;
  assert.equal(
    infoEvents.length,
    eventCount,
    "Dragging cancels pending More info",
  );
  await card.deviceHold(undefined);
  assert.equal(
    infoEvents.length,
    eventCount,
    "Empty-space hold never opens More info",
  );
  const beforeTidy = { position: { x: 180, y: -90 }, scale: 2.5 };
  view = structuredClone(beforeTidy);
  card.zoomReturnView = overview;
  const beforeTidyFits = resizeCalls.length;
  card.tidyLayout();
  assert.notDeepEqual(view, beforeTidy, "Tidy fits the arranged map");
  assert.equal(
    card.zoomReturnView,
    undefined,
    "Tidy resets the old zoom destination",
  );
  assert.ok(resizeCalls.length > beforeTidyFits, "Tidy triggers Fit view");
  card.config.group_by = "area";
  card.zigbeeData = {
    nodes: [
      { id: 0, group: "Controller", label: "Hub", x: 0, y: 0 },
      {
        id: 1,
        group: "RoomStat",
        label: "RoomStat-16\n(Office)",
        device_name: "Wiser Thermostat",
        area_id: "office",
        area_name: "Office",
        x: 123,
        y: 456,
      },
    ],
    edges: [{ id: "1-0", from: 1, to: 0, label: "90%" }],
  };
  card.mapData = load("src/area-graph.ts").areaGraph(
    card.zigbeeData,
    "Unassigned",
  );
  card.areaPositions = {};
  card.collapsedAreas.clear();
  card.drawNetwork();
  assert.equal(
    graphData.nodes.find((node) => node.id === 1).label,
    "Thermostat",
    "Area grouping uses the Home Assistant device name",
  );
  card.network.getPositions = () =>
    Object.fromEntries(graphData.nodes.map((n) => [n.id, { x: n.x, y: n.y }]));
  const areaNode = graphData.nodes.find((n) => n.group === "Area");
  const areaView = structuredClone(view);
  card.deviceClick(areaNode.id);
  await new Promise((resolve) => setTimeout(resolve, 320));
  assert.equal(
    graphData.nodes.some((n) => n.id === 1),
    false,
    "Tap collapses area's devices",
  );
  assert.deepEqual(
    card.currentPositions()[1],
    { x: 123, y: 456 },
    "Save includes hidden positions",
  );
  assert.deepEqual(view, areaView, "Area collapse preserves zoom and pan");
  card.deviceClick(areaNode.id);
  await new Promise((resolve) => setTimeout(resolve, 320));
  assert.deepEqual(graphData.nodes.find((n) => n.id === 1).x, 123);
  assert.deepEqual(graphData.nodes.find((n) => n.id === 1).y, 456);
  assert.equal(card.zigbeeData.edges[0].to, 0, "Device info keeps real parent");
  const beforeRouteRefresh = structuredClone(view);
  const updatedRoute = {
    nodes: [
      ...card.zigbeeData.nodes,
      {
        id: 2,
        group: "SmartPlug",
        label: "Kitchen",
        area_id: "kitchen",
        area_name: "Kitchen",
        x: 450,
        y: 10,
      },
    ],
    edges: [
      { id: "1-2", from: 1, to: 2, label: "80%" },
      { id: "2-0", from: 2, to: 0, label: "Online" },
    ],
  };
  const routingRefresh = card.loadData();
  resolveFetch(updatedRoute);
  await routingRefresh;
  assert.equal(
    graphData.edges.find((edge) => edge.from === 1).to,
    2,
    "Refresh draws the new real router link across areas",
  );
  assert.equal(
    graphData.edges.some((edge) => edge.from < 0 || edge.to < 0),
    false,
    "Area markers never become routing hops",
  );
  assert.equal(graphData.nodes.find((node) => node.id === 1).x, 123);
  assert.equal(graphData.nodes.find((node) => node.id === 1).y, 456);
  assert.deepEqual(view, beforeRouteRefresh);
  const allPositions = card.currentPositions();
  const kitchenArea = card.mapData.nodes.find(
    (n) => n.group === "Area" && n.area_id === "kitchen",
  );
  card.network.getPositions = () => allPositions;
  card.network.moveNode = (id, x, y) => {
    allPositions[id] = { x, y };
  };
  const beforeMember = { ...allPositions[2] };
  const otherMember = { ...allPositions[1] };
  const headerBefore = { ...allPositions[kitchenArea.id] };
  card.startAreaDrag(kitchenArea.id);
  allPositions[kitchenArea.id] = {
    x: headerBefore.x + 70,
    y: headerBefore.y - 35,
  };
  card.moveAreaDevices();
  assert.deepEqual(allPositions[2], {
    x: beforeMember.x + 70,
    y: beforeMember.y - 35,
  });
  assert.deepEqual(allPositions[1], otherMember, "Other areas do not move");
  card.moveAreaDevices();
  assert.equal(
    allPositions[2].x,
    beforeMember.x + 70,
    "Repeated draw does not accumulate movement",
  );
  card.startAreaDrag(2);
  assert.equal(
    card.areaDrag,
    undefined,
    "Individual device dragging remains independent",
  );
  assert.deepEqual(allPositions[kitchenArea.id], {
    x: headerBefore.x + 70,
    y: headerBefore.y - 35,
  });
  // Hidden members must travel with a collapsed group's header too.
  const hiddenPosition = { ...allPositions[2] };
  card.areaPositions[2] = hiddenPosition;
  delete allPositions[2];
  card.startAreaDrag(kitchenArea.id);
  allPositions[kitchenArea.id].x += 20;
  card.moveAreaDevices();
  assert.deepEqual(card.currentPositions()[2], {
    x: hiddenPosition.x + 20,
    y: hiddenPosition.y,
  });
  const measuredLabels = [];
  const measure = {
    save() {},
    restore() {},
    measureText(text) {
      measuredLabels.push(text);
      return { width: 300 };
    },
  };
  const boxes = card.areaBounds(measure);
  assert.ok(boxes.length > 0);
  assert.ok(measuredLabels.some((label) => /[▸▾]/.test(label)));
  assert.ok(
    boxes.every((box) => box.right - box.left >= 336),
    "Area boxes reserve measured label width plus padding",
  );
  card.areaDrag = undefined;
  card.collapsedAreas.clear();
  allPositions[2] = { x: 420, y: 200 };
  card.network.getBoundingBox = (id) => {
    const p = allPositions[id];
    return { left: p.x - 32, right: p.x + 32, top: p.y - 32, bottom: p.y + 32 };
  };
  card.config.orientation = "vertical";
  const deviceBeforeCenter = { ...allPositions[2] };
  card.areaBounds(measure);
  assert.equal(
    allPositions[kitchenArea.id].x,
    420,
    "Area marker is centred over its member bounds",
  );
  assert.deepEqual(
    allPositions[2],
    deviceBeforeCenter,
    "Centring the marker does not move individual devices",
  );
  card.areaBounds(measure);
  assert.equal(
    allPositions[kitchenArea.id].x,
    420,
    "Centring is stable across frames",
  );
  const measurementsAfterCentre = measuredLabels.length;
  card.areaBounds(measure);
  assert.equal(
    measuredLabels.length,
    measurementsAfterCentre,
    "Unchanged area bounds are reused across redraws",
  );
  card.mapData.nodes.push({
    id: 3,
    group: "TemperatureHumiditySensor",
    label: "Sensor\n(Kitchen)",
    area_id: "kitchen",
    area_name: "Kitchen",
    x: 301,
    y: 200,
  });
  allPositions[2] = { x: 100, y: 200 };
  allPositions[3] = { x: 301, y: 200 };
  allPositions[kitchenArea.id] = { x: 0, y: 90 };
  card.network.getPositions = () =>
    Object.fromEntries(
      Object.entries(allPositions).map(([id, position]) => [
        id,
        { x: Math.round(position.x), y: Math.round(position.y) },
      ]),
    );
  let kitchenHeaderMoves = 0;
  card.network.moveNode = (id, x, y) => {
    allPositions[id] = { x, y };
    if (id === kitchenArea.id) kitchenHeaderMoves++;
  };
  const asymmetricMeasure = {
    save() {},
    restore() {},
    measureText(text) {
      return { width: text === "Sensor" ? 500 : 60 };
    },
  };
  card.areaBounds(asymmetricMeasure);
  card.areaBounds(asymmetricMeasure);
  assert.equal(
    kitchenHeaderMoves,
    1,
    "Fractional multi-device centres do not create a redraw loop",
  );
  assert.equal(
    allPositions[kitchenArea.id].x,
    201,
    "A long device label does not pull the area marker off-centre",
  );
  // Restored headers must retain their explicit offset in vertical layouts.
  card.restoredAreaHeaders.add(kitchenArea.id);
  allPositions[kitchenArea.id] = { x: -170, y: -230 };
  card.areaBounds(measure);
  assert.deepEqual(allPositions[kitchenArea.id], { x: -170, y: -230 });
  card.restoredAreaHeaders.clear();
  card.areaBounds(measure);
  assert.equal(
    allPositions[kitchenArea.id].x,
    201,
    "Automatic centering resumes when protection is cleared",
  );
  global.getComputedStyle = () => ({
    getPropertyValue: (key) =>
      key === "--success-color" ? "#00ff00" : "#888888",
  });
  card.config = { hub: "test", group_by: "none" };
  card.zigbeeData = {
    nodes: [
      { id: 0, group: "Controller", label: "Hub" },
      { id: 1, group: "RoomStat", label: "Sensor" },
    ],
    edges: [{ from: 1, to: 0, label: "Good (80%)" }],
  };
  card.mapData = card.zigbeeData;
  for (const mode of ["links", "icons", "both", "none"]) {
    card.config.link_status = mode;
    for (const labels of [true, false]) {
      card.showLabels = labels;
      card.drawNetwork();
      assert.equal(
        graphData.edges[0].color.color,
        ["links", "both"].includes(mode) ? "#00ff00" : "#888888",
      );
      const artwork = decodeURIComponent(
        graphData.nodes.find((node) => node.id === 1).image,
      );
      assert.equal(
        artwork.includes('flood-color="#00ff00"'),
        ["icons", "both"].includes(mode),
      );
    }
  }
  card.mapData = card.zigbeeData = {
    nodes: [],
    edges: [
      { id: "first", from: 1, to: 0, label: "Good (80%)" },
      { id: "second", from: 2, to: 0, label: "Medium (50%)" },
    ],
  };
  let redraws = 0;
  card.network.redraw = () => {
    redraws++;
  };
  card.network.getScale = () => 1;
  card.network.getPositions = () => ({
    0: { x: 400, y: 100 },
    1: { x: 100, y: 500 },
    2: { x: 700, y: 500 },
  });
  card.network.canvasToDOM = card.network.DOMtoCanvas = (point) => point;
  card.shadowRoot = {
    getElementById: () => ({ clientWidth: 800, clientHeight: 600 }),
  };
  const drawn = [];
  const ctx = new Proxy(
    {
      measureText: () => ({ width: 30 }),
      fillText: (text) => drawn.push(text),
    },
    { get: (target, key) => target[key] ?? (() => {}) },
  );
  card.showLabels = false;
  card.hoverLink("first");
  card.drawLinkLabels(ctx);
  assert.deepEqual(drawn.splice(0), ["80%"]);
  card.hoverLink("second");
  card.drawLinkLabels(ctx);
  assert.deepEqual(drawn.splice(0), ["50%"]);
  card.hoverLink();
  card.drawLinkLabels(ctx);
  assert.deepEqual(drawn, []);
  assert.equal(redraws, 3);
  card.showLabels = true;
  card.hoverLink("first");
  card.drawLinkLabels(ctx);
  assert.deepEqual(drawn.splice(0), ["80%", "50%"]);
  assert.equal(redraws, 3, "Hover does not disturb always-visible labels");
  preview = false;
  const localValues = new Map();
  global.localStorage = {
    getItem: (key) => localValues.get(key) ?? null,
    setItem: (key, value) => localValues.set(key, value),
  };
  const savingCard = new WiserZigbeeCard();
  savingCard.setConfig({
    type: "custom:wiser-zigbee-card",
    show_labels: false,
    map_only: false,
  });
  savingCard.currentPositions = () => ({ 1: { x: 10, y: 20 } });
  savingCard.network = {
    getViewPosition: () => ({ x: -80, y: 35 }),
    getScale: () => 0.4,
  };
  savingCard.showLabels = true;
  savingCard.config.map_only = true;
  await savingCard.saveLayoutClick();
  assert.equal(savedChanges.show_labels, true);
  assert.equal(savedChanges.map_only, true);
  assert.deepEqual(savedChanges.layout_data, { 1: { x: 10, y: 20 } });
  assert.deepEqual(savedChanges.layout_view, {
    position: { x: -80, y: 35 },
    scale: 0.4,
  });
  assert.deepEqual(
    JSON.parse(localValues.get(`${savingCard.layoutKey}:view`)),
    savedChanges.layout_view,
    "Save stores the zoom and pan browser fallback",
  );
  assert.equal(savingCard.config.show_labels, true);
  savingCard.showLabels = false;
  savingCard.config.map_only = false;
  await savingCard.saveLayoutClick();
  assert.equal(savedChanges.show_labels, false);
  assert.equal(savedChanges.map_only, false);
  const menu = { updateComplete: Promise.resolve(), open: false };
  const anchorButton = {};
  savingCard.shadowRoot = { querySelector: () => menu };
  await savingCard.openMagnifierMenu({ querySelector: () => anchorButton });
  assert.equal(menu.open, true);
  assert.equal(menu.anchorElement, anchorButton);
  let toggles = 0;
  const buttonTemplate = savingCard.layoutIcon(
    "card.magnifier",
    "",
    () => toggles++,
    false,
    false,
  );
  const clickIndex = buttonTemplate.strings.findIndex((part) =>
    part.endsWith("@click="),
  );
  buttonTemplate.values[clickIndex]();
  assert.equal(
    toggles,
    0,
    "Release after long press must not toggle the magnifier",
  );
  buttonTemplate.values[clickIndex]();
  assert.equal(toggles, 1, "Subsequent normal click still toggles");
  const beforeMagnifierToggle = savedChanges;
  assert.equal(savingCard.magnifierEnabled, false);
  savingCard.toggleMagnifier();
  assert.equal(savingCard.magnifierEnabled, true);
  assert.equal(
    savedChanges,
    beforeMagnifierToggle,
    "Magnifier toggle does not save configuration",
  );
  savingCard.toggleMagnifier();
  assert.equal(savingCard.magnifierEnabled, false);
  const portableCard = new WiserZigbeeCard();
  portableCard.hass = { language: "en-GB" };
  portableCard.setConfig({
    type: "custom:wiser-zigbee-card",
    hub: "destination",
    group_by: "area",
    orientation: "vertical",
    layout_data: {
      2: { x: 80, y: 180 },
      "area:name:Kitchen": { x: -60, y: -25 },
    },
  });
  portableCard.drawNetwork = () => {};
  const portableLoad = portableCard.loadData();
  resolveFetch({
    nodes: [
      {
        id: 2,
        group: "RoomStat",
        label: "Sensor",
        area_id: "destination-kitchen",
        area_name: "Kitchen",
        x: 0,
        y: 0,
      },
    ],
    edges: [],
  });
  await portableLoad;
  const restoredHeader = portableCard.mapData.nodes.find(
    (n) => n.group === "Area",
  );
  assert.equal(restoredHeader.x, -60);
  assert.equal(restoredHeader.y, -25);
  assert.ok(portableCard.restoredAreaHeaders.has(restoredHeader.id));
  assert.equal(portableCard.mapData.nodes.find((n) => n.id === 2).x, 80);
  for (const localX of [999, -500]) {
    const shared = new WiserZigbeeCard();
    shared.hass = { language: "en-GB" };
    shared.setConfig({
      type: "custom:wiser-zigbee-card",
      hub: "shared",
      orientation: "vertical",
      layout_data: { 1: { x: 100, y: 200 } },
    });
    shared.drawNetwork = () => {};
    global.localStorage = {
      getItem: () => JSON.stringify({ 1: { x: localX, y: 777 } }),
    };
    let pendingLoad = shared.loadData();
    resolveFetch({
      nodes: [{ id: 1, label: "Sensor", group: "RoomStat", x: 0, y: 0 }],
      edges: [],
    });
    await pendingLoad;
    assert.equal(
      shared.mapData.nodes[0].x,
      100,
      "Shared config wins over each browser's older layout",
    );
    assert.equal(shared.mapData.nodes[0].y, 200);
    shared.config.layout_data = undefined;
    pendingLoad = shared.loadData();
    resolveFetch({
      nodes: [{ id: 1, label: "Sensor", group: "RoomStat", x: 0, y: 0 }],
      edges: [],
    });
    await pendingLoad;
    assert.equal(
      shared.mapData.nodes[0].x,
      localX,
      "Local-only layouts remain supported",
    );
    shared.config.layout_data = {};
    pendingLoad = shared.loadData();
    resolveFetch({
      nodes: [{ id: 1, label: "Sensor", group: "RoomStat", x: 0, y: 0 }],
      edges: [],
    });
    await pendingLoad;
    assert.equal(
      shared.mapData.nodes[0].x,
      0,
      "Empty configured layout does not revive stale browser positions",
    );
  }
  const restoredView = { position: { x: -140, y: 60 }, scale: 0.3 };
  const restored = new WiserZigbeeCard();
  restored.hass = { language: "en-GB" };
  restored.setConfig({
    type: "custom:wiser-zigbee-card",
    hub: "restored",
    layout_data: { 1: { x: 100, y: 200 } },
    layout_view: restoredView,
  });
  restored.drawNetwork = () => {};
  const restoredLoad = restored.loadData();
  resolveFetch({
    nodes: [{ id: 1, label: "Sensor", group: "RoomStat", x: 0, y: 0 }],
    edges: [],
  });
  await restoredLoad;
  assert.deepEqual(
    restored.initialLayoutView,
    restoredView,
    "Configured zoom and pan are selected with the configured layout",
  );
  const appRoot = {};
  savingCard.ownerDocument = {
    querySelector: (selector) => {
      assert.equal(selector, "home-assistant");
      return appRoot;
    },
  };
  savingCard.hass = {
    localize: (key) =>
      key === "ui.common.copied" ? "Copied" : "Successfully saved",
  };
  assert.deepEqual(savingCard.transferSettings().layout_data[1], {
    x: 10,
    y: 20,
  });
  await savingCard.saveLayoutClick();
  assert.equal(confirmations.at(-1), "Successfully saved");
  const count = confirmations.length;
  await savingCard.saveLayoutClick(true);
  assert.equal(
    confirmations.length,
    count,
    "No confirmation for automatic preference persistence",
  );
  const pasted = {
    name: "Imported map",
    auto_update: false,
    map_only: true,
    show_device_list: false,
    show_labels: true,
    map_height: 600,
    orientation: "pie",
    group_by: "area",
    link_status: "both",
    layout_data: { 1: { x: 123, y: -456 } },
  };
  const pasteCard = new WiserZigbeeCard();
  pasteCard.setConfig({
    type: "custom:wiser-zigbee-card",
    hub: "destination",
    layout_id: "keep-me",
  });
  const original = pasteCard.config;
  await pasteCard.importLayout({ size: 8, text: async () => "not JSON" });
  assert.equal(
    pasteCard.config,
    original,
    "Invalid clipboard text cannot change settings",
  );
  assert.equal(pasteCard.layoutStatus, "layout.import_error");
  failSave = true;
  await pasteCard.importLayout({
    size: 100,
    text: async () => JSON.stringify(pasted),
  });
  assert.equal(
    pasteCard.config,
    original,
    "Failed persistence cannot change settings",
  );
  assert.equal(pasteCard.layoutStatus, "layout.import_save_error");
  failSave = false;
  const valid = { size: 100, text: async () => JSON.stringify(pasted) };
  await pasteCard.importLayout(valid);
  assert.equal(pasteCard.config.hub, "destination");
  assert.equal(pasteCard.config.layout_id, "keep-me");
  for (const [key, value] of Object.entries(pasted))
    assert.deepEqual(pasteCard.config[key], value);
  assert.equal(pasteCard.layoutStatus, "common.saved");
  assert.equal(pasteCard.importingSettings, false);
  let destroyed = false;
  pasteCard.network = {
    destroy: () => {
      destroyed = true;
    },
  };
  pasteCard.areaPositions = { 1: { x: 999, y: 999 } };
  await pasteCard.importLayout(valid);
  assert.equal(
    destroyed,
    true,
    "Reimporting identical settings discards live dragged positions",
  );
  assert.equal(pasteCard.network, undefined);
  assert.deepEqual(pasteCard.areaPositions, {});
  assert.deepEqual(pasteCard.config.layout_data, pasted.layout_data);

  const detailsCard = new WiserZigbeeCard();
  const signalState = {
    entity_id: "sensor.signal",
    state: "very_good",
    attributes: {
      displayed_signal_strength: "very_good",
      wifi_strength: -62.5,
      wifi_strength_percent: 52.5,
    },
  };
  detailsCard.selectedEntity = "sensor.signal";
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
    const seen = [];
    detailsCard.hass = {
      locale: { language },
      states: { "sensor.signal": signalState },
      formatEntityAttributeValue: (source, key, value) => {
        assert.equal(source, signalState);
        seen.push(key);
        return `${language}: native ${key}`;
      },
    };
    const details = JSON.stringify(
      detailsCard.renderZigbeeDetails({ id: 1, group: "Controller" }),
    );
    for (const key of [
      "displayed_signal_strength",
      "wifi_strength",
      "wifi_strength_percent",
    ]) {
      assert.ok(seen.includes(key));
      assert.ok(details.includes(`${language}: native ${key}`));
    }
  }
  const batteryCard = new WiserZigbeeCard();
  batteryCard.config = {};
  batteryCard.hass = {
    language: "en-US",
    formatEntityState: (state) => `HA battery: ${state.state}%`,
    states: {
      "sensor.battery": {
        state: "42",
        attributes: { device_class: "battery", unit_of_measurement: "%" },
      },
    },
  };
  batteryCard.mapData = {
    nodes: [
      { id: 2, group: "RoomStat", battery_entity_id: "sensor.battery" },
      { id: 3, group: "SmartPlug" },
    ],
    edges: [],
  };
  const badgeCount = () =>
    batteryCard.batteryLevels().values[1].filter(Boolean).length;
  assert.equal(badgeCount(), 0, "Hidden until hover by default");
  batteryCard.hoveredDevice = 2;
  assert.equal(badgeCount(), 1);
  assert.ok(
    JSON.stringify(batteryCard.batteryLevels()).includes("HA battery: 42%"),
  );
  batteryCard.hoveredDevice = undefined;
  assert.equal(badgeCount(), 0);
  batteryCard.config.show_battery_levels = true;
  assert.equal(badgeCount(), 1, "Always show valid battery devices only");
  batteryCard.hass.states["sensor.battery"].state = "0";
  assert.ok(
    JSON.stringify(batteryCard.batteryLevels()).includes("HA battery: 0%"),
  );
  batteryCard.hass.states["sensor.battery"].state = "unavailable";
  assert.equal(badgeCount(), 0);
  const badge = {
    dataset: { node: "2" },
    style: {},
    offsetWidth: 60,
    offsetHeight: 26,
  };
  batteryCard.network = {
    getPositions: () => ({ 2: { x: 99, y: 1 } }),
    getScale: () => 1,
    canvasToDOM: (point) => point,
  };
  batteryCard.shadowRoot = {
    getElementById: () => ({ clientWidth: 100, clientHeight: 100 }),
    querySelectorAll: () => [badge],
  };
  batteryCard.positionBatteryLevels();
  assert.equal(badge.style.left, "40px");
  assert.equal(badge.style.top, "0px");
  const cloudAreaCard = new WiserZigbeeCard();
  cloudAreaCard.config = { group_by: "area", orientation: "horizontal" };
  cloudAreaCard.mapData = {
    nodes: [
      { id: -10, group: "Area", label: "Garage", area_id: "garage" },
      {
        id: -20,
        group: "EVSE",
        label: "Charger",
        area_id: "garage",
        connection_type: "cloud",
      },
    ],
    edges: [],
  };
  let cloudScale = 1;
  cloudAreaCard.network = {
    getScale: () => cloudScale,
    getPositions: () => ({ [-10]: { x: 0, y: -110 }, [-20]: { x: 0, y: 0 } }),
  };
  const smallMeasure = {
    save() {},
    restore() {},
    measureText: () => ({ width: 10 }),
  };
  const atFullScale = cloudAreaCard.areaBounds(smallMeasure)[0];
  assert.ok(
    atFullScale.right >= 34 + 30 + 18,
    "Room contains cloud badge and padding",
  );
  cloudScale = 0.2;
  const zoomedOut = cloudAreaCard.areaBounds(smallMeasure)[0];
  assert.ok(
    zoomedOut.right >= 34 + 30 / cloudScale + 18,
    "Fixed-size badge remains inside room after zoom",
  );
  assert.ok(
    zoomedOut.right > atFullScale.right,
    "Zoom invalidates area bounds cache",
  );
  const beforeFile = pasteCard.config;
  await pasteCard.importLayout({ size: 5, text: async () => "broken" });
  assert.equal(pasteCard.config, beforeFile);
  assert.equal(pasteCard.layoutStatus, "layout.import_error");
  const fileSettings = {
    ...pasted,
    layout_view: { position: { x: 13, y: -17 }, scale: 0.75 },
  };
  await pasteCard.importLayout({
    size: 100,
    text: async () => JSON.stringify(fileSettings),
  });
  assert.deepEqual(pasteCard.config.layout_data, fileSettings.layout_data);
  assert.deepEqual(pasteCard.config.layout_view, fileSettings.layout_view);
  assert.equal(pasteCard.config.hub, "destination");
  console.log(
    "Refresh preserves latest zoom, pan, dragged positions and double-click return view.",
  );
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
