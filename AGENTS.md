# Surfing

Surfing is an embedded browser: websites open as workspace tabs with isolated profiles, history and ad-blocking, and provider embeds render in notes.

## Decisions

- Web file-format support is implemented and validated in this repository, without changing Valley core or refreshing the app's bundled release unless explicitly requested.

### Website toolbar and metadata

- The website toolbar reserves the host navigation area, then orders Profile, Website URL, Reload, Star and the host actions menu.
- Valley Bookmarks and every Surfing Reading list control use visibly distinct bookmark and eyeglasses glyphs.
- Website Metadata precedes Profile Metadata and shows read-only Markdown rows in this order: Title, URL, Security, favicon preview, website icon URL, Language. Never render Title or URL as inputs, and omit Profile there. Profile Metadata uses `FaUser` and contains exactly Profile, Private and Hidden, in that order.
- Clearing History requires an explicit modal choice between Cancel and Clear.

### Profile settings

- Profile details label Favorites, Reading list and Timeline counts separately. Incognito shows neither a redundant Profile name row nor clear-data controls.
- Filter lists use a stacked heading and full-width URL rows, each remove button beside its field, and a labeled Add filter list action; never squeeze the heading beside the multi-row editor. The ad-block URL editor permits at most one empty draft row.
- Saved pages counts sit below their full-width heading; never a 100%-wide statistics grid beside a shrinking label.
- Delete profile has a visible heading, a description of the removed data and a labeled button; when it is the last regular profile, the disabled state is explained. Never an unexplained trash icon.
- Layout checks cover the full Default and Incognito pages (Saved pages, update controls, bottom actions) at narrow widths in the sandboxed settings.

### Embeds

- Surfing has one editable fence prefix; provider embeds use that prefix followed by a provider selector, such as `surfing youtube` or `surfing X`. Verify the single fence-name input in the development UI after deploying and reloading the installed package; source-only validation is not enough.
- Embeds settings expose no demo-note row and no Open embed demo action; the combined embed note is a managed QA fixture only.
- Embed storage uses one self-contained directory per website provider under the plugin's `embeds/` data directory. Never restore a shared flat provider index, embed-alias dataset, provider-version setting, migration import or synthetic legacy fence registration.
- The built-in YouTube and X definitions and renderer code stay inside this package. Load existing saved provider overrides without rewriting them; editable `provider.json` and `renderer.tsx` copies are created only through an explicit Customize action, never seeded at startup or fixture launch.
- Provider embeds fill the note width and follow provider-declared theme mappings for the resolved Light or Dark appearance.
- The YouTube guest always supplies an HTTP referrer the player accepts. X embeds start compact and expand for longer post content unless the fence declares an explicit height.
- Provider hover chrome is fully opaque and floats outside the guest's bottom edge without reserving layout space or covering content; a continuous hover bridge keeps it clickable when moving down from the guest into the bar.
- Guests keep their own card background, but the host wrapper behind rounded or exposed edges is transparent so the Markdown surface shows through.
- When a provider reaches its maximum fit-width scale before filling the note, centre the narrower guest instead of leaving the unused space on one side.
- Media embeds claim the shared plugin playback source while playing, so the footer transport and `.valley/state/playback.json` stay the single playback authority.
