// The controller: apply once the region is known, save, withdraw (src/controller.ts).
import { beforeEach, expect, test, vi } from "vitest"

import { cookieNames, createConsentController, dataLayer, DEFAULT_CATEGORIES, type ConsentEnvironment } from "../src/index.js"

/** A browser with a cookie jar that only keeps `name=value` (as `document.cookie` reads back). */
function fakeBrowser(hostname = "app.example.com", gpc = false) {
  const jar = new Map<string, string>()
  const scripts: { id: string; src: string }[] = []
  const reload = vi.fn()
  const document = {
    get cookie() {
      return [...jar].map(([key, value]) => `${key}=${value}`).join("; ")
    },
    set cookie(assignment: string) {
      const [pair = ""] = assignment.split("; ")
      const eq = pair.indexOf("=")
      const name = pair.slice(0, eq)
      const value = pair.slice(eq + 1)
      if (assignment.includes("Max-Age=0")) jar.delete(name)
      else jar.set(name, value)
    },
    getElementById: (id: string) => scripts.find((script) => script.id === id) ?? null,
    createElement: () => ({ id: "", src: "", async: false }),
    head: { appendChild: (script: { id: string; src: string }) => scripts.push(script) },
  }
  const env = {
    document,
    location: { hostname, protocol: "https:", reload },
    navigator: { globalPrivacyControl: gpc },
  } as unknown as ConsentEnvironment
  return { env, jar, scripts, reload }
}

const config = { domain: "example.com", cookies: cookieNames("xy"), gtmId: "GTM-TEST" }
const afterConsent = { ...config, tagManager: "after-consent" as const }

beforeEach(() => {
  dataLayer().length = 0
})

test("outside the consent regions: defaults apply on load, tags load, no banner", () => {
  const browser = fakeBrowser()
  const controller = createConsentController(config, () => browser.env)
  const seen = vi.fn()
  controller.onConsent(seen)
  expect(controller.getSnapshot()?.bannerOpen).toBe(false)
  controller.setGeo({ country: "IN" })
  expect(seen).toHaveBeenCalledWith({ analytics: true, ads: true })
  expect(browser.scripts[0]?.src).toBe("https://www.googletagmanager.com/gtm.js?id=GTM-TEST")
  expect(controller.getSnapshot()).toMatchObject({ bannerOpen: false, choice: { analytics: true, ads: true } })
})

test("always (default): GTM loads at once, before any choice, after the head defaults", () => {
  const browser = fakeBrowser()
  const controller = createConsentController(config, () => browser.env)
  expect(browser.scripts).toHaveLength(1)
  controller.setGeo({ country: "DE" })
  expect(controller.getSnapshot()?.bannerOpen).toBe(true)
  controller.rejectAll()
  expect(browser.scripts).toHaveLength(1)
  expect(browser.reload).not.toHaveBeenCalled()
  // Nothing newly granted, so no consent_update event after it.
  expect([...dataLayer()].pop()).toMatchObject({ 0: "consent", 1: "update", 2: { analytics_storage: "denied", ad_storage: "denied" } })
})

test("always: a stored choice's update is queued before gtm.js, and only once", () => {
  const browser = fakeBrowser()
  browser.jar.set("xy_consent", encodeURIComponent(JSON.stringify({ v: 1, analytics: true, ads: false, ts: 1 })))
  const controller = createConsentController(config, () => browser.env)
  controller.setGeo({ country: "DE" })
  const entries = [...dataLayer()].map((entry) => {
    const item = entry as Record<string | number, unknown>
    return "event" in item ? item.event : `${String(item[0])}:${String(item[1])}`
  })
  expect(entries).toEqual(["consent:update", "gtm.js"])
})

test("after-consent, in a consent region: nothing loads until the visitor chooses", () => {
  const browser = fakeBrowser()
  const controller = createConsentController(afterConsent, () => browser.env)
  controller.setGeo({ country: "DE" })
  expect(browser.scripts).toHaveLength(0)
  expect(controller.getSnapshot()?.bannerOpen).toBe(true)
  controller.acceptAll()
  expect(browser.jar.get("xy_consent")).toContain("%22analytics%22%3Atrue")
  expect(browser.scripts).toHaveLength(1)
  expect(controller.getSnapshot()?.bannerOpen).toBe(false)
})

