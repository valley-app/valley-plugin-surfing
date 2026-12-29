# Surfing

## The web, inside Valley

Browse the web in Valley tabs, keep favorites, a reading list and a timeline for each profile, and show live websites inside your notes.

![A website open in a Valley tab beside the Favorites list in the left sidebar, with saved pages in nested folders and their site icons](gallery/dark/browse.png)


## Websites in Valley tabs

Open any address in a Valley tab with **Reload**, an address field that also searches, and a profile switch. **Favorites** and the **Reading list** keep each site's icon and sort into nested folders; drag pages and folders to reorder them, or add the current page from the tab's ⋯ menu.

![The Timeline in the left sidebar, visits grouped into This evening, Yesterday, Last week and Last month, beside a journal article](gallery/dark/timeline.png)

The **Timeline** records each visit with its page title and groups visits into **This evening**, **Yesterday**, **Last week** and **Last month**. Fold a group, or delete one entry or a whole group.

## What a page says about itself

![Website metadata in the right sidebar: title, description, site name, address, canonical address, author, published date and preview image of the open page, with the Reading list on the left](gallery/dark/metadata.png)

With a website tab open, **Website metadata** in the right sidebar shows the page's title, description, site name, canonical address, author, published date, language and preview image. **Info** shows the tab's page title, address and browser profile.

## Websites inside your notes

![A research note with a surfing code block that shows a type specimen website inside the note, with Open in tab and Reload page](gallery/dark/embed.png)

Write a `surfing` code block whose body is a web address, and the note shows the live website in the active profile, with **Open in tab** and **Reload page**. The website loads once it scrolls into view; an optional `height: 520` line sets its height (120 to 2000 px, default 420). An embed such as `![[https://example.com]]` shows a website the same way.

## A profile for each kind of work

![Surfing settings with the Studio profile open: profile name, Private and Agent switches, ad blocker and filter lists](gallery/dark/profiles.png)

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

[repository]: https://github.com/valley-app/valley-plugin-surfing
