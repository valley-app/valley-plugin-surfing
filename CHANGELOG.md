# Changelog

## 3.0.0

- Surfing's id is now `valley-app.surfing`. A realm that has Surfing 2 needs Valley's tool for new plugin ids once (`tooling/realm/move-plugin-ids.mjs`): it moves profiles, Favorites, the Reading list, the Timeline, settings, bookmarks and open tabs; cookies and logins stay where they are. Until then version 3 stays switched off and the old data is left as it is. `valley surfing …` works as before.
- Needs Valley with plugin SDK 9.3.
- **Back and Forward.** Valley's own Back and Forward go through the pages of the open website first, then to what the tab showed before. The mouse's Back and Forward buttons do the same.
- **Header.** The address field, Reload and the profile switch are in Valley's bar above the page. A profile without an icon shows a person there instead of its first letter.
- **Timeline.** A website tab that Valley opens again after a restart, or shows again with Back, is no longer entered as a new visit. An address you type, and a bookmark or link you open, always is: until now it was missing when the site showed exactly that address.
- **Private tabs.** A private page's address is no longer handed to Valley for bookmarks, Properties, Back and Forward or a new tab's title, which Valley saves, and the status bar shows only its connection and profile. Other plugins no longer learn which private page is open, so Side Notes offers no notes for it.
- **What an agent can read.** `valley surfing list` leaves out Incognito tabs, private profiles and profiles whose **Agent** switch is off, and the commands that read a Timeline, Favorites or the Reading list refuse a profile whose **Agent** switch is off. This holds for agents, the command line and other plugins; a workflow you built still reads its profile.
- The commands on an open `.url`, `.mhtml` or `.har` file name that file to the guards, so a folder closed to agents stays closed.
- An address that is not a website, such as `file://…`, no longer breaks the tab: the page stays and Surfing says that it opens only http and https addresses.
- **Known limit.** Valley now starts Surfing only when something needs it. Until then a note shows an embed such as `![[https://example.com]]` as a plain link after each start of Valley; once Surfing has loaded, for example because you opened its sidebar or a website tab, the note shows the website again. A `surfing` code block always shows it.
- Putting back the saved view of a `.url`, `.mhtml` or `.har` file no longer opens the file a second time.
- **Assistant.** Each browser tool is one declared command. The guard presets now name these commands and decide the same as before, except that **Read-only** also refuses every other command of Surfing that changes something. `browser_fetch_url` no longer takes `render`; `browser_fetch_rendered` loads the page in a visible tab. An approval is tied to the page it was given for: if the tab shows another address by then, Valley asks again.
