// The server-set consent cookie: the controller's post to `consentEndpoint` and `consentResponse` (src/server).
import { beforeEach, expect, test, vi } from "vitest"

import { consentValue, cookieNames, createConsentController, dataLayer, parseConsent, type ConsentEnvironment } from "../src/index.js"
import { CONSENT_BODY_LIMIT, consentResponse } from "../src/server/index.js"

const COOKIES = cookieNames("xy")
const OPTIONS = { cookie: COOKIES.consent, domain: "example.com" }
const VALUE = consentValue({ choice: { analytics: true, ads: false }, gpc: false, ts: 1 })

/** A browser whose cookie jar keeps `name=value`, with a fetch spy. */
function fakeBrowser(gpc = false) {
  const jar = new Map<string, string>()
  const fetch = vi.fn<(url: string, init: RequestInit) => Promise<Response>>(() => Promise.resolve(new Response(null, { status: 204 })))
  const reload = vi.fn()
  const document = {
    get cookie() {
      return [...jar].map(([key, value]) => `${key}=${value}`).join("; ")
    },
    set cookie(assignment: string) {
      const [pair = ""] = assignment.split("; ")
      const eq = pair.indexOf("=")
      if (assignment.includes("Max-Age=0")) jar.delete(pair.slice(0, eq))
      else jar.set(pair.slice(0, eq), pair.slice(eq + 1))
    },
    getElementById: () => null,
    createElement: () => ({ id: "", src: "", async: false }),
    head: { appendChild: () => undefined },
  }
  const env = {
    document,
    location: { hostname: "app.example.com", protocol: "https:", reload },
    navigator: { globalPrivacyControl: gpc },
    fetch,
  } as unknown as ConsentEnvironment
  return { env, jar, fetch, reload }
}

const config = { domain: "example.com", cookies: COOKIES, consentEndpoint: "/__consent" }

/** The `value` of each post the controller made. */
const posted = (fetch: ReturnType<typeof fakeBrowser>["fetch"]) =>
  fetch.mock.calls.map(([url, init]) => {
    expect(url).toBe("/__consent")
    expect(init).toMatchObject({ method: "POST", keepalive: true, credentials: "same-origin" })
    return (JSON.parse(init.body as string) as { value: string | null }).value
  })

beforeEach(() => {
  dataLayer().length = 0
})

test("posts the exact cookie value after save, accept and reject", () => {
  const browser = fakeBrowser()
  const controller = createConsentController(config, () => browser.env)
  controller.setGeo({ country: "DE" })
  controller.save({ analytics: true, ads: false })
  controller.acceptAll()
  controller.rejectAll()
  const values = posted(browser.fetch)
  expect(values).toHaveLength(3)
  expect(values[2]).toBe(browser.jar.get(COOKIES.consent))
  expect(values.map((value) => parseConsent(value)?.choice)).toEqual([
    { analytics: true, ads: false },
    { analytics: true, ads: true },
    { analytics: false, ads: false },
  ])
})

test("posts after answering a GPC conflict", () => {
  const browser = fakeBrowser(true)
  browser.jar.set(COOKIES.consent, consentValue({ choice: { analytics: true, ads: true }, gpc: false, ts: 1 }))
  const controller = createConsentController(config, () => browser.env)
  controller.setGeo({ country: "DE" })
  controller.resolveGpcConflict(true)
  const [value] = posted(browser.fetch)
  expect(parseConsent(value)).toMatchObject({ gpc: true, choice: { analytics: true, ads: true } })
})

test("clear deletes the cookie and sends a delete; a granted choice is withdrawn", () => {
  const browser = fakeBrowser()
  browser.jar.set(COOKIES.consent, consentValue({ choice: { analytics: true, ads: true }, gpc: false, ts: 1 }))
  const controller = createConsentController(config, () => browser.env)
  controller.setGeo({ country: "DE" })
  controller.clear()
  expect(browser.jar.has(COOKIES.consent)).toBe(false)
  expect(posted(browser.fetch)).toEqual([null])
  expect(browser.reload).toHaveBeenCalled()
  expect(controller.getSnapshot()?.bannerOpen).toBe(true)
})

