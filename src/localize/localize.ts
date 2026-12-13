import { formatNumber, NumberFormat, TimeFormat } from "custom-card-helpers";
import enUS from "./languages/en-US.json";
import enGB from "./languages/en-GB.json";
import de from "./languages/de.json";
import fr from "./languages/fr.json";
import hu from "./languages/hu.json";
import da from "./languages/da.json";
import es from "./languages/es.json";
import fi from "./languages/fi.json";
import nb from "./languages/nb.json";
import nl from "./languages/nl.json";
import pt from "./languages/pt.json";
import sv from "./languages/sv.json";

export interface TranslationContext {
  language?: string;
  locale?: { language?: string; number_format?: NumberFormat };
  connection?: object;
  loadFragmentTranslation?: (
    fragment: string,
  ) => Promise<NativeLocalize | void>;
  loadBackendTranslation?: (
    category: string,
    integrations: string[],
  ) => Promise<NativeLocalize | void>;
  localize?: (key: string, ...args: any[]) => string | undefined;
}
export type SupportedLanguage = keyof typeof languages;
const languages = {
  "en-US": enUS,
  "en-GB": enGB,
  de,
  fr,
  hu,
  da,
  es,
  fi,
  nb,
  nl,
  pt,
  sv,
} satisfies Record<string, Record<string, string>>;
// Core and Lovelace labels are owned by HA; no local copies.
const nativeKeys: Record<string, string> = {
  "panel.menu": "ui.sidebar.sidebar_toggle",
  "panel.cancel": "ui.common.cancel",
  "panel.retry": "ui.panel.app.retry",
  "common.copy": "ui.common.copy",
  "common.paste": "ui.panel.lovelace.editor.card.generic.paste",
  "editor.theme_mode": "ui.panel.lovelace.editor.card.map.theme_mode",
  "editor.theme_auto": "ui.panel.lovelace.editor.card.map.theme_modes.auto",
  "editor.theme_dark": "ui.panel.lovelace.editor.card.map.theme_modes.dark",
  "editor.theme_light": "ui.panel.lovelace.editor.card.map.theme_modes.light",
  "common.copied": "ui.common.copied",
  "common.saved": "ui.common.successfully_saved",
  "editor.icons":
    "ui.panel.lovelace.editor.features.types.climate-preset-modes.style_list.icons",
  "editor.pie":
    "ui.panel.lovelace.editor.card.energy-devices-graph.mode_options.pie",
  "common.invalid_configuration":
    "ui.panel.lovelace.editor.condition-editor.visibility_status.invalid.headline",
  "editor.none": "ui.common.none",
  "editor.area": "ui.panel.lovelace.editor.card.area.name",
  "common.refresh": "ui.common.refresh",
  "common.close": "ui.common.close",
  "common.save": "ui.common.save",
  "common.title": "ui.panel.lovelace.editor.card.generic.title",
  "common.loading": "ui.common.loading",
  "editor.horizontal":
    "ui.panel.lovelace.editor.card.tile.content_layout_options.horizontal",
  "editor.vertical":
    "ui.panel.lovelace.editor.card.tile.content_layout_options.vertical",
  "signal.unknown": "state.default.unknown",
  "signal.online": "component.wiser.entity.sensor.signal.state.online",
  "signal.no_signal": "component.wiser.entity.sensor.signal.state.no_signal",
  "signal.poor": "component.wiser.entity.sensor.signal.state.poor",
  "signal.medium": "component.wiser.entity.sensor.signal.state.medium",
  "signal.good": "component.wiser.entity.sensor.signal.state.good",
  "signal.very_good": "component.wiser.entity.sensor.signal.state.very_good",
};
// These settings-panel translations may not be loaded on a dashboard.
// Keep local text only for these known gaps and card-specific wording.
const optionalNativeKeys: Record<string, string> = {
  "zigbee.type": "ui.panel.config.zha.visualization.device_type",
  "card.unassigned_area": "ui.panel.config.automation.editor.unassigned",
  "common.version": "ui.panel.config.zwave_js.visualization.version",
  "card.empty": "ui.panel.config.zha.groups.no_devices_found",
  "card.unknown_device":
    "ui.panel.config.integrations.config_entry.unknown_via_device",
  "signal.connected": "ui.panel.config.serial.connected",
  "signal.offline": "ui.panel.config.zha.configuration_page.status_offline",
  "network.wifi_quality": "ui.panel.config.network.supervisor.signal_strength",
  "network.ip": "ui.panel.config.network.supervisor.ip",
};
// Keep fragment loading aligned with every native key used by the card/editor.
export const requiredTranslationFragments = [
  ...new Set(
    Object.values({ ...nativeKeys, ...optionalNativeKeys })
      .map((key) => /^ui\.panel\.([^.]+)\./.exec(key)?.[1])
      // ui.panel.app belongs to the core frontend catalogue, not a lazy panel fragment.
      .filter(
        (fragment): fragment is string => !!fragment && fragment !== "app",
      ),
  ),
];

