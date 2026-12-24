/**
 * Where the visitor is, for the banner (and anything else regional, such as a currency). On
 * Cloudflare the country and subdivision come with the request (`request.cf.country`,
 * `request.cf.regionCode`, or the `CF-IPCountry` / `CF-Region-Code` headers when the zone adds
 * visitor location headers). A Worker or server hands them to the page as a readable session cookie
 * (`IN`, `CA-QC`; name from the app, `cookieNames(prefix).geo`), and answers them as JSON on a path
 * of the app's choosing for pages it doesn't serve itself.
 *
 * Caching: the cookie is only added when the request does not already carry the same value, and a
 * response that sets it is private (never stored by a shared cache with someone else's location).
 * Pages that set it should vary on `Cookie`.
 */
import type { Geo } from "../policy.js"

export type { Geo } from "../policy.js"

type WithCf = { cf?: { country?: unknown; regionCode?: unknown } }

const COUNTRY = /^[A-Z]{2}$/
const REGION = /^[A-Z0-9]{1,3}$/

/**
 * A country and subdivision checked: null for anything that isn't an ISO code (local runs, Tor's `T1`, `XX`).
 * The subdivision may come alone (`QC`) or in the full ISO 3166-2 form (`CA-QC`); a prefix for another
 * country drops it.
 */
export function toGeo(country: unknown, region?: unknown): Geo | null {
  if (typeof country !== "string" || !COUNTRY.test(country) || country === "XX") return null
  if (typeof region === "string" && region.startsWith(`${country}-`)) region = region.slice(country.length + 1)
  return typeof region === "string" && REGION.test(region) ? { country, region } : { country }
}

/**
 * Who reads the visitor's location for the request: Cloudflare (`request.cf`, or the `CF-IPCountry` /
 * `CF-Region-Code` headers), Vercel (`x-vercel-ip-country` / `x-vercel-ip-country-region`) or Amazon
 * CloudFront (`CloudFront-Viewer-Country` / `CloudFront-Viewer-Country-Region`, forwarded to the origin
 * by an origin request policy). Name only the host you run on: it overwrites its own headers, but a
 * visitor can send another host's.
 */
export type GeoSource = "cloudflare" | "vercel" | "cloudfront"

const GEO_HEADERS: Readonly<Record<GeoSource, readonly [country: string, region: string]>> = {
  cloudflare: ["CF-IPCountry", "CF-Region-Code"],
  vercel: ["x-vercel-ip-country", "x-vercel-ip-country-region"],
  cloudfront: ["CloudFront-Viewer-Country", "CloudFront-Viewer-Country-Region"],
}

/**
 * The country (ISO two letters) and subdivision (ISO 3166-2 code without the country) the host saw
 * for the request (`from`, default Cloudflare: `request.cf` first, else its headers); null when unknown.
 */
export function requestGeo(request: Request, from: GeoSource = "cloudflare"): Geo | null {
  const names = GEO_HEADERS[from] as (typeof GEO_HEADERS)[GeoSource] | undefined
  if (!names) return null
  const [country, region] = names
  const header = (name: string) => request.headers.get(name)?.toUpperCase() ?? undefined
  if (from !== "cloudflare") return toGeo(header(country), header(region))
  const cf = (request as Request & WithCf).cf
  if (cf?.country !== undefined) return toGeo(cf.country, cf.regionCode)
  return toGeo(header(country), header(region))
}

/** The cookie's value: `IN`, `CA-QC`. */
export function geoValue(geo: Geo): string {
  return geo.region ? `${geo.country}-${geo.region}` : geo.country
}

/** `CA-QC` → `{ country: "CA", region: "QC" }`; null for anything else. */
export function parseGeoValue(value: string | null | undefined): Geo | null {
  const match = value?.match(/^([A-Z]{2})(?:-([A-Z0-9]{1,3}))?$/)
  if (!match) return null
  return toGeo(match[1], match[2])
}

/** A cookie's value in a `Cookie` header or `document.cookie`, or null. */
export function cookieValue(header: string | null | undefined, name: string): string | null {
  for (const part of (header ?? "").split(";")) {
    const [key, ...rest] = part.trim().split("=")
    if (key === name) return rest.join("=")
  }
  return null
}

/**
 * The `Set-Cookie` value for the location: a session cookie (no Max-Age), readable by the page
 * (not httpOnly), a strictly necessary preference gone when the browser closes.
 */
export function geoSetCookie(name: string, geo: Geo): string {
  return `${name}=${geoValue(geo)}; Path=/; SameSite=Lax; Secure`
}

export type GeoCookieOptions = {
  /** The cookie's name (`cookieNames(prefix).geo`). */
  cookie: string
}

/** For `withGeo` and `geoResponse`: the cookie, and the host that reads the location (default Cloudflare). */
export type GeoRequestOptions = GeoCookieOptions & { from?: GeoSource }

/**
 * The response with the location cookie added when the visitor's location is known and the request
 * does not already say it; otherwise the response as it is.
 */
export function withGeo(request: Request, response: Response, { cookie, from }: GeoRequestOptions): Response {
  const geo = requestGeo(request, from)
  if (!geo || cookieValue(request.headers.get("Cookie"), cookie) === geoValue(geo)) return response
  response.headers.append("Set-Cookie", geoSetCookie(cookie, geo))
  if (!(response.headers.get("Cache-Control") ?? "").includes("no-store")) {
    response.headers.set("Cache-Control", "private, max-age=0, must-revalidate")
  }
  return response
}

/** The location as JSON (`{"country":"CA","region":"QC"}`, `{}` when unknown), never cached, with the cookie. */
export function geoResponse(request: Request, options: GeoRequestOptions): Response {
  const geo = requestGeo(request, options.from)
  const response = new Response(JSON.stringify(geo ?? {}), {
    headers: { "Content-Type": "application/json", "Cache-Control": "private, no-store" },
  })
  return withGeo(request, response, options)
}

export type BrowserGeoOptions = GeoCookieOptions & {
  /** Where the browser asks when the cookie is missing (the Worker's JSON route), e.g. `/__geo`. Omit to rely on the cookie only. */
  path?: string
}

type GeoStore = {
  subscribe(listener: () => void): () => void
  /** `undefined` while finding out, `null` when unknown. */
  getSnapshot(): Geo | null | undefined
  getServerSnapshot(): undefined
}

/**
 * The visitor's location in the browser: the cookie, else one call to `path`. `undefined` while
 * finding out, `null` when unknown (a local build, a failed call): the banner then asks, as where
 * consent is required. Starts on the first subscriber; one store per app (module level).
 */
export function createGeoStore({ cookie, path }: BrowserGeoOptions): GeoStore {
  let geo: Geo | null | undefined
  let started = false
  const listeners = new Set<() => void>()

  function settle(next: Geo | null) {
    geo = next
    listeners.forEach((listener) => listener())
  }

  function start() {
    if (started || typeof document === "undefined") return
    started = true
    const value = cookieValue(document.cookie, cookie)
    if (value) {
      settle(parseGeoValue(value))
      return
    }
    if (!path) {
      settle(null)
      return
    }
    fetch(path, { cache: "no-store" })
      .then((response): Promise<Partial<Geo>> | Partial<Geo> => (response.ok ? response.json() : {}))
      .then((found) => settle(toGeo(found.country, found.region)))
      .catch(() => settle(null))
  }

  return {
    subscribe(listener) {
      listeners.add(listener)
      start()
      return () => listeners.delete(listener)
    },
    getSnapshot: () => geo,
    getServerSnapshot: () => undefined,
  }
}
