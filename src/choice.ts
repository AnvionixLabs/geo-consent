/**
 * The visitor's choice and what follows from it: the choice in force, the banner, "Accept all",
 * withdrawal, and the Google Consent Mode v2 signals. Every function takes the app's policy
 * (`ConsentPolicy`, or a list of regions); without one, the package's defaults apply.
 */
import { CORE_SIGNALS, type ConsentSignal } from "./categories.js"
import { consentRequired, resolvePolicy, type Geo, type PolicyInput } from "./policy.js"

/**
 * What the visitor allows, per category: analytics and advertising always (false when the app
 * doesn't offer them), plus any category the app adds.
 */
export type ConsentChoice = { analytics: boolean; ads: boolean; [category: string]: boolean }

type ConsentState = "granted" | "denied"
export type ConsentSignals = Record<(typeof CORE_SIGNALS)[number], ConsentState> & Partial<Record<ConsentSignal, ConsentState>>

/** A choice with exactly the policy's categories (missing ones false), plus analytics and ads. */
export function normalizeChoice(choice: Partial<Record<string, boolean>>, policy?: PolicyInput): ConsentChoice {
  const result: ConsentChoice = { analytics: choice.analytics === true, ads: choice.ads === true }
  for (const { id } of resolvePolicy(policy).categories) result[id] = choice[id] === true
  return result
}

/** A stored choice and whether Global Privacy Control was on when it was made (a `Consent` from the cookie fits). */
export type StoredChoice = { choice: ConsentChoice; gpc: boolean }

/**
 * Global Privacy Control is on now, but the stored choice was made without it and grants a `gpc`
 * category (advertising): GPC wins until the visitor, told of the conflict, confirms or turns it off.
 */
export function gpcConflict(stored: StoredChoice | null, globalPrivacyControl: boolean, policy?: PolicyInput): boolean {
  if (!stored || !globalPrivacyControl || stored.gpc) return false
  return resolvePolicy(policy).categories.some((category) => category.gpc && stored.choice[category.id] === true)
}

/** The stored choice as it applies now: in a GPC conflict (`gpcConflict`) every `gpc` category is off. */
export function storedInForce(stored: StoredChoice, globalPrivacyControl: boolean, policy?: PolicyInput): ConsentChoice {
  const choice = normalizeChoice(stored.choice, policy)
  if (!gpcConflict(stored, globalPrivacyControl, policy)) return choice
  for (const category of resolvePolicy(policy).categories) if (category.gpc) choice[category.id] = false
  return choice
}

/**
 * The choice in force: the stored one (with `gpc` categories off while Global Privacy Control
 * conflicts with it, see `gpcConflict`); else, where consent isn't required, every category on
 * (advertising and other `gpc` categories off with Global Privacy Control); else none (wait for
 * the banner).
 */
export function choiceInForce(stored: StoredChoice | null, geo: Geo | null, globalPrivacyControl: boolean, policy?: PolicyInput): ConsentChoice | null {
  if (stored) return storedInForce(stored, globalPrivacyControl, policy)
  return consentRequired(geo, policy) ? null : acceptAll(globalPrivacyControl, policy)
}

/**
 * Whether to show the banner: reopened from "Cookie preferences", no choice yet where consent is
 * required, or (anywhere) a GPC conflict the visitor hasn't answered.
 */
export function showBanner(stored: StoredChoice | null, geo: Geo | null, reopened: boolean, globalPrivacyControl: boolean, policy?: PolicyInput): boolean {
  return reopened || (!stored && consentRequired(geo, policy)) || gpcConflict(stored, globalPrivacyControl, policy)
}

/**
 * "Accept all" and the starting toggles. Global Privacy Control (`navigator.globalPrivacyControl`)
 * counts as advertising declined unless the person turns it on under "Settings".
 */
export function acceptAll(globalPrivacyControl: boolean, policy?: PolicyInput): ConsentChoice {
  const choice: Record<string, boolean> = {}
  for (const category of resolvePolicy(policy).categories) choice[category.id] = !(globalPrivacyControl && category.gpc)
  return normalizeChoice(choice, policy)
}

/** "Reject all": exactly as easy as accepting. */
export function rejectAll(policy?: PolicyInput): ConsentChoice {
  return normalizeChoice({}, policy)
}

/** A category that was granted is now denied: its cookies must go. */
export function isRevoke(previous: ConsentChoice | null, next: ConsentChoice): boolean {
  return Boolean(previous && Object.keys(previous).some((id) => previous[id] && !next[id]))
}

/** Each signal the policy's categories own, granted when any category owning it is; core signals always present. */
function signalsFor(granted: (categoryId: string) => boolean, policy?: PolicyInput): ConsentSignals {
  const signals: Partial<Record<ConsentSignal, ConsentState>> = {}
  for (const signal of CORE_SIGNALS) signals[signal] = "denied"
  for (const category of resolvePolicy(policy).categories) {
    for (const signal of category.signals) {
      if (signals[signal] !== "granted") signals[signal] = granted(category.id) ? "granted" : "denied"
    }
  }
  return signals as ConsentSignals
}

/** `gtag('consent', 'update', …)` for a choice. */
export function consentSignals(choice: ConsentChoice, policy?: PolicyInput): ConsentSignals {
  return signalsFor((id) => choice[id] === true, policy)
}

/** Tags may load only once something is granted ("basic" consent mode). */
export function allowsTags(choice: ConsentChoice | null): boolean {
  return Boolean(choice && Object.values(choice).some(Boolean))
}

export type ConsentDefault = ConsentSignals & {
  functionality_storage: ConsentState
  security_storage: ConsentState
  wait_for_update: number
}

/**
 * The two `gtag('consent', 'default', …)` calls, before anything else on every page: everything
 * granted, then everything the categories own denied in the consent regions (Google applies
 * `region` by its own reading of the visitor's location). With Global Privacy Control,
 * advertising (the `gpc` categories) is denied everywhere. Functionality and security storage
 * stay granted unless a category owns them. With `consentFirst` (the app's own reading of the
 * location needs consent, or doesn't know it) the first call is denied too.
 */
export function consentDefaults(globalPrivacyControl: boolean, policy?: PolicyInput, consentFirst = false): [ConsentDefault, ConsentDefault & { region: string[] }] {
  const { regions, categories } = resolvePolicy(policy)
  const free = { functionality_storage: "granted", security_storage: "granted" } as const
  // `consentFirst`: the app's own reading of the location (`consentDefaultsScript`'s `geoCookie`) says consent comes first, so nothing is granted anywhere.
  const everywhere = signalsFor((id) => !consentFirst && !(globalPrivacyControl && categories.find((category) => category.id === id)?.gpc), policy)
  const denied = signalsFor(() => false, policy)
  return [
    { ...free, ...everywhere, wait_for_update: 500 } as ConsentDefault,
    { ...free, ...denied, wait_for_update: 500, region: [...regions] } as ConsentDefault & { region: string[] },
  ]
}
