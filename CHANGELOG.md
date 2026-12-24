# Changelog

All notable changes to `@anvionixlabs/geo-consent`. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/); versions follow [Semantic Versioning](https://semver.org/).

From 0.1.1 on, each version's notes are its [GitHub Release](https://github.com/AnvionixLabs/geo-consent/releases),
drafted by Release Drafter from the merged pull requests.

## Unreleased

- **No tracking while the banner asks.** The controller sends a denied `gtag('consent', 'update', …)` whenever the
  banner is waiting for a choice, before GTM loads when the location cookie is already there. New optional
  `geoCookie` for `ConsentDefaults` / `consentDefaultsScript`: the head defaults also follow the app's own location
  cookie (denied when it needs consent or is missing), not only Google's reading.
- **`policyVersion`** (controller, script build): stored with each choice (`"pv"`); a choice under another version
  asks again where consent comes first. Its grants still count for a withdrawal.
- **`consentEvent`** (controller, script build): the name of a data layer event to push when a category is newly
  granted after GTM started, with `granted`, so GTM can fire tags that were held back. Off by default.
- **German** (`de`) messages. `ConsentLocale` gains `"de"`, and `de-*` visitors now get German, not English.
- **Withdrawal clears more cookies:** Meta, Microsoft Advertising, LinkedIn, Reddit and TikTok first-party cookies.
- **`requestGeo(request, from)`**, and `from` on `withGeo` / `geoResponse`: `"vercel"` and `"cloudfront"`.
- **Head defaults for pages without a server:** `dist/geo-consent.defaults.js` (`AnvionixGeoConsentDefaults.apply`,
  about 2 KB gzipped, package export `./defaults`) and `applyConsentDefaults` send the same defaults as
  `ConsentDefaults`, at runtime, with the same `geoCookie` option.
- **Consent records:** `consentResponse`'s new `record` hook gets each accepted choice (or clear) with its policy
  version and times, no personal data, for the app's own log.
- The `policy.ts` overview now says what the default `tagManager: "always"` does (Consent Mode "advanced").

- **The server sets the consent cookie, so Safari keeps the choice past 7 days.** Safari caps cookies written by
  script at 7 days. New `consentEndpoint` option (controller, script build): after every write of the consent cookie
  the page also posts its value there (same-origin, fire-and-forget). New `@anvionixlabs/geo-consent/server` with
  `consentResponse(request, { cookie, domain, maxAge })` for Workers and Fetch API servers (POST only, same-origin
  only, value validated and rebuilt) and `consentOutcome` for other servers. New `controller.clear()` (also in
  `useConsent()`) forgets the choice and deletes the server cookie; new `consentValue`. See the README's "Safari and
  cookie lifetime".
- **Global Privacy Control wins over an earlier grant (breaking).** A visitor who granted advertising before turning
  on GPC no longer keeps ads on: the `gpc` categories are off (the consent update denies the `ad_*` signals) and the
  banner asks once, in all six languages, "Keep advertising cookies on?" with Turn off / Keep on. A choice made with
  GPC on is respected. See the README's new Precedence section.
  - The consent cookie records `gpc` (whether GPC was on when the visitor chose); older cookies read as `false`.
    `Consent` gains `gpc`; `consentCookie` takes a `gpc` option; `gpc` is no longer a valid category id.
  - `choiceInForce` and `showBanner` take the stored choice as `{ choice, gpc }` (`StoredChoice`, a `Consent` fits);
    `showBanner` takes the GPC flag before the policy. New `gpcConflict` and `storedInForce`.
  - Controller: `snapshot.gpcConflict` and `resolveGpcConflict(keep)`; `useConsent()` exposes both; the React and
    DOM banners (and the script build) show the conflict; new messages `gpcConflict`, `gpcKeep`, `gpcTurnOff`; button
    kinds `keep` and `turn-off`.
  - The demo keeps the stored choice when GPC is toggled, to show the conflict.
- **`tagManager` option** (`"always" | "after-consent"`, default `"always"`): Google Tag Manager now loads on every
  page, right after the Consent Mode defaults (and a stored choice's update), so tags that need no consent run for
  every visitor; consent-needing tags are gated inside GTM. `"after-consent"` keeps the 0.1.0 behaviour (GTM only once
  something is granted). The consent update and the cookie cleanup on withdrawal are unchanged.

## 0.1.0 (2026-12-12)

First release, extracted from Festtide's consent code so every Anvionix Labs app shares one implementation, and open to
anyone who wants region-aware consent.

- **Core** (`@anvionixlabs/geo-consent`): consent regions (EEA, UK, Switzerland, Quebec; India listed as the next one,
  waiting for the DPDP Act's consent duties), Global Privacy Control, a configurable policy (`regions` /
  `extraRegions`, `requireConsentWhenUnknown`, `categories` mapped to Consent Mode signals, e.g. a `functional`
  category), the consent cookie with app-chosen names (`cookieNames(prefix)`), Consent Mode v2 defaults by region and
  update signals, `choiceInForce` / `acceptAll` / `rejectAll` / `isRevoke`, the Google Tag Manager loader (container
  id passed in), ad attribution under consent, and `createConsentController` (apply, save, withdraw with a hook, clear
  tracking cookies).
- **React** (`/react`): `ConsentProvider`, headless `useConsent()`, `ConsentBanner` (slots for your components,
  `position`, `layout`, `className` / `classNames`, `showSettingsButton`, `logo`, inline or dialog preferences,
  `renderPrompt`), the `ConsentDefaults` head script, `useGeo`.
- **Styles** (`/styles.css`): an optional plain-CSS look driven by `--consent-*` custom properties; light and dark
  (system or `data-theme`), right-to-left, reduced motion, equal-weight Accept and Reject.
- **Without React**: `/dom` (`mountConsentBanner`) and the `<script>` build `dist/geo-consent.global.js`
  (`AnvionixGeoConsent.init({...})`), for WordPress, Shopify and static sites.
- **Messages** (`/messages`): banner copy in English, Spanish, French, Portuguese, Arabic (right-to-left) and Chinese;
  every string overridable per locale, new locales through a catalogue, category labels and descriptions.
- **Geo** (`/geo`): Cloudflare location from `request.cf` or the `CF-IPCountry` / `CF-Region-Code` headers, the
  location cookie and JSON route for Workers, and a browser store.
