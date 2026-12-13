const { test } = require("node:test");
const assert = require("node:assert/strict");
const load = require("./load-ts.cjs");
const { ensureTranslations, withTranslations, localize } = load(
  "src/localize/localize.ts",
);
const languages = [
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
];

test("native UI and signal resources are shared across hosts and language changes on a cold connection", async () => {
  const connection = {};
  for (const language of languages) {
    const calls = [],
      pending = [];
    const hass = {
      connection,
      language: "en",
      locale: { language },
      localize: (key) =>
        key === "ui.sidebar.sidebar_toggle"
          ? `${language}: sidebar`
          : undefined,
      loadFragmentTranslation: (fragment) => {
        calls.push(fragment);
        return new Promise((resolve) =>
          pending.push(() =>
            resolve((key) =>
              key.startsWith(`ui.panel.${fragment}.`)
                ? `${language}: ${key}`
                : undefined,
            ),
          ),
        );
      },
      loadBackendTranslation: (category, domains) => {
        calls.push([category, ...domains]);
        return new Promise((resolve) =>
          pending.push(() =>
            resolve((key) =>
              key.startsWith("component.") ? `${language}: ${key}` : undefined,
            ),
          ),
        );
      },
    };
    const request = ensureTranslations(hass);
    assert.equal(ensureTranslations({ ...hass }), request);
    assert.equal(localize("panel.menu", hass), `${language}: sidebar`);
    assert.equal(localize("editor.theme_dark", hass), "");
    await Promise.resolve();
    assert.deepEqual(calls, ["lovelace", "config", ["entity", "wiser"]]);
    for (const complete of pending) complete();
    await request;
    const updated = withTranslations(hass);
    assert.equal(ensureTranslations(updated), request);
    assert.equal(
      localize("editor.theme_dark", updated),
      `${language}: ui.panel.lovelace.editor.card.map.theme_modes.dark`,
    );
    assert.equal(
      localize("zigbee.type", updated),
      `${language}: ui.panel.config.zha.visualization.device_type`,
    );
    assert.equal(
      localize("signal.good", updated),
      `${language}: component.wiser.entity.sensor.signal.state.good`,
    );
    assert.equal(localize("panel.menu", updated), `${language}: sidebar`);
  }
});

test("failed native resources can retry without discarding core labels or losing the English cause", async () => {
  const cause = new Error("English resource loading diagnostic");
  let fail = true;
  const hass = {
    locale: { language: "fr" },
    localize: (key) =>
      key === "ui.sidebar.sidebar_toggle" ? "Menu" : undefined,
    loadFragmentTranslation: async () => {
      if (fail) throw cause;
      return () => "Traduit";
    },
  };
  await assert.rejects(ensureTranslations(hass), (error) => error === cause);
  assert.equal(localize("panel.menu", hass), "Menu");
  fail = false;
  await ensureTranslations(hass);
  assert.equal(
    localize("editor.theme_dark", withTranslations(hass)),
    "Traduit",
  );
  assert.equal(cause.message, "English resource loading diagnostic");
});

test("copied hosts cannot reuse an old-language wrapper after a profile language change", async () => {
  const connection = {};
  const first = {
    connection,
    locale: { language: "de" },
    localize: () => "",
    loadFragmentTranslation: async () => () => "Deutsch",
  };
  await ensureTranslations(first);
  const translated = withTranslations(first);
  const next = {
    ...translated,
    locale: { language: "fr" },
    loadFragmentTranslation: async () => () => "Français",
  };
  assert.equal(localize("editor.theme_dark", next), "");
  await ensureTranslations(next);
  assert.equal(
    localize("editor.theme_dark", withTranslations(next)),
    "Français",
  );
});
