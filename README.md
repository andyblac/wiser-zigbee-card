# Wiser Zigbee Card

An interactive Zigbee network map for the [wiserHomeAssistantPlatform](https://github.com/asantaga/wiserHomeAssistantPlatform) integration. See how devices connect to your hub and repeaters, inspect signal quality, and arrange the map to suit your dashboard.

![Wiser Zigbee network showing the Home Assistant connection, area groups, device images and signal-coloured links](https://raw.githubusercontent.com/wiki/andyblac/wiser-zigbee-card/images/network-overview.png)

- Real device connections with product images, signal colours and optional link labels.
- Horizontal, Vertical and Pie layouts, with optional Home Assistant area grouping.
- Device details, zoom controls and a magnifying glass for exploring larger networks.
- Saved layouts shared through dashboard configuration, plus toolbar Copy/Paste for card and panel settings.
- Native Home Assistant controls and theme support, with 12 supported locales: English (US/GB), Danish, Dutch, Finnish, French, German, Hungarian, Norwegian Bokmål, Portuguese, Spanish and Swedish.

## Getting started

Release versions of Wiser Zigbee Card are included with the [wiserHomeAssistantPlatform](https://github.com/asantaga/wiserHomeAssistantPlatform) integration. Install or update the integration to receive the bundled card; no separate card installation is needed.

You need a configured Wiser integration. Each card displays one hub; add separate cards for additional hubs.

Add **Wiser Zigbee Card** to your dashboard and select **Wiser Hub** in the visual editor.

## Documentation

The [wiki](https://github.com/andyblac/wiser-zigbee-card/wiki) contains the full documentation:

- [Sidebar panel](https://github.com/andyblac/wiser-zigbee-card/wiki/Sidebar-panel) — hub tabs and panel settings.
- [Configuration](https://github.com/andyblac/wiser-zigbee-card/wiki/Configuration) — editor options and YAML examples.
- [Using the map](https://github.com/andyblac/wiser-zigbee-card/wiki/Using-the-map) — toolbar, gestures, device details and signal colours.
- [Areas and layouts](https://github.com/andyblac/wiser-zigbee-card/wiki/Areas-and-layouts) — grouping, orientation and map sizing.
- [Saving layouts](https://github.com/andyblac/wiser-zigbee-card/wiki/Saving-layouts) — saving and transferring card and panel settings.
- [Troubleshooting](https://github.com/andyblac/wiser-zigbee-card/wiki/Troubleshooting) — help with loading, device details and saved layouts.
- [Development](https://github.com/andyblac/wiser-zigbee-card/wiki/Development) — building, testing and running the demo.

Product images are shared with the other Wiser cards and served by the Wiser integration from `/wiser/images/`. See [ASSETS.md](ASSETS.md) for image sources and device coverage.

Originally created by [Mark Parker (@msp1974)](https://github.com/msp1974).

## Feedback

[Report a bug](https://github.com/andyblac/wiser-zigbee-card/issues) or [share ideas and ask questions](https://github.com/andyblac/wiser-zigbee-card/discussions).

Device artwork requires a Wiser integration release containing the shared image catalogue (issue #841). Under **UI options**, **Pre-cache resource images** is disabled by default, so artwork loads only when needed. Enable it on an active Wiser hub to download shared artwork in advance, then reload the browser. Cards use identical image URLs so the browser can reuse cached downloads.

## Build commands

Run from this repository with Node dependencies already installed:

```sh
node scripts/build.mjs --dev
node scripts/build.mjs --release
```

The dev command advances the development version; the release command prepares
its final release version. `npm run build:dev` and `npm run build:release` call
these same scripts. Builds use the existing Rollup configuration and versioning.
