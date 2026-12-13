const CSS = `
.web-page { display:flex; flex-direction:column; height:100%; background:var(--inspector-bg, var(--container-color-alt)); }
.web-toolbar { display:flex; align-items:center; gap:8px; box-sizing:border-box; height:var(--app-bar-height); padding:0 calc(var(--plugin-actions-offset, 0px) + 10px) 0 calc(var(--plugin-navigation-offset, 0px) + 10px); background:var(--container-color-alt); border-bottom:1px solid var(--border-light); flex:0 0 auto; -webkit-app-region:no-drag; }
.web-nav-group { display:flex; align-items:center; gap:2px; flex:0 0 auto; }
.web-nav-btn { display:grid; place-items:center; width:28px; height:28px; padding:0; border:none; border-radius:6px; background:none; color:var(--text-secondary); cursor:pointer; }
.web-nav-btn:hover { background:var(--hover-bg); color:var(--text-color); }
.web-nav-btn svg { display:block; }
.web-address { flex:1; min-width:0; height:30px; padding:0 12px; border:1px solid var(--border-medium); border-radius:7px; background:var(--container-color-alt); color:var(--text-color); font-size:0.75rem; outline:none; }
.web-address:focus { border-color:var(--accent-color); }
.web-toolbar-profile { display:grid; place-items:center; flex:0 0 auto; width:28px; height:28px; padding:0; border:1px solid var(--border-medium); border-radius:50%; background:none; color:var(--text-secondary); cursor:pointer; }
.web-toolbar-profile:hover { background:var(--hover-bg); color:var(--text-color); }
.web-toolbar-profile .web-profile-mark { width:16px; height:16px; font-size:12px; }
.web-toolbar-profile .web-profile-mark svg { width:14px; height:14px; }
.web-host { flex:1; min-height:0; position:relative; display:flex; }
.web-host webview, .web-host .web-guest { flex:1; width:100%; height:100%; border:0; }
.web-shortcut-message { padding:var(--space-3); color:var(--text-secondary); font-size:0.75rem; }
.web-shortcut-message[role="alert"] { color:var(--negative-color); }
.web-fence { display:flex; flex-direction:column; width:100%; margin:0.5em 0; border:1px solid var(--border-light); border-radius:var(--radius); background:var(--container-color); overflow:hidden; }
.web-fence-bar { display:flex; align-items:center; gap:8px; min-height:30px; padding:2px 4px 2px 10px; border-bottom:1px solid var(--border-light); }
.web-fence-url { flex:1; min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; color:var(--text-secondary); font-size:0.75rem; }
.web-fence .web-host { background:var(--surface-color); }
.web-fence[data-fill] { height:100%; margin:0; }
.web-fence-reload:disabled { opacity:.4; cursor:default; }
.web-fence-reload:disabled:hover { background:transparent; color:var(--text-tertiary); }
.web-archive { min-width:0; min-height:0; overflow:hidden; color:var(--text-color); }
.web-archive-label { flex:1; font-size:0.75rem; color:var(--text-secondary); }
.web-archive-frame { flex:1; width:100%; min-height:0; border:0; background:var(--inspector-bg, var(--container-color-alt)); }
.web-har-pagination { display:flex; align-items:center; gap:var(--space-2); padding:var(--space-2) var(--space-3); font-size:0.75rem; border-bottom:1px solid var(--border-light); }
.web-har-pagination > span:first-child { flex:1; }
.web-archive button:disabled { opacity:.45; cursor:default; }
.web-har-content { flex:1; min-height:0; display:flex; flex-direction:column; }
.web-har-list { flex:1; min-height:120px; overflow:auto; }
.web-har-list table { width:100%; border-collapse:collapse; font-size:0.75rem; }
.web-har-list th { position:sticky; top:0; z-index:1; background:var(--container-color-alt); text-align:left; }
.web-har-list th, .web-har-list td { padding:var(--space-2) var(--space-3); border-bottom:1px solid var(--border-light); white-space:nowrap; }
.web-har-list tr:hover, .web-har-list tr.is-selected { background:var(--hover-bg); }
.web-har-list td { cursor:pointer; }
.web-har-url { display:block; max-width:36rem; padding:0; border:0; background:none; color:var(--accent-color); font:inherit; text-align:left; overflow:hidden; text-overflow:ellipsis; cursor:pointer; }
.web-har-details { flex:1; min-height:0; overflow:auto; padding:var(--space-3); border-top:1px solid var(--border-medium); font-size:0.75rem; overflow-wrap:anywhere; }
.web-har-details h2 { font-size:0.875rem; margin:0 0 var(--space-2); }
.web-har-details h3 { font-size:0.75rem; margin:var(--space-3) 0 var(--space-2); }
.web-har-details pre { white-space:pre-wrap; overflow-wrap:anywhere; font-size:0.75rem; }
.web-har-pairs { display:grid; grid-template-columns:minmax(7rem, 1fr) minmax(0, 3fr); gap:var(--space-1) var(--space-3); }
.web-har-pairs dt { color:var(--text-secondary); }
.web-har-pairs dd { margin:0; white-space:pre-wrap; }


.web-panel.panel-body { padding:0; display:flex; flex-direction:column; min-height:0; overflow-y:auto; }

/* ── Topbar: profile dropdown + open-a-site icon, one 37px row ──────────────── */
.web-topbar { position:sticky; top:0; z-index:3; box-sizing:border-box; display:flex; align-items:center; gap:var(--space-1); height:var(--app-bar-height); padding:0 5px; background:var(--container-color); border-bottom:1px solid var(--border-light); flex:0 0 auto; -webkit-app-region:no-drag; }
.web-profile-btn { display:flex; align-items:center; gap:var(--space-2); flex:1; min-width:0; height:26px; padding:0 6px; border:none; border-radius:var(--radius-sm); background:transparent; color:var(--text-color); font-size:0.75rem; cursor:pointer; -webkit-app-region:no-drag; }
.web-profile-btn:hover { background:var(--hover-bg); }
.web-profile-label { flex:1; min-width:0; text-align:left; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
.web-profile-chevron { flex:0 0 auto; font-size:13px; color:var(--text-tertiary); }
.web-profile-mark { display:grid; place-items:center; flex:0 0 auto; width:20px; height:20px; color:var(--text-secondary); font-size:13px; font-weight:600; line-height:1; }
.web-profile-btn > .web-profile-mark svg { width:17px; height:17px; }
.web-profile-mark--plain { width:auto; height:auto; background:none; color:inherit; }
.web-icon-btn { display:flex; align-items:center; justify-content:center; flex:0 0 auto; width:26px; height:26px; padding:0; border:none; border-radius:var(--radius-sm); background:transparent; color:var(--text-tertiary); font-size:14px; cursor:pointer; -webkit-app-region:no-drag; }
.web-icon-btn:hover { background:var(--hover-bg); color:var(--title-color); }
.web-icon-btn.danger:hover { color:var(--negative-color); }

/* ── Favorites / Reading list / Timeline switcher (icon tabs) ───────────────── */
.web-list-tabs { position:sticky; top:var(--app-bar-height); z-index:3; box-sizing:border-box; display:flex; align-items:center; gap:var(--space-1, 4px); height:var(--app-bar-height); padding:0 var(--space-2, 8px); background:var(--container-color); border-bottom:1px solid var(--border-light); flex:0 0 auto; -webkit-app-region:no-drag; }
.web-list-tab { display:inline-flex; align-items:center; justify-content:center; flex:0 0 auto; width:var(--shell-control-action, 30px); height:var(--shell-control-toolbar, 26px); padding:0; border:none; border-radius:var(--shell-control-radius, var(--radius-sm)); background:transparent; color:var(--text-secondary); cursor:pointer; }
.web-list-tab svg { width:var(--shell-glyph-medium, 16px); height:var(--shell-glyph-medium, 16px); }
.web-list-tab:hover { background:var(--hover-bg); color:var(--text-color); }
.web-list-tab.active { background:var(--accent-tint-bg); color:var(--title-color); }

.web-sec { display:flex; flex-direction:column; flex:1 0 auto; }
.web-link-btn:disabled { opacity:.4; cursor:default; }
.web-link-btn:disabled:hover { background:none; }

.web-group { display:flex; flex-direction:column; }
.web-group-label { position:sticky; top:calc(var(--app-bar-height) * 2); z-index:2; display:flex; align-items:center; gap:2px; padding:0 4px 0 0; background:var(--container-color); border-bottom:1px solid var(--border-light); }
.web-group-toggle { display:flex; align-items:center; gap:6px; flex:1; min-width:0; padding:8px 6px 8px 10px; border:none; background:none; color:var(--text-tertiary); font:inherit; font-size:0.6875rem; font-weight:700; text-transform:uppercase; letter-spacing:.05em; text-align:left; cursor:pointer; -webkit-app-region:no-drag; }
.web-group-toggle:focus, .web-group-toggle:focus-visible { outline:none; }
.web-group-toggle:hover, .web-group-toggle:focus-visible { color:var(--text-color); }
.web-group-name { flex:1; min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.web-group-count { flex:0 0 auto; padding:1px 6px; border-radius:999px; background:var(--hover-bg); color:var(--text-secondary); font-weight:600; letter-spacing:0; font-variant-numeric:tabular-nums; }

.web-list { display:flex; flex-direction:column; flex:1 0 auto; padding:0 0 6px; }
.web-list-row { position:relative; display:flex; align-items:center; gap:2px; border-bottom:1px solid var(--border-light); }
.web-list-row:hover { background:var(--hover-bg); }
.web-list-row:focus-within { background:var(--hover-bg); }
.web-list-open:focus, .web-list-open:focus-visible { outline:none; }
.web-list-open { display:flex; flex-direction:column; gap:2px; flex:1; min-width:0; padding:7px 10px; border:none; background:none; text-align:left; cursor:pointer; -webkit-app-region:no-drag; }
.web-list-title { font-size:0.75rem; color:var(--text-color); white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
.web-list-url { font-size:0.6875rem; color:var(--text-tertiary); white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
.web-list-ts { color:var(--text-tertiary); }
.web-list-remove { flex:0 0 auto; width:22px; height:22px; margin-right:2px; padding:0; border:none; border-radius:5px; background:none; color:var(--text-tertiary); font-size:16px; line-height:1; cursor:pointer; opacity:0; -webkit-app-region:no-drag; }
.web-list-row:hover .web-list-remove, .web-list-row:focus-within .web-list-remove { opacity:1; }
.web-list-remove:hover { background:var(--container-color); color:var(--text-color); }
.web-list-tab { position:relative; }
.web-saved-tree { display:flex; flex-direction:column; flex:1 0 auto; padding-bottom:36px; }
.web-drop-end { position:relative; height:0; }
.web-drop-end::before { content:""; position:absolute; left:6px; right:8px; top:calc(var(--drop-knob, 8px) / -2); height:var(--drop-knob, 8px); background:var(--drop-indicator-fill); pointer-events:none; z-index:2; }
.web-folder-block { position:relative; display:flex; flex-direction:column; }
.web-folder-block.is-drop-into::after { content:""; position:absolute; inset:2px 4px; border-radius:var(--radius-sm, 5px); background:color-mix(in srgb, var(--accent-color) 12%, transparent); box-shadow:inset 0 0 0 var(--chrome-border-width, 1px) color-mix(in srgb, var(--accent-color) 40%, transparent); pointer-events:none; z-index:1; }
.web-folder-block.is-drop-into > .web-folder-row .web-folder-icon, .web-folder-block.is-drop-into > .web-folder-row .web-list-title, .web-folder-block.is-drop-into > .web-folder-row .web-folder-chevron { color:var(--accent-color); }
.web-list-row.is-dragging { opacity:.4; }
.web-drag-ghost { position:fixed; top:-9999px; left:-9999px; box-sizing:border-box; display:inline-flex; align-items:center; gap:8px; max-width:240px; height:28px; padding:0 10px; border:var(--chrome-border-width, 1px) solid var(--border-light); border-radius:var(--radius, 7px); background:var(--container-color); color:var(--title-color); font-size:0.75rem; font-weight:500; white-space:nowrap; pointer-events:none; }
.web-drag-ghost span { min-width:0; overflow:hidden; text-overflow:ellipsis; }
.web-drag-ghost img, .web-drag-ghost svg { flex:0 0 auto; width:16px; height:16px; border-radius:3px; color:var(--text-secondary); }
.web-saved-open { flex-direction:row; align-items:center; gap:8px; padding-left:calc(10px + var(--web-depth, 0) * 14px); }
.web-saved-text { display:flex; flex-direction:column; gap:2px; flex:1; min-width:0; }
.web-list-favicon { flex:0 0 auto; width:16px; height:16px; border-radius:3px; object-fit:contain; }
.web-list-favicon--blank { color:var(--text-tertiary); }
.web-folder-row .web-saved-open { padding-top:6px; padding-bottom:6px; gap:6px; }
.web-folder-row .web-list-title { flex:1; min-width:0; }
.web-folder-chevron { flex:0 0 auto; width:12px; height:12px; color:var(--text-tertiary); transition:transform var(--duration-fast, .12s) ease; }
.web-folder-chevron.is-open { transform:rotate(90deg); }
.web-folder-icon { flex:0 0 auto; width:16px; height:16px; color:var(--text-secondary); }
.web-folder-count { flex:0 0 auto; font-size:0.6875rem; color:var(--text-tertiary); }
.web-list-more { display:flex; align-items:center; justify-content:center; flex:0 0 auto; width:24px; height:22px; margin-right:4px; padding:0; border:none; border-radius:5px; background:none; color:var(--text-tertiary); cursor:pointer; opacity:0; -webkit-app-region:no-drag; }
.web-list-more svg { width:16px; height:16px; }
.web-group-delete svg { width:13px; height:13px; }
.web-list-row:hover .web-list-more, .web-list-row:focus-within .web-list-more { opacity:1; }
.web-list-more:hover, .web-list-more[aria-expanded="true"] { background:var(--container-color); color:var(--text-color); }
.web-rename-input { flex:1; min-width:0; height:22px; padding:0 6px; border:1px solid var(--accent-color); border-radius:5px; background:var(--input-bg, var(--bg-color)); color:var(--text-color); font:inherit; font-size:0.75rem; outline:none; }
.web-list-row.is-drop-before::before, .web-list-row.is-drop-after::after { content:""; position:absolute; left:calc(6px + var(--web-depth, 0) * 14px); right:8px; height:var(--drop-knob, 8px); background:var(--drop-indicator-fill); pointer-events:none; z-index:2; }
.web-list-row.is-drop-before::before { top:calc(var(--drop-knob, 8px) / -2); }
.web-list-row.is-drop-after::after { bottom:calc(var(--drop-knob, 8px) / -2); }
.web-group-delete { display:flex; align-items:center; justify-content:center; flex:0 0 auto; width:24px; height:22px; padding:0; border:none; border-radius:5px; background:none; color:var(--text-tertiary); cursor:pointer; opacity:0; -webkit-app-region:no-drag; }
.web-group-label:hover .web-group-delete, .web-group-delete:focus-visible { opacity:1; }
.web-group-delete:hover { background:var(--hover-bg); color:var(--negative-color, #e5484d); }
.web-list-tools { display:flex; align-items:center; gap:2px; margin-left:auto; }
.web-tool-btn { display:inline-flex; align-items:center; justify-content:center; flex:0 0 auto; width:var(--shell-control-action, 30px); height:var(--shell-control-toolbar, 26px); padding:0; border:none; border-radius:var(--shell-control-radius, var(--radius-sm)); background:transparent; color:var(--text-secondary); cursor:pointer; -webkit-app-region:no-drag; }
.web-tool-btn svg { width:var(--shell-glyph-medium, 16px); height:var(--shell-glyph-medium, 16px); }
.web-tool-btn:hover { background:var(--hover-bg); color:var(--text-color); }
.web-tool-btn.is-danger:hover { color:var(--negative-color, #e5484d); }
.web-tool-btn:disabled { opacity:.4; cursor:default; background:transparent; color:var(--text-secondary); }
.web-list-tab-dot { position:absolute; top:3px; right:3px; width:6px; height:6px; border-radius:50%; background:var(--accent-color); animation:web-activity-pulse 1.2s ease-in-out infinite; }
.web-activity-mark { display:flex; align-items:center; justify-content:center; flex:0 0 auto; width:16px; margin-left:8px; color:var(--text-tertiary); }
.web-activity-row .web-list-open { padding-left:6px; }
.web-activity-row.is-done .web-activity-mark { color:var(--positive-color, var(--accent-color)); }
.web-activity-row.is-error .web-activity-mark, .web-activity-row.is-error .web-list-url { color:var(--negative-color); }
.web-activity-spinner { width:10px; height:10px; border:1.5px solid var(--border-medium); border-top-color:var(--accent-color); border-radius:50%; animation:web-activity-spin .8s linear infinite; }
@keyframes web-activity-spin { to { transform:rotate(360deg); } }
@keyframes web-activity-pulse { 0%, 100% { opacity:1; } 50% { opacity:.35; } }
@media (prefers-reduced-motion: reduce) { .web-activity-spinner, .web-list-tab-dot { animation:none; } }

/* ── Settings (surfing.settings — General / Privacy & Ad-block / Profiles) ──────
   Layout only. Every control here is the settings kit's, on the shared
   shared control-token contract — a local frame would win the cascade (this sheet is
   injected after the bundle) and drift the page away from every other one. */
.web-settings { min-width:0; }
.web-adblock-list-row, .web-profile-stats-row { flex-direction:column; align-items:stretch; gap:var(--space-3); }
.web-adblock-rules { display:flex; flex-direction:column; gap:var(--space-2); width:100%; min-width:0; }
.web-adblock-rule.settings-row-control { display:grid; grid-template-columns:minmax(0, 1fr) auto; align-items:center; gap:var(--space-2); width:100%; min-width:0; }
.web-adblock-rule > :first-child { width:100%; min-width:0; }
.web-adblock-add { display:flex; align-items:center; padding-top:var(--space-1); }
.web-adblock-frequency { width:min(320px, 100%); min-width:0; }
.web-profile-stats { display:grid; grid-template-columns:repeat(3,minmax(0,1fr)); gap:var(--space-2); width:100%; min-width:0; }
.web-profile-stats > span { display:flex; flex-direction:column; gap:2px; min-width:0; padding:7px 9px; border:1px solid var(--border-light); border-radius:7px; color:var(--text-secondary); font-size:0.6875rem; }
.web-profile-stats strong { color:var(--text-color); font-size:0.875rem; font-weight:600; }
.web-profile-delete-row.settings-path-row { padding-bottom:var(--space-4); border-bottom:0; }
.web-metadata-icon { display:flex; align-items:center; min-width:0; }
.web-metadata-icon img { width:24px; height:24px; flex:0 0 auto; border-radius:5px; object-fit:contain; }
.web-metadata-icon--placeholder { justify-content:center; width:24px; height:24px; border-radius:5px; background:var(--hover-bg); color:var(--text-tertiary); }
.web-metadata-icon--placeholder svg { width:15px; height:15px; }

/* An Internet shortcut's toolbar is its own bar below the host path bar, so it reserves no host controls;
   narrow panes show its actions as icons, and the narrowest move them into a second bar. */
.web-shortcut { container-type:inline-size; }
.web-shortcut .web-toolbar { padding:0 10px; }
.web-shortcut .web-address { min-width:120px; }
.web-shortcut-action { display:inline-flex; align-items:center; justify-content:center; flex:0 0 auto; }
.web-shortcut-action svg { display:none; }
@container (max-width:400px) {
  .web-shortcut-action { width:28px; height:28px; padding:0; }
  .web-shortcut-action svg { display:block; }
  .web-shortcut-action > span { display:none; }
}
@container (max-width:220px) {
  .web-shortcut .web-toolbar { display:grid; grid-template-columns:minmax(0, 1fr) auto auto; grid-template-rows:var(--app-bar-height) calc(var(--app-bar-height) - 1px); row-gap:0; height:calc(2 * var(--app-bar-height)); }
  .web-shortcut .web-address { grid-column:1 / -1; min-width:0; width:100%; box-sizing:border-box; }
  .web-shortcut-action { grid-row:2; }
  .web-shortcut-action[type="submit"] { grid-column:2; }
  .web-shortcut-action[type="button"] { grid-column:3; }
}

/* Profiles is the shared settings list page (.settings-listpage-* / .settings-list-*
   in SettingsModal.css) — only the pieces that page has no class for live here. */
.web-profile-swatch { padding:0; border:none; cursor:pointer; -webkit-app-region:no-drag; }
.web-profile-swatch:hover { background:var(--border-light); color:var(--text-color); }
/* A profile's mark sizes to its well rather than to the 1em the sidebar gives it. */
.settings-list-glyph .web-profile-mark--plain { display:grid; place-items:center; font-size:inherit; }
.settings-list-glyph .web-profile-mark--plain svg { width:1.15em; height:1.15em; }
.web-profile-badge { flex:0 0 auto; padding:1px 7px; border:1px solid var(--border-light); border-radius:999px; color:var(--text-tertiary); font-size:0.6875rem; line-height:1.5; text-transform:lowercase; }
/* The detail page's identity header, matching Accounts'/Email's. */
.web-detail-identity { display:flex; align-items:center; gap:12px; padding:14px 0; }
.web-row-actions { display:flex; align-items:center; gap:var(--space-2); flex-shrink:0; }
.web-link-btn { padding:2px 6px; border:none; border-radius:5px; background:none; color:var(--accent-color); font-size:0.75rem; cursor:pointer; white-space:nowrap; -webkit-app-region:no-drag; }
.web-link-btn:hover { background:var(--hover-bg); }
.web-link-btn.danger { color:#e5484d; }

.web-empty { font-size:0.75rem; color:var(--text-secondary); padding:8px 6px; }
`

export function injectStyles(): () => void {
  const id = 'notes-web-styles'
  let el = document.getElementById(id) as HTMLStyleElement | null
  if (!el) {
    el = document.createElement('style')
    el.id = id
    document.head.appendChild(el)
  }
  el.textContent = CSS
  return () => {
    if (document.getElementById(id) === el) el.remove()
  }
}
