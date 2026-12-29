<p align="center">
  <img src="gallery/icon.svg" width="80" height="80" alt="">
</p>

<h1 align="center">Surfing</h1>

<p align="center">
  Browse the web in Valley tabs, keep favorites, a reading list and a timeline for each profile, and show live websites inside your notes.
</p>

<p align="center">
  <a href="https://github.com/valley-app"><img src="https://img.shields.io/badge/Valley-plugin-4163e4" alt="Valley plugin"></a>
  <a href="manifest.json"><img src="https://img.shields.io/badge/dynamic/json?url=https%3A%2F%2Fraw.githubusercontent.com%2Fvalley-app%2Fvalley-plugin-surfing%2Fmain%2Fmanifest.json&query=%24.version&label=version&color=4163e4" alt="Version"></a>
  <a href="LICENSE"><img src="https://img.shields.io/github/license/valley-app/valley-plugin-surfing?color=4163e4" alt="License"></a>
</p>

<p align="center">
  <a href="https://github.com/valley-app"><img src="https://github.com/valley-app.png?size=56" width="28" height="28" alt="" align="center"></a>&nbsp;
  A plugin for <a href="https://github.com/valley-app">Valley</a> by <a href="https://github.com/valley-app">valley</a>
</p>

<br>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="gallery/dark/browse.png">
  <img src="gallery/light/browse.png" alt="A website open in a Valley tab beside the Favorites list in the left sidebar, with saved pages in nested folders and their site icons">
</picture>


## Websites in Valley tabs

Open any address in a Valley tab with **Reload**, an address field that also searches, and a profile switch. **Favorites** and the **Reading list** keep each site's icon and sort into nested folders; drag pages and folders to reorder them, or add the current page from the tab's ⋯ menu.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="gallery/dark/timeline.png">
  <img src="gallery/light/timeline.png" alt="The Timeline in the left sidebar, visits grouped into This evening, Yesterday, Last week and Last month, beside a journal article">
</picture>

The **Timeline** records each visit with its page title and groups visits into **This evening**, **Yesterday**, **Last week** and **Last month**. Fold a group, or delete one entry or a whole group.

## What a page says about itself

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="gallery/dark/metadata.png">
  <img src="gallery/light/metadata.png" alt="Website metadata in the right sidebar: title, description, site name, address, canonical address, author, published date and preview image of the open page, with the Reading list on the left">
</picture>

With a website tab open, **Website metadata** in the right sidebar shows the page's title, description, site name, canonical address, author, published date, language and preview image. **Info** shows the tab's page title, address and browser profile.

## Websites inside your notes

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="gallery/dark/embed.png">
  <img src="gallery/light/embed.png" alt="A research note with a surfing code block that shows a type specimen website inside the note, with Open in tab and Reload page">
</picture>

Write a `surfing` code block whose body is a web address, and the note shows the live website in the active profile, with **Open in tab** and **Reload page**. The website loads once it scrolls into view; an optional `height: 520` line sets its height (120 to 2000 px, default 420). An embed such as `![[https://example.com]]` shows a website the same way.

## A profile for each kind of work

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="gallery/dark/profiles.png">
  <img src="gallery/light/profiles.png" alt="Surfing settings with the Studio profile open: profile name, Private and Agent switches, ad blocker and filter lists">
</picture>

Each profile has its own cookies, logins, Timeline, Favorites and Reading list, and the profile switch above the page moves a tab to another profile or opens a private tab. In Settings → Surfing → **Profiles**, **Private** makes a profile forget its cookies and site data when its last tab closes, **Agent** decides whether the Valley assistant may open, read and use the profile's tabs with its logins, and **Enable ad blocker** applies the filter lists listed below it.

## Your data and the network

- **Saved in your realm.** Profiles, Favorites, the Reading list, their folders, the Timeline and ad-block settings are plugin data in `.valley/plugins/data/valley-app.surfing/`. Profile icons are SVG files in `.valley/assets/icons/surfing-icon/`, which you can edit or add to.
- **Cookies and logins.** Cookies, logins, cache and site data stay in Valley's application data on this computer, separately for each profile, not in your realm. **Clear web viewer data** on a profile's settings page removes them; private tabs and private profiles keep them only in memory.
- **Files it opens.** `.url` Internet shortcuts open as an editable address, `.mhtml` and `.mht` archives as read-only offline pages, and `.har` files as a read-only request inspector. Nothing in these files is uploaded or replayed.
- **Network.** Pages load directly from the sites you open, and searches from the address field go to the engine chosen under **Search engine**: Google (the default), Bing, DuckDuckGo, Baidu or Yahoo. The plugin backend also fetches site icons without cookies, downloads each profile's filter lists (by default EasyList and EasyPrivacy from `easylist.to`, refreshed every 7 days) and fetches ad-block scriptlet resources from `raw.githubusercontent.com`.
- **The assistant.** With the Assistant plugin, the assistant can fetch pages as Markdown (without cookies, over HTTPS, never private or local addresses) and work in the tabs of profiles with **Agent** on. Every fetch appears in the sidebar's **Agent** list; the newest 500 stay in Surfing's cache.