test("the snapshot is stable between changes (useSyncExternalStore)", () => {
  const browser = fakeBrowser()
  const controller = createConsentController(config, () => browser.env)
  controller.setGeo({ country: "DE" })
  expect(controller.getSnapshot()).toBe(controller.getSnapshot())
  expect(controller.getServerSnapshot()).toBeNull()
})

test("Global Privacy Control: Accept all leaves advertising off", () => {
  const browser = fakeBrowser("app.example.com", true)
  const controller = createConsentController(config, () => browser.env)
  controller.setGeo({ country: "FR" })
  controller.acceptAll()
  expect(controller.getSnapshot()?.stored).toEqual({ analytics: true, ads: false })
})

test("withdrawing clears the tracking and attribution cookies and reloads", () => {
  const browser = fakeBrowser()
  const controller = createConsentController(config, () => browser.env)
  const withdrawn = vi.fn()
  controller.onWithdraw(withdrawn)
  controller.setGeo({ country: "US" })
  browser.jar.set("_ga", "1")
  browser.jar.set("xy_attr", "x")
  browser.jar.set("session", "keep")
  controller.open()
  expect(controller.getSnapshot()?.bannerOpen).toBe(true)
  controller.rejectAll()
  expect(withdrawn).toHaveBeenCalledWith({ analytics: true, ads: true }, { analytics: false, ads: false })
  expect(browser.jar.has("_ga")).toBe(false)
  expect(browser.jar.has("xy_attr")).toBe(false)
  expect(browser.jar.get("session")).toBe("keep")
  expect(browser.reload).toHaveBeenCalledOnce()
})

test("after-consent: an unknown region asks; a later known region outside the list applies the defaults", () => {
  const browser = fakeBrowser()
  const controller = createConsentController(afterConsent, () => browser.env)
  controller.setGeo(null)
  expect(controller.getSnapshot()?.bannerOpen).toBe(true)
  expect(browser.scripts).toHaveLength(0)
  controller.setGeo({ country: "US" })
  expect(controller.getSnapshot()?.bannerOpen).toBe(false)
  expect(browser.scripts).toHaveLength(1)
})

test("without a container nothing ever loads", () => {
  const browser = fakeBrowser()
  const controller = createConsentController({ ...config, gtmId: "" }, () => browser.env)
  controller.setGeo({ country: "US" })
  expect(browser.scripts).toHaveLength(0)
})

test("on the server there is no snapshot", () => {
  const controller = createConsentController(config, () => null)
  expect(controller.getSnapshot()).toBeNull()
  controller.setGeo({ country: "DE" })
  controller.acceptAll()
})

// The banner is waiting, so nothing may run as granted, whatever the head defaults said.
const updates = () =>
  [...dataLayer()]
    .map((entry) => Array.from((entry ?? []) as ArrayLike<unknown>))
    .filter(([command, kind]) => command === "consent" && kind === "update")
    .map(([, , settings]) => settings as Record<string, string>)

test("banner waiting (consent region, no choice): one explicit denied update", () => {
  const browser = fakeBrowser()
  const controller = createConsentController(config, () => browser.env)
  controller.setGeo({ country: "DE" })
  controller.setGeo({ country: "DE" })
  expect(controller.getSnapshot()?.bannerOpen).toBe(true)
  expect(updates()).toEqual([{ analytics_storage: "denied", ad_storage: "denied", ad_user_data: "denied", ad_personalization: "denied" }])
})

test("banner waiting (location unknown): denied update too", () => {
  const browser = fakeBrowser()
  const controller = createConsentController(config, () => browser.env)
  controller.setGeo(null)
  expect(updates()).toEqual([expect.objectContaining({ analytics_storage: "denied", ad_storage: "denied" })])
})

