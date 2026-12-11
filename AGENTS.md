# Surfing

Surfing is an embedded browser: websites open as workspace tabs with isolated profiles, history and ad-blocking.

## Decisions

- Web file-format support is implemented and validated in this repository, without changing Valley core or refreshing the app's bundled release unless explicitly requested.

### Website toolbar and metadata

- The website toolbar (11 Dec) reserves the host navigation area, then orders Reload, Website URL and a round profile switch showing only the profile mark (its menu lists the profiles, New private tab and Edit profile, and moves the tab to the chosen profile), then the host actions menu. There is no Star button: the ⋯ menu starts with Add to/Remove from Favorites and Add page to Reading list.
- A tab opened without a Surfing instance id (New Tab's Surfing link) runs as `__single`; its label goes to the host with `setMainTabTitle(label)` and no instance id, never `'__single'`, or the tab keeps the plugin name (11 Dec).
- A website tab shows the site's favicon as its tab icon (11 Dec): the backend fetches the page's declared icon, else `/favicon.ico`, and the page redraws it as a 32px PNG `data:` URI for `visual.src` (SDK 8.18). Private tabs keep the profile icon.
- Valley Bookmarks and every Surfing Reading list control use visibly distinct bookmark and eyeglasses glyphs.
- Website Metadata precedes Profile Metadata and shows read-only Markdown rows in this order: Title, URL, Security, favicon preview, website icon URL, Language. Never render Title or URL as inputs, and omit Profile there. Profile Metadata uses `FaUser` and contains exactly Profile, Private and Hidden, in that order.
- Clearing History requires an explicit modal choice between Cancel and Clear.
- Favorites, Reading list, Timeline and Assistant rows never carry a URL `title` tooltip (11 Dec): links can be very long. Saved rows show the site favicon on the left.
- Favorites and the Reading list hold nested folders to any depth (`saved_folders`, `saved_pages.folderId`); items are renamed in place, moved by drag and drop (before, after or into a folder) and through the context menu's Move to. Each row has one hover ⋯ button that opens the same menu as a right click (no separate rename/delete icons), and a folder keeps its count. New folder comes only from right-clicking the list (no blue header link, 11 Dec); every menu item carries an icon. Deleting a non-empty folder asks first and removes its subfolders and pages.
- Timeline deletes single entries directly and whole groups (This afternoon, Last week, …) only after a Cancel/Delete modal.
- The sidebar's profile bar and list tab strip stay sticky at the top; the tab strip uses Map's tab tokens (`--shell-control-action`, `--shell-control-toolbar`, `--shell-glyph-medium`, active `--accent-tint-bg` with `--title-color`). Row buttons draw no focus outline; focus shows as the row highlight.
- Live drag-and-drop checks: background computer-use drags start no native drag in the dev window; drive them over CDP with `Input.setInterceptDrags` and `Input.dispatchDragEvent` on the verified instance.
- The sidebar profile dropdown lists profiles, a separator, New private tab (no description line) and Edit profile, which opens Settings → Profiles at the shown profile's page.

### Profile settings

- Profile details label Favorites, Reading list and Timeline counts separately. Incognito shows neither a redundant Profile name row nor clear-data controls.
- Filter lists use a stacked heading and full-width URL rows, each remove button beside its field, and a labeled Add filter list action; never squeeze the heading beside the multi-row editor. The ad-block URL editor permits at most one empty draft row.
- Saved pages counts sit below their full-width heading; never a 100%-wide statistics grid beside a shrinking label.
- Delete profile has a visible heading, a description of the removed data and a labeled button; when it is the last regular profile, the disabled state is explained. Never an unexplained trash icon.
- Layout checks cover the full Default and Incognito pages (Saved pages, update controls, bottom actions) at narrow widths in the sandboxed settings.

### Embeds

- Surfing has no Markdown embeds (11 Dec): no code-block fence, embed providers, provider commands or Embeds settings page. Never reintroduce them; existing `embeds/` data in a realm is left untouched.