test("withdrawing posts the new value before the reload", () => {
  const browser = fakeBrowser()
  browser.jar.set(COOKIES.consent, consentValue({ choice: { analytics: true, ads: true }, gpc: false, ts: 1 }))
  const controller = createConsentController(config, () => browser.env)
  controller.setGeo({ country: "DE" })
  controller.rejectAll()
  expect(browser.reload).toHaveBeenCalled()
  expect(parseConsent(posted(browser.fetch)[0])?.choice).toEqual({ analytics: false, ads: false })
})

test("no post without consentEndpoint; a failing post changes nothing", async () => {
  const browser = fakeBrowser()
  const controller = createConsentController({ domain: "example.com", cookies: COOKIES }, () => browser.env)
  controller.setGeo({ country: "DE" })
  controller.acceptAll()
  expect(browser.fetch).not.toHaveBeenCalled()

  const failing = fakeBrowser()
  failing.fetch.mockImplementation(() => Promise.reject(new Error("offline")))
  const other = createConsentController(config, () => failing.env)
  other.setGeo({ country: "DE" })
  expect(() => other.acceptAll()).not.toThrow()
  await Promise.resolve()
  expect(failing.jar.has(COOKIES.consent)).toBe(true)
})

function post(body: string, headers: Record<string, string> = { "Sec-Fetch-Site": "same-origin" }, url = "https://app.example.com/__consent") {
  return new Request(url, { method: "POST", body, headers: { "Content-Type": "application/json", ...headers } })
}

test("sets the same cookie with the same attributes", async () => {
  const response = await consentResponse(post(JSON.stringify({ value: VALUE })), OPTIONS)
  expect(response.status).toBe(204)
  expect(response.headers.get("Cache-Control")).toBe("private, no-store")
  expect(response.headers.getSetCookie()).toEqual([
    `xy_consent=${VALUE}; Path=/; Max-Age=31536000; Domain=.example.com; SameSite=Lax; Secure`,
  ])
})

test("host-only off the app's domain; maxAge option", async () => {
  const response = await consentResponse(post(JSON.stringify({ value: VALUE }), { Origin: "https://brand.test" }, "https://brand.test/__consent"), { ...OPTIONS, maxAge: 60 })
  expect(response.headers.getSetCookie()).toEqual([`xy_consent=${VALUE}; Path=/; Max-Age=60; SameSite=Lax; Secure`])
})

test("a null value deletes the cookie on the host and the shared domain", async () => {
  const response = await consentResponse(post(JSON.stringify({ value: null })), OPTIONS)
  expect(response.status).toBe(204)
  const cookies = response.headers.getSetCookie()
  expect(cookies.every((cookie) => cookie.startsWith("xy_consent=; Path=/; Max-Age=0"))).toBe(true)
  expect(cookies.some((cookie) => cookie.endsWith("Domain=.example.com"))).toBe(true)
})

test("rejects GET, cross-origin and requests without an origin", async () => {
  const get = await consentResponse(new Request("https://app.example.com/__consent"), OPTIONS)
  expect(get.status).toBe(405)
  expect(get.headers.get("Allow")).toBe("POST")
  const body = JSON.stringify({ value: VALUE })
  expect((await consentResponse(post(body, { "Sec-Fetch-Site": "cross-site" }), OPTIONS)).status).toBe(403)
  expect((await consentResponse(post(body, { "Sec-Fetch-Site": "same-site" }), OPTIONS)).status).toBe(403)
  expect((await consentResponse(post(body, { Origin: "https://evil.test" }), OPTIONS)).status).toBe(403)
  expect((await consentResponse(post(body, {}), OPTIONS)).status).toBe(403)
  expect((await consentResponse(post(body, { Origin: "https://app.example.com" }), OPTIONS)).status).toBe(204)
})