test("location unknown, then known outside the regions: the region defaults are granted by an update", () => {
  const browser = fakeBrowser()
  const controller = createConsentController(config, () => browser.env)
  controller.setGeo(null)
  controller.setGeo({ country: "US" })
  expect(updates().at(-1)).toMatchObject({ analytics_storage: "granted", ad_storage: "granted" })
  expect(controller.getSnapshot()?.bannerOpen).toBe(false)
})

test("outside the regions with Google's region defaults: no update (unchanged behaviour)", () => {
  const browser = fakeBrowser()
  const controller = createConsentController(config, () => browser.env)
  controller.setGeo({ country: "US" })
  expect(updates()).toEqual([])
})

test("head defaults denied by the location cookie: region defaults are granted by an update", () => {
  const browser = fakeBrowser()
  // What consentDefaultsScript(…, { geoCookie }) queued when the cookie was missing or said a consent region.
  const queued = ["consent", "default", { analytics_storage: "denied", ad_storage: "denied", ad_user_data: "denied", ad_personalization: "denied", functionality_storage: "granted", security_storage: "granted", wait_for_update: 500 }]
  dataLayer().push(queued as unknown as Record<string, unknown>)
  const controller = createConsentController(config, () => browser.env)
  controller.setGeo({ country: "IN" })
  expect(updates()).toEqual([expect.objectContaining({ analytics_storage: "granted", ad_storage: "granted" })])
})

test("a stored choice is not followed by a denied update", () => {
  const browser = fakeBrowser()
  browser.jar.set("xy_consent", encodeURIComponent(JSON.stringify({ v: 1, analytics: true, ads: true, ts: 1 })))
  const controller = createConsentController(config, () => browser.env)
  controller.setGeo({ country: "DE" })
  expect(updates()).toEqual([expect.objectContaining({ analytics_storage: "granted", ad_storage: "granted" })])
})

// A changed policy asks again.
const versioned = { ...config, policyVersion: "2" }
const stored = (fields: Record<string, unknown>) => encodeURIComponent(JSON.stringify({ v: 1, analytics: true, ads: true, ts: 1, ...fields }))

test("policyVersion: a choice is stored with the version", () => {
  const browser = fakeBrowser()
  const controller = createConsentController(versioned, () => browser.env)
  controller.setGeo({ country: "DE" })
  controller.acceptAll()
  expect(JSON.parse(decodeURIComponent(browser.jar.get("xy_consent") ?? ""))).toMatchObject({ v: 1, analytics: true, ads: true, pv: "2" })
  expect(controller.getSnapshot()?.bannerOpen).toBe(false)
})

test("policyVersion: a choice under the current version stands", () => {
  const browser = fakeBrowser()
  browser.jar.set("xy_consent", stored({ pv: "2" }))
  const controller = createConsentController(versioned, () => browser.env)
  controller.setGeo({ country: "DE" })
  expect(controller.getSnapshot()).toMatchObject({ bannerOpen: false, stored: { analytics: true, ads: true } })
})

test("policyVersion: an older version's choice, or one without a version, asks again and is not applied", () => {
  for (const fields of [{ pv: "1" }, {}]) {
    dataLayer().length = 0
    const browser = fakeBrowser()
    browser.jar.set("xy_consent", stored(fields))
    const controller = createConsentController(versioned, () => browser.env)
    const seen = vi.fn()
    controller.onConsent(seen)
    controller.setGeo({ country: "DE" })
    expect(controller.getSnapshot()).toMatchObject({ bannerOpen: true, stored: null, choice: null })
    expect(seen).not.toHaveBeenCalled()
    expect(updates()).toEqual([expect.objectContaining({ analytics_storage: "denied", ad_storage: "denied" })])
  }
})

test("policyVersion: outside the regions an older refusal still applies (never switched back on)", () => {
  const browser = fakeBrowser()
  browser.jar.set("xy_consent", stored({ analytics: false, ads: false, pv: "1" }))
  const controller = createConsentController(versioned, () => browser.env)
  const seen = vi.fn()
  controller.onConsent(seen)
  controller.setGeo({ country: "US" })
  expect(controller.getSnapshot()).toMatchObject({ bannerOpen: false, choice: { analytics: false, ads: false } })
  expect(seen).toHaveBeenCalledWith({ analytics: false, ads: false })
  expect(updates().at(-1)).toMatchObject({ analytics_storage: "denied", ad_storage: "denied" })
})

