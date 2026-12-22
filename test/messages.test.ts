// The seven-language copy (src/messages).
import { expect, test } from "vitest"

import { categoryMessages, CONSENT_LOCALES, consentDir, consentLocale, consentMessages, getConsentMessages } from "../src/messages/index.js"

test("every locale has every English key, none empty", () => {
  const keys = Object.keys(consentMessages.en).sort()
  for (const locale of CONSENT_LOCALES) {
    const messages = consentMessages[locale]
    expect(Object.keys(messages).sort()).toEqual(keys)
    for (const value of Object.values(messages)) if (typeof value === "string") expect(value.trim()).not.toBe("")
  }
})

test("regional and unknown locales fall back sensibly; Arabic is right-to-left", () => {
  expect(consentLocale("pt-BR")).toBe("pt")
  expect(consentLocale("zh_Hans")).toBe("zh")
  expect(consentLocale("de-AT")).toBe("de")
  expect(consentLocale("it")).toBe("en")
  expect(consentLocale(undefined)).toBe("en")
  expect(consentDir("ar")).toBe("rtl")
  expect(consentDir("ar-EG")).toBe("rtl")
  expect(consentDir("fr")).toBe("ltr")
})

test("an app overrides any message", () => {
  const messages = getConsentMessages("es", { body: "Texto propio." })
  expect(messages.body).toBe("Texto propio.")
  expect(messages.accept).toBe("Aceptar todo")
  expect(consentMessages.es.body).not.toBe("Texto propio.")
})

test("a catalogue adds a locale and changes one per locale; right-to-left beyond Arabic", () => {
  const catalog = { it: { title: "Cookie", accept: "Accetta tutto" }, "pt-br": { save: "Salvar" }, fr: { reject: "Non merci" } }
  const italian = getConsentMessages("it-CH", {}, catalog)
  expect(italian.accept).toBe("Accetta tutto")
  expect(italian.reject).toBe("Reject all")
  expect(getConsentMessages("pt-BR", {}, catalog).save).toBe("Salvar")
  expect(getConsentMessages("pt", {}, catalog).save).toBe("Salvar escolhas")
  expect(getConsentMessages("fr", { accept: "Oui" }, catalog)).toMatchObject({ reject: "Non merci", accept: "Oui" })
  expect(consentDir("he")).toBe("rtl")
  expect(consentDir("fa-IR")).toBe("rtl")
})

test("category text: built in for analytics and ads, from the messages for the rest", () => {
  const messages = getConsentMessages("en", { categories: { functional: { label: "Functional" }, ads: { label: "Ads", description: "Measure campaigns." } } })
  expect(categoryMessages(messages, "analytics")).toEqual({ label: "Analytics", ariaLabel: "Analytics cookies", description: undefined })
  expect(categoryMessages(messages, "ads")).toEqual({ label: "Ads", ariaLabel: "Ads", description: "Measure campaigns." })
  expect(categoryMessages(messages, "functional").label).toBe("Functional")
  expect(categoryMessages(messages, "other").label).toBe("other")
})