## Settings

Settings → **Surfing**:

| Setting | What it does | Default |
| --- | --- | --- |
| **Open external links** | Opens links from notes in Valley's browser rather than the system default. | Off |
| **Open website tabs for new tabs** | While a website tab is active, Cmd/Ctrl+T and the pane's + open another website tab. | On |
| **Homepage** | The page shown when a new browser tab opens. | None |
| **Search engine** | Used when searching from the address field. | Google |

Settings → Surfing → **Profiles** → a profile:

| Setting | What it does | Default |
| --- | --- | --- |
| **Private** | Keeps no Timeline, and cookies and site data only until the profile's last tab closes. | Off |
| **Agent** | Lets the assistant open, read and use the profile's tabs with its logins. | On |
| **Enable ad blocker** | Applies the filter lists below to the profile's web tabs. | On |
| **Filter lists** | One filter-list address per row. | EasyList, EasyPrivacy |
| **Ad block update frequency** | Days between filter-list updates; 0 turns updates off. | 7 |

---

## About this repository

Each website tab shows the site’s favicon as its tab icon, fetched by the plugin backend without cookies and redrawn as a small image; private tabs keep the profile icon. Valley's bar above the page holds the address field, Reload and a profile switch that moves the tab to another profile, opens a private tab or edits the profile. The ⋯ menu adds the page to Favorites or the Reading list. Back and Forward are Valley's: they go through the website's own pages first, then through what the tab showed before.

A private tab keeps nothing: no Timeline entries, and no cookies, cache or site storage beyond its own lifetime. The Incognito session lives in memory and is cleared when the last private tab closes and when the plugin starts. Its workspace tab only ever shows the label "Private tab", so no page title reaches Valley's saved workspace, and the assistant can neither list nor control private tabs.

Every profile has its own cookies, logins, Timeline, Favorites and Reading list, and always appears in the profile switcher. Two switches on each profile's page in Settings → Surfing → Profiles change how it behaves. **Private** makes the profile work like Incognito while keeping its Favorites and Reading list: no Timeline, a "Private tab" label, and cookies and site data held in memory until its last tab closes or the plugin starts. Turning it on asks first, because it clears the profile's saved cookies, site data, cache and Timeline; open tabs reload in the new session. **Agent** (on by default, always off for Incognito; the profile list tags such profiles `agent`, as it tags private ones `private`) decides whether the assistant may see and use the profile's tabs and logins: while it is off, the sidebar hides the Agent list for that profile, `browser_list_tabs` leaves its tabs out, and the tab tools and `browser_open_tab` refuse it with a message naming the switch. This switch alone decides, also for a private profile: with **Agent** on, the assistant sees the addresses and pages of its open tabs. `browser_list_profiles` lists the profiles the assistant may use, and `browser_open_tab` takes an optional `profile` (name or id); without one, the tab opens in the active profile if allowed, else in the first allowed profile. `browser_list_tabs` names each tab's profile.

Profile icons are SVG files in the realm folder `.valley/assets/icons/surfing-icon/`. Surfing adds its built-in icons there when they are missing and never overwrites or deletes a file, so you can edit any icon or drop in your own `.svg`; it appears in the profile icon picker (which also opens the folder) and everywhere the profile is shown. The saved icon is the file name without `.svg`; a missing or unreadable file falls back to the built-in icon or the profile's first letter. Files are sanitized (shapes only, no scripts, links or styles) and limited to 256 KB each.

Favorites and the Reading list show each site's favicon and can be organized in nested folders: the icons beside the list tabs collapse or expand every folder, create a folder and add the current page (right-clicking the list also offers New folder); each row's ⋯ button (or a right click) renames, moves (through nested folder submenus) or removes it, and pages and folders also drag before, after or into a folder. The Timeline folds its groups one by one or all at once, deletes single entries or a whole group such as This afternoon or Last week, and records each visit with its own page title. Sidebar rows never show the full URL as a tooltip.

Web audio uses Valley’s shared media coordinator while its tab or URL file is open. Managed guests start muted and become audible only after the coordinator accepts playback. Readable HTML players expose confirmed transport controls and one-second position samples; state changes publish immediately. Players inside inaccessible frames or using Web Audio expose only native output muting, without claiming their internal timeline stopped. Closing the owning surface silences and destroys its guest, so web audio does not continue in the background. Lost command confirmations remain unknown and are never replayed automatically.

Open `.url` Internet shortcuts to view their saved HTTP(S) website. Edit the address and choose **Save URL** (or press Enter) to update the shortcut while preserving its other fields and line endings. **Reload file** discards the address draft and reads the latest file. Conflicting external edits are never overwritten.

Show a website inside a note with a `surfing` code block whose body is the address, or embed the address directly as `![[https://example.com]]`. Both draw the plain website in the active profile, load it once it scrolls into view and offer **Open in tab**. After a start of Valley, the direct embed is a plain link until Surfing has loaded, for example because you opened its sidebar or a website tab; the code block loads Surfing itself. An optional `height: 520` line in the code block sets the height (120 to 2000 px, default 420). There are no site-specific players or providers.

