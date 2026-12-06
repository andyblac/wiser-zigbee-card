const assert = require("node:assert/strict");
const fs = require("node:fs");
const load = require("./load-ts.cjs");
const {
  localize,
  languageFor,
  localizeCount,
  localizeSignal,
  requiredTranslationFragments,
} = load("src/localize/localize.ts");
assert.deepEqual([...requiredTranslationFragments].sort(), [
  "config",
  "lovelace",
]);
const supported = [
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
];
assert.deepEqual(
  fs
    .readdirSync("src/localize/languages")
    .filter((name) => name.endsWith(".json"))
    .map((name) => name.slice(0, -5))
    .sort(),
  [...supported].sort(),
);
const dictionaries = Object.fromEntries(
  supported.map((lang) => [
    lang,
    JSON.parse(fs.readFileSync(`src/localize/languages/${lang}.json`, "utf8")),
  ]),
);
for (const dictionary of Object.values(dictionaries)) {
  for (const [key, value] of Object.entries(dictionary)) {
    assert.ok(value.trim(), key);
    assert.deepEqual(
      value.match(/\{\w+\}/g) || [],
      dictionaries["en-US"][key].match(/\{\w+\}/g) || [],
      key,
    );
  }
}
for (const [language, dictionary] of Object.entries(dictionaries)) {
  if (language === "en-GB") continue;
  assert.deepEqual(
    Object.keys(dictionary).sort(),
    Object.keys(dictionaries["en-US"]).sort(),
  );
}
for (const [key, value] of Object.entries(dictionaries["en-GB"])) {
  assert.notEqual(value, dictionaries["en-US"][key], key);
}
for (const [language, expected] of [
  ["en-US", "en-US"],
  ["en-GB", "en-GB"],
  ["en_GB", "en-GB"],
  ["en", "en-US"],
  ["de-DE", "de"],
  ["fr-CA", "fr"],
  ["hu-HU", "hu"],
  ["es", "es"],
  ["es-ES", "es"],
  ["da-DK", "da"],
  ["fi-FI", "fi"],
  ["nb-NO", "nb"],
  ["no", "nb"],
  ["nl-NL", "nl"],
  ["pt-BR", "pt"],
  ["sv-SE", "sv"],
  ["ja", "en-US"],
])
  assert.equal(languageFor({ language }), expected);
assert.equal(languageFor({ language: "en", locale: { language: "de" } }), "de");
assert.equal(
  localize("common.close", {
    language: "de",
    localize: (key) => (key === "ui.common.close" ? "Native close" : ""),
  }),
  "Native close",
);
assert.equal(
  localize("common.close", { language: "es", localize: () => "Cerrar" }),
  "Cerrar",
);
assert.equal(localizeCount("devices", 1, { language: "de" }), "1 Gerät");
assert.equal(localizeCount("devices", 2, { language: "de" }), "2 Geräte");
assert.equal(localizeCount("devices", 2, { language: "hu" }), "2 eszköz");
assert.equal(
  localizeCount("connections", 1, { language: "fr" }),
  "1 connexion",
);
assert.equal(
  localizeCount("connections", 2, { language: "fr" }),
  "2 connexions",
);
assert.equal(
  localizeSignal("Very Good (92%)", { language: "de" }),
  "Sehr gut (92%)",
);
assert.equal(localizeSignal("NoSignal", { language: "fr" }), "Aucun signal");
assert.equal(
  localizeSignal("Very Good (92%)", { language: "hu" }),
  "Nagyon jó (92%)",
);
assert.equal(
  localizeSignal("Custom device text", { language: "de" }),
  "Custom device text",
);
const hass = { language: "en-GB" };
assert.equal(localize("card.show_detailed_view", hass), "Show detailed view");
hass.language = "fr";
assert.equal(
  localize("card.show_detailed_view", hass),
  "Afficher la vue détaillée",
);
console.log(
  "All 12 dictionaries, plural forms, language changes and signal labels passed.",
);