test("policyVersion: an older refusal is denied before gtm.js while the location is unknown, then applied once it is", () => {
  const browser = fakeBrowser()
  browser.jar.set("xy_consent", encodeURIComponent(JSON.stringify({ v: 1, analytics: true, ads: false, gpc: false, pv: "1", ts: 1 })))
  const controller = createConsentController(versioned, () => browser.env)
  const entries = () => [...dataLayer()].map((entry) => entry as Record<string | number, unknown>)
  const gtm = entries().findIndex((entry) => entry.event === "gtm.js")
  const denied = entries().findIndex((entry) => entry[0] === "consent" && entry[1] === "update")
  expect(denied).toBeGreaterThanOrEqual(0)
  expect(denied).toBeLessThan(gtm)
  expect(entries()[denied]).toMatchObject({ 2: { analytics_storage: "denied", ad_storage: "denied" } })
  controller.setGeo({ country: "IN" })
  expect(entries().pop()).toMatchObject({ 0: "consent", 1: "update", 2: { analytics_storage: "granted", ad_storage: "denied" } })
})

test("policyVersion: with nothing stored and the location unknown, nothing is sent before gtm.js", () => {
  const browser = fakeBrowser()
  createConsentController(versioned, () => browser.env)
  expect([...dataLayer()].some((entry) => (entry as Record<number, unknown>)[1] === "update")).toBe(false)
})

test("policyVersion: outside the regions, rejecting after an older grant withdraws it", () => {
  const browser = fakeBrowser()
  browser.jar.set("xy_consent", stored({ pv: "1" }))
  browser.jar.set("_ga", "GA1.1")
  const controller = createConsentController(versioned, () => browser.env)
  controller.setGeo({ country: "US" })
  controller.open()
  controller.rejectAll()
  expect(browser.jar.has("_ga")).toBe(false)
  expect(browser.reload).toHaveBeenCalled()
})

test("policyVersion: rejecting after an older grant withdraws it (cookies cleared, page reloaded)", () => {
  const browser = fakeBrowser()
  browser.jar.set("xy_consent", stored({ pv: "1" }))
  browser.jar.set("_ga", "GA1.1")
  const controller = createConsentController(versioned, () => browser.env)
  controller.setGeo({ country: "DE" })
  controller.rejectAll()
  expect(browser.jar.has("_ga")).toBe(false)
  expect(browser.reload).toHaveBeenCalled()
  expect(JSON.parse(decodeURIComponent(browser.jar.get("xy_consent") ?? ""))).toMatchObject({ analytics: false, ads: false, pv: "2" })
})

test("policyVersion: refuses a version that can't travel in the cookie", () => {
  expect(() => createConsentController({ ...config, policyVersion: "two words" }, () => null)).toThrow("Invalid policy version")
})

test("no policyVersion: every stored choice stays valid (unchanged behaviour)", () => {
  const browser = fakeBrowser()
  browser.jar.set("xy_consent", stored({ pv: "anything" }))
  const controller = createConsentController(config, () => browser.env)
  controller.setGeo({ country: "DE" })
  expect(controller.getSnapshot()?.bannerOpen).toBe(false)
})

// `consentEvent`: a data layer event after the choice in force changes, once GTM is running.
const events = () => [...dataLayer()].filter((entry) => entry && "event" in (entry as object)).map((entry) => entry as Record<string, unknown>)

const announced = { ...config, consentEvent: "consent_update" }

test("consent_update after a saved choice, after gtm.js, with the choice", () => {
  const browser = fakeBrowser()
  const controller = createConsentController(announced, () => browser.env)
  controller.setGeo({ country: "DE" })
  expect(events().map((event) => event.event)).toEqual(["gtm.js"])
  controller.acceptAll()
  expect(events().map((event) => event.event)).toEqual(["gtm.js", "consent_update"])
  expect(events().at(-1)).toEqual({ event: "consent_update", consent: { analytics: true, ads: true }, granted: "analytics,ads" })
})

