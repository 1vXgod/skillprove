import { en, type Messages } from "./messages/en";
import { sq } from "./messages/sq";

export type { Messages };

export const LOCALES = ["sq", "en"] as const;
export type Locale = (typeof LOCALES)[number];
export const DEFAULT_LOCALE: Locale = "sq";
export const LOCALE_STORAGE_KEY = "sp-locale";

/** Kosovo defaults. Intl tags use the country so formats follow local conventions. */
export const REGION = {
  country: "XK",
  currency: "EUR",
  phonePrefix: "+383",
  timeZone: "Europe/Belgrade",
} as const;

const INTL_TAGS: Record<Locale, string> = { sq: "sq-XK", en: "en-GB" };
const MESSAGES: Record<Locale, Messages> = { sq, en };

export function parseLocale(value: unknown): Locale {
  return LOCALES.find((locale) => locale === value) ?? DEFAULT_LOCALE;
}

type Join<K, P> = K extends string ? (P extends string ? `${K}.${P}` : never) : never;
/** Every dot path to a string, such as "nav.account". */
export type MessageKey<T = Messages> = {
  [K in keyof T]: T[K] extends string ? K & string : Join<K, MessageKey<T[K]>>;
}[keyof T];

export type MessageParams = Record<string, string | number>;
export type Translate = (key: MessageKey, params?: MessageParams) => string;

function lookup(messages: Messages, key: string): string {
  let node: unknown = messages;
  for (const part of key.split(".")) {
    node = typeof node === "object" && node !== null ? (Reflect.get(node, part) as unknown) : undefined;
  }
  // The key type makes a miss impossible at compile time; at runtime fall back to the key itself.
  return typeof node === "string" ? node : key;
}

export function createTranslator(locale: Locale): Translate {
  const messages = MESSAGES[locale];
  return (key, params) => {
    const text = lookup(messages, key);
    if (!params) return text;
    return text.replace(/\{(\w+)\}/g, (match, name: string) => (name in params ? String(params[name]) : match));
  };
}

export function getMessages(locale: Locale): Messages {
  return MESSAGES[locale];
}

/** "long" is "29 November 2026"; "monthYear" is "Nov 2026", for experience and education dates. */
export type DateStyle = "long" | "monthYear";

/*
 * CLDR's Albanian month names. Chrome and some phones ship trimmed locale data without them and
 * print "29 M11 2026", so Albanian dates are built here instead of by Intl.
 */
const SQ_MONTHS = ["janar", "shkurt", "mars", "prill", "maj", "qershor", "korrik", "gusht", "shtator", "tetor", "nëntor", "dhjetor"] as const;
const SQ_MONTHS_SHORT = ["jan", "shk", "mar", "pri", "maj", "qer", "korr", "gush", "sht", "tet", "nën", "dhj"] as const;

/** The day, month and year in Kosovo. Numeric parts exist in every Intl runtime. Throws for an invalid date, as Intl does. */
function kosovoDateParts(date: Date) {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: REGION.timeZone, year: "numeric", month: "numeric", day: "numeric" }).formatToParts(date);
  const part = (type: Intl.DateTimeFormatPartTypes) => Number(parts.find((p) => p.type === type)?.value);
  return { year: part("year"), month: part("month"), day: part("day") };
}

export function formatDate(locale: Locale, date: Date, style: DateStyle = "long") {
  if (locale === "sq") {
    const { year, month, day } = kosovoDateParts(date);
    return style === "long" ? `${day} ${SQ_MONTHS[month - 1]} ${year}` : `${SQ_MONTHS_SHORT[month - 1]} ${year}`;
  }
  const options: Intl.DateTimeFormatOptions = style === "long" ? { dateStyle: "long" } : { year: "numeric", month: "short" };
  return new Intl.DateTimeFormat(INTL_TAGS[locale], { timeZone: REGION.timeZone, ...options }).format(date);
}

export function formatNumber(locale: Locale, value: number, options?: Intl.NumberFormatOptions) {
  return new Intl.NumberFormat(INTL_TAGS[locale], options).format(value);
}

export function formatCurrency(locale: Locale, amount: number) {
  return new Intl.NumberFormat(INTL_TAGS[locale], { style: "currency", currency: REGION.currency }).format(amount);
}

/** Up to two initials, first and last name, so "Arta Krasniqi" becomes "AK". Used by avatars. */
export function initials(name: string): string {
  // Only words that start with a letter, so a suffix such as "(demo)" or "-" never becomes an initial.
  const parts = name.trim().split(/\s+/).filter((part) => /^\p{L}/u.test(part));
  const letters = parts.length > 1 ? [parts[0], parts[parts.length - 1]] : parts;
  return letters.map((part) => part?.[0] ?? "").join("").toLocaleUpperCase();
}

/** Formats a Kosovo number such as 044123456 or +38344123456 as "+383 44 123 456". */
export function formatPhone(value: string): string {
  const digits = value.replace(/\D/g, "");
  const national = digits.startsWith("383") ? digits.slice(3) : digits.replace(/^0/, "");
  if (national.length !== 8) return value;
  return `${REGION.phonePrefix} ${national.slice(0, 2)} ${national.slice(2, 5)} ${national.slice(5)}`;
}
