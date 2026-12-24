/**
 * The consent controller: one per app (a module-level singleton), framework-free. It applies the
 * choice in force once the visitor's region is known (a stored choice, else the region's defaults:
 * on outside the consent regions, so the tags load), says when the banner shows (only where consent
 * comes first or the region is unknown, or after "Cookie preferences" reopens it anywhere), stores a
 * new choice, updates Consent Mode, loads Google Tag Manager (on every page by default, right after the
 * Consent Mode defaults, so tags that need no consent run and Google tags wait on their consent checks;
 * or, with `tagManager: "after-consent"`, only once something is granted), and on a withdrawal clears
 * the tracking cookies and reloads the page.
 *
 * `subscribe` / `getSnapshot` / `getServerSnapshot` fit React's `useSyncExternalStore`
 * (`@anvionixlabs/geo-consent/react` wraps them); any other framework can use them directly.
 */
import { checkCategories, type ConsentCategory } from "./categories.js"
import {
  acceptAll,
  allowsTags,
  choiceInForce,
  consentSignals,
  gpcConflict,
  isRevoke,
  normalizeChoice,
  rejectAll,
  showBanner,
  storedInForce,
  type ConsentChoice,
  type StoredChoice,
} from "./choice.js"
import { cookieAssignment, expireCookie, readCookie, trackingCookieNames } from "./cookies.js"
import { dataLayer, gtag, loadTagManager } from "./gtm.js"
import { parseGeoValue } from "./geo/index.js"
import { consentRequired, globalPrivacyControl, resolvePolicy, type ConsentPolicy, type Geo } from "./policy.js"
import { CONSENT_MAX_AGE, checkPolicyVersion, consentValue, isCurrentConsent, parseConsent, type CookieNames } from "./storage.js"

/** The app's settings, with its consent policy (`regions`, `extraRegions`, `requireConsentWhenUnknown`, `categories`). */
export type ConsentConfig = ConsentPolicy & {
  /** The app's shared domain (`example.com`): the choice is shared across it and its subdomains. Empty = host-only. */
  domain: string
  /** The app's cookie names (`cookieNames(prefix)`). */
  cookies: CookieNames
  /** The GTM container (`GTM-XXXX`). Empty = no Google script ever loads. */
  gtmId?: string
  /**
   * When the container loads. `"always"` (default): on every page, right after the Consent Mode
   * defaults (denied in the consent regions); consent-needing tags are gated inside GTM (Google tags'
   * built-in consent checks, other tags' "additional consent"). `"after-consent"`: only once the
   * choice in force grants something.
   */
  tagManager?: TagManagerMode
  /** More cookies to delete on withdrawal, besides the known tracking cookies (`isTrackingCookie`) and the attribution cookie. */
  extraTrackingCookies?: readonly string[]
  /**
   * A same-origin path (`/__consent`) answered by `consentResponse` (`@anvionixlabs/geo-consent/server`).
   * After every write of the consent cookie the page also posts its value there, so the server sets the
   * same cookie: Safari keeps cookies written by script for 7 days only, ones set by the server for their
   * full lifetime. Fire-and-forget; the cookie the page wrote stays either way. Omit = page cookie only.
   */
  consentEndpoint?: string
  /**
   * The version of the app's consent policy (`2026-12`, `3`): the banner's text, its categories, the
   * regions. Stored with each choice; when it changes, a choice stored under another version (or none)
   * counts as no choice where consent comes first, so the banner asks again; elsewhere it still applies.
   * Its grants still count as given: rejecting now withdraws them (cookies cleared). Every surface that
   * shares the cookie must use the same version. Omit = every stored choice stays valid.
   */
  policyVersion?: string
  /**
   * The name of a data layer event (`"consent_update"`) to push when a category is newly granted once Google
   * Tag Manager is running (a saved choice, or region defaults applied after the banner or the location
   * cookie asked first): `{ event, consent: { analytics, ads, … }, granted: "analytics,ads" }`. A GTM Custom
   * Event trigger on it fires tags that "additional consent" held back, on the page where the visitor chose;
   * condition each trigger on `granted` listing the tag's category (`(^|,)ads(,|$)`) so a tag that already ran doesn't run
   * twice. Google's own tags follow the consent update by themselves and don't need it. Omit = no event.
   */
  consentEvent?: string
}

