/**
 * The script build (`dist/geo-consent.global.js`, the `AnvionixGeoConsent` global) for sites
 * without a bundler: WordPress, Shopify, static pages. One call sets up the controller, finds the
 * visitor's location (a value you pass, else the location cookie, else your JSON route) and draws
 * the banner (style it with `styles.css`).
 *
 *   <link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/@anvionixlabs/geo-consent@0.1/dist/styles.css">
 *   <script src="https://cdn.jsdelivr.net/npm/@anvionixlabs/geo-consent@0.1/dist/geo-consent.global.js"></script>
 *   <script>AnvionixGeoConsent.init({ cookiePrefix: "xy", domain: "example.com", gtmId: "GTM-XXXX", policyHref: "/cookies" })</script>
 */
import type { ConsentChoice } from "./choice.js"
import { createConsentController, type ConsentController, type TagManagerMode } from "./controller.js"
import { mountConsentBanner, type MountOptions } from "./dom/index.js"
import { createGeoStore } from "./geo/index.js"
import { consentDir, getConsentMessages, type ConsentCatalog, type ConsentMessages } from "./messages/index.js"
import type { ConsentPolicy, Geo } from "./policy.js"
import { cookieNames, type CookieNames } from "./storage.js"

export type InitOptions = ConsentPolicy &
  Omit<MountOptions, "messages" | "dir"> & {
    /** Cookie names: `<prefix>_consent`, `<prefix>_attr`, `<prefix>_geo`. */
    cookiePrefix: string
    /** Any name overridden. */
    cookies?: Partial<CookieNames>
    /** The site's shared domain (`example.com`); omitted = host-only. */
    domain?: string
    /** The GTM container; omitted = no Google script ever loads. */
    gtmId?: string
    /** When the container loads: `"always"` (default, right after the Consent Mode defaults) or `"after-consent"`. */
    tagManager?: TagManagerMode
    /** Default: `<html lang>`, else the browser's language. */
    locale?: string
    /** Overrides for this locale. */
    messages?: Partial<ConsentMessages>
    /** New or changed locales. */
    catalog?: ConsentCatalog
    /** Where the visitor is, when the page already knows (`null` = unknown). */
    geo?: Geo | null
    /** A JSON route answering `{country, region}` when the location cookie is missing. */
    geoPath?: string
    /** More cookies to delete on withdrawal. */
    extraTrackingCookies?: readonly string[]
    /** A same-origin path answered by `consentResponse`, so the server sets the cookie too (Safari keeps it past 7 days). */
    consentEndpoint?: string
    /** The consent policy's version: a choice stored under another one asks again. */
    policyVersion?: string
    /** The name of a data layer event to push when a category is newly granted (`"consent_update"`); omitted = none. */
    consentEvent?: string
    onConsent?: (choice: ConsentChoice) => void
    onWithdraw?: (previous: ConsentChoice, next: ConsentChoice) => void
  }

export type ConsentInstance = {
  controller: ConsentController
  /** "Cookie preferences": reopen the banner (wire it to a footer link). */
  open: () => void
  /** Remove the banner and stop listening. */
  destroy: () => void
}

export function init(options: InitOptions): ConsentInstance {
  const names = cookieNames(options.cookiePrefix, options.cookies)
  const controller = createConsentController({
    domain: options.domain ?? "",
    cookies: names,
    gtmId: options.gtmId,
    tagManager: options.tagManager,
    regions: options.regions,
    extraRegions: options.extraRegions,
    requireConsentWhenUnknown: options.requireConsentWhenUnknown,
    categories: options.categories,
    extraTrackingCookies: options.extraTrackingCookies,
    consentEndpoint: options.consentEndpoint,
    policyVersion: options.policyVersion,
    consentEvent: options.consentEvent,
  })
  const offs: (() => void)[] = []
  if (options.onConsent) offs.push(controller.onConsent(options.onConsent))
  if (options.onWithdraw) offs.push(controller.onWithdraw(options.onWithdraw))

  const locale = options.locale ?? (document.documentElement.lang || navigator.language)
  offs.push(
    mountConsentBanner(controller, {
      ...options,
      messages: getConsentMessages(locale, options.messages, options.catalog),
      dir: consentDir(locale),
    }),
  )

  if (options.geo !== undefined) controller.setGeo(options.geo)
  else {
    const store = createGeoStore({ cookie: names.geo, path: options.geoPath })
    const apply = () => controller.setGeo(store.getSnapshot())
    offs.push(store.subscribe(apply))
    apply()
  }

  return {
    controller,
    open: controller.open,
    destroy: () => offs.forEach((off) => off()),
  }
}

export { version } from "./version.js"
