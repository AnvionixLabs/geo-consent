/**
 * The stored choice: one cookie the site and the dashboard read and write, URI-encoded JSON
 * `{"v":1,"analytics":bool,"ads":bool,"gpc":bool,"ts":<ms>}`, kept 365 days, on `.<domain>` when the page is
 * served from the app's domain or a subdomain (host-only elsewhere, e.g. a white-label domain).
 *
 * Cookie names come from the app: `cookieNames("xy")` gives `xy_consent`, `xy_attr` and `xy_geo`,
 * and any of them can be overridden (an app that already has users keeps its names).
 */
import type { ConsentChoice } from "./choice.js"
import { cookieAssignment, readCookie } from "./cookies.js"

export const CONSENT_MAX_AGE = 365 * 24 * 60 * 60

/**
 * The stored cookie: version, when, the choice, and whether Global Privacy Control was on when it
 * was made (flat in the JSON: `{"v":1,"analytics":…,"ads":…,…,"gpc":…,"ts":…}`; a cookie without
 * `gpc` reads as false). `policyVersion` (`"pv"` in the JSON) is the app's consent-policy version the
 * visitor answered, when the app sets one (`ConsentConfig.policyVersion`).
 */
export type Consent = { v: 1; ts: number; gpc: boolean; choice: ConsentChoice; policyVersion?: string }

/** What a policy version may be: short, no spaces or quotes (it travels in the cookie). */
const POLICY_VERSION = /^[A-Za-z0-9._-]{1,32}$/

/** A policy version checked (`2026-12`, `3`, `v2.1`); throws on anything else. */
export function checkPolicyVersion(version: string): string {
  if (!POLICY_VERSION.test(version)) throw new Error(`Invalid policy version: ${version}`)
  return version
}

/** The cookies the package reads and writes for one app. */
export type CookieNames = {
  /** The choice (`<prefix>_consent`). */
  consent: string
  /** Ad attribution from the landing page (`<prefix>_attr`); cleared when consent is withdrawn. */
  attribution: string
  /** The visitor's location for the banner (`<prefix>_geo`), set by the Worker or server. */
  geo: string
}

/** `<prefix>_consent`, `<prefix>_attr`, `<prefix>_geo`, with any name overridden. */
export function cookieNames(prefix: string, overrides: Partial<CookieNames> = {}): CookieNames {
  if (!/^[a-z][a-z0-9_-]*$/i.test(prefix)) throw new Error(`Invalid cookie prefix: ${prefix}`)
  return {
    consent: `${prefix}_consent`,
    attribution: `${prefix}_attr`,
    geo: `${prefix}_geo`,
    ...overrides,
  }
}

/** The stored choice, or null when there is none or it isn't one we understand. */
export function parseConsent(raw: string | null | undefined): Consent | null {
  if (!raw) return null
  try {
    const value: unknown = JSON.parse(decodeURIComponent(raw))
    if (typeof value !== "object" || value === null) return null
    const { v, analytics, ads, ts, gpc, pv, ...rest } = value as Record<string, unknown>
    if (v !== 1 || typeof analytics !== "boolean" || typeof ads !== "boolean") return null
    if (typeof ts !== "number" || !Number.isFinite(ts)) return null
    const choice: ConsentChoice = { analytics, ads }
    // Categories an app added (`functional`); anything that isn't a boolean is ignored.
    for (const [key, granted] of Object.entries(rest)) if (typeof granted === "boolean") choice[key] = granted
    const consent: Consent = { v: 1, ts, gpc: gpc === true, choice }
    if (typeof pv === "string" && POLICY_VERSION.test(pv)) consent.policyVersion = pv
    return consent
  } catch {
    return null
  }
}

/** The stored choice in a `document.cookie` string or `Cookie` header. */
export function readConsent(cookies: string | null | undefined, name: string): Consent | null {
  return parseConsent(readCookie(cookies, name))
}

export type ConsentCookieOptions = {
  /** The consent cookie's name (`cookieNames(prefix).consent`). */
  name: string
  hostname: string
  /** The app's shared domain; empty = host-only. */
  domain: string
  secure: boolean
  /** Global Privacy Control was on when the visitor chose (default false). */
  gpc?: boolean
  /** The app's consent-policy version the choice answers. */
  policyVersion?: string
  now?: number
  maxAge?: number
}

/**
 * The cookie's value for a stored choice (URI-encoded JSON). The browser and the server's
 * `consentResponse` both build it here, so the value the server sets is the one the page wrote.
 */
export function consentValue({ choice, gpc, ts, policyVersion }: Omit<Consent, "v">): string {
  const { analytics, ads, ...rest } = choice
  const pv = policyVersion === undefined ? {} : { pv: checkPolicyVersion(policyVersion) }
  return encodeURIComponent(JSON.stringify({ v: 1, analytics, ads, ...rest, gpc, ...pv, ts }))
}

/**
 * Whether a stored choice answers the app's current policy: always, when the app sets no version;
 * else only a choice stored with that exact version. An older one counts as no choice (the banner
 * asks again), though its grants still count as given for a withdrawal.
 */
export function isCurrentConsent(consent: Pick<Consent, "policyVersion">, policyVersion: string | undefined): boolean {
  return policyVersion === undefined || consent.policyVersion === policyVersion
}

/** The `document.cookie` assignment that stores a choice. */
export function consentCookie(choice: ConsentChoice, { name, hostname, domain, secure, gpc = false, policyVersion, now = Date.now(), maxAge = CONSENT_MAX_AGE }: ConsentCookieOptions): string {
  return cookieAssignment(name, consentValue({ choice, gpc, ts: now, policyVersion }), { hostname, domain, secure, maxAge })
}
