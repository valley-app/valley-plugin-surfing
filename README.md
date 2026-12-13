# Surfing

Embedded browser: open websites as workspace tabs with isolated profiles, history and ad-blocking — and let the assistant drive pages (navigate, click, fill forms, screenshot).

Each website tab shows the site’s favicon as its tab icon, fetched by the plugin backend without cookies and redrawn as a small image; private tabs keep the profile icon. The toolbar holds Reload, the address field and a round profile switch that moves the tab to another profile, opens a private tab or edits the profile. The ⋯ menu adds the page to Favorites or the Reading list.

A private tab keeps nothing: no Timeline entries, and no cookies, cache or site storage beyond its own lifetime. The Incognito session lives in memory and is cleared when the last private tab closes and when the plugin starts. Its workspace tab only ever shows the label "Private tab", so no page title reaches Valley's saved workspace, and the assistant can neither list nor control private tabs.

Every profile has its own cookies, logins, Timeline, Favorites and Reading list, and always appears in the profile switcher. Two switches on each profile's page in Settings → Surfing → Profiles change how it behaves. **Private** makes the profile work like Incognito while keeping its Favorites and Reading list: no Timeline, a "Private tab" label, and cookies and site data held in memory until its last tab closes or the plugin starts. Turning it on asks first, because it clears the profile's saved cookies, site data, cache and Timeline; open tabs reload in the new session. **Agent** (on by default, always off for Incognito; the profile list tags such profiles `agent`, as it tags private ones `private`) decides whether the assistant may see and use the profile's tabs and logins: while it is off, the sidebar hides the Agent list for that profile, `browser_list_tabs` leaves its tabs out, and the tab tools and `browser_open_tab` refuse it with a message naming the switch. `browser_list_profiles` lists the profiles the assistant may use, and `browser_open_tab` takes an optional `profile` (name or id); without one, the tab opens in the active profile if allowed, else in the first allowed profile. `browser_list_tabs` names each tab's profile.

Profile icons are SVG files in the realm folder `.valley/assets/icons/surfing-icon/`. Surfing adds its built-in icons there when they are missing and never overwrites or deletes a file, so you can edit any icon or drop in your own `.svg`; it appears in the profile icon picker (which also opens the folder) and everywhere the profile is shown. The saved icon is the file name without `.svg`; a missing or unreadable file falls back to the built-in icon or the profile's first letter. Files are sanitized (shapes only, no scripts, links or styles) and limited to 256 KB each.

Favorites and the Reading list show each site's favicon and can be organized in nested folders: the icons beside the list tabs collapse or expand every folder, create a folder and add the current page (right-clicking the list also offers New folder); each row's ⋯ button (or a right click) renames, moves (through nested folder submenus) or removes it, and pages and folders also drag before, after or into a folder. The Timeline folds its groups one by one or all at once, deletes single entries or a whole group such as This afternoon or Last week, and records each visit with its own page title. Sidebar rows never show the full URL as a tooltip.

Web audio uses Valley’s shared media coordinator while its tab or URL file is open. Managed guests start muted and become audible only after the coordinator accepts playback. Readable HTML players expose confirmed transport controls and one-second position samples; state changes publish immediately. Players inside inaccessible frames or using Web Audio expose only native output muting, without claiming their internal timeline stopped. Closing the owning surface silences and destroys its guest, so web audio does not continue in the background. Lost command confirmations remain unknown and are never replayed automatically.

Open `.url` Internet shortcuts to view their saved HTTP(S) website. Edit the address and choose **Save URL** (or press Enter) to update the shortcut while preserving its other fields and line endings. **Reload file** discards the address draft and reads the latest file. Conflicting external edits are never overwritten.

Show a website inside a note with a `surfing` code block whose body is the address, or embed the address directly as `![[https://example.com]]` (needs SDK 8.20). Both draw the plain website in the active profile, load it once it scrolls into view and offer **Open in tab**. An optional `height: 520` line in the code block sets the height (120 to 2000 px, default 420). There are no site-specific players or providers.

```surfing
https://example.com
```

Open `.mhtml` and `.mht` archives as read-only offline pages with captured styles, images, and fonts. Scripts, forms, live links, frames, and network requests are disabled; links within the saved page remain usable. Resources missing from the archive remain unavailable.

Open `.har` files in a read-only HTTP request inspector. Search requests and select a row to inspect headers, cookies, query parameters, request payloads, captured text/JSON responses, and timings. Binary and uncaptured response bodies are identified without execution. Requests are never replayed.

