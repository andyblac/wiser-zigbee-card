const assert = require("node:assert/strict");
const test = require("node:test");
const loadTs = require("./load-ts.cjs");

test("shared device artwork is fetched on demand, deduplicated, converted and retried", async () => {
  const originalFetch = global.fetch;
  const originalReader = global.FileReader;
  const requests = [];
  let fail = false;
  let reads = 0;
  global.fetch = async (url) => {
    requests.push(url);
    return { ok: !fail, blob: async () => ({ url }) };
  };
  global.FileReader = class {
    readAsDataURL(blob) {
      reads++;
      this.result = `data:image/png;base64,${blob.url}`;
      this.onload();
    }
  };
  try {
    const {
      DEVICE_IMAGES,
      FALLBACK_DEVICE_IMAGE,
      deviceImage,
      loadDeviceImages,
    } = loadTs("src/device-images.ts");
    assert.equal(requests.length, 0);
    assert.equal(deviceImage("Unknown"), FALLBACK_DEVICE_IMAGE);
    for (const url of Object.values(DEVICE_IMAGES))
      assert.match(url, /^\/wiser\/images\/devices\//);
    await Promise.all([
      loadDeviceImages(["OnOffLight", "LoadControl", "Unknown"]),
      loadDeviceImages(["LoadControl"]),
    ]);
    assert.deepEqual(requests, [DEVICE_IMAGES.OnOffLight]);
    assert.equal(reads, 1);
    assert.equal(deviceImage("OnOffLight"), deviceImage("LoadControl"));
    assert.match(deviceImage("LoadControl"), /^data:image\/png;base64,/);
    await loadDeviceImages(["LoadControl"]);
    assert.equal(requests.length, 1);
    fail = true;
    await loadDeviceImages(["RoomStat"]);
    assert.equal(deviceImage("RoomStat"), FALLBACK_DEVICE_IMAGE);
    fail = false;
    await loadDeviceImages(["RoomStat"]);
    assert.equal(requests.length, 3);
    assert.match(deviceImage("RoomStat"), /^data:image\/png;base64,/);
    assert.equal(reads, 2);
  } finally {
    global.fetch = originalFetch;
    global.FileReader = originalReader;
  }
});
