import { copyFile, mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const source = path.join(root, "node_modules", "@thun888", "live-photo");
const destination = path.join(root, "public", "vendor", "live-photo");
const manifest = JSON.parse(await readFile(path.join(source, "package.json"), "utf8"));

if (manifest.version !== "2.0.0") {
  throw new Error(`Expected @thun888/live-photo 2.0.0, found ${manifest.version}`);
}

await mkdir(destination, { recursive: true });
for (const name of await readdir(path.join(source, "dist"))) {
  if (name.endsWith(".js") || name.endsWith(".mjs") || name.endsWith(".css")) {
    const sourceFile = path.join(source, "dist", name);
    if (name === "bundle.js") {
      let bundle = await readFile(sourceFile, "utf8");
      const originalChunk = 's.u=t=>"chunk.453b8242.js"';
      if (!bundle.includes(originalChunk)) {
        throw new Error("@thun888/live-photo bundle chunk path has changed unexpectedly");
      }
      // Keep the chunk relative. The UMD bundle derives the public path from
      // its own script URL, so deployment from /vendor/live-photo/bundle.js
      // automatically resolves to /vendor/live-photo/chunk.453b8242.js.
      await writeFile(path.join(destination, name), bundle);
    } else {
      await copyFile(sourceFile, path.join(destination, name));
    }
  }
}
await copyFile(path.join(source, "LICENSE"), path.join(destination, "LICENSE.live-photo"));

const licenses = [
  ["libheif-js", "LICENSE", "LICENSE.libheif-js"],
  ["libheif-js/libheif", "LICENSE", "LICENSE.libheif"],
];
for (const [packagePath, license, output] of licenses) {
  await copyFile(path.join(root, "node_modules", packagePath, license), path.join(destination, output));
}

const notice = [
  "# Vendored Live Photo SDK",
  "",
  `- @thun888/live-photo ${manifest.version}, MIT: https://github.com/thun888/LivePhoto`,
  "- heic-decode 2.1.0, ISC: https://github.com/catdad-experiments/heic-decode",
  "- libheif-js 1.23.7 and bundled libheif, LGPL-3.0: https://github.com/catdad-experiments/libheif-js",
  "",
  "The ESM entry, its HEIC decoder chunk and stylesheet are copied unchanged from",
  "the npm package. Run `npm run vendor:live-photo` after updating the pinned dependency.",
  "Source for the LGPL components is available from the repositories above.",
  "",
].join("\n");
await writeFile(path.join(destination, "NOTICE.md"), notice);

console.log(`Vendored @thun888/live-photo ${manifest.version} into public/vendor/live-photo`);
