import { consentDefaultsScript, type ConsentDefaultsOptions } from "../gtm.js"
import type { PolicyInput } from "../policy.js"

/**
 * Google Consent Mode v2 defaults, inline in `<head>` so they run before any other script: granted,
 * then denied in the consent regions, with advertising denied everywhere when the browser sends
 * Global Privacy Control. A server component (no hooks); render it only with a GTM container, and
 * pass the same policy (regions, categories) as the controller. Pass `geoCookie` when your server
 * sets the location cookie on the page's response, so the defaults also follow your reading of the
 * location, not only Google's (see `ConsentDefaultsOptions`).
 */
export function ConsentDefaults({ policy, nonce, geoCookie }: { policy?: PolicyInput; nonce?: string } & ConsentDefaultsOptions) {
  // Built from the app's policy and cookie name, never user input.
  return <script id="consent-defaults" nonce={nonce} dangerouslySetInnerHTML={{ __html: consentDefaultsScript(policy, { geoCookie }) }} />
}