test("rejects invalid, oversized and header-injection values", async () => {
  const bad = [
    "not json",
    JSON.stringify({}),
    JSON.stringify({ value: 42 }),
    JSON.stringify({ value: "hello" }),
    JSON.stringify({ value: `${VALUE}; Domain=.evil.test` }),
    JSON.stringify({ value: `${VALUE}\r\nSet-Cookie: session=stolen` }),
    JSON.stringify({ value: encodeURIComponent(JSON.stringify({ v: 2, analytics: true, ads: true, ts: 1 })) }),
    JSON.stringify({ value: VALUE, pad: "x".repeat(CONSENT_BODY_LIMIT) }),
  ]
  for (const body of bad) {
    const response = await consentResponse(post(body), OPTIONS)
    expect(response.status, body.slice(0, 60)).toBe(400)
    expect(response.headers.getSetCookie()).toEqual([])
  }
})

test("a value carrying extra text is rebuilt, never echoed", async () => {
  const sneaky = encodeURIComponent(JSON.stringify({ v: 1, analytics: true, ads: false, note: "a;b", gpc: false, ts: 1 }))
  const response = await consentResponse(post(JSON.stringify({ value: sneaky })), OPTIONS)
  const [cookie = ""] = response.headers.getSetCookie()
  expect(cookie.startsWith(`xy_consent=${VALUE};`)).toBe(true)
})

test("refuses an invalid cookie name", async () => {
  await expect(consentResponse(post(JSON.stringify({ value: VALUE })), { cookie: "a;b" })).rejects.toThrow("Invalid cookie name")
})

test("the server keeps the policy version the page stored", async () => {
  const value = consentValue({ choice: { analytics: true, ads: false }, gpc: false, ts: 1, policyVersion: "2" })
  const response = await consentResponse(post(JSON.stringify({ value })), OPTIONS)
  const cookie = response.headers.get("Set-Cookie") ?? ""
  expect(parseConsent(cookie.slice(cookie.indexOf("=") + 1, cookie.indexOf(";")))?.policyVersion).toBe("2")
})

// G2: a record of each consent decision, for the app's own log.
test("record: one entry per accepted post, with the choice, policy version and times; no personal data", async () => {
  const entries: unknown[] = []
  const value = consentValue({ choice: { analytics: true, ads: false }, gpc: true, ts: 1234, policyVersion: "2" })
  const response = await consentResponse(post(JSON.stringify({ value })), { ...OPTIONS, record: (entry) => void entries.push(entry) })
  expect(response.status).toBe(204)
  expect(entries).toEqual([{ action: "set", choice: { analytics: true, ads: false }, gpc: true, policyVersion: "2", chosenAt: 1234, receivedAt: expect.any(Number) }])
})

test("record: a cleared choice is recorded as such; refused posts are not recorded", async () => {
  const record = vi.fn()
  await consentResponse(post(JSON.stringify({ value: null })), { ...OPTIONS, record })
  expect(record).toHaveBeenCalledWith({ action: "clear", receivedAt: expect.any(Number) }, expect.any(Request))
  record.mockClear()
  await consentResponse(post("not json"), { ...OPTIONS, record })
  await consentResponse(post(JSON.stringify({ value: VALUE }), { "Sec-Fetch-Site": "cross-site" }), { ...OPTIONS, record })
  await consentResponse(new Request("https://app.example.com/__consent"), { ...OPTIONS, record })
  expect(record).not.toHaveBeenCalled()
})

test("record: awaited, and a failing hook never changes the answer", async () => {
  let done = false
  const slow = async () => {
    await new Promise((resolve) => setTimeout(resolve, 5))
    done = true
  }
  const ok = await consentResponse(post(JSON.stringify({ value: VALUE })), { ...OPTIONS, record: slow })
  expect(done).toBe(true)
  expect(ok.status).toBe(204)
  const thrown = await consentResponse(post(JSON.stringify({ value: VALUE })), { ...OPTIONS, record: () => { throw new Error("log down") } })
  const rejected = await consentResponse(post(JSON.stringify({ value: VALUE })), { ...OPTIONS, record: () => Promise.reject(new Error("log down")) })
  expect([thrown.status, rejected.status]).toEqual([204, 204])
  expect(thrown.headers.get("Set-Cookie")).toContain("xy_consent=")
})
