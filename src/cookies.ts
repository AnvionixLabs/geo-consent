/**
 * Cookie strings: reading `document.cookie` / a `Cookie` header, the shared domain, deleting.
 * Pure functions over strings, so they run in browsers, Workers, Node and tests alike.
 */

/** The raw value of one cookie in a `document.cookie` string or `Cookie` header, or null. */
export function readCookie(cookies: string | null | undefined, name: string): string | null {
  for (const part of (cookies ?? "").split(";")) {
    const eq = part.indexOf("=")
    if (eq === -1) continue
    if (part.slice(0, eq).trim() === name) return part.slice(eq + 1).trim()
  }
  return null
}

/**
 * `.<domain>` on the app's domain and its subdomains, so the site and the dashboard share one
 * choice; null elsewhere (host-only, e.g. localhost or a white-label domain) or without a domain.
 */
export function cookieDomain(hostname: string, domain: string): string | null {
  if (!domain) return null
  const host = hostname.toLowerCase().replace(/\.$/, "")
  const shared = domain.toLowerCase().replace(/^\./, "")
  return host === shared || host.endsWith(`.${shared}`) ? `.${shared}` : null
}

export type CookieWrite = {
  /** `location.hostname` of the page writing the cookie. */
  hostname: string
  /** The app's shared domain (`example.com`); empty = host-only. */
  domain: string
  /** `location.protocol === "https:"`. */
  secure: boolean
  /** Lifetime in seconds. */
  maxAge: number
}

/** A `document.cookie` assignment: `name=value; Path=/; Max-Age; Domain; SameSite=Lax; Secure`. */
export function cookieAssignment(name: string, value: string, { hostname, domain, secure, maxAge }: CookieWrite): string {
  const shared = cookieDomain(hostname, domain)
  return [
    `${name}=${value}`,
    "Path=/",
    `Max-Age=${maxAge}`,
    ...(shared ? [`Domain=${shared}`] : []),
    "SameSite=Lax",
    ...(secure ? ["Secure"] : []),
  ].join("; ")
}

/** `document.cookie` assignments that delete a cookie on this host and on `.<domain>`. */
export function expireCookie(name: string, hostname: string, domain: string): string[] {
  const expired = `${name}=; Path=/; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT`
  const shared = cookieDomain(hostname, domain)
  const host = hostname.toLowerCase()
  return [expired, `${expired}; Domain=${host}`, ...(shared ? [`${expired}; Domain=${shared}`] : [])]
}

/** A known tracking cookie on the site's own domain (Google, Clarity, Meta, Microsoft Advertising, LinkedIn, Reddit, TikTok). */
export function isTrackingCookie(name: string): boolean {
  return /^(_ga|_gcl)/.test(name) || TRACKING_COOKIES.includes(name)
}

/**
 * First-party cookies set by common tags, cleared on withdrawal: Google Analytics (`_gid`), Microsoft
 * Clarity (`_clck`, `_clsk`), Meta Pixel (`_fbp`, `_fbc`), Microsoft Advertising UET (`_uetsid`,
 * `_uetvid`, `_uetmsclkid`), LinkedIn Insight (`li_fat_id`), the Reddit Pixel (`_rdt_uuid`, `_rdt_cid`)
 * and the TikTok Pixel (`_ttp`); `_ga*` and `_gcl*` by prefix. Only cookies on the site's own domain:
 * what a vendor keeps on its own domain, or in local storage, is the vendor's to clear.
 */
const TRACKING_COOKIES: readonly string[] = ["_gid", "_clck", "_clsk", "_fbp", "_fbc", "_uetsid", "_uetvid", "_uetmsclkid", "li_fat_id", "_rdt_uuid", "_rdt_cid", "_ttp"]

/**
 * Tracking cookies present in `document.cookie`: Google Analytics, Google Ads, Microsoft Clarity,
 * Meta, Microsoft Advertising, LinkedIn, Reddit and TikTok (`isTrackingCookie`), plus the app's own
 * (`extra`: its attribution cookie, anything else consent covers).
 */
export function trackingCookieNames(cookies: string, extra: readonly string[] = []): string[] {
  const names = cookies
    .split(";")
    .map((part) => (part.split("=")[0] ?? "").trim())
    .filter((name) => name && (isTrackingCookie(name) || extra.includes(name)))
  return [...new Set(names)]
}
