# Surfing

Surfing is an embedded browser: websites open as workspace tabs with isolated profiles, history and ad-blocking.

## Decisions

- Web file-format support is implemented and validated in this repository, without changing Valley core or refreshing the app's bundled release unless explicitly requested.

### Website toolbar and metadata

- The website toolbar reserves the host navigation area, then orders Profile, Website URL, Reload, Star and the host actions menu.
- Valley Bookmarks and every Surfing Reading list control use visibly distinct bookmark and eyeglasses glyphs.
- Website Metadata precedes Profile Metadata and shows read-only Markdown rows in this order: Title, URL, Security, favicon preview, website icon URL, Language. Never render Title or URL as inputs, and omit Profile there. Profile Metadata uses `FaUser` and contains exactly Profile, Private and Hidden, in that order.
- Clearing History requires an explicit modal choice between Cancel and Clear.
- The sidebar profile dropdown lists profiles, a separator, New private tab (no description line) and Edit profile, which opens Settings → Profiles at the shown profile's page.

### Profile settings

- Profile details label Favorites, Reading list and Timeline counts separately. Incognito shows neither a redundant Profile name row nor clear-data controls.
- Filter lists use a stacked heading and full-width URL rows, each remove button beside its field, and a labeled Add filter list action; never squeeze the heading beside the multi-row editor. The ad-block URL editor permits at most one empty draft row.
- Saved pages counts sit below their full-width heading; never a 100%-wide statistics grid beside a shrinking label.
- Delete profile has a visible heading, a description of the removed data and a labeled button; when it is the last regular profile, the disabled state is explained. Never an unexplained trash icon.
- Layout checks cover the full Default and Incognito pages (Saved pages, update controls, bottom actions) at narrow widths in the sandboxed settings.

### Embeds

- Surfing has no Markdown embeds (11 Dec): no code-block fence, embed providers, provider commands or Embeds settings page. Never reintroduce them; existing `embeds/` data in a realm is left untouched.
