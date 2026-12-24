// The stored choice, Consent Mode and the consent regions (src/policy.ts, choice.ts, storage.ts, cookies.ts, gtm.ts).
import { describe, expect, test } from "vitest"

import {
  acceptAll,
  allowsTags,
  choiceInForce,
  CONSENT_REQUIRED_LATER,
  CONSENT_REQUIRED_REGIONS,
  consentCookie,
  consentDefaults,
  consentDefaultsScript,
  consentRequired,
  consentSignals,
  cookieDomain,
  cookieNames,
  expireCookie,
  globalPrivacyControl,
  isRevoke,
  isTrackingCookie,
  parseConsent,
  readConsent,
  rejectAll,
  showBanner,
  trackingCookieNames,
} from "../src/index.js"

const NOW = 1_790_000_000_000
/** Any app domain: the functions take it as an argument. */
const DOMAIN = "example.com"
const NAMES = cookieNames("xy")

/** What the browser would send back for a `document.cookie` assignment. */
const sentBack = (assignment: string) => assignment.split("; ")[0] ?? ""

const write = (choice: { analytics: boolean; ads: boolean }, hostname: string, secure = true) =>
  consentCookie(choice, { name: NAMES.consent, hostname, domain: DOMAIN, secure, now: NOW })

describe("cookie names", () => {
  test("come from the app's prefix, each overridable", () => {
    expect(cookieNames("xy")).toEqual({ consent: "xy_consent", attribution: "xy_attr", geo: "xy_geo" })
    expect(cookieNames("xy", { consent: "ab_consent" }).consent).toBe("ab_consent")
    expect(() => cookieNames("bad prefix;")).toThrow()
  })
})

