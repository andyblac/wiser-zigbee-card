/** Build using the same entry point as the other Wiser cards and panels. */
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const args = process.argv.slice(2);
if (
  args.some((arg) => !["--dev", "--release"].includes(arg)) ||
  (args.includes("--dev") && args.includes("--release"))
) {
  throw new Error("Usage: node scripts/build.mjs [--dev | --release]");
}
const run = (script, flags = []) =>
  execFileSync(process.execPath, [script, ...flags], {
    cwd: root,
    stdio: "inherit",
  });
const checkFormatting = process.env.CI && process.env.CI !== "false";
run("node_modules/prettier/bin/prettier.cjs", [
  ...(checkFormatting ? ["--check"] : ["--write", "--list-different"]),
  ".",
]);
run("scripts/build-device-images.cjs");
run("node_modules/rollup/dist/bin/rollup", [
  "-c",
  "--bundleConfigAsCjs",
  ...(args.includes("--dev") ? ["--configDev"] : []),
  ...(args.includes("--release") ? ["--configRelease"] : []),
]);
