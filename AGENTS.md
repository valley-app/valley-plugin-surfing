# Surfing

Surfing is an embedded browser: websites open as workspace tabs with isolated profiles, history and ad-blocking.

## Decisions

- Web file-format support is implemented and validated in this repository, without changing Valley core or refreshing the app's bundled release unless explicitly requested.

### Website toolbar and metadata

- The website toolbar (11 Dec) reserves the host navigation area, then orders Reload, Website URL and a round profile switch showing only the profile mark (its menu lists the profiles, Edit profile and New private tab, and moves the tab to the chosen profile), then the host actions menu. There is no Star button: the ⋯ menu starts with Add to/Remove from Favorites and Add page to Reading list.
- A tab opened without a Surfing instance id (New Tab's Surfing link) runs as `__single`; its label goes to the host with `setMainTabTitle(label)` and no instance id, never `'__single'`, or the tab keeps the plugin name (11 Dec).
- A website tab shows the site's favicon as its tab icon (11 Dec): the backend fetches the page's declared icon, else `/favicon.ico`, and the page redraws it as a 32px PNG `data:` URI for `visual.src` (SDK 8.18). Private tabs keep the profile icon.
- Valley Bookmarks and every Surfing Reading list control use visibly distinct bookmark and eyeglasses glyphs.
- Website Metadata precedes Profile Metadata and shows read-only Markdown rows in this order: Title, URL, Security, favicon preview, website icon URL, Language. Never render Title or URL as inputs, and omit Profile there. Profile Metadata uses `FaUser` and contains exactly Profile, Private and Hidden, in that order.
- Clearing History requires an explicit modal choice between Cancel and Clear.
- Favorites, Reading list, Timeline and Assistant rows never carry a URL `title` tooltip (11 Dec): links can be very long. Saved rows show the site favicon on the left.
- Favorites and the Reading list hold nested folders to any depth (`saved_folders`, `saved_pages.folderId`); items are renamed in place, moved by drag and drop (before, after or into a folder) and through the context menu's Move to, which nests like the folders (11 Dec): a folder with subfolders opens its own submenu listing itself first, then a separator and its children, to any depth; never flat "A / B / C" paths. Each row has one hover ⋯ button that opens the same menu as a right click (no separate rename/delete icons), and a folder keeps its count. New folder comes from right-clicking the list or the tab strip's folder button (no blue header link, 11 Dec); every menu item carries an icon. Deleting a non-empty folder asks first and removes its subfolders and pages.
- Timeline deletes single entries directly and whole groups (This afternoon, Last week, …) only after a Cancel/Delete modal.
- List actions are icon buttons at the right end of the sticky tab strip, never text links (11 Dec): Favorites and Reading list show [collapse/expand all folders][New folder][Add current page] in that order; Timeline shows [collapse/expand all][Clear history] (Clear keeps its Cancel/Clear modal); Assistant shows [collapse/expand all][Clear activity] (Clear asks Cancel/Clear). Collapse and expand use Valley Files' glyphs (chevrons down-up / up-down).
- Timeline groups are collapsible headers (chevron, name, count pill) with a hover trash and a right-click menu; fold state lives for the window session only.
- The Assistant list is the agent's Timeline (11 Dec): the same time groups, headers, collapse/expand all, single delete (×, menu) and group delete with a Cancel/Delete modal; its fold state is separate from the Timeline's. Rows read "time · host · status · size · duration" (time only for today's groups, date and time before). Finished fetches persist in the plugin cache namespace `activity` (one key per fetch, time-first so keys sort oldest first, newest 500 kept), never a durable dataset: `surfing:fetch` is a read command and read commands may not write persistent data. A cache clear in Settings empties the list; a cache write failure never fails a fetch.
- A visit's title is the title of its own page (11 Dec): a new visit waits up to 1.5 s for the page title and later title changes retitle it through `history.retitle`; a cross-site navigation never inherits the previous page's title.
- Drag and drop looks like Files (11 Dec): a compact chip drag image (icon + name), the source row dimmed, Valley's knob insertion line (`--drop-indicator-fill`) indented to the row's depth, and a tinted, ringed region over a target folder and its open children; a closed folder held under the pointer opens after 650 ms.
- The sidebar's profile bar and list tab strip stay sticky at the top; the tab strip uses Map's tab tokens (`--shell-control-action`, `--shell-control-toolbar`, `--shell-glyph-medium`, active `--accent-tint-bg` with `--title-color`). Row buttons draw no focus outline; focus shows as the row highlight.
- Live drag-and-drop checks: background computer-use drags start no native drag in the dev window; drive them over CDP with `Input.setInterceptDrags` and `Input.dispatchDragEvent` on the verified instance.
- The sidebar profile dropdown lists profiles, a separator, Edit profile (opens Settings → Profiles at the shown profile's page) and then New private tab (no description line), in that order (11 Dec).
- A private tab keeps nothing (11 Dec): no Timeline (the sidebar shows the no-history notice while a private tab has focus, never the normal profile's Timeline), its workspace tab title is the fixed "Private tab" label because Valley saves tab titles, the assistant can neither list nor drive it, and closing the last private tab clears the Incognito session (cookies, cache, site storage, session-only lists); so does the plugin's start.

### Profile settings

- Profile details label Favorites, Reading list and Timeline counts separately. Incognito shows neither a redundant Profile name row nor clear-data controls.
- Filter lists use a stacked heading and full-width URL rows, each remove button beside its field, and a labeled Add filter list action; never squeeze the heading beside the multi-row editor. The ad-block URL editor permits at most one empty draft row.
- Saved pages counts sit below their full-width heading; never a 100%-wide statistics grid beside a shrinking label.
- Delete profile has a visible heading, a description of the removed data and a labeled button; when it is the last regular profile, the disabled state is explained. Never an unexplained trash icon.
- Layout checks cover the full Default and Incognito pages (Saved pages, update controls, bottom actions) at narrow widths in the sandboxed settings.

### Embeds

- Surfing has no Markdown embeds (11 Dec): no code-block fence, embed providers, provider commands or Embeds settings page. Never reintroduce them; existing `embeds/` data in a realm is left untouched.