type NativeLocalize = (key: string, ...args: any[]) => string | undefined;
interface TranslationLoad {
  promise?: Promise<void>;
  localizers: NativeLocalize[];
}
const translationLoads = new WeakMap<object, Map<string, TranslationLoad>>();
const translationContexts = new WeakMap<object, object>();
const translatedLanguages = new WeakMap<NativeLocalize, string>();
const localizerContexts = new WeakMap<NativeLocalize, object>();
const translationLanguage = (hass: TranslationContext) =>
  hass.locale?.language || hass.language || "en-US";
const translationContext = (hass: TranslationContext) =>
  hass.connection ||
  translationContexts.get(hass) ||
  (hass.localize && localizerContexts.get(hass.localize)) ||
  hass;

/** Share native resources between standalone cards, editors and the panel. */
export function ensureTranslations(
  hass?: TranslationContext,
): Promise<void> | undefined {
  if (!hass || (!hass.loadFragmentTranslation && !hass.loadBackendTranslation))
    return undefined;
  const context = translationContext(hass);
  let entries = translationLoads.get(context);
  if (!entries) translationLoads.set(context, (entries = new Map()));
  const language = translationLanguage(hass);
  let entry = entries.get(language);
  if (entry?.promise) return entry.promise;
  entry = { localizers: [] };
  entries.set(language, entry);
  const current = entry;
  current.promise = (async () => {
    // Retain each returned localizer: HA may publish its new context on a later update.
    const requests: Promise<NativeLocalize | void>[] = [];
    if (hass.loadFragmentTranslation) {
      requests.push(
        ...requiredTranslationFragments.map((fragment) =>
          Promise.resolve().then(() => hass.loadFragmentTranslation!(fragment)),
        ),
      );
    }
    // Wiser owns these protocol states in its HA entity translations, not the card.
    if (hass.loadBackendTranslation) {
      requests.push(
        Promise.resolve().then(() =>
          hass.loadBackendTranslation!("entity", ["wiser"]),
        ),
      );
    }
    const results = await Promise.all(requests);
    current.localizers = results.filter(
      (value): value is NativeLocalize => typeof value === "function",
    );
  })().catch((error) => {
    current.promise = undefined;
    throw error;
  });
  return current.promise;
}

function nativeText(
  hass: TranslationContext | undefined,
  key: string,
  ...args: any[]
): string | undefined {
  // A copied HA context may temporarily retain our wrapper from another language.
  const wrapperLanguage =
    hass?.localize && translatedLanguages.get(hass.localize);
  const direct =
    !hass || (wrapperLanguage && wrapperLanguage !== translationLanguage(hass))
      ? undefined
      : hass.localize?.(key, ...args);
  if (direct && direct !== key) return direct;
  if (!hass) return undefined;
  const entry = translationLoads
    .get(translationContext(hass))
    ?.get(translationLanguage(hass));
  for (const localize of entry?.localizers || []) {
    const value = localize(key, ...args);
    if (value && value !== key) return value;
  }
  return undefined;
}

/** Refresh Lit hosts without losing earlier fragments or creating another load context. */
export function withTranslations<T extends TranslationContext>(hass: T): T {
  const translated = {
    ...hass,
    localize: (key: string, ...args: any[]) => nativeText(hass, key, ...args),
  };
  translationContexts.set(translated, translationContext(hass));
  translatedLanguages.set(translated.localize, translationLanguage(hass));
  localizerContexts.set(translated.localize, translationContext(hass));
  return translated;
}