/** When Google Tag Manager loads: on every page (`"always"`) or once consent allows tags. */
export type TagManagerMode = "always" | "after-consent"

/** What the page needs to know; `geo` is `undefined` until the app says where the visitor is. */
export type ConsentSnapshot = {
  geo: Geo | null | undefined
  /** The stored choice, or null. */
  stored: ConsentChoice | null
  /** The choice in force (stored, else the region's defaults), or null while waiting for one. */
  choice: ConsentChoice | null
  /** "Cookie preferences" reopened the banner. */
  reopened: boolean
  /** Whether the banner shows now. */
  bannerOpen: boolean
  /** The browser sends Global Privacy Control. */
  gpc: boolean
  /**
   * GPC is on now but the stored choice (made without it) grants advertising: advertising is off
   * until the visitor answers "Keep advertising cookies on?" (`resolveGpcConflict`).
   */
  gpcConflict: boolean
}

/** The browser objects the controller touches; tests pass fakes. */
export type ConsentEnvironment = {
  document: Pick<Document, "cookie" | "getElementById" | "createElement" | "head">
  location: Pick<Location, "hostname" | "protocol" | "reload">
  navigator?: unknown
  /** Posts the cookie to `consentEndpoint` (the browser's `fetch`). */
  fetch?: typeof fetch
}

type Listener = () => void
type ChoiceListener = (choice: ConsentChoice) => void
type WithdrawListener = (previous: ConsentChoice, next: ConsentChoice) => void

export type ConsentController = {
  readonly config: Readonly<ConsentConfig>
  /** The categories the visitor chooses (the policy's, else analytics and ads). */
  readonly categories: readonly ConsentCategory[]
  subscribe(listener: Listener): () => void
  getSnapshot(): ConsentSnapshot | null
  getServerSnapshot(): null
  /** Where the visitor is (`null` = unknown). The choice in force is applied once per page, when there first is one. */
  setGeo(geo: Geo | null | undefined): void
  /** "Cookie preferences": reopen the banner. */
  open(): void
  /** Close a reopened banner without changing the choice. */
  close(): void
  /** Store a choice and act on it. */
  save(choice: ConsentChoice): void
  /**
   * Forget the stored choice (delete the consent cookie, on the server too with `consentEndpoint`): the
   * banner asks again; a choice that granted something is withdrawn (cookies cleared, page reloaded).
   */
  clear(): void
  acceptAll(): void
  rejectAll(): void
  /**
   * Answer a GPC conflict: `true` keeps the stored choice ("Keep on"), `false` turns the `gpc`
   * categories off ("Turn off"). Either way the choice is stored as made with GPC on, so it isn't asked again.
   */
  resolveGpcConflict(keep: boolean): void
  /** Called with the choice when it is applied on load and whenever it is saved (e.g. ad attribution). */
  onConsent(listener: ChoiceListener): () => void
  /** Called when a granted category is withdrawn, before the cookies are cleared and the page reloads. */
  onWithdraw(listener: WithdrawListener): () => void
}

function browser(): ConsentEnvironment | null {
  if (typeof document === "undefined" || typeof location === "undefined") return null
  return {
    document,
    location,
    navigator: typeof navigator === "undefined" ? undefined : navigator,
    fetch: typeof fetch === "function" ? fetch.bind(globalThis) : undefined,
  }
}

function cookiesOf(env: ConsentEnvironment | null): string {
  try {
    return env?.document.cookie ?? ""
  } catch {
    return ""
  }
}

