import images from "./device-image-data.json";

// Generic fallback for products without catalogue artwork, on transparent alpha.
export const FALLBACK_DEVICE_IMAGE =
  "data:image/svg+xml," +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" width="80" height="80" viewBox="0 0 80 80"><rect x="20" y="12" width="40" height="56" rx="9" fill="#e1e9f2" stroke="#52677f" stroke-width="2"/><rect x="28" y="22" width="24" height="23" rx="3" fill="#52677f"/><circle cx="40" cy="56" r="3" fill="#52677f"/></svg>',
  );

export const DEVICE_IMAGES: Record<string, string> = {
  ...images,
};

const resolvedImages: Record<string, string> = {};
const pendingImages = new Map<string, Promise<void>>();

export function deviceImage(group: string): string {
  const url = DEVICE_IMAGES[group];
  return resolvedImages[url] ?? FALLBACK_DEVICE_IMAGE;
}

export async function loadDeviceImages(groups: string[]): Promise<void> {
  await Promise.all(
    [
      ...new Set(groups.map((group) => DEVICE_IMAGES[group]).filter(Boolean)),
    ].map((url) => {
      if (resolvedImages[url]) return Promise.resolve();
      const pending = pendingImages.get(url);
      if (pending) return pending;
      const request = fetch(url)
        .then((response) => {
          if (!response.ok)
            throw new Error(`Unable to load Wiser device artwork: ${url}`);
          return response.blob();
        })
        .then(
          (blob) =>
            new Promise<string>((resolve, reject) => {
              const reader = new FileReader();
              reader.onload = () => resolve(String(reader.result));
              reader.onerror = () => reject(reader.error);
              reader.readAsDataURL(blob);
            }),
        )
        .then((image) => {
          resolvedImages[url] = image;
        })
        .catch(() => {
          // Retain offline/tint rendering if artwork is temporarily unavailable.
          // A later graph refresh will retry the original URL.
        })
        .then(() => {
          pendingImages.delete(url);
        });
      pendingImages.set(url, request);
      return request;
    }),
  );
}
