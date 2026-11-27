# Device artwork

Product artwork is maintained by the [Wiser integration](https://github.com/asantaga/wiserHomeAssistantPlatform/tree/dev/custom_components/wiser/frontend/images), shared across Wiser cards and panels. The integration owns the PNGs, source metadata (`SOURCES.json`), model-to-URL catalogue (`manifest.json`) and `scripts/prepare-device-images.py`. Artwork comes from Schneider Electric and Drayton Wiser product catalogues and remains the property of its respective owner; no redistribution licence is asserted. Images identify device categories and may depict a newer hardware generation.

This repository keeps only the image URLs in `src/device-image-data.json`. `npm run images` validates those URLs; it never embeds PNGs or requires local artwork. When the integration catalogue changes, update this mapping to the corresponding published URLs. Publish the integration assets before releasing a card that references new URLs.

Only models needed by the graph are fetched. The browser reuses the same URLs as other Wiser cards. Artwork is converted to data URIs in memory for SVG status filters, with concurrent requests and conversions shared across card instances.

The shared catalogue covers 19 device types using 18 PNGs. OnOffLight and LoadControl share the power-module image. Unknown types retain the small built-in generic SVG fallback with transparent surroundings.
