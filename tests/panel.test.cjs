const { test } = require("node:test");
const assert = require("node:assert/strict");
const { readFileSync, readdirSync } = require("node:fs");
const { resolve } = require("node:path");
const vm = require("node:vm");

function setup(sessionStorage, errors = []) {
  class Element {
    constructor() {
      this.listeners = {};
    }
    addEventListener(name, callback) {
      this.listeners[name] = callback;
    }
    setAttribute(name, value) {
      (this.attributes ||= {})[name] = value;
    }
    removeAttribute() {}
    append(child) {
      (this.children ||= []).push(child);
    }
    showModal() {
      this.open = true;
    }
    close() {
      this.open = false;
    }
    static panelApiVersion = 1;
    static async getConfigElement() {
      return new Element();
    }
    replaceChildren(...children) {
      this.children = children;
    }
    setConfig(config) {
      this.config = config;
    }
    dispatchEvent(event) {
      this.event = event;
    }
    attachShadow() {
      const main = new Element();
      const elements = new Map();
      this.shadowRoot = {
        querySelector: () => main,
        getElementById: (id) => {
          if (!elements.has(id)) elements.set(id, new Element());
          return elements.get(id);
        },
      };
    }
  }
  const registry = new Map([["wiser-zigbee-card", Element]]);
  const context = vm.createContext({
    CARD_VERSION: "test-version",
    normalizeLegacyTitle: require("./load-ts.cjs")("src/sanitize-config.ts")
      .normalizeLegacyTitle,
    errorMessage: (...args) => {
      errors.push(args[1]);
      return require("./load-ts.cjs")("src/error-message.ts").errorMessage(
        ...args,
      );
    },
    ...require("./load-ts.cjs")("src/localize/localize.ts"),
    localize: (key, hass) =>
      key === "panel.menu"
        ? hass?.localize?.("ui.sidebar.sidebar_toggle") || ""
        : { "panel.retry": "Retry", "panel.save_error": "Unable to save" }[
            key
          ] || key,
    HTMLElement: Element,
    window: { loadCardHelpers: async () => ({}), sessionStorage },
    CustomEvent: class {
      constructor(type, options) {
        Object.assign(this, { type }, options);
      }
    },
    customElements: {
      get: (key) => registry.get(key),
      define: (key, value) => registry.set(key, value),
    },
    document: { createElement: () => new Element() },
    console: { error() {} },
  });
  vm.runInContext(
    readFileSync(
      resolve(__dirname, "../src/wiser-zigbee-panel.js"),
      "utf8",
    ).replace(/^import[\s\S]*?;\n/gm, ""),
    context,
  );
  return new (registry.get("wiser-zigbee-panel"))();
}

test("panel creates a Zigbee card per enabled hub and updates only the visible card", () => {
  const panel = setup();
  const hass = { states: {} };
  panel.hass = hass;
  panel.panel = {
    config: { panel_id: "registry-panel", hubs: ["first", "second"] },
  };
  const cards = panel.shadowRoot.querySelector("main").children;
  assert.equal(cards.length, 2);
  assert.equal(cards[0].config.hub, "first");
  assert.equal(cards[1].config.hub, "second");
  assert.equal(cards[0].hass, hass);
  const updated = { states: { example: {} } };
  panel.hass = updated;
  assert.equal(cards[0].hass, updated);
  assert.equal(cards[1].hass, undefined);
  panel._selectHub("second");
  assert.equal(cards[1].hass, updated);
  assert.equal(cards[0].hidden, true);
  panel.panel = {
    config: { panel_id: "registry-panel", hubs: ["first", "second"] },
  };
  assert.equal(panel.shadowRoot.querySelector("main").children[0], cards[0]);
});

