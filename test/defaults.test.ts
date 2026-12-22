// The head defaults script, run as the browser runs it, with and without the location cookie (src/gtm.ts).
import { runInNewContext } from "node:vm"

import { describe, expect, test } from "vitest"

import { apply } from "../src/global-defaults.js"
import { applyConsentDefaults, consentDefaultsScript, dataLayer, type PolicyInput } from "../src/index.js"

type Default = Record<string, unknown>

/** Runs the script in a page with this cookie string and GPC setting; returns its `gtag('consent','default', …)` calls. */
function run(script: string, cookie = "", gpc = false): Default[] {
  const page: Record<string, unknown> = { document: { cookie }, navigator: { globalPrivacyControl: gpc } }
  page.window = page
  runInNewContext(script, page)
  return (page.dataLayer as ArrayLike<unknown>[]).map((entry) => Array.from(entry)).map(([, , settings]) => settings as Default)
}

const withCookie = (cookie: string, policy?: PolicyInput, gpc = false) => run(consentDefaultsScript(policy, { geoCookie: "xy_geo" }), cookie, gpc)
const first = (defaults: Default[]) => defaults[0]
const DENIED = { analytics_storage: "denied", ad_storage: "denied", ad_user_data: "denied", ad_personalization: "denied" }
const GRANTED = { analytics_storage: "granted", ad_storage: "granted", ad_user_data: "granted", ad_personalization: "granted" }

describe("without geoCookie (unchanged)", () => {
  test("granted everywhere, denied in the consent regions by Google's reading", () => {
    const defaults = run(consentDefaultsScript())
    expect(defaults).toHaveLength(2)
    expect(first(defaults)).toMatchObject(GRANTED)
    expect(defaults[1]).toMatchObject({ ...DENIED, region: expect.arrayContaining(["DE", "GB", "CA-QC"]) })
  })
})

describe("with geoCookie: the app's reading of the location decides too", () => {
  test("a consent region in the cookie: denied everywhere, whatever Google reads", () => {
    expect(first(withCookie("xy_geo=DE"))).toMatchObject({ ...DENIED, functionality_storage: "granted", security_storage: "granted" })
    expect(first(withCookie("a=1; xy_geo=GB; b=2"))).toMatchObject(DENIED)
    expect(first(withCookie("xy_geo=CA-QC"))).toMatchObject(DENIED)
  })

  test("outside the consent regions: granted, and the region default still denies by Google's reading", () => {
    const defaults = withCookie("xy_geo=US")
    expect(first(defaults)).toMatchObject(GRANTED)
    expect(defaults[1]).toMatchObject({ ...DENIED, region: expect.arrayContaining(["DE"]) })
    expect(first(withCookie("xy_geo=CA-ON"))).toMatchObject(GRANTED)
    expect(first(withCookie("xy_geo=IN"))).toMatchObject(GRANTED)
  })

  test("missing, unreadable or unknown location: denied (requireConsentWhenUnknown)", () => {
    for (const cookie of ["", "other=DE", "xy_geo=", "xy_geo=XX", "xy_geo=de", "xy_geo=%E0%A4%A", "xy_geo=T1", "xy_geox=US"]) {
      expect(first(withCookie(cookie)), cookie).toMatchObject(DENIED)
    }
  })

  test("a country with listed subdivisions but none known counts as unknown (Canada without a province)", () => {
    expect(first(withCookie("xy_geo=CA"))).toMatchObject(DENIED)
    expect(first(withCookie("xy_geo=CA", { requireConsentWhenUnknown: false }))).toMatchObject(GRANTED)
  })

  test("requireConsentWhenUnknown: false grants an unknown location", () => {
    expect(first(withCookie("", { requireConsentWhenUnknown: false }))).toMatchObject(GRANTED)
  })

  test("the app's policy: extraRegions and replaced regions", () => {
    expect(first(withCookie("xy_geo=IN", { extraRegions: ["IN"] }))).toMatchObject(DENIED)
    expect(first(withCookie("xy_geo=DE", { regions: ["FR"] }))).toMatchObject(GRANTED)
  })

  test("Global Privacy Control: advertising denied outside the regions, everything denied inside", () => {
    expect(first(withCookie("xy_geo=US", undefined, true))).toMatchObject({ analytics_storage: "granted", ad_storage: "denied" })
    expect(first(withCookie("xy_geo=DE", undefined, true))).toMatchObject(DENIED)
  })

  test("reads the raw value, as parseGeoValue does (an encoded value is unknown)", () => {
    expect(first(withCookie("xy_geo=CA%2DQC", { requireConsentWhenUnknown: false }))).toMatchObject(GRANTED)
    expect(first(withCookie("xy_geo=CA%2DQC"))).toMatchObject(DENIED)
  })

  test("adds no globals besides dataLayer, gtag and the existing loop variables", () => {
    const page: Record<string, unknown> = { document: { cookie: "xy_geo=DE" }, navigator: {} }
    page.window = page
    runInNewContext(consentDefaultsScript(undefined, { geoCookie: "xy_geo" }), page)
    expect(Object.keys(page).sort()).toEqual(["d", "dataLayer", "document", "gtag", "i", "navigator", "window"])
  })

  test("no value can close the inline script element", () => {
    const script = consentDefaultsScript({ regions: ["</script><script>alert(1)//"] }, { geoCookie: "xy_geo" })
    expect(script).not.toContain("</")
    expect(script).not.toContain("<script")
  })

  test("refuses a cookie name that could break out of the script", () => {
    expect(() => consentDefaultsScript(undefined, { geoCookie: "x=/;alert(1)//" })).toThrow("Invalid cookie name")
  })
})