export function createConsentController(config: ConsentConfig, environment?: () => ConsentEnvironment | null): ConsentController {
  const env = environment ?? browser
  const resolved = resolvePolicy(config)
  checkCategories(resolved.categories)
  if (config.policyVersion !== undefined) checkPolicyVersion(config.policyVersion)
  const policy: ConsentPolicy = { regions: resolved.regions, requireConsentWhenUnknown: resolved.requireConsentWhenUnknown, categories: resolved.categories }
  const listeners = new Set<Listener>()
  const choiceListeners = new Set<ChoiceListener>()
  const withdrawListeners = new Set<WithdrawListener>()
  let geo: Geo | null | undefined
  let reopened = false
  let applied = false
  let started = false
  let storedSent = false
  // A "denied" update went out because the banner is waiting (see `apply`).
  let deniedSent = false
  const tagManager: TagManagerMode = config.tagManager ?? "always"
  let cached: { key: string; snapshot: ConsentSnapshot } | null = null

  const notify = () => listeners.forEach((listener) => listener())
  const gpc = () => globalPrivacyControl(env()?.navigator)
  /** The stored choice, whatever its policy version (withdrawals: tags ran with its grants). */
  const anyStored = (): (StoredChoice & { current: boolean }) | null => {
    const stored = parseConsent(readCookie(cookiesOf(env()), config.cookies.consent))
    if (!stored) return null
    return { choice: normalizeChoice(stored.choice, policy), gpc: stored.gpc, current: isCurrentConsent(stored, config.policyVersion) }
  }
  /**
   * The stored choice that applies: one for the current policy version; an older version's only where consent
   * doesn't come first (`where` known and outside the regions), so a changed policy asks again there and never
   * turns a recorded refusal back into the region's "on" defaults elsewhere.
   */
  const storedChoice = (where: Geo | null | undefined = geo): StoredChoice | null => {
    const stored = anyStored()
    if (!stored) return null
    if (stored.current || (where !== undefined && !consentRequired(where, policy))) return { choice: stored.choice, gpc: stored.gpc }
    return null
  }
  /** The choice in force now; a location not found out yet counts as unknown. */
  const currentChoice = () => choiceInForce(storedChoice(), geo ?? null, gpc(), policy)
  /** What the visitor allowed before this save or clear: the stored grants of any version, plus the choice in force. */
  const allowedBefore = (inForce: ConsentChoice | null): ConsentChoice | null => {
    const stored = anyStored()?.choice ?? null
    if (!stored || !inForce) return stored ?? inForce
    const union: ConsentChoice = { ...stored }
    for (const id of Object.keys(inForce)) union[id] = Boolean(stored[id] || inForce[id])
    return union
  }
  /** The location the server already put in the cookie (before `setGeo`); undefined when there is none. */
  const cookieGeo = (): Geo | null | undefined => {
    const value = readCookie(cookiesOf(env()), config.cookies.geo)
    return value === null || value === undefined ? undefined : parseGeoValue(value)
  }
  const emit = (choice: ConsentChoice) => choiceListeners.forEach((listener) => listener(choice))
  // Only once GTM has started (its `gtm.js` event is queued): earlier, GTM's first event already sees the
  // update, and an event queued before `gtm.js` would fire the same tags twice on one page. Only when something
  // is newly granted (`granted` lists it): tags held back for it can now run; nothing else re-fires. `granted` is
  // text, not an array: GTM merges arrays by index, so a shorter list would keep an earlier event's entries.
  const announce = (choice: ConsentChoice, before: ConsentChoice | null) => {
    if (!config.consentEvent || !dataLayer().some((entry) => (entry as Record<string, unknown> | null)?.event === "gtm.js")) return
    const granted = Object.keys(choice).filter((id) => choice[id] && !before?.[id])
    if (granted.length) dataLayer().push({ event: config.consentEvent, consent: { ...choice }, granted: granted.join(",") })
  }
  const loadTags = (choice: ConsentChoice | null) => {
    const current = env()
    if (!current || !config.gtmId) return
    if (tagManager === "after-consent" && !(choice && allowsTags(choice))) return
    loadTagManager(config.gtmId, current.document as Document)
  }

  // "always": the container loads at once, after a stored choice's update, so GTM's first event already sees it.
  // Without one, when the location cookie is already there and says the banner will ask, the denied update goes
  // first too: GTM's first event must not see Google's own reading of the location as granted. The same while the
  // location is unknown and a choice under an older policy version is stored: it may be a refusal.
  function start() {
    if (started || tagManager !== "always" || !env()) return
    started = true
    const early = geo === undefined ? cookieGeo() : geo
    const stored = storedChoice(early)
    if (stored) {
      gtag("consent", "update", consentSignals(storedInForce(stored, gpc(), policy), policy))
      storedSent = true
    } else if (early === undefined ? anyStored() !== null : !choiceInForce(null, early, gpc(), policy)) {
      gtag("consent", "update", consentSignals(rejectAll(policy), policy))
      deniedSent = true
    }
    loadTags(null)
  }

  function apply() {
    if (applied || geo === undefined || !env()) return
    const stored = storedChoice()
    const choice = choiceInForce(stored, geo, gpc(), policy)
    // No choice yet (consent first, or the region unknown): the banner asks; a later location may still apply defaults.
    // Deny explicitly: the head defaults deny by Google's reading of the location (or, with `geoCookie`, by the
    // cookie's), and this reading may differ. Tags must never run as granted while the banner is asking.
    if (!choice) {
      if (!deniedSent) gtag("consent", "update", consentSignals(rejectAll(policy), policy))
      deniedSent = true
      return
    }
    applied = true
    // A stored choice: sent once (`start` may have). Region defaults after a denied update, or after head
    // defaults that denied by the location cookie (missing or stale): say what is in force now.
    if (stored ? !storedSent : deniedSent || deniedByDefault()) {
      gtag("consent", "update", consentSignals(choice, policy))
      // Before this update GTM had everything denied (the banner's update, or the head defaults).
      announce(choice, null)
    }
    emit(choice)
    loadTags(choice)
  }

  // The head script's first, region-less default denied every category: the app's own reading of the location
  // (`geoCookie`) asked first. Anything granted later must then be said with an update.
  function deniedByDefault(): boolean {
    const signals = Object.keys(consentSignals(rejectAll(policy), policy))
    for (const entry of dataLayer()) {
      const [command, kind, settings] = Array.from((entry ?? []) as ArrayLike<unknown>)
      if (command !== "consent" || kind !== "default" || typeof settings !== "object" || settings === null || "region" in settings) continue
      return signals.every((signal) => (settings as Record<string, unknown>)[signal] === "denied")
    }
    return false
  }

  function save(next: ConsentChoice) {
    const choice = normalizeChoice(next, policy)
    const current = env()
    if (!current) return
    const { document: doc, location: loc } = current
    // Outside the consent regions the defaults were already on: turning them off is a withdrawal too.
    // A stored grant counts as given even while GPC overrides it: earlier pages ran with it, so its cookies must go.
    // An older policy version's grants count too: tags ran with them.
    const inForce = currentChoice()
    const previous = allowedBefore(inForce)
    const value = consentValue({ choice, gpc: gpc(), ts: Date.now(), policyVersion: config.policyVersion })
    doc.cookie = cookieAssignment(config.cookies.consent, value, {
      hostname: loc.hostname,
      domain: config.domain,
      secure: loc.protocol === "https:",
      maxAge: CONSENT_MAX_AGE,
    })
    sync(value)
    gtag("consent", "update", consentSignals(choice, policy))
    reopened = false
    if (previous && isRevoke(previous, choice)) {
      withdraw(current, previous, choice)
      return
    }
    // In force from here on: a later `setGeo` must not say it, announce it or emit it a second time.
    applied = true
    announce(choice, inForce)
    emit(choice)
    loadTags(choice)
    notify()
  }

  /** Forget the stored choice: the banner asks again; a choice that granted something is withdrawn. */
  function clear() {
    const current = env()
    if (!current) return
    const { document: doc, location: loc } = current
    const inForce = currentChoice()
    const previous = allowedBefore(inForce)
    for (const expired of expireCookie(config.cookies.consent, loc.hostname, config.domain)) doc.cookie = expired
    sync(null)
    reopened = false
    const next = choiceInForce(null, geo ?? null, gpc(), policy)
    if (previous && isRevoke(previous, next ?? rejectAll(policy))) {
      withdraw(current, previous, next ?? rejectAll(policy))
      return
    }
    if (next) {
      gtag("consent", "update", consentSignals(next, policy))
      announce(next, inForce)
    }
    notify()
  }

  // Tags already ran with the old choice: clear what they stored and start a clean page.
  function withdraw(current: ConsentEnvironment, previous: ConsentChoice, next: ConsentChoice) {
    const { document: doc, location: loc } = current
    withdrawListeners.forEach((listener) => listener(previous, next))
    const extra = [config.cookies.attribution, ...(config.extraTrackingCookies ?? [])]
    for (const name of trackingCookieNames(cookiesOf(current), extra)) {
      for (const expired of expireCookie(name, loc.hostname, config.domain)) doc.cookie = expired
    }
    loc.reload()
  }

  // The server sets the same cookie (`consentEndpoint`), so Safari keeps it past 7 days. Never blocks, never throws.
  function sync(value: string | null) {
    const send = config.consentEndpoint ? env()?.fetch : undefined
    if (!send || !config.consentEndpoint) return
    try {
      send(config.consentEndpoint, {
        method: "POST",
        keepalive: true,
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ value }),
      }).catch(() => undefined)
    } catch {
      // The cookie the page wrote still holds the choice.
    }
  }

  start()

  return {
    config,
    categories: resolved.categories,
    subscribe(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    getSnapshot() {
      if (!env()) return null
      const raw = readCookie(cookiesOf(env()), config.cookies.consent) ?? ""
      const privacy = gpc()
      const key = `${reopened}|${geo === undefined ? "?" : JSON.stringify(geo)}|${privacy}|${raw}`
      if (cached?.key === key) return cached.snapshot
      const stored = storedChoice()
      const known = geo === undefined ? null : geo
      const snapshot: ConsentSnapshot = {
        geo,
        stored: stored?.choice ?? null,
        choice: geo === undefined ? (stored && storedInForce(stored, privacy, policy)) : choiceInForce(stored, known, privacy, policy),
        reopened,
        bannerOpen: geo !== undefined && showBanner(stored, known, reopened, privacy, policy),
        gpc: privacy,
        gpcConflict: gpcConflict(stored, privacy, policy),
      }
      cached = { key, snapshot }
      return snapshot
    },
    getServerSnapshot: () => null,
    setGeo(next) {
      start()
      if (next === undefined) return
      geo = next
      apply()
      notify()
    },
    open() {
      reopened = true
      notify()
    },
    close() {
      reopened = false
      notify()
    },
    save,
    clear,
    acceptAll: () => save(acceptAll(gpc(), policy)),
    rejectAll: () => save(rejectAll(policy)),
    resolveGpcConflict(keep) {
      const stored = storedChoice()
      if (!stored) return
      save(keep ? stored.choice : storedInForce({ ...stored, gpc: false }, true, policy))
    },
    onConsent(listener) {
      choiceListeners.add(listener)
      return () => choiceListeners.delete(listener)
    },
    onWithdraw(listener) {
      withdrawListeners.add(listener)
      return () => withdrawListeners.delete(listener)
    },
  }
}
