/**
 * The head defaults for sites without a bundler (`dist/geo-consent.defaults.js`, the
 * `AnvionixGeoConsentDefaults` global): a few kilobytes, loaded first in `<head>`, before GTM and the
 * script build. It sends the Consent Mode defaults that `ConsentDefaults` renders on a server.
 *
 *   <script src="https://cdn.jsdelivr.net/npm/@anvionixlabs/geo-consent@0.5/dist/geo-consent.defaults.js"></script>
 *   <script>AnvionixGeoConsentDefaults.apply({ cookiePrefix: "xy", geoCookie: true })</script>
 *
 * Pass the same policy (regions, extraRegions, requireConsentWhenUnknown, categories) as `init`.
 */
import { applyConsentDefaults } from "./gtm.js"
import type { ConsentPolicy } from "./policy.js"
import { cookieNames, type CookieNames } from "./storage.js"

export type DefaultsOptions = ConsentPolicy & {
  /** Cookie names, as for `init` (`<prefix>_geo` is the location cookie). Needed with `geoCookie: true`. */
  cookiePrefix?: string
  /** Any name overridden. */
  cookies?: Partial<CookieNames>
  /**
   * Also decide from your server's location cookie (`true`: `<prefix>_geo`; or its name), not only from Google's
   * reading: denied everywhere when it needs consent or is missing. Omit when nothing sets the cookie on the page.
   */
  geoCookie?: boolean | string
}

export function apply(options: DefaultsOptions = {}): void {
  const { cookiePrefix, cookies, geoCookie, regions, extraRegions, requireConsentWhenUnknown, categories } = options
  let name: string | undefined
  if (typeof geoCookie === "string") name = geoCookie
  else if (geoCookie === true) {
    if (!cookiePrefix) throw new Error("geoCookie: true needs cookiePrefix")
    name = cookieNames(cookiePrefix, cookies).geo
  }
  applyConsentDefaults({ regions, extraRegions, requireConsentWhenUnknown, categories }, { geoCookie: name })
}

export { version } from "./version.js"
