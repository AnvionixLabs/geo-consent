/**
 * `@anvionixlabs/geo-consent`: cookie consent and Google Consent Mode, framework-free. Policy (regions,
 * Global Privacy Control), the stored choice, Consent Mode defaults and signals, Google Tag Manager,
 * ad attribution under consent, and the controller that ties them together. The React banner is in
 * `@anvionixlabs/geo-consent/react`, the copy in `/messages`, Cloudflare geo helpers in `/geo`, a
 * framework-free banner in `/dom` (and the `AnvionixGeoConsent` script), the look in `/styles.css`.
 */
export {
  CONSENT_REQUIRED_LATER,
  CONSENT_REQUIRED_REGIONS,
  EEA,
  consentRequired,
  globalPrivacyControl,
  resolvePolicy,
  type ConsentPolicy,
  type Geo,
  type PolicyInput,
  type ResolvedPolicy,
} from "./policy.js"
export { CORE_SIGNALS, DEFAULT_CATEGORIES, checkCategories, type ConsentCategory, type ConsentSignal } from "./categories.js"
export {
  acceptAll,
  allowsTags,
  choiceInForce,
  consentDefaults,
  consentSignals,
  gpcConflict,
  isRevoke,
  normalizeChoice,
  rejectAll,
  showBanner,
  storedInForce,
  type ConsentChoice,
  type ConsentDefault,
  type ConsentSignals,
  type StoredChoice,
} from "./choice.js"
export { cookieAssignment, cookieDomain, expireCookie, isTrackingCookie, readCookie, trackingCookieNames, type CookieWrite } from "./cookies.js"
export {
  CONSENT_MAX_AGE,
  consentCookie,
  consentValue,
  cookieNames,
  checkPolicyVersion,
  isCurrentConsent,
  parseConsent,
  readConsent,
  type Consent,
  type ConsentCookieOptions,
  type CookieNames,
} from "./storage.js"
export { applyConsentDefaults, consentDefaultsScript, dataLayer, gtag, loadTagManager, type ConsentDefaultsOptions } from "./gtm.js"
export {
  ATTRIBUTION_MAX_AGE,
  attributionCookie,
  landingAttribution,
  parseAttribution,
  type Attribution,
  type AttributionCookieOptions,
} from "./attribution.js"
export {
  createConsentController,
  type ConsentConfig,
  type ConsentController,
  type ConsentEnvironment,
  type ConsentSnapshot,
  type TagManagerMode,
} from "./controller.js"
