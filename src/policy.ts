/**
 * Where consent comes first, and the browser's own privacy signal.
 *
 * Consent by region: where the law asks for consent before analytics or advertising
 * (`CONSENT_REQUIRED_REGIONS`: the EEA, the UK, Switzerland and Quebec), both are denied until the
 * visitor chooses. By default GTM still loads on every page and Google tags wait on their consent checks
 * (Consent Mode "advanced", cookieless pings); with `tagManager: "after-consent"` no Google script loads
 * before a choice grants one (Consent Mode "basic").
 * Elsewhere they are on by default and "Cookie preferences" turns them off. A visitor whose region
 * is unknown is treated as needing consent (`requireConsentWhenUnknown`, default true). A stored
 * choice always wins. The browser's Global Privacy Control signal turns advertising off by default
 * everywhere.
 *
 * Not legal advice: each app decides its own regions and categories with its own counsel.
 */
import { DEFAULT_CATEGORIES, type ConsentCategory } from "./categories.js"

/** The 30 EEA countries (the EU 27, Iceland, Liechtenstein, Norway). */
export const EEA: readonly string[] = [
  "AT", "BE", "BG", "HR", "CY", "CZ", "DK", "EE", "FI", "FR", "DE", "GR", "HU", "IE", "IT",
  "LV", "LT", "LU", "MT", "NL", "PL", "PT", "RO", "SK", "SI", "ES", "SE", "IS", "LI", "NO",
]

/**
 * Where analytics and advertising wait for consent: ISO 3166-1 countries and ISO 3166-2
 * subdivisions (`CA-QC`, Quebec), in the form Consent Mode's `region` takes.
 */
export const CONSENT_REQUIRED_REGIONS: readonly string[] = [...EEA, "GB", "CH", "CA-QC"]

/**
 * Regions to add to CONSENT_REQUIRED_REGIONS when their law starts to apply; empty for now. India
 * (`IN`) goes here, and then into the list above, before the consent duties of the DPDP Act apply.
 */
export const CONSENT_REQUIRED_LATER: readonly string[] = []

/** Where a visitor is: ISO country and, when known, the ISO subdivision code without the country (`QC`). */
export type Geo = { country: string; region?: string }

/** An app's consent policy; every field is optional and defaults to the package's. */
export type ConsentPolicy = {
  /** Replaces CONSENT_REQUIRED_REGIONS. */
  regions?: readonly string[]
  /** Added to `regions` (or to CONSENT_REQUIRED_REGIONS), e.g. `["IN"]`. */
  extraRegions?: readonly string[]
  /** Ask first when the location is unknown (default true). */
  requireConsentWhenUnknown?: boolean
  /** The categories the visitor chooses, mapped to Consent Mode signals (default DEFAULT_CATEGORIES). */
  categories?: readonly ConsentCategory[]
}

/** A policy, or just a list of regions (the shorthand the 0.1 functions take). */
export type PolicyInput = ConsentPolicy | readonly string[] | undefined

export type ResolvedPolicy = {
  regions: readonly string[]
  requireConsentWhenUnknown: boolean
  categories: readonly ConsentCategory[]
}

/** The policy with every default filled in. */
export function resolvePolicy(input?: PolicyInput): ResolvedPolicy {
  const policy: ConsentPolicy = Array.isArray(input) ? { regions: input } : ((input as ConsentPolicy | undefined) ?? {})
  return {
    regions: [...(policy.regions ?? CONSENT_REQUIRED_REGIONS), ...(policy.extraRegions ?? [])],
    requireConsentWhenUnknown: policy.requireConsentWhenUnknown ?? true,
    categories: policy.categories ?? DEFAULT_CATEGORIES,
  }
}

/** The browser's Global Privacy Control signal (`navigator.globalPrivacyControl`): an opt-out of advertising. */
export function globalPrivacyControl(nav: unknown = typeof navigator === "undefined" ? undefined : navigator): boolean {
  return (nav as { globalPrivacyControl?: boolean } | undefined)?.globalPrivacyControl === true
}

/**
 * Whether the visitor must choose before analytics or advertising: in a listed region, or unknown
 * (unless the policy says `requireConsentWhenUnknown: false`). A country with a listed subdivision
 * (Canada, for Quebec) but no known subdivision counts as unknown: a missing province must not
 * quietly turn consent on.
 */
export function consentRequired(geo: Geo | null, policy?: PolicyInput): boolean {
  const { regions, requireConsentWhenUnknown } = resolvePolicy(policy)
  if (!geo || !/^[A-Z]{2}$/.test(geo.country) || geo.country === "XX") return requireConsentWhenUnknown
  if (regions.includes(geo.country)) return true
  if (geo.region) return regions.includes(`${geo.country}-${geo.region}`)
  return regions.some((region) => region.startsWith(`${geo.country}-`)) ? requireConsentWhenUnknown : false
}
