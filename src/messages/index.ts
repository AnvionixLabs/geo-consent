/**
 * The banner's copy in seven languages (en, es, fr, de, pt, ar, zh), plain objects an app can override
 * key by key, per locale, and extend with new locales:
 *
 *   getConsentMessages("fr", { body: "…" })                       // one locale's override
 *   getConsentMessages(locale, {}, { it: { title: "Cookie", … } })  // a catalogue: new or changed locales
 *
 * Arabic (and any right-to-left language) is `rtl` (`consentDir`).
 */

/** A category's text; `ariaLabel` defaults to `label`, `description` shows under it when given. */
export type CategoryMessages = { label: string; ariaLabel?: string; description?: string }

export type ConsentMessages = {
  title: string
  body: string
  policy: string
  analytics: string
  analyticsLabel: string
  ads: string
  adsLabel: string
  reject: string
  choose: string
  save: string
  accept: string
  /** The preferences dialog's title (`preferences="dialog"`). */
  preferencesTitle: string
  /** The one-line question when Global Privacy Control conflicts with an earlier choice that allowed advertising. */
  gpcConflict: string
  /** Its answers: keep advertising on, or turn it off. */
  gpcKeep: string
  gpcTurnOff: string
  /** Text for an app's own categories (`functional`), and optional descriptions for analytics and ads. */
  categories?: Readonly<Record<string, CategoryMessages>>
}

export const CONSENT_LOCALES = ["en", "es", "fr", "de", "pt", "ar", "zh"] as const
export type ConsentLocale = (typeof CONSENT_LOCALES)[number]

export const consentMessages: Readonly<Record<ConsentLocale, Readonly<ConsentMessages>>> = {
  en: {
    title: "Cookies",
    body: "Cookies needed to sign in, keep you secure and remember your preferences (such as your language) are always on. With your permission we also use analytics and advertising cookies.",
    policy: "Cookie policy",
    analytics: "Analytics",
    analyticsLabel: "Analytics cookies",
    ads: "Advertising",
    adsLabel: "Advertising cookies",
    reject: "Reject all",
    choose: "Settings",
    save: "Save choices",
    accept: "Accept all",
    preferencesTitle: "Cookie preferences",
    gpcConflict: "Your browser asks sites not to use your data for advertising. Keep advertising cookies on?",
    gpcKeep: "Keep on",
    gpcTurnOff: "Turn off",
  },
  es: {
    title: "Cookies",
    body: "Las cookies necesarias para iniciar sesión, mantenerte seguro y recordar tus preferencias (como el idioma) están siempre activas. Con tu permiso, también usamos cookies de analítica y de publicidad.",
    policy: "Política de cookies",
    analytics: "Analítica",
    analyticsLabel: "Cookies de analítica",
    ads: "Publicidad",
    adsLabel: "Cookies de publicidad",
    reject: "Rechazar todo",
    choose: "Configuración",
    save: "Guardar opciones",
    accept: "Aceptar todo",
    preferencesTitle: "Preferencias de cookies",
    gpcConflict: "Tu navegador pide a los sitios que no usen tus datos para publicidad. ¿Mantener activadas las cookies de publicidad?",
    gpcKeep: "Mantener",
    gpcTurnOff: "Desactivar",
  },
  fr: {
    title: "Cookies",
    body: "Les cookies nécessaires pour vous connecter, vous protéger et mémoriser vos préférences (comme la langue) sont toujours actifs. Avec votre accord, nous utilisons aussi des cookies de mesure d’audience et de publicité.",
    policy: "Politique relative aux cookies",
    analytics: "Mesure d’audience",
    analyticsLabel: "Cookies de mesure d’audience",
    ads: "Publicité",
    adsLabel: "Cookies publicitaires",
    reject: "Tout refuser",
    choose: "Paramètres",
    save: "Enregistrer mes choix",
    accept: "Tout accepter",
    preferencesTitle: "Préférences en matière de cookies",
    gpcConflict: "Votre navigateur demande aux sites de ne pas utiliser vos données à des fins publicitaires. Garder les cookies publicitaires activés ?",
    gpcKeep: "Garder",
    gpcTurnOff: "Désactiver",
  },
  de: {
    title: "Cookies",
    body: "Cookies, die für die Anmeldung, Ihre Sicherheit und das Speichern Ihrer Einstellungen (etwa der Sprache) nötig sind, sind immer aktiv. Mit Ihrer Einwilligung verwenden wir außerdem Analyse- und Werbe-Cookies.",
    policy: "Cookie-Richtlinie",
    analytics: "Analyse",
    analyticsLabel: "Analyse-Cookies",
    ads: "Werbung",
    adsLabel: "Werbe-Cookies",
    reject: "Alle ablehnen",
    choose: "Einstellungen",
    save: "Auswahl speichern",
    accept: "Alle akzeptieren",
    preferencesTitle: "Cookie-Einstellungen",
    gpcConflict: "Ihr Browser bittet Websites, Ihre Daten nicht für Werbung zu nutzen. Werbe-Cookies aktiviert lassen?",
    gpcKeep: "Aktiviert lassen",
    gpcTurnOff: "Deaktivieren",
  },
  pt: {
    title: "Cookies",
    body: "Os cookies necessários para entrar, manter você seguro e lembrar as suas preferências (como o idioma) ficam sempre ativos. Com a sua permissão, também usamos cookies de análise e de publicidade.",
    policy: "Política de cookies",
    analytics: "Análise",
    analyticsLabel: "Cookies de análise",
    ads: "Publicidade",
    adsLabel: "Cookies de publicidade",
    reject: "Recusar tudo",
    choose: "Configurações",
    save: "Salvar escolhas",
    accept: "Aceitar tudo",
    preferencesTitle: "Preferências de cookies",
    gpcConflict: "O seu navegador pede aos sites que não usem os seus dados para publicidade. Manter os cookies de publicidade ativados?",
    gpcKeep: "Manter",
    gpcTurnOff: "Desativar",
  },
  ar: {
    title: "ملفات تعريف الارتباط",
    body: "ملفات تعريف الارتباط اللازمة لتسجيل الدخول والحفاظ على أمانك وتذكّر تفضيلاتك (مثل اللغة) مفعّلة دائمًا. وبإذنك نستخدم أيضًا ملفات تعريف ارتباط للتحليلات والإعلانات.",
    policy: "سياسة ملفات تعريف الارتباط",
    analytics: "التحليلات",
    analyticsLabel: "ملفات تعريف الارتباط للتحليلات",
    ads: "الإعلانات",
    adsLabel: "ملفات تعريف الارتباط للإعلانات",
    reject: "رفض الكل",
    choose: "الإعدادات",
    save: "حفظ الاختيارات",
    accept: "قبول الكل",
    preferencesTitle: "تفضيلات ملفات تعريف الارتباط",
    gpcConflict: "يطلب متصفحك من المواقع عدم استخدام بياناتك للإعلانات. هل تريد إبقاء ملفات تعريف الارتباط للإعلانات مفعّلة؟",
    gpcKeep: "إبقاء التفعيل",
    gpcTurnOff: "إيقاف",
  },
  zh: {
    title: "Cookie",
    body: "登录、保障您安全以及记住您偏好（如语言）所必需的 Cookie 始终开启。经您允许，我们还会使用分析和广告 Cookie。",
    policy: "Cookie 政策",
    analytics: "分析",
    analyticsLabel: "分析 Cookie",
    ads: "广告",
    adsLabel: "广告 Cookie",
    reject: "全部拒绝",
    choose: "设置",
    save: "保存选择",
    accept: "全部接受",
    preferencesTitle: "Cookie 偏好设置",
    gpcConflict: "您的浏览器要求网站不要将您的数据用于广告。是否保持广告 Cookie 开启？",
    gpcKeep: "保持开启",
    gpcTurnOff: "关闭",
  },
}