The assistant tool `browser_fetch_url` fetches a URL and returns its readable content as Markdown. HTML is reduced to the main article with absolute links; JSON is pretty-printed and plain text passes through. Fetches run in the plugin backend without cookies or a profile; for a page that needs a login, the assistant opens it with `browser_open_tab` in the signed-in profile. HTTP is upgraded to HTTPS; private and local hosts are blocked. Responses are limited to 4 MiB, and at most 5 redirects are followed. Long results are paged with `maxChars` and `startIndex`, and a fetched page is reused for 10 minutes. With `render: true`, the page loads in one visible Surfing tab of a profile the assistant may use and is read after its scripts run. Every fetch appears live in the sidebar's **Agent** list, grouped by time like the Timeline (This evening, Yesterday, Last week, …) with the same collapsing and single, group and full delete; the newest 500 fetches are kept across restarts in the plugin cache, so clearing Surfing's cache in Settings empties the list. Select a row to open the page. The `surfing:fetch` command (`surfing fetch <url> [--max-chars N] [--start-index N]` in the CLI) is free under every guard preset. The visible-tab `surfing:fetch-rendered` command asks for confirmation under Recommended and is denied under Read-only.

Archive viewers reload after external file changes and provide **Reload file** for retrying failed or changed reads. Reads use temporary read-only realm storage grants and 512 KiB chunks. Files and expanded preview resources are limited to 64 MiB; MHTML parsing also limits nesting to 20 levels and MIME parts to 10,000. HAR lists show 100 requests per page. No archive content is written or uploaded.

This repository owns the plugin’s interface, behavior, dependencies, schemas, tests, translations, and compiled releases. It uses Valley manifest API 5 and the injected SDK 8 (raster tab icons need SDK 8.18; older hosts show the manifest icon).

This is an external plugin and is not bundled with Valley. An installed copy lives in the realm's `.valley/plugins/packages/github/surfing/` (installed from GitHub) or `.valley/plugins/packages/local/surfing/` (installed from a local package). Core and external installations run with the same sandbox, permissions, and SDK/IPC contract. Ordinary realm documents and saved plugin data (`.valley/plugins/data/surfing/`) keep their existing locations.

## Package

- `manifest.json`: readable English identity, version, and paired `author` / `authorUrl` arrays.
- `config.json`: runtime entry points, permissions, contributions, and storage declarations.
- `src/`: plugin interface and background engine.
- `assets/surfing-icon/`: the built-in profile icons, seeded into the realm's `.valley/assets/icons/surfing-icon/`.
- `src/wasm/`: the ad-block kernel in Rust on Brave's `adblock` crate (MPL-2.0), built to `runtime/assets/filters.wasm` and declared in `config.json` under `runtime.wasm`. Requires Valley 1.0.0 or later.
- `locales/`: English, German, Spanish, French, and Simplified Chinese catalogs.
- `tests/`: package-owned checks using the portable SDK testkit.
- `runtime/`: compiled installation artifact, including the package’s locale catalogs.
- `vendor/`: pinned SDK, testkit, and build-tool archives for independent development.

The package’s `manifest.name` and `manifest.description` catalog entries translate its identity, including while disabled. Missing translations fall back to this package’s English catalog. A plugin never falls back to Valley’s catalog or another plugin’s catalog.

## Development and releases

Use Node 24.19.0 and npm 11.17.0, and Rust from `rustup` (the toolchain pinned in `rust-toolchain.toml`) with binaryen's `wasm-opt` at the version plugin-tools names. From this repository, run:

```sh
npm ci
npm run check
```

The check validates types and package boundaries, runs the package tests, and rebuilds `runtime/`. It requires no Valley source checkout. Keep the rebuilt runtime, locale files, dependency lock, and vendored tools with each release. Increment the package and manifest versions together.

Valley release maintainers explicitly import the compiled artifact into the application’s `plugins.lock.json`; building Valley does not build or read this repository. All privileged work uses declared SDK capabilities, authenticated IPC, and explicit grants. Disabling or unloading the plugin releases its subscriptions and resources.

## Workflow integration

The backend explicitly registers its supported blocks through `registerWorkflowContribution`. Workflow calls the owning operations with their original authentication, cancellation, grants, revisions, and receipts. The catalogue publishes Draft-07 parameter and port contracts; credential administration and approval bypasses are excluded. Workflow availability is configured separately in Workflow → Plugins. Existing account, connection, and profile settings remain owned by this plugin.

Workflow output collections are explicit: `profiles.list` → `$.profiles`, `saved.list` → `$.pages`, `history.list` → `$.pages`. Selectors are relative to each execution item’s `json`. Profiles deliberately select their primary records; cleanup IDs and revisions remain metadata. Fetched page content remains one result.
