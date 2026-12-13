const { test } = require("node:test");
const assert = require("node:assert/strict");
const { readdirSync } = require("node:fs");
const { resolve } = require("node:path");
const { errorMessage } = require("./load-ts.cjs")("src/error-message.ts");
const languages = readdirSync(
  resolve(__dirname, "../src/localize/languages"),
).filter((file) => file.endsWith(".json"));
test("Zigbee error metadata translates in every supported language and preserves original API text", async () => {
  for (const language of languages) {
    const error = {
      message: "The hub is not loaded",
      translation_domain: "wiser",
      translation_key: "opentherm_hub_not_loaded",
    };
    const hass = {
      loadBackendTranslation: async (category, domains) => {
        assert.equal(category, "exceptions");
        assert.deepEqual(Array.from(domains), ["wiser"]);
        return (key) => {
          assert.equal(
            key,
            "component.wiser.exceptions.opentherm_hub_not_loaded.message",
          );
          return `${language}: native hub error`;
        };
      },
    };
    assert.equal(
      await errorMessage(hass, error, "wiser/hubs"),
      `${language}: native hub error`,
    );
    assert.equal(error.message, "The hub is not loaded");
  }
});
test("Zigbee uses native fallback wording without losing an unavailable translation diagnostic", async () => {
  const error = {
    message: "English API diagnostic",
    translation_domain: "wiser",
    translation_key: "opentherm_hub_not_loaded",
  };
  assert.equal(
    await errorMessage(
      {
        loadBackendTranslation: async () => {
          throw Error("offline");
        },
      },
      error,
      "wiser/hubs",
    ),
    "English API diagnostic",
  );
  assert.equal(
    await errorMessage(
      {
        localize: (key, values) => {
          assert.equal(key, "ui.notification_toast.action_failed");
          assert.equal(values.service, "wiser/hubs");
          return "Native request failure";
        },
      },
      {},
      "wiser/hubs",
    ),
    "Native request failure",
  );
});