```surfing
https://example.com
```

Open `.mhtml` and `.mht` archives as read-only offline pages with captured styles, images, and fonts. Scripts, forms, live links, frames, and network requests are disabled; links within the saved page remain usable. Resources missing from the archive remain unavailable.

Open `.har` files in a read-only HTTP request inspector. Search requests and select a row to inspect headers, cookies, query parameters, request payloads, captured text/JSON responses, and timings. Binary and uncaptured response bodies are identified without execution. Requests are never replayed.

The assistant tool `browser_fetch_url` fetches a URL and returns its readable content as Markdown. HTML is reduced to the main article with absolute links; JSON is pretty-printed and plain text passes through. Fetches run in the plugin backend without cookies or a profile; for a page that needs a login, the assistant opens it with `browser_open_tab` in the signed-in profile. HTTP is upgraded to HTTPS; private and local hosts are blocked. Responses are limited to 4 MiB, and at most 5 redirects are followed. Long results are paged with `maxChars` and `startIndex`, and a fetched page is reused for 10 minutes. `browser_fetch_rendered` loads the page in one visible Surfing tab of a profile the assistant may use and reads it after its scripts run. Every fetch appears live in the sidebar's **Agent** list, grouped by time like the Timeline (This evening, Yesterday, Last week, …) with the same collapsing and single, group and full delete; the newest 500 fetches are kept across restarts in the plugin cache, so clearing Surfing's cache in Settings empties the list. Select a row to open the page. The command behind it, `fetch` (`surfing fetch <url> [--max-chars N] [--start-index N]` in the CLI), is free under every guard preset. The visible-tab command `fetch-rendered` asks for confirmation under Recommended and is denied under Read-only.

Archive viewers reload after external file changes and provide **Reload file** for retrying failed or changed reads. Reads use temporary read-only realm storage grants and 512 KiB chunks. Files and expanded preview resources are limited to 64 MiB; MHTML parsing also limits nesting to 20 levels and MIME parts to 10,000. HAR lists show 100 requests per page. No archive content is written or uploaded.

This repository owns the plugin’s interface, behavior, dependencies, schemas, tests, translations, and compiled releases. Version 3 uses plugin API 6 and SDK 9.3; its commands, tools, views, bookmarks and published values are declared in `config.json`. Up to version 2.9.2 the plugin’s id was `surfing`; Valley's tool for new plugin ids (`tooling/realm/move-plugin-ids.mjs`) moves its data folder and tables to `valley-app.surfing` once in each realm, and each profile keeps its cookies and logins.

This is an external plugin and is not bundled with Valley. An installed copy lives in the realm's `.valley/plugins/packages/github/valley-app.surfing/` (installed from GitHub) or `.valley/plugins/packages/local/valley-app.surfing/` (installed from a local package). Core and external installations run with the same sandbox, permissions, and SDK/IPC contract. Ordinary realm documents and saved plugin data (`.valley/plugins/data/valley-app.surfing/`) keep their existing locations.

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

The check validates types and package boundaries, runs the package tests, and rebuilds `runtime/`. It requires no Valley source checkout. The gallery pictures are captured from the steps in `tests/showcase/shots.json` on invented websites served on the local machine, never from real sites. Because test builds of Valley load web tabs only from loopback addresses, the capture replaces the loopback address shown in the address field, status bar and properties with each site's invented `.example` host name, and draws each web page at the window's scale before the picture is saved. Keep the rebuilt runtime, locale files, dependency lock, and vendored tools with each release. Increment the package and manifest versions together.

Valley release maintainers explicitly import the compiled artifact into the application’s `plugins.lock.json`; building Valley does not build or read this repository. All privileged work uses declared SDK capabilities, authenticated IPC, and explicit grants. Disabling or unloading the plugin releases its subscriptions and resources.

## Workflow integration

The backend explicitly registers its supported blocks through `registerWorkflowContribution`. Workflow calls the owning operations with their original authentication, cancellation, grants, revisions, and receipts. The catalogue publishes Draft-07 parameter and port contracts; credential administration and approval bypasses are excluded. Workflow availability is configured separately in Workflow → Plugins. Existing account, connection, and profile settings remain owned by this plugin.

Workflow output collections are explicit: `profiles.list` → `$.profiles`, `saved.list` → `$.pages`, `history.list` → `$.pages`. Selectors are relative to each execution item’s `json`. Profiles deliberately select their primary records; cleanup IDs and revisions remain metadata. Fetched page content remains one result.

## Installation

Surfing is installed from its GitHub repository. In Valley, open Settings → **Plugins** → **GitHub**, choose **Add plugin**, paste `https://github.com/valley-app/valley-plugin-surfing` into **Repository URL** and choose **Check repository**. Pick a branch under **Branch** (normally `main`) and choose **Install**. The repository includes the compiled plugin, so installation needs neither Git nor npm. Once Surfing is listed in the Valley Community marketplace, it can also be installed from Settings → **Plugins** → **Community** with **Search community**.

Requires Valley desktop 1.0.0 or later with plugin API 6 and SDK 9.3.

## License

MIT — see [LICENSE](LICENSE).