test("consent_update when region defaults are granted after the banner asked (location unknown, then outside)", () => {
  const browser = fakeBrowser()
  const controller = createConsentController(announced, () => browser.env)
  controller.setGeo(null)
  controller.setGeo({ country: "US" })
  expect(events().at(-1)).toMatchObject({ event: "consent_update", consent: { analytics: true, ads: true } })
})

test("no consent_update for unchanged region defaults, a stored choice on load, or the banner's denied update", () => {
  for (const [geo, cookie] of [[{ country: "US" }, null], [{ country: "DE" }, stored({})], [{ country: "DE" }, null]] as const) {
    dataLayer().length = 0
    const browser = fakeBrowser()
    if (cookie) browser.jar.set("xy_consent", cookie)
    const controller = createConsentController(announced, () => browser.env)
    controller.setGeo(geo)
    expect(events().map((event) => event.event)).toEqual(["gtm.js"])
  }
})

test("after-consent: no consent_update before GTM; GTM's first event sees the choice", () => {
  const browser = fakeBrowser()
  const controller = createConsentController({ ...afterConsent, consentEvent: "consent_update" }, () => browser.env)
  controller.setGeo({ country: "DE" })
  controller.acceptAll()
  expect(events().map((event) => event.event)).toEqual(["gtm.js"])
  expect(browser.scripts).toHaveLength(1)
})

test.each([{ country: "DE" }, undefined])("consentEvent: one choice is announced, updated and emitted once, though the location is set again (%o)", (first) => {
  const browser = fakeBrowser()
  const controller = createConsentController(announced, () => browser.env)
  const seen = vi.fn()
  controller.onConsent(seen)
  if (first) controller.setGeo(first)
  controller.acceptAll()
  const updates = () => [...dataLayer()].filter((entry) => (entry as Record<number, unknown>)[1] === "update").length
  const before = updates()
  controller.setGeo({ country: "DE" })
  controller.setGeo({ country: "DE" })
  expect([...dataLayer()].filter((entry) => (entry as Record<string, unknown>).event === "consent_update")).toHaveLength(1)
  expect(updates()).toBe(before)
  expect(seen).toHaveBeenCalledTimes(1)
})

test("consentEvent names the event; without it none is pushed", () => {
  const renamed = fakeBrowser()
  const a = createConsentController({ ...config, consentEvent: "cookie_choice" }, () => renamed.env)
  a.setGeo({ country: "DE" })
  a.acceptAll()
  expect(events().at(-1)?.event).toBe("cookie_choice")
  dataLayer().length = 0
  const silent = fakeBrowser()
  const b = createConsentController(config, () => silent.env)
  b.setGeo({ country: "DE" })
  b.acceptAll()
  expect(events().map((event) => event.event)).toEqual(["gtm.js"])
})

test("no consent_update on a withdrawal: the page reloads", () => {
  const browser = fakeBrowser()
  browser.jar.set("xy_consent", stored({}))
  const controller = createConsentController(announced, () => browser.env)
  controller.setGeo({ country: "DE" })
  controller.rejectAll()
  expect(browser.reload).toHaveBeenCalled()
  expect(events().map((event) => event.event)).toEqual(["gtm.js"])
})

// Other tags' first-party cookies go on withdrawal too.
test("withdrawal clears Meta, Microsoft Advertising, LinkedIn and Reddit cookies", () => {
  const browser = fakeBrowser()
  browser.jar.set("xy_consent", stored({}))
  for (const name of ["_fbp", "_fbc", "_uetsid", "_uetvid", "li_fat_id", "_rdt_uuid", "_rdt_cid", "session"]) browser.jar.set(name, "1")
  const controller = createConsentController(announced, () => browser.env)
  controller.setGeo({ country: "DE" })
  controller.rejectAll()
  expect([...browser.jar.keys()].sort()).toEqual(["session", "xy_consent"])
})

