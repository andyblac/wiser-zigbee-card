import type { HomeAssistant } from "custom-card-helpers";

export async function errorMessage(
  hass: HomeAssistant | undefined,
  error: any,
  service: string,
  fallback = "",
): Promise<string> {
  // Keep English diagnostics separate from the language chosen for the interface.
  console.error("Wiser request failed", service, error?.cause || error);
  if (error?.translation_domain && error?.translation_key) {
    try {
      const loaded = await (hass as any)?.loadBackendTranslation?.(
        "exceptions",
        [error.translation_domain],
      );
      const key = `component.${error.translation_domain}.exceptions.${error.translation_key}.message`;
      const value = (typeof loaded === "function" ? loaded : hass?.localize)?.(
        key,
        error.translation_placeholders || {},
      );
      if (value && value !== key) return value;
    } catch (_error) {
      /* Preserve raw API details when translation loading fails. */
    }
  }
  const key = "ui.notification_toast.action_failed";
  const value = hass?.localize?.(key, { service });
  return (
    error?.message ||
    fallback ||
    (value && value !== key ? value : String(error))
  );
}
