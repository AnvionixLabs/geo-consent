# @anvionixlabs/geo-consent

[![npm version](https://img.shields.io/npm/v/@anvionixlabs/geo-consent)](https://www.npmjs.com/package/@anvionixlabs/geo-consent)
[![npm provenance](https://img.shields.io/badge/npm-provenance-blue?logo=npm)](https://www.npmjs.com/package/@anvionixlabs/geo-consent#provenance)
[![bundle size](https://img.shields.io/bundlephobia/minzip/@anvionixlabs/geo-consent)](https://bundlephobia.com/package/@anvionixlabs/geo-consent)
[![license](https://img.shields.io/npm/l/@anvionixlabs/geo-consent)](LICENSE)
[![CI](https://github.com/AnvionixLabs/geo-consent/actions/workflows/ci.yml/badge.svg)](https://github.com/AnvionixLabs/geo-consent/actions/workflows/ci.yml)

Region-aware cookie consent and Google Consent Mode v2: the consent regions, Global Privacy Control, the consent
cookie, Google Tag Manager loading, ad attribution under consent, a React banner (your components, a ready-made look,
or fully headless), a framework-free script for WordPress, Shopify and static sites, the copy in seven languages and
geo helpers for Cloudflare, Vercel and CloudFront.

**[Live demo](https://anvionixlabs.github.io/geo-consent/)**: pick a country, Global Privacy Control, a language and a
theme, and watch the banner and the Consent Mode `gtag` calls.

![The live demo: a German visitor sees the banner while analytics and advertising are denied](docs/demo.png)

> **Not legal advice.** This package is a tool, not a compliance guarantee. You are responsible for your own
> compliance: which regions ask first, which categories you offer, what your banner and cookie policy say. Check them
> with your own counsel.

The package holds no app names, ids, domains or URLs: every app passes its own (domain, cookie names, GTM container,
policy link, components).

| Entry point | What it holds | Needs |
| --- | --- | --- |
| `@anvionixlabs/geo-consent` | Policy, categories, the stored choice, Consent Mode, GTM, attribution, `createConsentController` | nothing (framework-free) |
| `@anvionixlabs/geo-consent/react` | `ConsentProvider`, `useConsent()` (headless), `ConsentBanner`, `ConsentDefaults`, `useGeo` | React 18+ |
| `@anvionixlabs/geo-consent/dom` | `mountConsentBanner`: the banner without React | nothing |
| `@anvionixlabs/geo-consent/styles.css` | An optional ready-made look, branded with CSS custom properties | nothing |
| `@anvionixlabs/geo-consent/messages` | The banner's copy: en, es, fr, de, pt, ar (right-to-left), zh; add your own | nothing |
| `@anvionixlabs/geo-consent/geo` | The visitor's location from Cloudflare (Workers, headers) or any host's country header, the location cookie, a browser store | nothing |
| `dist/geo-consent.global.js` | A `<script>` build: the `AnvionixGeoConsent` global | nothing |

## Install

```sh
pnpm add @anvionixlabs/geo-consent   # or npm install @anvionixlabs/geo-consent
```

ESM with TypeScript types. React is an optional peer dependency (only `/react` uses it). No bundler? See
[Sites without React](#sites-without-react-wordpress-shopify-static).

## How regions work

Where the law asks for consent first, analytics and advertising are **denied until the visitor chooses** (Consent Mode
"advanced"): Google Tag Manager still loads on every page, right after the defaults, so tags that need no consent run,
while Google tags wait on their built-in consent checks (no cookies; Google may receive cookieless pings) and other
consent-needing tags must be gated in GTM ("Additional consent checks", e.g. `analytics_storage` for Clarity). Set
`tagManager: "after-consent"` for Consent Mode "basic": no Google script loads before a choice grants one. By default that is `CONSENT_REQUIRED_REGIONS`: the 30
EEA countries, the United Kingdom, Switzerland and Quebec (`CA-QC`), in the ISO 3166 form Consent Mode's `region` takes.

Everywhere else analytics and advertising are **on by default**, no banner shows, and "Cookie preferences" (your link
calling `controller.open()`) lets the visitor turn them off.

- A visitor whose location is **unknown** is treated as needing consent (`requireConsentWhenUnknown: true`, the
  default). So is a visitor in a country with a listed subdivision whose subdivision is unknown: Canada without a
  province asks first, because it could be Quebec.
- A **stored choice wins** over the region's defaults, in every region; Global Privacy Control can override an older
  one (see [Precedence](#precedence)).
- `CONSENT_REQUIRED_LATER` lists regions whose law is coming; it is empty for now. India (`IN`) goes there, then into
  `CONSENT_REQUIRED_REGIONS`, before the consent duties of the DPDP Act apply.
- Your app can replace the list (`regions`) or extend it (`extraRegions`); see [Policy](#policy-regions-and-categories).

Two layers apply the regions: `ConsentDefaults` in `<head>` sets Google's defaults by Google's own reading of the
location (`gtag('consent', 'default', …)` with `region`), and the controller decides the banner and tag loading from the
location your app passes (a Worker cookie, your API's reading of the request).

The two readings can differ (a VPN, a mobile carrier, a border region). So that a visitor is never tracked while the
banner asks:

- the controller sends a denied `gtag('consent', 'update', …)` whenever the banner is waiting for a choice (consent
  region or unknown location, no stored choice). When the location cookie is already there as the controller starts,
  this goes out before GTM loads; when the location arrives later (a JSON route), it follows GTM's first event, so
  only `geoCookie` below covers that first event;
- when your server sets the location cookie on the page's own response, pass its name to the head defaults
  (`<ConsentDefaults geoCookie={COOKIES.geo} />` or `consentDefaultsScript(policy, { geoCookie })`): the first default
  is then denied everywhere when your reading needs consent or is missing, and the controller grants by an update once
  it knows the visitor is outside the consent regions. Without it the defaults follow Google's reading alone.

### Firing held-back tags after a choice

Google's own tags follow the consent update by themselves. A tag held back by GTM's "additional consent" (a Meta or
LinkedIn tag on a page-view trigger, say) does not: its trigger has passed, so it would first run on the next page.
Set `consentEvent: "consent_update"` (controller or `init`) and, when a category is newly granted on a page where GTM
is already running, the controller pushes:

```js
{ event: "consent_update", consent: { analytics: true, ads: true }, granted: "analytics,ads" }
```

In GTM, add a Custom Event trigger on that name to those tags (not to Google's), with a condition: a Data Layer
Variable `granted` matches the regular expression `(^|,)ads(,|$)` (with the tag's category; a plain "contains" would
also match `ads` inside a category named `leads`). A tag that already ran is then not run twice. Nothing is pushed when
nothing new is granted (a reject, a save with no change), before GTM's `gtm.js` event, or on a withdrawal (the page
reloads).

### Asking again when the policy changes

Set `policyVersion` (`"2026-12"`, `"3"`: letters, digits, `.`, `_`, `-`, up to 32) on the controller (and `init`). It
is stored with each choice (`"pv"` in the cookie, kept by `consentResponse`). When you change the banner's text, the
categories or the regions, change the version: a choice stored under another version, or none, counts as no choice,
so the banner asks again where consent comes first. Elsewhere the older choice still applies (a visitor who refused is
not switched back on by the region's defaults). Its grants still count as given, so rejecting now clears the tracking
cookies. Without `policyVersion`, every stored choice stays valid.

Every surface that shares the cookie (the site and the dashboard) must use the same version, or each asks again after
the other; and `consentResponse` must run this version of the package or later, since an older one drops `pv`.

### Where the location comes from

The package never looks the visitor up itself: **your host must pass the visitor's country** (and, for Quebec, the
subdivision) to the page, as the `geo` you give `ConsentProvider` / `controller.setGeo()`.

| Host | Where the country is | What to add |
| --- | --- | --- |
| Cloudflare Workers | `request.cf.country` / `request.cf.regionCode` (`requestGeo`) | A Worker script on the route: `withGeo` on pages it serves, or `geoResponse` on `/__geo` for static assets that skip the Worker (see [Geo](#geo-workers-and-servers)). A static-assets-only Worker (no `main`) never sees the request, so the location stays unknown. |
| Behind Cloudflare (any server) | `CF-IPCountry` / `CF-Region-Code` headers (`requestGeo` reads them too) | Turn on "Add visitor location headers" (Managed Transforms) for the subdivision. |
| Vercel | `x-vercel-ip-country` / `x-vercel-ip-country-region` request headers (`requestGeo(request, "vercel")`) | Middleware (`proxy.ts` / `middleware.ts`): `withGeo(request, response, { cookie, from: "vercel" })`, or `geoResponse(request, { cookie, from: "vercel" })` in a route handler (see [Geo](#geo-workers-and-servers)). |
| Amazon CloudFront (Amplify, S3, your origin) | `CloudFront-Viewer-Country` / `CloudFront-Viewer-Country-Region` (`requestGeo(request, "cloudfront")`) | An origin request policy that forwards both headers to the origin; then `from: "cloudfront"` as for Vercel. |
| Other hosts and CDNs | The CDN's country header (Fastly, Akamai…), or your own IP lookup | Pass it through `toGeo` (the subdivision as `QC` or `CA-QC`), then the same cookie or a custom geo endpoint the browser store calls. |

Name only the host you run on (`from`): each host overwrites its own headers, but a visitor can send another host's.

**Without it the location is unknown, so the banner shows everywhere, by design** (`requireConsentWhenUnknown: true`):
the package can't tell a visitor in India from one in Germany and asks both. Set `requireConsentWhenUnknown: false`
only if you accept not asking when you can't tell. See [Troubleshooting](#troubleshooting).

### Adding regions

Ask first in more places with `extraRegions` (or replace the list with `regions`), and pass the same policy to
`ConsentDefaults`: e.g. `extraRegions: ["IN"]` for India once the consent duties of the Digital Personal Data
Protection Act (DPDP Act) apply to you, `"US-CA"` for California. Codes are ISO 3166 (`IN`) or ISO 3166-2 (`CA-QC`).

## Global Privacy Control

When the browser sends GPC (`navigator.globalPrivacyControl === true`) advertising is **off by default everywhere**:
the head defaults deny the `ad_*` signals, the defaults outside the consent regions leave advertising off, and "Accept
all" grants everything but advertising (any category with `gpc: true`). The visitor can still turn it on under
"Settings". Attribution click ids are never stored without advertising consent.

## Precedence

What decides each category, first match wins:

1. **GPC over an earlier grant.** GPC is on now, and the stored choice granted advertising (any `gpc: true` category)
   but was made while GPC was off (or is an older cookie without `gpc`): those categories are **off** (the consent
   update denies `ad_storage`, `ad_user_data`, `ad_personalization`) and the banner shows once, anywhere, with one
   line: "Your browser asks sites not to use your data for advertising. Keep advertising cookies on?" (`gpcConflict`
   in the messages) and **Turn off** / **Keep on**. Either answer is stored as made with GPC on, so it isn't asked
   again; "Turn off" is a withdrawal (cookies cleared, page reloaded). California's rules: GPC wins over an earlier
   setting unless the visitor confirms after being told of the conflict.
2. **The stored choice**, as made, in every region: a choice made with GPC on (an explicit grant, e.g. under
   "Settings") is respected, and a choice is unaffected while GPC is off.
3. **The region's defaults** when nothing is stored: in the consent regions nothing until the visitor chooses (the
   banner asks); elsewhere every category on, with GPC's categories off when GPC is on.
4. **Unknown location**: treated as a consent region (`requireConsentWhenUnknown: true`, the default); with
   `false`, the defaults outside the consent regions apply.

Both orders: grant, then turn GPC on → advertising off and the banner asks; turn GPC on, then grant → the grant stands.
Headless UIs read `snapshot.gpcConflict` and answer with `resolveGpcConflict(keep)`.

## The stored choice

One cookie, shared by the app's site and dashboard: URI-encoded JSON
`{"v":1,"analytics":bool,"ads":bool,"gpc":bool,"ts":<ms>}` (plus one boolean per category you add; `gpc` records
whether Global Privacy Control was on when the visitor chose, missing = false), kept 365 days, `SameSite=Lax`, `Secure` on https, on `.<domain>` when the page
is on the app's domain or a subdomain (host-only elsewhere, e.g. localhost or a white-label domain).

Cookie names come from the app: `cookieNames("xy")` gives `xy_consent` (the choice), `xy_attr` (ad attribution) and
`xy_geo` (the location). An app that already has users keeps its names: `cookieNames("xy", { consent: "old_consent" })`.

Withdrawing a granted category (including turning off a region default) clears Google Analytics, Google Ads,
Microsoft Clarity, Meta Pixel, Microsoft Advertising (UET), LinkedIn Insight, Reddit Pixel and TikTok Pixel cookies set on your
domain, the attribution cookie and `extraTrackingCookies`, on the host and on `.<domain>`, calls
your `onWithdraw` hook, and reloads the page so no tag keeps running with the old choice.

### Safari and cookie lifetime

Safari's Intelligent Tracking Prevention keeps a cookie written by script (`document.cookie`) for **7 days** at most,
whatever its `Max-Age`. Without help, Safari forgets the visitor's choice after a week and the banner asks again. A
cookie set by the site's own server in a response header keeps its full 365 days.

So the page writes the cookie (it works at once) and, with `consentEndpoint`, also posts its value to your server,
which sets the identical cookie (same name, `Domain`, `Path=/`, `SameSite=Lax`, `Secure`, `Max-Age` 365 days). The
post is same-origin, fire-and-forget (`keepalive`) and never blocks the banner; if it fails, the page's cookie still
holds the choice. `clear()` sends a deletion. `consentResponse` (`@anvionixlabs/geo-consent/server`) answers the post:
POST only (405), same-origin only (`Sec-Fetch-Site`, else `Origin`; 403), and the value must parse as a consent cookie
and be under 1 KB (400). It rebuilds the value from the parsed choice and only ever sets the consent cookie, so nothing
from the request reaches `Set-Cookie` as is. Pass the same cookie name and `domain` as the controller.

```ts
// The controller
createConsentController({ domain: "example.com", cookies: COOKIES, gtmId: GTM_ID, consentEndpoint: "/__consent" })
```

```ts
// Cloudflare Worker (add "/__consent" to "run_worker_first" for a static site)
import { consentResponse } from "@anvionixlabs/geo-consent/server"

const CONSENT = { cookie: "xy_consent", domain: "example.com" }

export default {
  async fetch(request: Request, env: Env) {
    if (new URL(request.url).pathname === "/__consent") return consentResponse(request, CONSENT)
    return env.ASSETS.fetch(request)
  },
}
```

```ts
// Next.js: app/__consent/route.ts is private in the App Router (leading underscore), so use app/consent/route.ts
// with consentEndpoint: "/consent", or rewrite /__consent to it.
import { consentResponse } from "@anvionixlabs/geo-consent/server"

export const POST = (request: Request) => consentResponse(request, { cookie: "xy_consent", domain: "example.com" })
```

Other servers (Express, Fastify): `consentOutcome({ method, url, headers }, body, options)` gives the status and
the `Set-Cookie` values without building a `Response`.

## Configuration

```ts
// lib/consent.ts in the app (or its shared UI package)
import { cookieNames, createConsentController } from "@anvionixlabs/geo-consent"

export const GTM_ID = process.env.NEXT_PUBLIC_GTM_ID ?? ""
export const COOKIES = cookieNames("xy")

/** One controller per app, at module level. */
export const consent = createConsentController({
  domain: "example.com",      // shared across the site and app.example.com; "" = host-only
  cookies: COOKIES,
  gtmId: GTM_ID,              // "" = no Google script ever loads
  // tagManager: "after-consent", // default "always": GTM loads on every page, after the defaults
  // extraRegions: ["IN"],
  // extraTrackingCookies: ["_my_tracker"], // besides the known ones (isTrackingCookie)
})

/** "Cookie preferences" in a footer or account menu. */
export const openCookiePreferences = () => consent.open()
```

| Option | Meaning |
| --- | --- |
| `domain` | The app's domain; the choice is shared on it and its subdomains. Empty = host-only. |
| `cookies` | `cookieNames(prefix, overrides?)`. |
| `gtmId` | The GTM container id. Empty = never load Google Tag Manager. |
| `tagManager` | `"always"` (default): load GTM on every page, right after the Consent Mode defaults; gate consent-needing tags in GTM. `"after-consent"`: load it only once the choice in force grants something. |
| `regions` / `extraRegions` | Replace / extend where consent comes first (default `CONSENT_REQUIRED_REGIONS`). |
| `requireConsentWhenUnknown` | Ask first when the location is unknown (default `true`). |
| `categories` | What the visitor chooses, mapped to Consent Mode signals (default analytics and ads). |
| `extraTrackingCookies` | More cookie names to delete on withdrawal. |
| `consentEndpoint` | A same-origin path (`/__consent`) answered by `consentResponse`, so the server sets the cookie too. Needed for Safari: see [Safari and cookie lifetime](#safari-and-cookie-lifetime). |

Controller: `setGeo(geo)`, `open()`, `close()`, `save(choice)`, `clear()` (forget the choice), `acceptAll()`, `rejectAll()`, `onConsent(fn)`,
`onWithdraw(fn)`, `categories`, and `subscribe` / `getSnapshot` / `getServerSnapshot` for `useSyncExternalStore` or
any other framework.

### Policy: regions and categories

```ts
import { CONSENT_REQUIRED_REGIONS, DEFAULT_CATEGORIES, createConsentController } from "@anvionixlabs/geo-consent"

const policy = {
  extraRegions: ["IN"],                       // or regions: [...CONSENT_REQUIRED_REGIONS, "US-CA"]
  requireConsentWhenUnknown: true,
  categories: [
    ...DEFAULT_CATEGORIES,                    // analytics → analytics_storage; ads → ad_storage, ad_user_data, ad_personalization
    { id: "functional", signals: ["functionality_storage", "personalization_storage"] },
  ],
}

export const consent = createConsentController({ domain: "example.com", cookies, gtmId, ...policy })
// and in <head>: <ConsentDefaults policy={policy} />
```

Each category is `{ id, signals, gpc? }`: `id` is its key in the stored choice (lowercase, digits, `_`); `signals`
are the Consent Mode signals it grants; `gpc: true` means Global Privacy Control declines it by default. A signal no
category owns is denied (for the four `ad_*` / `analytics_storage` signals) or left granted (`functionality_storage`,
`security_storage`). The choice always has `analytics` and `ads` (false when you don't offer them). Labels and
descriptions come from the messages (`categories.<id>`, below). Pass the same policy to `ConsentDefaults`.

## Usage in a Next.js app

### Head defaults (both surfaces)

```tsx
// app/[locale]/layout.tsx (a server component)
import { ConsentDefaults } from "@anvionixlabs/geo-consent/react"
import { GTM_ID } from "@/lib/consent"

export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <head>{GTM_ID && <ConsentDefaults />}</head>
      <body>
        {children}
        {GTM_ID && <Consent />}
      </body>
    </html>
  )
}
```

### Marketing site (static, on a Cloudflare Worker)

The Worker sets the location cookie on the pages it serves and answers `/__geo` for the rest (see "Geo" below); the
browser reads it with a geo store.

```tsx
"use client"
import { attributionCookie, landingAttribution, type ConsentChoice } from "@anvionixlabs/geo-consent"
import { createGeoStore } from "@anvionixlabs/geo-consent/geo"
import { consentDir, getConsentMessages } from "@anvionixlabs/geo-consent/messages"
import { ConsentBanner, ConsentProvider, useGeo } from "@anvionixlabs/geo-consent/react"
import "@anvionixlabs/geo-consent/styles.css"
import { consent, COOKIES } from "@/lib/consent"

const geoStore = createGeoStore({ cookie: COOKIES.geo, path: "/__geo" })
const landing = typeof window === "undefined" ? null : landingAttribution(new URL(window.location.href))

function storeAttribution(choice: ConsentChoice) {
  if (!landing) return
  const cookie = attributionCookie(landing, choice, {
    name: COOKIES.attribution,
    cookies: document.cookie,
    hostname: location.hostname,
    domain: "example.com",
    secure: location.protocol === "https:",
  })
  if (cookie) document.cookie = cookie
}

export function SiteConsent({ locale }: { locale: string }) {
  const geo = useGeo(geoStore)
  return (
    <ConsentProvider controller={consent} geo={geo} onConsent={storeAttribution}>
      <ConsentBanner messages={getConsentMessages(locale)} dir={consentDir(locale)} policyHref={`/${locale}/legal/cookies/`} />
    </ConsentProvider>
  )
}
```

### Dashboard (signed in, location from the API)

```tsx
"use client"
import { useQuery } from "@tanstack/react-query"
import { getConsentMessages } from "@anvionixlabs/geo-consent/messages"
import { ConsentBanner, ConsentProvider } from "@anvionixlabs/geo-consent/react"
import { consent } from "@/lib/consent"
import { bannerSlots } from "@/components/consent-slots"
import { shellQuery } from "@/lib/queries/shell"

export function DashboardConsent({ locale }: { locale: string }) {
  // Your API's reading of the request (Cloudflare's headers, else an IP database); never fetched just for this.
  const shell = useQuery({ ...shellQuery, enabled: false })
  const geo = shell.data ? (shell.data.geo ?? null) : shell.fetchStatus === "fetching" ? undefined : null
  return (
    <ConsentProvider controller={consent} geo={geo}>
      <ConsentBanner messages={getConsentMessages(locale)} policyHref="https://example.com/legal/privacy/" slots={bannerSlots} />
    </ConsentProvider>
  )
}
```

Pass `geo={undefined}` while the location is being found out (nothing happens yet) and `null` when it is unknown.
Server code reads the choice with `readConsent(cookieHeader, COOKIES.consent)?.choice`.

## Customise for your brand

Four levels, from least to most control.

### 1. CSS variables (with the ready-made look)

Import `@anvionixlabs/geo-consent/styles.css` (or link `dist/styles.css`) and set the custom properties on `:root` or any
ancestor. Light and dark follow `prefers-color-scheme`; `data-theme="light"` or `"dark"` on an ancestor (or the banner)
forces one. Positions use logical properties, so right-to-left pages mirror; reduced motion turns the animation off.
"Accept all" and "Reject all" share one look.

```css
:root {
  --consent-bg: #fffaf3;
  --consent-fg: #1f1300;
  --consent-muted: #f6ead8;
  --consent-accent: #c2410c;
  --consent-accent-fg: #ffffff;
  --consent-border: #ead7bb;
  --consent-radius: 16px;
  --consent-font: "Inter", system-ui, sans-serif;
  --consent-shadow: 0 12px 40px rgb(0 0 0 / 0.18);
  --consent-z: 1000;
  --consent-space: 18px;        /* the spacing unit */
  --consent-max-width: 420px;   /* the box's width */
}
```

Banner props for placement and hooks into your own CSS:

| Prop | Values |
| --- | --- |
| `position` | `bottom-right` (default), `bottom-left`, `bottom`, `top`, `center` (a modal with a backdrop) |
| `layout` | `box` (default, a card) or `bar` (full width along the edge) |
| `className` / `classNames` | Extra classes on the root / per part (`root`, `backdrop`, `logo`, `header`, `title`, `description`, `link`, `body`, `choices`, `toggle`, `actions`, `button`, `dialog`) |
| `showSettingsButton` | `false` hides "Settings" (the toggles then show only when "Cookie preferences" reopens it) |
| `logo` | Any node before the title, e.g. `<img src="/logo.svg" alt="Brand" />` |
| `preferences` | `inline` (default) or `dialog` (the toggles in the `Dialog` slot) |

Every part carries a `geo-consent-<part>` class (buttons also `geo-consent-button--accept|reject|choose|save`), so you
can write your own CSS instead of importing ours.

### 2. Slots: your design system's components

Pass your components for any part; the rest render as plain HTML. Each slot receives what it needs for
accessibility (`role`, `aria-labelledby`, `aria-modal`, `id`, `dir`) and a `className`; pass the props through.

```tsx
"use client"
import type { ConsentBannerSlots } from "@anvionixlabs/geo-consent/react"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Switch } from "@/components/ui/switch"

export const bannerSlots: Partial<ConsentBannerSlots> = {
  Root: ({ children, className: _ignored, ...props }) => <Card {...props} className="fixed end-4 bottom-4 z-50 w-80">{children}</Card>,
  Header: CardHeader,
  Title: ({ id, children }) => <CardTitle><h2 id={id}>{children}</h2></CardTitle>,
  Description: CardDescription,
  Link: ({ href, children }) => <a href={href} target="_blank" rel="noreferrer" className="underline">{children}</a>,
  Body: CardContent,
  Toggle: ({ id, label, ariaLabel, description, checked, onCheckedChange }) => (
    <div className="flex justify-between">
      <label htmlFor={id}>{label}</label>
      <Switch id={id} aria-label={ariaLabel} checked={checked} onCheckedChange={onCheckedChange} />
      {description && <p className="text-sm">{description}</p>}
    </div>
  ),
  // Reject and Accept must look the same: rejecting is as easy and as prominent as accepting.
  Button: ({ kind, onClick, children }) => (
    <Button variant={kind === "choose" || kind === "save" ? "outline" : "default"} onClick={onClick}>{children}</Button>
  ),
}
```

### 3. `renderPrompt`: draw the whole banner

The package still decides when it shows and what saving does; you draw everything.

```tsx
<ConsentBanner
  messages={messages}
  policyHref="/cookies"
  renderPrompt={({ messages, categories, draft, setCategory, choosing, setChoosing, save, acceptAll, rejectAll }) => (
    <MyBanner /* … */ />
  )}
/>
```

### 4. Headless: build your own UI with `useConsent()`

```tsx
import { useConsent } from "@anvionixlabs/geo-consent/react"

function MyConsent() {
  const { snapshot, categories, acceptAll, rejectAll, save, open, resolveGpcConflict } = useConsent()
  if (!snapshot?.bannerOpen) return null
  // snapshot: { geo, stored, choice, reopened, bannerOpen, gpc, gpcConflict }; save({ analytics: true, ads: false, … })
  // snapshot.gpcConflict (and not reopened): ask only "Keep advertising cookies on?", then resolveGpcConflict(true | false)
  return <MyDialog categories={categories} onAccept={acceptAll} onReject={rejectAll} onSave={save} />
}
```

Inside `<ConsentProvider controller={consent} geo={geo}>`. Outside React, the controller's `subscribe` /
`getSnapshot` give the same.

## Messages

```ts
import { consentDir, getConsentMessages } from "@anvionixlabs/geo-consent/messages"

getConsentMessages("pt-BR")                                  // Portuguese; unknown locales fall back to English
getConsentMessages("fr", { body: "Votre propre texte." })     // override any key for this locale
consentDir("ar")                                             // "rtl" (also he, fa, ur, …)

// Per-locale overrides and new locales: a catalogue, merged over the built-in language.
const catalog = {
  it: { title: "Cookie", body: "…", policy: "Informativa sui cookie", analytics: "Statistiche", analyticsLabel: "Cookie statistici",
        ads: "Pubblicità", adsLabel: "Cookie pubblicitari", reject: "Rifiuta tutto", choose: "Impostazioni",
        save: "Salva scelte", accept: "Accetta tutto", preferencesTitle: "Preferenze cookie" },
  fr: { reject: "Non merci" },
  "pt-br": { save: "Salvar" },                              // a full locale beats its language
}
getConsentMessages(locale, {}, catalog)
```

Keys: `title`, `body`, `policy`, `analytics`, `analyticsLabel`, `ads`, `adsLabel`, `reject`, `choose`, `save`,
`accept`, `preferencesTitle`, and `categories` for your own categories (and optional descriptions for analytics and
ads): `{ categories: { functional: { label: "Functional", ariaLabel: "Functional cookies", description: "…" } } }`.

**Adding a locale:** put a full entry (every key above) in the catalogue under its language code; a locale the
package doesn't ship starts from English, so any key you leave out shows in English. Right-to-left languages get
`dir="rtl"` from `consentDir`.

The default `body` mentions only language among remembered preferences; override it when your app keeps more
(currency, theme).

## Sites without React (WordPress, Shopify, static)

One `<script>` and the stylesheet, from a CDN (pin the version):

```html
<link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/@anvionixlabs/geo-consent@0.1.0/dist/styles.css">
<script src="https://cdn.jsdelivr.net/npm/@anvionixlabs/geo-consent@0.1.0/dist/geo-consent.global.js"></script>
<script>
  window.siteConsent = AnvionixGeoConsent.init({
    cookiePrefix: "xy",                 // xy_consent, xy_attr, xy_geo
    domain: "example.com",              // omit for host-only
    gtmId: "GTM-XXXX",                  // omit: no Google script
    // tagManager: "after-consent",     // default "always"
    policyHref: "/cookie-policy/",
    geoPath: "/__geo",                  // or geo: { country: "DE" } when the page knows; none = unknown (asks)
    position: "bottom",
    layout: "bar",
    logoUrl: "/logo.svg",
    // locale: "fr", messages: { accept: "OK" }, catalog: { … }, extraRegions: ["IN"], categories: [ … ]
  })
</script>
<a href="#" onclick="siteConsent.open(); return false">Cookie preferences</a>
```

(unpkg works the same: `https://unpkg.com/@anvionixlabs/geo-consent@0.1.0/dist/geo-consent.global.js`.)

Put the Consent Mode defaults before any Google tag. On a page you can't render on a server, load the small defaults
build (about 2 KB gzipped) first in `<head>`, with the same policy as `init`:

```html
<head>
  <script src="https://cdn.jsdelivr.net/npm/@anvionixlabs/geo-consent@0.5/dist/geo-consent.defaults.js"></script>
  <script>AnvionixGeoConsentDefaults.apply({ cookiePrefix: "xy", geoCookie: true /*, extraRegions: ["IN"] */ })</script>
  …
</head>
```

`geoCookie: true` also follows your server's location cookie (`xy_geo`), as `ConsentDefaults`' `geoCookie` does; leave
it out when nothing sets that cookie on the page. With a bundler, `applyConsentDefaults(policy, { geoCookie })` does
the same; `consentDefaultsScript()` gives it as an inline script for a server to render.

With a bundler but no React, `mountConsentBanner(controller, { messages, policyHref, … })` from
`@anvionixlabs/geo-consent/dom` draws the same banner (same classes, same `styles.css`).

### Google Tag Manager template

Prefer to set the defaults inside GTM? The
[Geo Consent GTM template](https://github.com/AnvionixLabs/geo-consent-gtm-template) sets the same region defaults
(with your extra regions, GPC and the unknown-region option) on the Consent Initialization trigger and applies the
stored choice from this package's cookie. With `policyVersion` or `geoCookie`, give the template the same policy version
and location cookie name; an installed copy from before 24 December 2026 needs updating in GTM first (Templates).

### Keeping a record of consents

To keep your own proof of consent, pass `record` to `consentResponse`. It is called once for every accepted post,
awaited before the answer, and a hook that fails never changes the answer or the cookie:

```ts
consentResponse(request, {
  ...CONSENT,
  record: (entry, request) => log.write({ ...entry, country: requestGeo(request, "vercel")?.country }),
})
// entry: { action: "set", choice: { analytics, ads }, gpc, policyVersion?, chosenAt, receivedAt } | { action: "clear", receivedAt }
```

The entry holds no personal data (no IP address, no user agent, no identifier); add only what your counsel asks for.
Together with `policyVersion` and a dated copy of each banner version, it shows which choices were made, when, and what
the banner said. It can't be tied to one visitor. The post comes from the browser, so treat the log as a record, not as
authenticated data (`chosenAt` is the visitor's clock, `receivedAt` yours), and rate-limit the route as any public one.

## Geo (Workers and servers)

```ts
// A Cloudflare Worker in front of the site
import { geoResponse, withGeo } from "@anvionixlabs/geo-consent/geo"

const GEO = { cookie: "xy_geo" }

export default {
  async fetch(request: Request, env: Env) {
    if (new URL(request.url).pathname === "/__geo") return geoResponse(request, GEO)
    return withGeo(request, await env.ASSETS.fetch(request), GEO)
  },
}
```

- `requestGeo(request, from?)`: by default Cloudflare's `request.cf.country` / `regionCode`, else the `CF-IPCountry` /
  `CF-Region-Code` headers (turn on "Add visitor location headers" for servers behind Cloudflare); `from: "vercel"` or
  `"cloudfront"` reads those hosts' headers instead. `null` for local runs, Tor (`T1`) and `XX`. `withGeo` and
  `geoResponse` take the same `from`.
- `withGeo`: adds the session cookie (`IN`, `CA-QC`; readable by the page, gone when the browser closes) only when the
  request doesn't already carry it, and marks such responses private so no shared cache mixes locations. Pages should
  vary on `Cookie`.
- `geoResponse`: the location as JSON (`{"country":"CA","region":"QC"}`, `{}` when unknown), `no-store`.
- `createGeoStore({ cookie, path })` (browser) + `useGeo(store)` (React): the cookie, else one call to `path`.

A static site on Workers that runs no script on its pages can run one on `/__geo` alone (`wrangler.jsonc`:
`"main": "./worker/index.ts"`, `"assets": { "binding": "ASSETS", "run_worker_first": ["/__geo"] }`); the page's geo
store calls it once and the answer sets the cookie for the rest of the visit.

```ts
// Vercel: proxy.ts (middleware.ts before Next 16)
import { NextResponse, type NextRequest } from "next/server"
import { cookieValue, geoSetCookie, geoValue, requestGeo } from "@anvionixlabs/geo-consent/geo"

export default function proxy(request: NextRequest) {
  const response = NextResponse.next()
  const geo = requestGeo(request, "vercel")
  if (geo && cookieValue(request.headers.get("cookie"), "xy_geo") !== geoValue(geo)) {
    response.headers.append("Set-Cookie", geoSetCookie("xy_geo", geo))
  }
  return response
}
```

- `toGeo(country, region)`: any host's country and subdivision codes checked; `null` for anything that isn't one.
- `geoSetCookie(name, geo)`: the `Set-Cookie` value for the location cookie, for servers and middleware.

## Troubleshooting

### Banner shows in a country outside the consent regions

The page doesn't know where the visitor is, so it treats the location as unknown and asks
(`requireConsentWhenUnknown`). Check, in order:

1. **The geo endpoint.** `curl https://<site>/__geo` should answer `{"country":"IN","region":"UP"}`. `{}` means the
   host passed no country (a Worker without the route, `T1`/`XX`, a local run); a 404 or an HTML page means the
   request never reached your Worker or route (on Workers, check `main` and `run_worker_first`).
2. **The cookie.** In the browser's dev tools, the location cookie (`<prefix>_geo`, e.g. `IN` or `CA-QC`) should be
   set after the first page or the `/__geo` call. Missing: the response didn't set it (check the `Set-Cookie`
   header with `curl -sI https://<site>/`), or the page reads another name than the server writes.
3. **The header.** On Vercel, `x-vercel-ip-country` is only on deployed requests (not `next dev`); behind Cloudflare,
   `CF-IPCountry` needs the proxy (orange cloud) on, and `CF-Region-Code` needs "Add visitor location headers".
4. **The geo you pass.** `geo={null}` means unknown (the banner asks everywhere); `undefined` means still finding out
   (nothing shows yet). Pass the store's value (`useGeo(store)`) or your API's reading.

A VPN or a privacy relay changes the country the host sees; test with a known one.

## Development

```sh
pnpm install
pnpm lint && pnpm typecheck && pnpm test:coverage && pnpm build
pnpm check:tests origin/main   # what CI asks of a pull request
```

CI (`.github/workflows/ci.yml`) runs the same on every pull request and push to `main`. A pull request must bring its
tests:

- new or changed code in `src/` comes with a change in `test/`;
- the tests run at least 90% of the new or changed lines;
- the package's coverage stays above the floor in `vitest.config.ts`.

The result is in the run's summary, with the browsable report as the `coverage` download (locally:
`coverage/index.html`). For a change that can't have a test, a maintainer adds the `no-tests-needed` label; it excuses
the first rule only. Dependabot opens one grouped pull
request a week for the package's own dependencies and the workflow actions.

## Maintenance

Built and maintained for Anvionix Labs' own apps, and open to everyone. Issues and pull requests are welcome; there is
no promise of support or response time. Versions follow [Semantic Versioning](https://semver.org/): breaking changes
only in a new major (or, before 1.0, a new minor), each listed in [CHANGELOG.md](CHANGELOG.md). Security issues: see
[SECURITY.md](SECURITY.md), never a public issue.

## Publishing

Releases go to npm as `@anvionixlabs/geo-consent` with provenance, from GitHub Actions with npm **trusted publishing**
(OIDC; no `NPM_TOKEN` anywhere).

### First publish (manual, once)

npm only lets you configure a trusted publisher for a package that already exists, so 0.1.0 is published by hand by an
owner of the `@anvionixlabs` npm scope:

```sh
pnpm login
pnpm --dir <repo> install && pnpm --dir <repo> build && pnpm --dir <repo> publish --access public
```

(`prepublishOnly` also runs lint, typecheck and tests. A local publish has no provenance; that's expected for the
first version.) Then on npmjs.com → the package → Settings → **Trusted publishing**: add GitHub Actions with
organization `AnvionixLabs`, repository `geo-consent`, workflow `publish.yml`, no environment. Optionally set "Require
two-factor authentication and disallow tokens".

### Every later release

1. Title each PR as a conventional commit (`feat: …`, `fix: …`, `feat!: …` for a breaking change). Release Drafter
   (`.github/release-drafter.yml`) labels it and keeps a draft GitHub Release of everything merged since the last
   version, with the next version worked out from the labels (feature → minor, fix → patch, breaking → major).
2. To ship, review the draft's notes and publish the release. Its tag (`v0.2.0`) is the version.
3. `.github/workflows/publish.yml` then sets `package.json` (and `src/version.ts`) to that version, runs lint,
   typecheck, tests and build, publishes with `--provenance`, and commits the version back to `main`.
   Nobody bumps the version by hand; the GitHub Releases are the changelog.

Apps pick the new version up through Dependabot (each app allows only this package there, daily).

## License

MIT © Anvionix Labs