// G1: the same defaults sent at runtime (static pages, the defaults script build), never different from the inline script.

const sent = () => [...dataLayer()].map((entry) => Array.from(entry as ArrayLike<unknown>)).map(([, , settings]) => settings as Default)

describe("applyConsentDefaults: the same result as the inline script", () => {
  const cookies = ["", "xy_geo=DE", "xy_geo=US", "xy_geo=CA", "xy_geo=CA-QC", "xy_geo=CA-ON", "xy_geo=IN", "xy_geo=XX", "xy_geo=de", "xy_geo=CA%2DQC", "a=1; xy_geo=GB; b=2"]
  const policies: PolicyInput[] = [undefined, { requireConsentWhenUnknown: false }, { extraRegions: ["IN"] }, { regions: ["FR"] }]
  for (const policy of policies) {
    for (const gpc of [false, true]) {
      test(`policy ${JSON.stringify(policy)}, GPC ${gpc}`, () => {
        for (const cookie of cookies) {
          dataLayer().length = 0
          applyConsentDefaults(policy, { geoCookie: "xy_geo" }, { cookie, navigator: { globalPrivacyControl: gpc } })
          expect(sent(), cookie).toEqual(withCookie(cookie, policy, gpc))
          dataLayer().length = 0
          applyConsentDefaults(policy, {}, { cookie, navigator: { globalPrivacyControl: gpc } })
          expect(sent(), `${cookie} (no geoCookie)`).toEqual(run(consentDefaultsScript(policy), cookie, gpc))
        }
      })
    }
  }
})

describe("the defaults script build (AnvionixGeoConsentDefaults.apply)", () => {
  test("geoCookie: true reads <prefix>_geo; a name reads that cookie; none follows Google's reading", () => {
    const page = globalThis as { document?: { cookie: string } }
    const before = page.document
    page.document = { cookie: "xy_geo=DE; other_geo=US" }
    try {
      dataLayer().length = 0
      apply({ cookiePrefix: "xy", geoCookie: true })
      expect(sent()[0]).toMatchObject(DENIED)
      dataLayer().length = 0
      apply({ geoCookie: "other_geo" })
      expect(sent()[0]).toMatchObject(GRANTED)
      dataLayer().length = 0
      apply({ cookiePrefix: "xy", cookies: { geo: "other_geo" }, geoCookie: true })
      expect(sent()[0]).toMatchObject(GRANTED)
      dataLayer().length = 0
      apply()
      expect(sent()[0]).toMatchObject(GRANTED)
      expect(sent()[1]).toMatchObject({ ...DENIED, region: expect.arrayContaining(["DE"]) })
      dataLayer().length = 0
      apply({ cookiePrefix: "xy", geoCookie: true, extraRegions: ["US"], requireConsentWhenUnknown: false })
      expect(sent()[1]?.region).toContain("US")
    } finally {
      page.document = before
    }
  })

  test("geoCookie: true without a prefix is a setup error", () => {
    expect(() => apply({ geoCookie: true })).toThrow("cookiePrefix")
  })
})
