// Cloudflare geo for Workers and servers (src/geo).
import { expect, test } from "vitest"

import { cookieValue, geoResponse, geoSetCookie, parseGeoValue, requestGeo, toGeo, withGeo } from "../src/geo/index.js"

const COOKIE = "xy_geo"
const options = { cookie: COOKIE }

/** A request as Cloudflare hands it to a Worker, with `cf.country` and `cf.regionCode` set. */
function visit(country: string | undefined, region?: string, cookie?: string, path = "/pricing/"): Request {
  const request = new Request(`https://example.com${path}`, { headers: cookie ? { Cookie: cookie } : {} })
  if (country !== undefined) Object.defineProperty(request, "cf", { value: { country, regionCode: region } })
  return request
}

function page(headers: Record<string, string> = { "Content-Type": "text/html", Vary: "Accept-Language, Cookie" }): Response {
  return new Response("<html></html>", { headers })
}

test("reads the country and subdivision, ignores unknown ones", () => {
  expect(requestGeo(visit("CA", "QC"))).toEqual({ country: "CA", region: "QC" })
  expect(requestGeo(visit("IN"))).toEqual({ country: "IN" })
  expect(requestGeo(visit("XX"))).toBeNull()
  expect(requestGeo(visit("T1"))).toBeNull()
  expect(requestGeo(visit("in"))).toBeNull()
  expect(requestGeo(visit(undefined))).toBeNull()
})

test("takes the subdivision alone or in the full ISO form", () => {
  expect(toGeo("CA", "QC")).toEqual({ country: "CA", region: "QC" })
  expect(toGeo("CA", "CA-QC")).toEqual({ country: "CA", region: "QC" })
  expect(toGeo("US", "CA-QC")).toEqual({ country: "US" })
  expect(toGeo("CA", "CA-")).toEqual({ country: "CA" })
})

test("falls back to Cloudflare's visitor location headers", () => {
  const request = new Request("https://example.com/", { headers: { "CF-IPCountry": "ca", "CF-Region-Code": "QC" } })
  expect(requestGeo(request)).toEqual({ country: "CA", region: "QC" })
  expect(requestGeo(new Request("https://example.com/", { headers: { "CF-IPCountry": "XX" } }))).toBeNull()
})

test("parses and writes the cookie's value", () => {
  expect(parseGeoValue("CA-QC")).toEqual({ country: "CA", region: "QC" })
  expect(parseGeoValue("IN")).toEqual({ country: "IN" })
  expect(parseGeoValue("XX")).toBeNull()
  expect(parseGeoValue("nope")).toBeNull()
  expect(geoSetCookie(COOKIE, { country: "IN" })).toBe("xy_geo=IN; Path=/; SameSite=Lax; Secure")
})

test("finds a cookie among others", () => {
  expect(cookieValue("a=1; xy_geo=CA-QC; b=2", COOKIE)).toBe("CA-QC")
  expect(cookieValue("a=1", COOKIE)).toBeNull()
  expect(cookieValue(null, COOKIE)).toBeNull()
})

test("sets the location as a session cookie on a page for a new visitor, privately", () => {
  const response = withGeo(visit("CA", "QC"), page(), options)
  expect(response.headers.get("Set-Cookie")).toBe("xy_geo=CA-QC; Path=/; SameSite=Lax; Secure")
  expect(response.headers.get("Cache-Control")).toBe("private, max-age=0, must-revalidate")
  expect(response.headers.get("Vary")).toBe("Accept-Language, Cookie")
})

test("leaves the response alone when the cookie already says the location", () => {
  const response = withGeo(visit("IN", undefined, "xy_geo=IN"), page(), options)
  expect(response.headers.get("Set-Cookie")).toBeNull()
  expect(response.headers.get("Cache-Control")).toBeNull()
})

test("updates the cookie when the visitor moved", () => {
  expect(withGeo(visit("DE", "BE", "xy_geo=IN"), page(), options).headers.get("Set-Cookie")).toMatch(/^xy_geo=DE-BE;/)
})

test("sets nothing without a location (local runs)", () => {
  expect(withGeo(visit(undefined), page(), options).headers.get("Set-Cookie")).toBeNull()
})

test("keeps a redirect's no-store", () => {
  const response = withGeo(visit("IN"), new Response(null, { status: 302, headers: { Location: "/es/", "Cache-Control": "private, no-store" } }), options)
  expect(response.headers.get("Cache-Control")).toBe("private, no-store")
  expect(response.headers.get("Set-Cookie")).toMatch(/^xy_geo=IN;/)
})

test("the JSON route answers the location, never cached, and sets the cookie", async () => {
  const response = geoResponse(visit("CA", "QC", undefined, "/__geo"), options)
  expect(await response.json()).toEqual({ country: "CA", region: "QC" })
  expect(response.headers.get("Cache-Control")).toBe("private, no-store")
  expect(response.headers.get("Content-Type")).toBe("application/json")
  expect(response.headers.get("Set-Cookie")).toMatch(/^xy_geo=CA-QC;/)
})

test("the JSON route answers {} when the location is unknown", async () => {
  const response = geoResponse(visit(undefined, undefined, undefined, "/__geo"), options)
  expect(await response.json()).toEqual({})
  expect(response.headers.get("Set-Cookie")).toBeNull()
})

// Vercel and CloudFront: the host is named, never guessed from headers a visitor could send.
const headers = (entries: Record<string, string>) => new Request("https://example.com/", { headers: entries })

test("reads Vercel's headers when told the host is Vercel", () => {
  expect(requestGeo(headers({ "x-vercel-ip-country": "DE", "x-vercel-ip-country-region": "BE" }), "vercel")).toEqual({ country: "DE", region: "BE" })
  expect(requestGeo(headers({ "x-vercel-ip-country": "ca", "x-vercel-ip-country-region": "qc" }), "vercel")).toEqual({ country: "CA", region: "QC" })
  expect(requestGeo(headers({ "x-vercel-ip-country": "IN" }), "vercel")).toEqual({ country: "IN" })
  expect(requestGeo(headers({}), "vercel")).toBeNull()
})

test("reads CloudFront's headers when told the host is CloudFront", () => {
  expect(requestGeo(headers({ "CloudFront-Viewer-Country": "GB", "CloudFront-Viewer-Country-Region": "ENG" }), "cloudfront")).toEqual({ country: "GB", region: "ENG" })
  expect(requestGeo(headers({ "CloudFront-Viewer-Country": "XX" }), "cloudfront")).toBeNull()
})

test("each host reads only its own headers", () => {
  const vercel = headers({ "x-vercel-ip-country": "US" })
  expect(requestGeo(vercel)).toBeNull()
  expect(requestGeo(vercel, "cloudfront")).toBeNull()
  expect(requestGeo(headers({ "CF-IPCountry": "DE" }), "vercel")).toBeNull()
})

test("withGeo and geoResponse take the host", async () => {
  const request = headers({ "x-vercel-ip-country": "CA", "x-vercel-ip-country-region": "QC" })
  expect(withGeo(request, new Response("page"), { cookie: "xy_geo", from: "vercel" }).headers.get("Set-Cookie")).toContain("xy_geo=CA-QC")
  expect(withGeo(request, new Response("page"), { cookie: "xy_geo" }).headers.get("Set-Cookie")).toBeNull()
  expect(await geoResponse(request, { cookie: "xy_geo", from: "vercel" }).json()).toEqual({ country: "CA", region: "QC" })
})

test("an unknown host (from plain JavaScript) reads nothing", () => {
  expect(requestGeo(headers({ "CF-IPCountry": "DE" }), "bogus" as "vercel")).toBeNull()
})