describe("the stored choice", () => {
  test("reads back as written", () => {
    const cookie = write({ analytics: true, ads: false }, `app.${DOMAIN}`)
    expect(readConsent(`theme=dark; ${sentBack(cookie)}; other=1`, NAMES.consent)).toEqual({ v: 1, ts: NOW, gpc: false, choice: { analytics: true, ads: false } })
    expect(decodeURIComponent(sentBack(cookie).slice("xy_consent=".length))).toBe(`{"v":1,"analytics":true,"ads":false,"gpc":false,"ts":${NOW}}`)
  })

  test("is shared on the app's domain, host-only elsewhere, kept 365 days", () => {
    const shared = write({ analytics: false, ads: false }, `app.${DOMAIN}`)
    expect(shared).toMatch(/; Domain=\.example\.com/)
    expect(shared).toMatch(/; Path=\//)
    expect(shared).toMatch(/; Max-Age=31536000/)
    expect(shared).toMatch(/; SameSite=Lax/)
    expect(shared).toMatch(/; Secure$/)
    expect(write({ analytics: false, ads: false }, "localhost", false)).not.toMatch(/Domain=|Secure/)
    expect(cookieDomain(DOMAIN, DOMAIN)).toBe(`.${DOMAIN}`)
    expect(cookieDomain(`APP.${DOMAIN.toUpperCase()}`, DOMAIN)).toBe(`.${DOMAIN}`)
    expect(cookieDomain(`not${DOMAIN}`, DOMAIN)).toBeNull()
    expect(cookieDomain("dashboard.acme.example", DOMAIN)).toBeNull()
    expect(cookieDomain(DOMAIN, "")).toBeNull()
  })

  test("anything but a version 1 choice counts as no choice", () => {
    expect(readConsent("", NAMES.consent)).toBeNull()
    expect(readConsent("xy_consent=", NAMES.consent)).toBeNull()
    expect(parseConsent("not json")).toBeNull()
    expect(parseConsent(encodeURIComponent('{"v":2,"analytics":true,"ads":true,"ts":1}'))).toBeNull()
    expect(parseConsent(encodeURIComponent('{"v":1,"analytics":"yes","ads":true,"ts":1}'))).toBeNull()
    expect(parseConsent(encodeURIComponent('{"v":1,"analytics":true,"ads":true}'))).toBeNull()
    expect(parseConsent(encodeURIComponent("null"))).toBeNull()
    // The policy version (`pv`): kept when it is one, dropped (never a category) when it isn't.
    expect(parseConsent(encodeURIComponent('{"v":1,"analytics":true,"ads":false,"pv":"2026-12","ts":1}'))).toMatchObject({ policyVersion: "2026-12", choice: { analytics: true, ads: false } })
    expect(parseConsent(encodeURIComponent('{"v":1,"analytics":true,"ads":false,"pv":"a b","ts":1}'))).not.toHaveProperty("policyVersion")
    expect(parseConsent(encodeURIComponent('{"v":1,"analytics":true,"ads":false,"pv":true,"ts":1}'))?.choice).toEqual({ analytics: true, ads: false })
  })
})

describe("Consent Mode", () => {
  test("signals for a choice", () => {
    expect(consentSignals({ analytics: true, ads: false })).toEqual({
      ad_storage: "denied",
      ad_user_data: "denied",
      ad_personalization: "denied",
      analytics_storage: "granted",
    })
    expect(consentSignals({ analytics: false, ads: true }).ad_user_data).toBe("granted")
    expect(allowsTags(null)).toBe(false)
    expect(allowsTags({ analytics: false, ads: false })).toBe(false)
    expect(allowsTags({ analytics: false, ads: true })).toBe(true)
  })

  test("defaults: granted everywhere, then denied in the consent regions", () => {
    const [everywhere, regions] = consentDefaults(false)
    for (const key of ["analytics_storage", "ad_storage", "ad_user_data", "ad_personalization"] as const) {
      expect(everywhere[key]).toBe("granted")
      expect(regions[key]).toBe("denied")
    }
    expect("region" in everywhere).toBe(false)
    expect(regions.region).toEqual([...CONSENT_REQUIRED_REGIONS])
    expect(everywhere.wait_for_update).toBe(500)
    expect(regions.wait_for_update).toBe(500)
  })

  test("Global Privacy Control denies advertising everywhere, analytics stays per region", () => {
    const [everywhere, regions] = consentDefaults(true)
    expect(everywhere.ad_storage).toBe("denied")
    expect(everywhere.ad_user_data).toBe("denied")
    expect(everywhere.ad_personalization).toBe("denied")
    expect(everywhere.analytics_storage).toBe("granted")
    expect(regions.analytics_storage).toBe("denied")
    expect(choiceInForce(null, { country: "US" }, true)).toEqual({ analytics: true, ads: false })
  })

  test("the head script sets both defaults, by Global Privacy Control, for the regions given", () => {
    const script = consentDefaultsScript(["DE", "IN"])
    expect(script).toContain("navigator.globalPrivacyControl===true")
    expect(script).toContain('"region":["DE","IN"]')
    expect(script).toContain("gtag('consent','default',d[i])")
  })

  test("reads Global Privacy Control from the navigator", () => {
    expect(globalPrivacyControl({ globalPrivacyControl: true })).toBe(true)
    expect(globalPrivacyControl({})).toBe(false)
    expect(globalPrivacyControl(undefined)).toBe(false)
  })
})

describe("choices", () => {
  test("Global Privacy Control declines advertising on Accept all; Reject all declines both", () => {
    expect(acceptAll(false)).toEqual({ analytics: true, ads: true })
    expect(acceptAll(true)).toEqual({ analytics: true, ads: false })
    expect(rejectAll()).toEqual({ analytics: false, ads: false })
  })

  test("withdrawing a granted category clears tracking cookies on both domains", () => {
    expect(isRevoke(null, { analytics: false, ads: false })).toBe(false)
    expect(isRevoke({ analytics: true, ads: false }, { analytics: true, ads: true })).toBe(false)
    expect(isRevoke({ analytics: true, ads: true }, { analytics: true, ads: false })).toBe(true)
    expect(trackingCookieNames("_ga=1; _ga_ABC=2; _gid=3; _gcl_au=4; _clck=5; _clsk=6; xy_consent=x; _gidx=7; session=8; xy_attr=9", [NAMES.attribution])).toEqual([
      "_ga",
      "_ga_ABC",
      "_gid",
      "_gcl_au",
      "_clck",
      "_clsk",
      "xy_attr",
    ])
    const expired = expireCookie("_ga", `app.${DOMAIN}`, DOMAIN)
    expect(expired.every((cookie) => cookie.startsWith("_ga=; Path=/; Max-Age=0"))).toBe(true)
    expect(expired.some((cookie) => !cookie.includes("Domain="))).toBe(true)
    expect(expired.some((cookie) => cookie.endsWith(`Domain=.${DOMAIN}`))).toBe(true)
    expect(expireCookie("_ga", "localhost", DOMAIN).some((cookie) => cookie.includes(DOMAIN))).toBe(false)
  })
})

describe("regions", () => {
  test("the 30 EEA countries, the UK, Switzerland and Quebec; none waiting yet", () => {
    expect(CONSENT_REQUIRED_REGIONS).toHaveLength(33)
    for (const region of ["DE", "FR", "IS", "LI", "NO", "GB", "CH", "CA-QC"]) expect(CONSENT_REQUIRED_REGIONS).toContain(region)
    expect(CONSENT_REQUIRED_REGIONS).not.toContain("IN")
    expect(CONSENT_REQUIRED_LATER).toEqual([])
  })

  test("consent is required in a listed country or subdivision, or when the region is unknown", () => {
    expect(consentRequired({ country: "DE" })).toBe(true)
    expect(consentRequired({ country: "CA", region: "QC" })).toBe(true)
    expect(consentRequired({ country: "CA", region: "ON" })).toBe(false)
    expect(consentRequired({ country: "IN" })).toBe(false)
    expect(consentRequired({ country: "IN" }, [...CONSENT_REQUIRED_REGIONS, "IN"])).toBe(true)
    expect(consentRequired({ country: "US", region: "CA" })).toBe(false)
    expect(consentRequired(null)).toBe(true)
    expect(consentRequired({ country: "XX" })).toBe(true)
  })

  test("a country with a listed subdivision but no known subdivision counts as unknown", () => {
    expect(consentRequired({ country: "CA" })).toBe(true)
    expect(consentRequired({ country: "CA" }, { requireConsentWhenUnknown: false })).toBe(false)
    expect(consentRequired({ country: "US" })).toBe(false)
    expect(consentRequired({ country: "US" }, { regions: [...CONSENT_REQUIRED_REGIONS, "US-CA"] })).toBe(true)
    expect(consentRequired({ country: "US", region: "TX" }, { regions: [...CONSENT_REQUIRED_REGIONS, "US-CA"] })).toBe(false)
  })

  test("the choice in force: stored first, then the region's defaults", () => {
    const stored = { analytics: false, ads: false }
    expect(choiceInForce({ choice: stored, gpc: false }, { country: "US" }, false)).toEqual(stored)
    expect(choiceInForce(null, { country: "US" }, false)).toEqual({ analytics: true, ads: true })
    expect(choiceInForce(null, { country: "FR" }, false)).toBeNull()
    expect(choiceInForce(null, null, false)).toBeNull()
  })

  test("the banner shows only where consent is required or unknown, unless reopened", () => {
    expect(showBanner(null, { country: "DE" }, false, false)).toBe(true)
    expect(showBanner(null, { country: "CA", region: "QC" }, false, false)).toBe(true)
    expect(showBanner(null, null, false, false)).toBe(true)
    expect(showBanner(null, { country: "IN" }, false, false)).toBe(false)
    expect(showBanner(null, { country: "US" }, true, false)).toBe(true)
    expect(showBanner({ choice: { analytics: true, ads: true }, gpc: false }, { country: "DE" }, false, false)).toBe(false)
  })
})

test("known tracking cookies: Google, Clarity, Meta, Microsoft Advertising, LinkedIn, Reddit; nothing else", () => {
  for (const name of ["_ga", "_ga_X1", "_gcl_au", "_gid", "_clck", "_clsk", "_fbp", "_fbc", "_uetsid", "_uetvid", "li_fat_id", "_rdt_uuid", "_rdt_cid"]) {
    expect(isTrackingCookie(name), name).toBe(true)
  }
  for (const name of ["session", "_fbpx", "li_at", "xy_consent", "_uet"]) expect(isTrackingCookie(name), name).toBe(false)
})