export function languageFor(hass?: TranslationContext): SupportedLanguage {
  const language = (
    hass?.locale?.language ||
    hass?.language ||
    (typeof document !== "undefined" ? document.documentElement.lang : "") ||
    "en-US"
  )
    .replace(/_/g, "-")
    .toLowerCase();
  if (language === "en-gb") return "en-GB";
  const base = language.split("-")[0];
  if (base === "no") return "nb";
  if (Object.prototype.hasOwnProperty.call(languages, base))
    return base as SupportedLanguage;
  return "en-US";
}
export function localize(
  key: string,
  hass?: TranslationContext,
  values: Record<string, string | number> = {},
): string {
  const language = languageFor(hass);
  let translated: string | undefined;
  const nativeKey = nativeKeys[key] || optionalNativeKeys[key];
  if (nativeKey) {
    const result = nativeText(hass, nativeKey);
    if (result && result !== nativeKey) translated = result;
    if (nativeKeys[key]) return translated ?? "";
  }
  translated ||=
    (languages[language] as Record<string, string>)[key] ||
    enUS[key as keyof typeof enUS] ||
    key;
  return translated.replace(/\{(\w+)\}/g, (token, name) =>
    String(values[name] ?? token),
  );
}
/** Use HA-compatible number formatting without maintaining locale rules here. */
export function formatNumberForHass(
  hass: TranslationContext | undefined,
  value: number,
  options: Intl.NumberFormatOptions = {},
): string {
  const locale = {
    language: hass?.locale?.language || hass?.language || languageFor(hass),
    number_format: hass?.locale?.number_format ?? NumberFormat.language,
    time_format: TimeFormat.system,
  };
  // HA's no-format mode bypasses Intl; preserve percentage scaling and its unit.
  if (
    locale.number_format === NumberFormat.none &&
    options.style === "percent"
  ) {
    return (
      formatNumber(value * 100, locale, { ...options, style: "decimal" }) + "%"
    );
  }
  return formatNumber(value, locale, options);
}

export function localizeCount(
  kind: "devices" | "connections",
  count: number,
  hass?: TranslationContext,
): string {
  const language = languageFor(hass);
  const plural =
    new Intl.PluralRules(language).select(count) === "one" ? "one" : "other";
  return localize(`card.${kind}_${plural}`, hass, {
    count: formatNumberForHass(hass, count),
  });
}
// Preserve the reported Wiser category; native translations only replace its wording,
// never reclassify quality (for example Poor must not become Offline).
export function localizeSignal(
  label: string,
  hass?: TranslationContext,
): string {
  if (!label) return localize("signal.connected", hass);
  const match = label.match(/^([a-z\s_-]+?)(\s*\([\d.,]+%\))?$/i);
  if (!match) return label;
  const key = (
    {
      connected: "connected",
      online: "online",
      offline: "offline",
      nosignal: "no_signal",
      verygood: "very_good",
      good: "good",
      poor: "poor",
      medium: "medium",
      unknown: "unknown",
    } as Record<string, string>
  )[match[1].replace(/[\s_-]/g, "").toLowerCase()];
  const percentage = signalPercentage(label, hass, false);
  const suffix = percentage === undefined ? match[2] || "" : ` (${percentage})`;
  return key ? (localize(`signal.${key}`, hass) || match[1]) + suffix : label;
}

function signalPercentage(
  label: string,
  hass?: TranslationContext,
  compact = true,
): string | undefined {
  const percent = label.match(/\(([\d.,]+)%\)\s*$/);
  if (!percent) return undefined;
  const value = Number(percent[1].replace(",", "."));
  if (!Number.isFinite(value) || value < 0 || value > 100) return undefined;
  return formatNumberForHass(hass, value / 100, {
    style: "percent",
    // Detailed labels retain reported precision; compact badges use one decimal.
    maximumFractionDigits: compact
      ? 1
      : Math.min(20, percent[1].split(/[.,]/)[1]?.length || 0),
  });
}

export function compactSignal(
  label: string,
  hass?: TranslationContext,
): string {
  return signalPercentage(label, hass) ?? localizeSignal(label, hass);
}