test("consent_update only for what is newly granted: once, never for a reject or an unchanged save", () => {
  const browser = fakeBrowser()
  browser.jar.set("xy_consent", stored({ analytics: true, ads: false }))
  const controller = createConsentController(announced, () => browser.env)
  controller.setGeo({ country: "DE" })
  controller.open()
  controller.save({ analytics: true, ads: false })
  expect(events().map((event) => event.event)).toEqual(["gtm.js"])
  controller.open()
  controller.acceptAll()
  expect(events().at(-1)).toEqual({ event: "consent_update", consent: { analytics: true, ads: true }, granted: "ads" })
  controller.open()
  controller.acceptAll()
  expect(events().filter((event) => event.event === "consent_update")).toHaveLength(1)
})

test("start: with the location cookie already saying a consent region, the denied update goes before gtm.js", () => {
  const browser = fakeBrowser()
  browser.jar.set("xy_geo", "DE")
  const controller = createConsentController(announced, () => browser.env)
  const order = () =>
    [...dataLayer()].map((entry) => {
      const item = entry as Record<string | number, unknown>
      return "event" in item ? item.event : `${String(item[0])}:${String(item[1])}`
    })
  expect(order()).toEqual(["consent:update", "gtm.js"])
  controller.setGeo({ country: "DE" })
  expect(order()).toEqual(["consent:update", "gtm.js"])
  expect(updates()).toEqual([expect.objectContaining({ analytics_storage: "denied", ad_storage: "denied" })])
})

test("start: an unreadable location cookie counts as unknown (denied first); none at all changes nothing", () => {
  const unreadable = fakeBrowser()
  unreadable.jar.set("xy_geo", "nonsense")
  createConsentController(announced, () => unreadable.env)
  expect(updates()).toEqual([expect.objectContaining({ analytics_storage: "denied" })])
  dataLayer().length = 0
  const none = fakeBrowser()
  createConsentController(announced, () => none.env)
  expect(updates()).toEqual([])
})

test("start: the location cookie outside the regions sends nothing early, and the cookie's location later grants nothing extra", () => {
  const browser = fakeBrowser()
  browser.jar.set("xy_geo", "US")
  const controller = createConsentController(announced, () => browser.env)
  controller.setGeo({ country: "US" })
  expect(updates()).toEqual([])
  expect(events().map((event) => event.event)).toEqual(["gtm.js"])
})

test("start: the cookie said a consent region, the later location is outside: granted by an update and announced", () => {
  const browser = fakeBrowser()
  browser.jar.set("xy_geo", "DE")
  const controller = createConsentController(announced, () => browser.env)
  controller.setGeo({ country: "US" })
  expect(updates().at(-1)).toMatchObject({ analytics_storage: "granted", ad_storage: "granted" })
  expect(events().at(-1)).toMatchObject({ event: "consent_update", granted: "analytics,ads" })
})

test("a null entry in the data layer breaks nothing", () => {
  const browser = fakeBrowser()
  dataLayer().push(null as unknown as Record<string, unknown>)
  const controller = createConsentController(announced, () => browser.env)
  controller.setGeo({ country: "DE" })
  controller.acceptAll()
  expect(events().at(-1)?.event).toBe("consent_update")
})

test("granted is text, so GTM's merge by index can't keep an earlier event's categories", () => {
  const browser = fakeBrowser()
  const controller = createConsentController({ ...announced, categories: [...DEFAULT_CATEGORIES, { id: "functional", signals: ["personalization_storage"] }] }, () => browser.env)
  controller.setGeo({ country: "DE" })
  controller.save({ analytics: true, ads: false, functional: true })
  controller.save({ analytics: true, ads: true, functional: true })
  expect(events().filter((event) => event.event === "consent_update").map((event) => event.granted)).toEqual(["analytics,functional", "ads"])
})

test("rejecting before the location is known withdraws defaults that were on (requireConsentWhenUnknown: false)", () => {
  const browser = fakeBrowser()
  browser.jar.set("_ga", "GA1.1")
  const controller = createConsentController({ ...config, requireConsentWhenUnknown: false }, () => browser.env)
  controller.rejectAll()
  expect(browser.jar.has("_ga")).toBe(false)
  expect(browser.reload).toHaveBeenCalledTimes(1)
})