/** `pt-BR` → `pt`, `zh-Hans` → `zh`; English for anything else. */
export function consentLocale(locale: string | null | undefined): ConsentLocale {
  const base = baseLanguage(locale) as ConsentLocale
  return CONSENT_LOCALES.includes(base) ? base : "en"
}

function baseLanguage(locale: string | null | undefined): string {
  return (locale ?? "").toLowerCase().split(/[-_]/)[0] ?? ""
}

const RTL = ["ar", "he", "fa", "ur", "ps", "yi", "dv", "ckb", "sd", "ug"]

/** The text direction for a locale: `rtl` for Arabic, Hebrew, Persian, Urdu and the other right-to-left languages. */
export function consentDir(locale: string | null | undefined): "ltr" | "rtl" {
  return RTL.includes(baseLanguage(locale)) ? "rtl" : "ltr"
}

/** Per-locale messages an app adds or changes: `{ it: {…}, "pt-br": { accept: "…" } }`. */
export type ConsentCatalog = Readonly<Record<string, Partial<ConsentMessages>>>

/**
 * The messages for a locale: the built-in language (English for one the package doesn't ship),
 * then the catalogue's entry for the base language and for the full locale, then `overrides`.
 */
export function getConsentMessages(locale: string | null | undefined, overrides: Partial<ConsentMessages> = {}, catalog: ConsentCatalog = {}): ConsentMessages {
  const full = (locale ?? "").toLowerCase().replace("_", "-")
  const merged: ConsentMessages = {
    ...consentMessages[consentLocale(locale)],
    ...catalog[baseLanguage(locale)],
    ...(full && full !== baseLanguage(locale) ? catalog[full] : undefined),
    ...overrides,
  }
  return merged
}

/** A category's label, screen-reader label and description, from the messages. */
export function categoryMessages(messages: ConsentMessages, id: string): Required<Pick<CategoryMessages, "label" | "ariaLabel">> & { description?: string } {
  const own = messages.categories?.[id]
  const builtIn =
    id === "analytics" ? { label: messages.analytics, ariaLabel: messages.analyticsLabel } : id === "ads" ? { label: messages.ads, ariaLabel: messages.adsLabel } : { label: id, ariaLabel: id }
  const label = own?.label ?? builtIn.label
  return { label, ariaLabel: own?.ariaLabel ?? (own?.label ? own.label : builtIn.ariaLabel), description: own?.description }
}
