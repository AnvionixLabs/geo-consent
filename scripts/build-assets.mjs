// After tsc: copies styles.css into dist and bundles the script build (dist/geo-consent.global.js,
// the AnvionixGeoConsent global) for sites without a bundler.
import { copyFileSync, readFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

import { build } from "esbuild"

const root = join(dirname(fileURLToPath(import.meta.url)), "..")
const { version } = JSON.parse(readFileSync(join(root, "package.json"), "utf8"))

copyFileSync(join(root, "src", "styles.css"), join(root, "dist", "styles.css"))

await build({
  entryPoints: [join(root, "src", "global.ts")],
  outfile: join(root, "dist", "geo-consent.global.js"),
  bundle: true,
  format: "iife",
  globalName: "AnvionixGeoConsent",
  platform: "browser",
  target: "es2019",
  minify: true,
  legalComments: "none",
  banner: { js: `/*! @anvionixlabs/geo-consent ${version} | MIT | https://github.com/AnvionixLabs/geo-consent */` },
})

// The head defaults alone (dist/geo-consent.defaults.js, the AnvionixGeoConsentDefaults global): small, so a static
// page can load it first in <head>, before GTM, without the banner's code.
await build({
  entryPoints: [join(root, "src", "global-defaults.ts")],
  outfile: join(root, "dist", "geo-consent.defaults.js"),
  bundle: true,
  format: "iife",
  globalName: "AnvionixGeoConsentDefaults",
  platform: "browser",
  target: "es2019",
  minify: true,
  legalComments: "none",
  banner: { js: `/*! @anvionixlabs/geo-consent ${version} defaults | MIT | https://github.com/AnvionixLabs/geo-consent */` },
})