test("nested panel constrains the card to Home Assistant's available height", () => {
  const panel = setup();
  assert.match(
    panel.shadowRoot.innerHTML,
    /:host\(\[nested\]\) \{ height:100%; max-height:100%; \}/,
  );
  assert.match(panel.shadowRoot.innerHTML, /main \{ display:flex; flex: 1;/);
  assert.match(
    panel.shadowRoot.innerHTML,
    /overflow: hidden; box-sizing:border-box;/,
  );
  assert.match(
    panel.shadowRoot.innerHTML,
    /wiser-zigbee-card \{[^}]*min-height:0;/,
  );
});

test("panel accepts hass after configuration and replaces cards when hubs change", () => {
  const panel = setup();
  panel.panel = { config: { panel_id: "registry-panel", hubs: ["first"] } };
  const hass = {};
  panel.hass = hass;
  assert.equal(panel.shadowRoot.querySelector("main").children[0].hass, hass);
  panel.panel = { config: { panel_id: "registry-panel", hubs: ["second"] } };
  const cards = panel.shadowRoot.querySelector("main").children;
  assert.equal(cards.length, 1);
  assert.equal(cards[0].config.hub, "second");
  assert.equal(cards[0].hass, hass);
});

test("menu button dispatches Home Assistant's sidebar event", () => {
  const panel = setup();
  panel.shadowRoot.getElementById("menu").listeners.click();
  assert.equal(panel.event.type, "hass-toggle-menu");
  assert.equal(panel.event.composed, true);
  assert.equal(panel.event.bubbles, true);
});

test("panel overrides saved fixed map heights and hides the height editor", async () => {
  const panel = setup();
  panel.hass = { user: { is_admin: true } };
  panel.panel = {
    config: {
      panel_id: "registry-panel",
      hubs: ["hub"],
      card_configs: { hub: { map_height: 340 } },
    },
  };
  assert.equal(panel._cards[0].config.map_height, null);
  await panel._openEditor();
  assert.equal(panel._editors[0].hideMapHeight, true);
  assert.equal(panel._editors[0].config.map_height, null);
});

test("load errors display a retry action", async () => {
  const panel = setup();
  panel.panel = { config: { panel_id: "registry-panel", hubs: null } };
  await new Promise((resolve) => setImmediate(resolve));
  const children = panel.shadowRoot.querySelector("main").children;
  assert.ok(children[0].textContent);
  assert.equal(children[1].textContent, "Retry");
  panel._config = { panel_id: "registry-panel", hubs: ["recovered"] };
  await children[1].listeners.click();
  assert.equal(
    panel.shadowRoot.querySelector("main").children[0].config.hub,
    "recovered",
  );
});

test("cog saves shared integration config over websocket", async () => {
  const panel = setup();
  const calls = [];
  panel.hass = {
    user: { is_admin: true },
    callWS: async (msg) => calls.push(msg),
  };
  panel.panel = { config: { panel_id: "registry-panel", hubs: ["hub"] } };
  await panel.shadowRoot.getElementById("settings").listeners.click();
  assert.equal(panel.shadowRoot.getElementById("editor-dialog").open, true);
  panel._editors[0].listeners["config-changed"]({
    stopPropagation() {},
    detail: { config: { name: "My network", show_labels: true } },
  });
  await panel.shadowRoot.getElementById("save").listeners.click();
  assert.equal(calls[0].type, "wiser/panel/configure");
  assert.equal(calls[0].panel_id, "registry-panel");
  assert.equal(calls[0].configs.hub.show_labels, true);
  assert.equal(panel.shadowRoot.getElementById("editor-dialog").open, false);
  assert.equal(panel._cards[0].config.show_labels, true);
  const reloaded = setup();
  reloaded.panel = {
    config: {
      panel_id: "registry-panel",
      hubs: ["hub"],
      card_configs: calls[0].configs,
    },
  };
  assert.equal(reloaded._cards[0].config.name, "My network");
});

test("failed save keeps editor open and offers retry", async () => {
  const panel = setup();
  panel.hass = {
    user: { is_admin: true },
    callWS: async () => {
      throw Error("Offline");
    },
  };
  panel.panel = { config: { panel_id: "registry-panel", hubs: ["hub"] } };
  await panel._openEditor();
  await panel._saveEditor();
  assert.equal(panel.shadowRoot.getElementById("editor-dialog").open, true);
  assert.match(
    panel.shadowRoot.getElementById("editor-error").textContent,
    /Unable to save/,
  );
  assert.equal(panel.shadowRoot.getElementById("save").disabled, false);
});

test("save shows backend validation details without discarding the draft", async () => {
  const panel = setup();
  panel.hass = {
    user: { is_admin: true },
    callWS: async () => {
      throw {
        code: "invalid_config",
        message: "Invalid Zigbee card setting: theme_mode",
      };
    },
  };
  panel.panel = { config: { panel_id: "registry-panel", hubs: ["hub"] } };
  await panel._openEditor();
  panel._drafts.hub.theme_mode = "light";
  await panel._saveEditor();
  assert.match(
    panel.shadowRoot.getElementById("editor-error").textContent,
    /Invalid Zigbee card setting: theme_mode/,
  );
  assert.equal(panel._drafts.hub.theme_mode, "light");
  assert.equal(panel.shadowRoot.getElementById("editor-dialog").open, true);
  assert.equal(panel.shadowRoot.getElementById("save").disabled, false);
});

test("panel waits for native Lovelace translations before rendering the editor", async () => {
  const panel = setup();
  let finish;
  const nativeLocalize = () => "Senkrecht";
  const fragments = [];
  panel.hass = {
    user: { is_admin: true },
    language: "de",
    localize: () => "",
    loadFragmentTranslation: (fragment) => {
      fragments.push(fragment);
      if (fragment === "config") return Promise.resolve(nativeLocalize);
      return new Promise((resolve) => {
        finish = resolve;
      });
    },
  };
  panel.panel = { config: { panel_id: "registry-panel", hubs: ["hub"] } };
  const opening = panel._openEditor();
  await Promise.resolve();
  assert.deepEqual(fragments, ["lovelace", "config"]);
  assert.equal(panel._editors.length, 0);
  assert.equal(panel.shadowRoot.getElementById("save").disabled, true);
  finish(nativeLocalize);
  await opening;
  assert.deepEqual(fragments, ["lovelace", "config"]);
  assert.equal(
    panel._editors[0].hass.localize("example"),
    nativeLocalize("example"),
  );
  assert.equal(panel._editors[0].hass.language, "de");
  assert.equal(panel.shadowRoot.getElementById("save").disabled, false);
});

test("translation failure shows an error instead of a blank editor and supports retry", async () => {
  const panel = setup();
  let fail = true;
  panel.hass = {
    user: { is_admin: true },
    language: "fr",
    loadFragmentTranslation: async () => {
      if (fail) throw Error("Offline");
      return () => "Vertical";
    },
  };
  panel.panel = { config: { panel_id: "registry-panel", hubs: ["hub"] } };
  await panel._openEditor();
  assert.equal(panel._editors.length, 0);
  assert.ok(panel.shadowRoot.getElementById("editor-error").textContent);
  assert.equal(panel.shadowRoot.getElementById("save").disabled, true);
  panel._closeEditor();
  fail = false;
  await panel._openEditor();
  assert.equal(panel._editors.length, 1);
});

test("translations are reused for state updates and reloaded when language changes", async () => {
  const panel = setup();
  const calls = [];
  const makeHass = (language) => ({
    user: { is_admin: true },
    language,
    loadFragmentTranslation: async (fragment) => {
      calls.push(`${language}:${fragment}`);
      return () => language;
    },
  });
  panel.hass = makeHass("de");
  panel.panel = { config: { panel_id: "registry-panel", hubs: ["hub"] } };
  await panel._openEditor();
  panel.hass = { ...panel._hass, states: {} };
  await panel._loadTranslations();
  assert.deepEqual(calls, ["de:lovelace", "de:config"]);
  panel.hass = makeHass("fr");
  await panel._loadTranslations();
  assert.deepEqual(calls, [
    "de:lovelace",
    "de:config",
    "fr:lovelace",
    "fr:config",
  ]);
  assert.equal(panel._editors[0].hass.localize("example"), "fr");
  assert.equal(panel._cards[0].hass.localize("example"), "fr");
});

test("a delayed request cannot overwrite translations after switching language away and back", async () => {
  const panel = setup();
  let finishOldRequest;
  panel.hass = {
    language: "de",
    loadFragmentTranslation: (fragment) =>
      fragment === "config"
        ? Promise.resolve(() => "Stale German")
        : new Promise((resolve) => {
            finishOldRequest = resolve;
          }),
  };
  const oldLoad = panel._loadTranslations();
  await Promise.resolve();
  panel.hass = {
    language: "fr",
    loadFragmentTranslation: async () => () => "French",
  };
  await panel._loadTranslations();
  panel.hass = {
    language: "de",
    loadFragmentTranslation: async () => () => "Current German",
  };
  await panel._loadTranslations();
  finishOldRequest(() => "Stale German");
  await oldLoad;
  assert.equal(panel._hass.localize("example"), "Current German");
});

test("Cancel leaves the card unchanged", async () => {
  const panel = setup();
  panel.hass = { user: { is_admin: true } };
  panel.panel = { config: { panel_id: "registry-panel", hubs: ["hub"] } };
  await panel._openEditor();
  panel._editors[0].listeners["config-changed"]({
    stopPropagation() {},
    detail: { config: { name: "Discard me" } },
  });
  panel.shadowRoot.getElementById("cancel").listeners.click();
  assert.equal(panel._cards[0].config.name, undefined);
  await panel._openEditor();
  assert.equal(panel._editors[0].config.name, undefined);
});

test("hub tabs preserve selection across settings updates", () => {
  const panel = setup();
  panel.hass = {};
  panel.panel = {
    config: { panel_id: "registry-panel", hubs: ["first", "second"] },
  };
  panel._tabs[1].listeners.click();
  assert.equal(panel._cards[0].hidden, true);
  assert.equal(panel._cards[1].hidden, false);
  panel.panel = {
    config: {
      panel_id: "registry-panel",
      hubs: ["first", "second"],
      card_configs: { second: { show_labels: true } },
    },
  };
  assert.equal(panel._cards[1].hidden, false);
  assert.equal(panel._cards[1].config.show_labels, true);
});

test("panel settings only edit the selected hub", async () => {
  const panel = setup();
  const calls = [];
  panel.hass = {
    user: { is_admin: true },
    callWS: async (message) => calls.push(message),
  };
  panel.panel = {
    config: { panel_id: "registry-panel", hubs: ["first", "second"] },
  };
  panel._selectHub("second");

  await panel._openEditor();

  const dialog = panel.shadowRoot.getElementById("editor-dialog");
  assert.equal(dialog.heading, "second - panel.settings");
  assert.equal(dialog.attributes["header-title"], "second - panel.settings");
  assert.equal(panel._editors.length, 1);
  assert.equal(panel._editors[0].config.hub, "second");
  assert.deepEqual(Object.keys(panel._drafts), ["second"]);

  await panel._saveEditor();

  assert.deepEqual(Object.keys(calls[0].configs), ["second"]);
});

test("hub tabs restore selection when the panel is recreated", () => {
  const values = new Map();
  const sessionStorage = {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
  };
  const config = {
    panel_id: "registry-panel",
    hubs: ["first", "second", "third"],
  };
  const panel = setup(sessionStorage);
  panel.hass = {};
  panel.panel = { config };
  panel._tabs[2].listeners.click();

  const reloaded = setup(sessionStorage);
  reloaded.hass = {};
  reloaded.panel = { config };

  assert.equal(reloaded._activeHub, "third");
  assert.equal(reloaded._cards[0].hidden, true);
  assert.equal(reloaded._cards[1].hidden, true);
  assert.equal(reloaded._cards[2].hidden, false);
});

test("panel preserves Home Assistant theme while forwarding map theme settings", async () => {
  const panel = setup();
  panel.hass = { user: { is_admin: true }, callWS: async () => {} };
  panel.panel = {
    config: {
      panel_id: "registry-panel",
      hubs: ["first", "second"],
      card_configs: {
        first: { theme_mode: "dark" },
        second: { theme_mode: "light" },
      },
    },
  };
  assert.equal(panel.attributes?.["theme-mode"], undefined);
  assert.equal(panel._cards[0].config.theme_mode, "dark");
  panel._selectHub("second");
  assert.equal(panel.attributes?.["theme-mode"], undefined);
  assert.equal(panel._cards[1].config.theme_mode, "light");
  await panel.saveZigbeeCardConfig(panel._cards[1], { theme_mode: "auto" });
  assert.equal(panel.attributes?.["theme-mode"], undefined);
  assert.equal(panel._cardConfig("second").theme_mode, "auto");
  assert.doesNotMatch(
    panel.shadowRoot.innerHTML,
    /color-scheme:|:host\(\[theme-mode/,
  );
});

test("layout save only updates its own hub and requires an administrator", async () => {
  const panel = setup();
  const calls = [];
  panel.hass = {
    user: { is_admin: true },
    callWS: async (msg) => calls.push(msg),
  };
  panel.panel = {
    config: {
      panel_id: "registry-panel",
      hubs: ["first", "second"],
      card_configs: { second: { map_only: true } },
    },
  };
  const result = await panel.saveZigbeeCardConfig(panel._cards[0], {
    show_labels: true,
    hub: "second",
    map_height: 500,
  });
  assert.equal(result.hub, "first");
  assert.equal(
    result.map_height,
    null,
    "Imported fixed heights cannot constrain the panel",
  );
  assert.deepEqual(Object.keys(calls[0].configs), ["first"]);
  assert.equal(panel._config.card_configs.second.map_only, true);
  panel.hass = { user: { is_admin: false } };
  await assert.rejects(
    panel.saveZigbeeCardConfig(panel._cards[0], {}),
    /administrators/,
  );
  assert.equal(panel.shadowRoot.getElementById("settings").hidden, true);
});

test("legacy default titles become implicit for every hub without losing custom titles or layout", () => {
  const panel = setup();
  panel.panel = {
    config: {
      panel_id: "registry-panel",
      hubs: ["first", "second"],
      card_configs: {
        first: {
          name: "Zigbee network",
          layout_data: { device: { x: 12, y: 34 } },
        },
        second: { name: "My network" },
      },
    },
  };
  assert.equal(panel._cardConfig("first").name, undefined);
  assert.equal(panel._cardConfig("first").layout_data.device.x, 12);
  assert.equal(panel._cardConfig("second").name, "My network");
});

test("version mismatch keeps the UI localized and its logged cause English in every language", async () => {
  const errors = [];
  const panel = setup(undefined, errors);
  panel.panel = { config: { panel_id: "test", hubs: ["one"] } };
  panel._cards[0].constructor.panelApiVersion = 0;
  for (const file of readdirSync(
    resolve(__dirname, "../src/localize/languages"),
  ).filter((name) => name.endsWith(".json"))) {
    const localize = require("./load-ts.cjs")(
      "src/localize/localize.ts",
    ).localize;
    const hass = { locale: { language: file.slice(0, -5) } };
    panel._t = (key) => localize(key, hass);
    await panel._loadCards();
    const message =
      panel.shadowRoot.querySelector("main").children[0].textContent;
    assert.equal(message, localize("panel.version_error", hass));
    assert.equal(
      errors.at(-1).cause.message,
      "Wiser Zigbee requires its matching Zigbee card build",
    );
    assert.notEqual(errors.at(-1).message, errors.at(-1).cause.message);
  }
});

test("core sidebar labels remain available before and after deferred fragment loading in every language", async () => {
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
    const panel = setup();
    const pending = [],
      fragments = [];
    const native = (key) =>
      key === "ui.sidebar.sidebar_toggle" ? `${language}: native sidebar` : "";
    panel.hass = {
      language,
      locale: { language },
      localize: native,
      loadFragmentTranslation: (fragment) => {
        fragments.push(fragment);
        return new Promise((resolve) => pending.push(resolve));
      },
    };
    assert.equal(
      panel.shadowRoot.getElementById("menu").attributes["aria-label"],
      `${language}: native sidebar`,
    );
    const loading = panel._translationLoad.promise;
    await Promise.resolve();
    assert.equal(pending.length, 2);
    for (const resolve of pending) resolve(native);
    await loading;
    assert.equal(
      panel.shadowRoot.getElementById("menu").attributes["aria-label"],
      `${language}: native sidebar`,
    );
    assert.deepEqual(fragments, ["lovelace", "config"]);
  }
});
