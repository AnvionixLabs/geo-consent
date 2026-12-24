/**
 * Google Tag Manager: the data layer, the gtag.js command queue, the Consent Mode defaults script
 * and the container loader. The container id always comes from the app; nothing is hard-coded.
 */
import { consentDefaults } from "./choice.js"
import { readCookie } from "./cookies.js"
import { parseGeoValue } from "./geo/index.js"
import { consentRequired, globalPrivacyControl, resolvePolicy, type PolicyInput } from "./policy.js"

type DataLayerEntry = Record<string, unknown> | IArguments
type AnalyticsWindow = { dataLayer?: DataLayerEntry[] }

/** `window.dataLayer`, created when missing. */
export function dataLayer(): DataLayerEntry[] {
  const target = globalThis as unknown as AnalyticsWindow
  target.dataLayer ??= []
  return target.dataLayer
}

/** The gtag.js command queue (`gtag('consent', 'update', …)`); GTM reads `arguments` objects. */
export const gtag: (...args: unknown[]) => void = function () {
  // eslint-disable-next-line prefer-rest-params
  dataLayer().push(arguments)
}

export type ConsentDefaultsOptions = {
  /**
   * The location cookie (`cookieNames(prefix).geo`), set by the app's server on the page's own
   * response. With it, the script also decides from the app's reading of the location, not only
   * Google's: where that reading needs consent, or the cookie is missing or unreadable (with
   * `requireConsentWhenUnknown`, the default), everything is denied by default everywhere. A
   * visitor the app and Google place differently is then never tracked before the banner asks.
   * Without it, the defaults follow Google's reading alone (`region`).
   */
  geoCookie?: string
}

const COOKIE_NAME = /^[A-Za-z0-9_-]+$/

/**
 * The inline `<head>` script with the two `gtag('consent', 'default', …)` calls: granted, then
 * denied in the consent regions, with advertising denied everywhere when the browser sends Global
 * Privacy Control. With `geoCookie`, granted only where the app's own location cookie says consent
 * isn't needed (see `ConsentDefaultsOptions`). It must run before any other script. Built from the
 * app's policy (its regions and categories, never user input); pass the same policy as the controller.
 */
export function consentDefaultsScript(policy?: PolicyInput, { geoCookie }: ConsentDefaultsOptions = {}): string {
  // JSON inside an inline <script>: `<` escaped, so no value can close the element.
  const json = (value: unknown) => JSON.stringify(value).replace(/</g, "\\u003c")
  const head = "window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments)}"
  const tail = "for(var i=0;i<d.length;i++)gtag('consent','default',d[i]);"
  const pick = `navigator.globalPrivacyControl===true?${json(consentDefaults(true, policy))}:${json(consentDefaults(false, policy))}`
  if (geoCookie === undefined) return `${head}var d=${pick};${tail}`
  if (!COOKIE_NAME.test(geoCookie)) throw new Error(`Invalid cookie name: ${geoCookie}`)
  const { regions, requireConsentWhenUnknown } = resolvePolicy(policy)
  // The same rule as `consentRequired` on the cookie's raw value (`DE`, `CA-QC`, as `geoSetCookie` writes it and
  // `parseGeoValue` reads it): listed country, listed subdivision, a country with listed subdivisions but none
  // known (unknown), anything else (unknown). In a function, so it adds no globals.
  const required =
    `(function(){var R=${json(regions)},U=${requireConsentWhenUnknown ? "true" : "false"};` +
    `var m=document.cookie.match(/(?:^|;\\s*)${geoCookie}=([^;]*)/);` +
    "var g=m&&/^([A-Z]{2})(?:-([A-Z0-9]{1,3}))?$/.exec(m[1]);if(!g||g[1]==='XX')return U;var c=g[1];" +
    "if(R.indexOf(c)>=0)return true;if(g[2])return R.indexOf(c+'-'+g[2])>=0;" +
    "for(var j=0;j<R.length;j++)if(R[j].indexOf(c+'-')===0)return U;return false})()"
  return `${head}var d=${required}?${json(consentDefaults(false, policy, true))}:${pick};${tail}`
}

/**
 * The same defaults as `consentDefaultsScript`, sent now, for pages that can't inline a script built on the
 * server (static HTML, the script build's `geo-consent.defaults.js`). Call it once, first in `<head>`, before GTM.
 * With `geoCookie`, the location cookie decides too: where it needs consent, or is missing or unreadable (with
 * `requireConsentWhenUnknown`), everything is denied by default everywhere.
 */
export function applyConsentDefaults(
  policy?: PolicyInput,
  { geoCookie }: ConsentDefaultsOptions = {},
  page: { cookie?: string; navigator?: unknown } = {
    cookie: typeof document === "undefined" ? "" : document.cookie,
    navigator: typeof navigator === "undefined" ? undefined : navigator,
  },
): void {
  const consentFirst = geoCookie !== undefined && consentRequired(parseGeoValue(readCookie(page.cookie, geoCookie)), policy)
  const defaults = consentFirst ? consentDefaults(false, policy, true) : consentDefaults(globalPrivacyControl(page.navigator), policy)
  for (const settings of defaults) gtag("consent", "default", settings)
}

const SCRIPT_ID = "gtm-script"

/** Loads the GTM container once (`gtm.js?id=…`). Call after the Consent Mode defaults (`consentDefaultsScript`). */
export function loadTagManager(gtmId: string, doc: Document = document): void {
  if (!gtmId || doc.getElementById(SCRIPT_ID)) return
  dataLayer().push({ "gtm.start": Date.now(), event: "gtm.js" })
  const script = doc.createElement("script")
  script.id = SCRIPT_ID
  script.async = true
  script.src = `https://www.googletagmanager.com/gtm.js?id=${encodeURIComponent(gtmId)}`
  doc.head.appendChild(script)
}
