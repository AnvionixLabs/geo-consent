/**
 * `@anvionixlabs/geo-consent/server`: the server sets the consent cookie the page wrote. Safari (ITP)
 * keeps cookies written by script (`document.cookie`) for 7 days; one set by the site's own server in a
 * response keeps its full lifetime. With `consentEndpoint` the controller posts the cookie's value
 * after every write; `consentResponse` answers that post with the same cookie in `Set-Cookie`.
 *
 * Works on Cloudflare Workers and any Fetch API server (Next.js route handlers, Bun, Deno, Hono).
 * Only same-origin posts are answered, and the value must parse as a consent cookie: it is rebuilt from
 * the parsed choice, so nothing the request sent reaches the header as is, and no other cookie is set.
 */
import type { ConsentChoice } from "../choice.js"
import { cookieDomain, expireCookie } from "../cookies.js"
import { CONSENT_MAX_AGE, consentValue, parseConsent, type Consent } from "../storage.js"

/**
 * One consent decision, for the app's own record (proof of consent): what was chosen, under which policy
 * version, when. No personal data: no IP address, no user agent, no identifier. Add what your law and
 * counsel ask for (a country from `requestGeo(request, …)`) in the hook.
 */
export type ConsentRecord =
  | { action: "set"; choice: ConsentChoice; gpc: boolean; policyVersion?: string; chosenAt: number; receivedAt: number }
  | { action: "clear"; receivedAt: number }

export type ConsentResponseOptions = {
  /** The consent cookie's name (`cookieNames(prefix).consent`). */
  cookie: string
  /** The app's shared domain (`example.com`), as in the controller's config; empty = host-only. */
  domain?: string
  /** Lifetime in seconds (default 365 days, as the page writes it). */
  maxAge?: number
  /**
   * Called once for every accepted post (`consentResponse` only), before it answers: store the record where
   * you keep logs. Awaited, so a serverless function doesn't stop before it finishes; a hook that throws or
   * rejects never changes the answer or the cookie.
   */
  record?: (entry: ConsentRecord, request: Request) => void | Promise<void>
}

/** The largest body accepted; a consent cookie is well under 300 bytes. */
export const CONSENT_BODY_LIMIT = 1024

const TOKEN = /^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/
const DOMAIN = /^[a-z0-9.-]*$/i

type Outcome = { status: 204; setCookie: string[]; consent?: Consent | null } | { status: 400 | 403 | 405 }

/** What `consentResponse` decides, without the `Response`: for servers that answer in their own way. */
export function consentOutcome(
  request: { method: string; url: string; headers: { get(name: string): string | null } },
  body: string,
  { cookie, domain = "", maxAge = CONSENT_MAX_AGE }: ConsentResponseOptions,
): Outcome {
  if (!TOKEN.test(cookie)) throw new Error(`Invalid cookie name: ${cookie}`)
  if (!DOMAIN.test(domain)) throw new Error(`Invalid cookie domain: ${domain}`)
  if (!Number.isInteger(maxAge) || maxAge <= 0) throw new Error(`Invalid maxAge: ${maxAge}`)
  if (request.method !== "POST") return { status: 405 }
  const url = new URL(request.url)
  if (!sameOrigin(request.headers, url.origin)) return { status: 403 }
  if (body.length > CONSENT_BODY_LIMIT) return { status: 400 }
  let value: unknown
  try {
    value = (JSON.parse(body) as { value?: unknown } | null)?.value
  } catch {
    return { status: 400 }
  }
  const hostname = url.hostname
  if (value === null) return { status: 204, setCookie: expireCookie(cookie, hostname, domain), consent: null }
  const consent = typeof value === "string" ? parseConsent(value) : null
  if (!consent) return { status: 400 }
  const shared = cookieDomain(hostname, domain)
  const setCookie = [
    `${cookie}=${consentValue(consent)}`,
    "Path=/",
    `Max-Age=${maxAge}`,
    ...(shared ? [`Domain=${shared}`] : []),
    "SameSite=Lax",
    ...(url.protocol === "https:" ? ["Secure"] : []),
  ].join("; ")
  return { status: 204, setCookie: [setCookie], consent }
}

/**
 * The answer to the controller's post to `consentEndpoint`: 204 with the consent cookie (or its
 * deletion, for a cleared choice) in `Set-Cookie`; 405 for anything but POST, 403 for a cross-origin
 * request, 400 for a body that isn't a consent cookie or is too large.
 *
 *   if (new URL(request.url).pathname === "/__consent") return consentResponse(request, { cookie: "xy_consent", domain: "example.com" })
 */
export async function consentResponse(request: Request, options: ConsentResponseOptions): Promise<Response> {
  const post = request.method === "POST"
  const declared = Number(request.headers.get("Content-Length") ?? 0)
  const body = post && !(declared > CONSENT_BODY_LIMIT) ? await readLimited(request) : ""
  const outcome: Outcome = post && body === null ? { status: 400 } : consentOutcome(request, body ?? "", options)
  const headers = new Headers({ "Cache-Control": "private, no-store" })
  if (outcome.status === 405) headers.set("Allow", "POST")
  if (outcome.status === 204 && options.record) await keepRecord(outcome.consent ?? null, request, options.record)
  if (outcome.status === 204) for (const value of outcome.setCookie) headers.append("Set-Cookie", value)
  return new Response(null, { status: outcome.status, headers })
}

// The app's hook, never in the way of the answer.
async function keepRecord(consent: Consent | null, request: Request, record: NonNullable<ConsentResponseOptions["record"]>) {
  const receivedAt = Date.now()
  const entry: ConsentRecord = consent
    ? { action: "set", choice: { ...consent.choice }, gpc: consent.gpc, ...(consent.policyVersion ? { policyVersion: consent.policyVersion } : {}), chosenAt: consent.ts, receivedAt }
    : { action: "clear", receivedAt }
  try {
    await record(entry, request)
  } catch {
    // The visitor's choice stands; logging is the app's concern.
  }
}

// Sec-Fetch-Site when the browser sends it (all current ones do), else the Origin header.
function sameOrigin(headers: { get(name: string): string | null }, origin: string): boolean {
  const site = headers.get("Sec-Fetch-Site")
  if (site) return site === "same-origin"
  return headers.get("Origin") === origin
}

// The body as text, or null once it passes the limit (a missing or wrong Content-Length can't make it read more).
async function readLimited(request: Request): Promise<string | null> {
  if (!request.body) return ""
  const reader = request.body.getReader()
  const decoder = new TextDecoder()
  let text = ""
  let size = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) return text + decoder.decode()
    size += value.byteLength
    if (size > CONSENT_BODY_LIMIT) {
      await reader.cancel().catch(() => undefined)
      return null
    }
    text += decoder.decode(value, { stream: true })
  }
}