for (const [key, nativeKey] of Object.entries({
  "editor.theme_mode": "ui.panel.lovelace.editor.card.map.theme_mode",
  "editor.theme_auto": "ui.panel.lovelace.editor.card.map.theme_modes.auto",
  "editor.theme_dark": "ui.panel.lovelace.editor.card.map.theme_modes.dark",
  "editor.theme_light": "ui.panel.lovelace.editor.card.map.theme_modes.light",
  "common.paste": "ui.panel.lovelace.editor.card.generic.paste",
  "common.title": "ui.panel.lovelace.editor.card.generic.title",
  "common.refresh": "ui.common.refresh",
  "editor.horizontal":
    "ui.panel.lovelace.editor.card.tile.content_layout_options.horizontal",
  "editor.vertical":
    "ui.panel.lovelace.editor.card.tile.content_layout_options.vertical",
  "card.unknown_device":
    "ui.panel.config.integrations.config_entry.unknown_via_device",
  "signal.connected": "ui.panel.config.serial.connected",
  "signal.online": "ui.panel.config.zha.configuration_page.status_online",
  "signal.offline": "ui.panel.config.zha.configuration_page.status_offline",
  "signal.unknown": "state.default.unknown",
})) {
  for (const language of supported) {
    assert.equal(
      localize(key, {
        language,
        localize: (lookup) =>
          lookup === nativeKey ? "HA translation" : undefined,
      }),
      "HA translation",
    );
    assert.notEqual(
      localize(key, { language, localize: () => undefined }),
      key,
    );
  }
}
console.log(
  "Native title, orientation and device-status keys take precedence in all 12 locales.",
);

for (const dictionary of Object.values(dictionaries)) {
  for (const key of [
    "common.paste",
    "common.refresh",
    "common.close",
    "common.save",
    "common.title",
    "common.loading",
    "editor.horizontal",
    "editor.vertical",
    "signal.unknown",
  ]) {
    assert.equal(
      Object.hasOwn(dictionary, key),
      false,
      `Native label must not be duplicated: ${key}`,
    );
  }
}
assert.equal(
  localize("signal.offline", { language: "de", localize: () => undefined }),
  "Offline",
);
assert.equal(localize("card.title", { language: "fr" }), "Réseau Zigbee");

const auditedKeys = {
  "editor.icons":
    "ui.panel.lovelace.editor.features.types.climate-preset-modes.style_list.icons",
  "editor.pie":
    "ui.panel.lovelace.editor.card.energy-devices-graph.mode_options.pie",
  "common.invalid_configuration":
    "ui.panel.lovelace.editor.condition-editor.visibility_status.invalid.headline",
  "zigbee.type": "ui.panel.config.zha.visualization.device_type",
  "card.unassigned_area": "ui.panel.config.automation.editor.unassigned",
  "signal.medium": "ui.panel.config.matter.visualization.strength.medium",
  "network.wifi_quality": "ui.panel.config.network.supervisor.signal_strength",
  "network.ip": "ui.panel.config.network.supervisor.ip",
};
for (const [key, nativeKey] of Object.entries(auditedKeys)) {
  for (const language of supported) {
    assert.equal(
      localize(key, {
        language,
        localize: (lookup) =>
          lookup === nativeKey ? "Native wording" : undefined,
      }),
      "Native wording",
    );
  }
}
for (const dictionary of Object.values(dictionaries)) {
  for (const key of [
    "editor.icons",
    "editor.pie",
    "common.invalid_configuration",
  ]) {
    assert.equal(Object.hasOwn(dictionary, key), false);
  }
}
assert.equal(
  localizeSignal("Medium (50%)", { language: "de" }),
  "Mittel (50%)",
);
assert.equal(
  localizeSignal("Medium", {
    language: "de",
    localize: (key) =>
      key === auditedKeys["signal.medium"] ? "HA medium" : undefined,
  }),
  "HA medium",
);
for (const [reported, shown] of Object.entries({
  VeryGood: "Very good",
  Good: "Good",
  Medium: "Medium",
  Poor: "Poor",
  NoSignal: "No signal",
  Online: "Online",
})) {
  assert.equal(localizeSignal(reported, { language: "en-GB" }), shown);
}

for (const language of supported) {
  assert.equal(languageFor({ language }), language);
  for (const [key, value] of Object.entries(dictionaries[language])) {
    if (key.startsWith("card.devices_") || key.startsWith("card.connections_"))
      continue;
    assert.equal(localize(key, { language }), value, `${language}: ${key}`);
  }
  for (const count of [0, 1, 2, 5]) {
    const form =
      new Intl.PluralRules(language).select(count) === "one" ? "one" : "other";
    for (const kind of ["devices", "connections"]) {
      const key = `card.${kind}_${form}`;
      const template =
        dictionaries[language][key] || dictionaries["en-US"][key];
      assert.equal(
        localizeCount(kind, count, { language }),
        template.replace(
          "{count}",
          new Intl.NumberFormat(language).format(count),
        ),
      );
    }
  }
}

assert.equal(localizeSignal("very_good", {language:"fr"}), localizeSignal("VeryGood", {language:"fr"}));
