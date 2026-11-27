// Shared artwork ships with the Wiser integration, not the card bundle.
// Keep this validation command for existing build/start workflows.
const { readFileSync } = require("node:fs");
const { resolve } = require("node:path");
const images = JSON.parse(
  readFileSync(resolve(__dirname, "../src/device-image-data.json"), "utf8"),
);
for (const url of Object.values(images)) {
  if (!/^\/wiser\/images\/devices\/[a-z0-9-]+\.png$/.test(url)) {
    throw new Error(`Invalid shared Wiser artwork URL: ${url}`);
  }
}
console.log(
  `Using shared integration artwork for ${Object.keys(images).length} device types.`,
);
