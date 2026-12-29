import { React, api, memoized } from './runtime'
import type { FC, ReactNode } from 'react'
import type { UiMenuItem } from '@valley/plugin-sdk'
import { getStore, type WebAgentActivity } from './store'
import { formatBytes } from './webFetch'
import { useWeb, useActiveWebContext, useHostDateFormat, useLanguage } from './hooks'
import {
  folderFamily,
  formatHistoryTimestamp,
  groupHistory,
  hostOf,
  INCOGNITO_PROFILE_ID,
  isIncognito,
  normalProfiles,
  timelineKey,
  type SavedFolder,
  type SavedPage,
  type TimelineGroupKey,
  type WebProfile
} from './profiles'
import { ChevronIcon, ChevronRightIcon, ValleyIcon, EyeglassesIcon, FolderIcon, FolderOpenIcon, FolderPlusIcon, GlobeIcon, IncognitoIcon, CollapseAllIcon, ExpandAllIcon, MenuProfileMark, MoreIcon, OpenTabIcon, PencilIcon, PlusIcon, ProfileMark, TrashIcon } from './icons'
import { faviconFor, subscribeFavicons } from './favicons'
import { openProfileSettings } from './Settings'
import { uiText } from './localization'

/** A star glyph for the Favorites list tab. */
const StarIcon: FC = () => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2" />
  </svg>
)

/** A clock glyph for the Timeline (history) tab. */
const TimelineIcon: FC = () => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <circle cx="12" cy="12" r="9" />
    <polyline points="12 7 12 12 16 14" />
  </svg>
)

/** A sparkle glyph for the Assistant (fetch activity) tab. */
const AssistantIcon: FC = () => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9z" />
    <path d="M19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8z" />
  </svg>
)

const CheckIcon: FC = () => (
  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <polyline points="20 6 9 17 4 12" />
  </svg>
)

const FailedIcon: FC = () => (
  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <line x1="18" y1="6" x2="6" y2="18" />
    <line x1="6" y1="6" x2="18" y2="18" />
  </svg>
)

type ListKind = 'favorites' | 'reading' | 'timeline' | 'assistant'

function timelineGroupLabel(key: TimelineGroupKey): string {
  switch (key) {
    case 'morning':
      return uiText('auto.84ac260e32b3')
    case 'afternoon':
      return uiText('auto.28fabba4c4dc')
    case 'evening':
      return uiText('auto.4f0544b71013')
    case 'yesterday':
      return uiText('auto.da24830f1f70')
    case 'week':
      return uiText('auto.76c1ed930901')
    case 'month':
      return uiText('auto.9cce45bf8d2b')
    case 'year':
      return uiText('auto.3cf4d8d7b9bc')
    case 'threeYears':
      return uiText('auto.1a02f6494874')
    case 'past':
      return uiText('auto.405c12fb19d5')
  }
}

/** Favorites/Reading list/Timeline/Assistant switcher as icon tabs (mirrors the Clock plugin's tab strip). */
const ListTabs: FC<{ active: ListKind; fetching: boolean; assistant: boolean; onSelect: (kind: ListKind) => void; tools?: ReactNode }> = ({ active, fetching, assistant, onSelect, tools }) => (
  <div className="web-list-tabs">
    <button
      className={`web-list-tab${active === 'favorites' ? ' active' : ''}`}
      title={uiText('auto.07b3e447db02')}
      aria-pressed={active === 'favorites'}
      onClick={() => onSelect('favorites')}
    >
      <StarIcon />
    </button>
    <button
      className={`web-list-tab${active === 'reading' ? ' active' : ''}`}
      title={uiText('auto.d80f6ec7eac0')}
      aria-pressed={active === 'reading'}
      onClick={() => onSelect('reading')}
    >
      <EyeglassesIcon />
    </button>
    <button
      className={`web-list-tab${active === 'timeline' ? ' active' : ''}`}
      title={uiText('auto.018514a3d58a')}
      aria-pressed={active === 'timeline'}
      onClick={() => onSelect('timeline')}
    >
      <TimelineIcon />
    </button>
    {assistant && (
      <button
        className={`web-list-tab${active === 'assistant' ? ' active' : ''}`}
        title={uiText('surfing.activity.title')}
        aria-label={fetching ? uiText('surfing.activity.titleBusy') : uiText('surfing.activity.title')}
        aria-pressed={active === 'assistant'}
        onClick={() => onSelect('assistant')}
      >
        <AssistantIcon />
        {fetching && <span className="web-list-tab-dot" aria-hidden="true" />}
      </button>
    )}
    {tools && <div className="web-list-tools">{tools}</div>}
  </div>
)

/** An icon action at the right end of the list tab strip. */
const ToolButton: FC<{ label: string; disabled?: boolean; danger?: boolean; onClick: () => void; children: ReactNode }> = ({ label, disabled, danger, onClick, children }) => (
  <button className={`web-tool-btn${danger ? ' is-danger' : ''}`} title={label} aria-label={label} disabled={disabled} onClick={onClick}>
    {children}
  </button>
)

/** Timeline groups the user folded away in this window. */
const collapsedGroups = new Set<TimelineGroupKey>()
/** Assistant groups folded away in this window, apart from the Timeline's. */
const collapsedActivity = new Set<TimelineGroupKey>()

function formatDuration(ms: number): string {
  return ms < 1000 ? `${ms} ms` : `${(ms / 1000).toFixed(1)} s`
}

function activityDetail(entry: WebAgentActivity): string {
  const host = hostOf(entry.url)
  if (entry.state === 'running') return `${host} · ${uiText(entry.mode === 'rendered' ? 'surfing.activity.rendering' : 'surfing.activity.fetching')}`
  if (entry.state === 'error') return `${host} · ${uiText(`surfing.activity.error.${entry.error ?? 'network'}`)}`
  return [
    host,
    entry.status == null ? null : String(entry.status),
    entry.bytes == null ? null : formatBytes(entry.bytes),
    entry.durationMs == null ? null : formatDuration(entry.durationMs),
    entry.mode === 'rendered' ? uiText('surfing.activity.rendered') : null,
    entry.cached ? uiText('surfing.activity.cached') : null
  ].filter(Boolean).join(' · ')
}

/** The Panel's row handlers, stable across renders (each forwards to the latest render's), so unchanged rows skip redrawing. */
type RowActions = {
  openPage: (page: SavedPage, e: React.MouseEvent) => void
  historyMenu: (page: SavedPage, e: React.MouseEvent) => void
  deleteHistory: (id: string) => void
  openActivity: (entry: WebAgentActivity, e: React.MouseEvent) => void
  activityMenu: (entry: WebAgentActivity, e: React.MouseEvent) => void
  deleteActivity: (id: string) => void
  newFolder: (kind: SavedKind, parentId?: string) => void
  addCurrentToReading: () => void
}

/** `language` only redraws the row's text when the UI language changes. */
const ActivityRowView: FC<{ entry: WebAgentActivity; timestamp: string; actions: RowActions; language: string }> = ({ entry, timestamp, actions }) => {
  const onOpen = (e: React.MouseEvent): void => actions.openActivity(entry, e)
  const onDelete = entry.state === 'running' ? undefined : () => actions.deleteActivity(entry.id)
  return <div className={`web-list-row web-activity-row is-${entry.state}`} onContextMenu={(e) => actions.activityMenu(entry, e)}>
    <span className="web-activity-mark" aria-label={uiText(`surfing.activity.state.${entry.state}`)}>
      {entry.state === 'running' ? <span className="web-activity-spinner" /> : entry.state === 'done' ? <CheckIcon /> : <FailedIcon />}
    </span>
    <button className="web-list-open" onClick={onOpen} onAuxClick={(e) => { if (e.button === 1) { e.preventDefault(); onOpen(e) } }}>
      <span className="web-list-title">{entry.state === 'running' ? hostOf(entry.url) : entry.title || entry.url}</span>
      <span className="web-list-url">
        {entry.state !== 'running' && <span className="web-list-ts">{timestamp} · </span>}
        {activityDetail(entry)}
      </span>
    </button>
    {onDelete && (
      <button className="web-list-remove" title={uiText('surfing.activity.deleteEntry')} aria-label={uiText('surfing.activity.deleteEntry')} onClick={onDelete}>
        ×
      </button>
    )}
  </div>
}

/** A collapsible time group (This morning, Yesterday, …) shared by the Timeline and the Assistant list. */
const TimeGroup: FC<{
  label: string
  count: number
  collapsed: boolean
  deleteLabel: string
  onToggle: () => void
  onDelete: () => void
  onMenu: (e: React.MouseEvent) => void
  children: ReactNode
}> = ({ label, count, collapsed, deleteLabel, onToggle, onDelete, onMenu, children }) => (
  <div className="web-group">
    <div className="web-group-label" onContextMenu={onMenu}>
      <button className="web-group-toggle" aria-expanded={!collapsed} onClick={onToggle}>
        <ChevronRightIcon className={`web-folder-chevron${collapsed ? '' : ' is-open'}`} />
        <span className="web-group-name">{label}</span>
        <span className="web-group-count">{count}</span>
      </button>
      <button className="web-group-delete" title={deleteLabel} aria-label={deleteLabel} onClick={onDelete}>
        <TrashIcon />
      </button>
    </div>
    {!collapsed && children}
  </div>
)

/** The active list's rows. */
const ListPane: FC<{ children: ReactNode }> = ({ children }) => (
  <div className="web-sec">
    <div className="web-list">{children}</div>
  </div>
)

/**
 * The profile menu shared by the sidebar switcher and the page toolbar's round
 * profile switch: profiles, a separator, Edit profile (the shown profile's settings
 * page) and New private tab.
 */
export function profileMenuItems({ profiles, shown, isPrivate, onSelect, onPrivate }: {
  profiles: WebProfile[]
  shown: WebProfile | undefined
  isPrivate: boolean
  onSelect: (id: string) => void
  onPrivate: () => void
}): UiMenuItem[] {
  return [
    ...profiles.map((p) => ({
      id: p.id,
      label: p.name,
      type: 'radio' as const,
      checked: !isPrivate && p.id === shown?.id,
      icon: <MenuProfileMark icon={p.icon} name={p.name} className="web-profile-mark web-profile-mark--plain" />,
      onSelect: () => onSelect(p.id)
    })),
    { type: 'separator' as const },
    {
      id: 'edit-profile',
      label: uiText('surfing.profile.edit'),
      icon: <PencilIcon />,
      enabled: Boolean(shown),
      onSelect: () => { if (shown) openProfileSettings(shown.id) }
    },
    {
      id: 'private',
      label: uiText('auto.b44a40a69a18'),
      type: 'radio' as const,
      checked: isPrivate,
      icon: <IncognitoIcon />,
      onSelect: onPrivate
    }
  ]
}

/** A private tab runs in the Incognito session but leaves the sidebar on the
 *  user's own profile (opening one is not a profile switch). */
export function openPrivateTab(): void {
  const store = getStore()
  if (!store) return
  const id = store.openTab('', INCOGNITO_PROFILE_ID)
  api.workspace.openMainTab({ instanceId: id, title: uiText('auto.6f23a36f0aa1'), newTab: true })
}

/**
 * The profile switcher: a field-styled button that draws its own closed state and
 * opens the host's shared menu (so it follows Appearance → Action menus and stays
 * clamped to the viewport). The list ends in a permanent private-tab action, the
 * way every browser keeps Incognito one click away, and an Edit profile action
 * that opens the shown profile's settings page.
 *
 * `shown` is the session the *focused* tab is actually running in, which is not
 * always the active profile: a private tab runs in Incognito while the sidebar
 * stays on the user's own profile. The button names that session (and the private
 * row ticks) so "am I browsing privately right now?" is answerable at a glance.
 */
const ProfileButton: FC<{
  profiles: WebProfile[]
  shown: WebProfile | undefined
  isPrivate: boolean
  onSelect: (id: string) => void
  onPrivate: () => void
}> = ({ profiles, shown, isPrivate, onSelect, onPrivate }) => {
  const ref = React.useRef<HTMLButtonElement>(null)
  const name = shown?.name ?? ''
  const open = (): void => {
    const anchor = ref.current
    if (!anchor) return
    void api.ui.openMenu(profileMenuItems({ profiles, shown, isPrivate, onSelect, onPrivate }), { anchor, align: 'start' })
  }
  return (
    <button ref={ref} className="web-profile-btn" title={name} aria-haspopup="menu" onClick={open}>
      {isPrivate ? <IncognitoIcon className="web-profile-mark" /> : <ProfileMark icon={shown?.icon} name={name} />}
      <span className="web-profile-label">{name}</span>
      <ChevronIcon className="web-profile-chevron" />
    </button>
  )
}

/** Timeline row: title, host and time, with a delete button. Rows never carry the full address as a tooltip. */
const HistoryRowView: FC<{ page: SavedPage; timestamp: string; actions: RowActions; language: string }> = ({ page, timestamp, actions }) => {
  const onOpen = (e: React.MouseEvent): void => actions.openPage(page, e)
  const onDelete = page.id ? () => actions.deleteHistory(page.id!) : undefined
  return <div className="web-list-row" onContextMenu={(e) => actions.historyMenu(page, e)}>
    <button className="web-list-open" onClick={onOpen} onAuxClick={(e) => { if (e.button === 1) { e.preventDefault(); onOpen(e) } }}>
      <span className="web-list-title">{page.title || page.url}</span>
      <span className="web-list-url">
        {hostOf(page.url)}
        <span className="web-list-ts"> · {timestamp}</span>
      </span>
    </button>
    {onDelete && (
      <button className="web-list-remove" title={uiText('surfing.history.deleteEntry')} aria-label={uiText('surfing.history.deleteEntry')} onClick={onDelete}>
        ×
      </button>
    )}
  </div>
}

/** The site icon of a saved page, falling back to a globe until (or unless) the site has one. */
const Favicon: FC<{ url: string }> = ({ url }) => {
  const [, redraw] = React.useReducer((n: number) => n + 1, 0)
  React.useEffect(() => subscribeFavicons(redraw), [])
  const icon = faviconFor(api, url, {})
  return icon
    ? <img className="web-list-favicon" src={icon} alt="" draggable={false} />
    : <GlobeIcon className="web-list-favicon web-list-favicon--blank" />
}

/** Inline name editor for a page or folder row: Enter or leaving the field saves, Escape cancels. */
const RenameInput: FC<{ value: string; label: string; onDone: (value: string | null) => void }> = ({ value, label, onDone }) => {
  const done = React.useRef(false)
  const finish = (next: string | null): void => {
    if (done.current) return
    done.current = true
    onDone(next)
  }
  return (
    <input
      className="web-rename-input"
      aria-label={label}
      defaultValue={value}
      autoFocus
      onFocus={(e) => e.currentTarget.select()}
      onClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => {
        e.stopPropagation()
        if (e.key === 'Enter') { e.preventDefault(); finish(e.currentTarget.value) }
        if (e.key === 'Escape') { e.preventDefault(); finish(null) }
      }}
      onBlur={(e) => finish(e.currentTarget.value)}
    />
  )
}

type SavedKind = 'favorite' | 'reading'
type SavedItem = { type: 'page'; page: SavedPage } | { type: 'folder'; folder: SavedFolder }
type DropZone = 'before' | 'after' | 'into'

/** The drag image: a compact chip with the row's icon and name, like a Files drag. */
function setDragGhost(e: React.DragEvent, label: string): void {
  if (!e.dataTransfer.setDragImage) return
  const ghost = document.createElement('div')
  ghost.className = 'web-drag-ghost'
  const icon = e.currentTarget.querySelector('.web-list-favicon, .web-folder-icon')
  if (icon) ghost.appendChild(icon.cloneNode(true))
  const text = document.createElement('span')
  text.textContent = label
  ghost.appendChild(text)
  document.body.appendChild(ghost)
  e.dataTransfer.setDragImage(ghost, 14, ghost.offsetHeight / 2 || 14)
  setTimeout(() => ghost.remove(), 0)
}
const itemKey = (item: SavedItem): string => item.type === 'page' ? `p:${item.page.url}` : `f:${item.folder.id}`
const itemParent = (item: SavedItem): string | undefined => item.type === 'page' ? item.page.folderId : item.folder.parentId
const storeItem = (item: SavedItem): { type: 'page'; url: string } | { type: 'folder'; id: string } =>
  item.type === 'page' ? { type: 'page', url: item.page.url } : { type: 'folder', id: item.folder.id }

/** Folders open in this window stay open while the sidebar switches lists. */
const expandedFolders = new Set<string>()

/**
 * Favorites or Reading list as a folder tree: folders (nested to any depth) list
 * before pages at every level. Rows drag onto a folder to move into it, or above
 * and below a row to reorder; a drop on the empty list area moves to the top
 * level. Every row also has a context menu (Rename, Move to, Remove) so nothing
 * needs a pointer drag.
 */
const NO_ITEMS: UiMenuItem[] = []

/** `revision` redraws the tree after the Panel folds or unfolds every folder; `language` after a language change. */
const SavedTreeView: FC<{
  kind: SavedKind
  profileId: string
  pages: SavedPage[]
  folders: SavedFolder[]
  emptyText: string
  editing: string | null
  setEditing: (key: string | null) => void
  actions: RowActions
  rootItems?: UiMenuItem[]
  onFoldChange?: () => void
  revision: number
  language: string
}> = ({ kind, profileId, pages, folders, emptyText, editing, setEditing, actions, rootItems = NO_ITEMS, onFoldChange }) => {
  const onOpen = actions.openPage
  const onNewFolder = (parentId?: string): void => actions.newFolder(kind, parentId)
  const [, redraw] = React.useReducer((n: number) => n + 1, 0)
  const [drop, setDrop] = React.useState<{ key: string; zone: DropZone } | null>(null)
  const dragging = React.useRef<SavedItem | null>(null)
  const [draggingKey, setDraggingKey] = React.useState<string | null>(null)
  const springTimer = React.useRef<{ id: string; timer: ReturnType<typeof setTimeout> } | null>(null)
  const stopSpring = (): void => {
    if (springTimer.current) clearTimeout(springTimer.current.timer)
    springTimer.current = null
  }
  /** A closed folder held under the pointer opens, so a row can travel deeper. */
  const springOpen = (id: string): void => {
    if (springTimer.current?.id === id || expandedFolders.has(id)) return
    stopSpring()
    springTimer.current = { id, timer: setTimeout(() => { springTimer.current = null; if (dragging.current) setOpen(id, true) }, 650) }
  }
  const endDrag = (): void => {
    dragging.current = null
    stopSpring()
    setDraggingKey(null)
    setDrop(null)
  }
  React.useEffect(() => stopSpring, [])
  const store = getStore()

  const counts = React.useMemo(() => {
    const parents = new Map(folders.map((f) => [f.id, f.parentId]))
    const result = new Map<string, number>()
    for (const page of pages) {
      const seen = new Set<string>()
      for (let at = page.folderId; at && parents.has(at) && !seen.has(at); at = parents.get(at)) {
        seen.add(at)
        result.set(at, (result.get(at) ?? 0) + 1)
      }
    }
    return result
  }, [pages, folders])

  /** Each level's folders and pages in list order, keyed by their parent folder (undefined: the top level). */
  const levels = React.useMemo(() => {
    const result = new Map<string | undefined, { folders: SavedFolder[]; pages: SavedPage[] }>()
    const level = (parentId: string | undefined) => {
      let entry = result.get(parentId)
      if (!entry) result.set(parentId, entry = { folders: [], pages: [] })
      return entry
    }
    for (const folder of folders) level(folder.parentId).folders.push(folder)
    for (const page of pages) level(page.folderId).pages.push(page)
    return result
  }, [pages, folders])

  const setOpen = (id: string, open: boolean): void => {
    if (open) expandedFolders.add(id)
    else expandedFolders.delete(id)
    redraw()
    onFoldChange?.()
  }

  const move = (item: SavedItem, parentId: string | undefined, index: number): void => {
    if (parentId) setOpen(parentId, true)
    void store?.moveSaved(profileId, kind, storeItem(item), parentId, index)
  }

  const remove = async (item: SavedItem): Promise<void> => {
    if (!store) return
    if (item.type === 'page') { await store.removeSaved(profileId, kind, item.page.url); return }
    const family = folderFamily(folders, item.folder.id)
    if (family.size > 1 || pages.some((p) => p.folderId && family.has(p.folderId))) {
      const choice = await api.ui.confirm({
        title: uiText('surfing.folder.deleteTitle', { p0: item.folder.name }),
        message: uiText('surfing.folder.deleteMessage'),
        actions: [
          { label: uiText('auto.77dfd2135f4d'), value: 'cancel', variant: 'ghost' },
          { label: uiText('auto.f6fdbe48dc54'), value: 'delete', variant: 'danger' }
        ]
      })
      if (choice !== 'delete') return
    }
    await store.deleteSavedFolder(profileId, kind, item.folder.id)
  }

  const rename = (item: SavedItem, value: string | null): void => {
    setEditing(null)
    if (value === null || !store) return
    if (item.type === 'page') void store.renameSaved(profileId, kind, item.page.url, value)
    else void store.renameSavedFolder(profileId, kind, item.folder.id, value)
  }

  /** The row's menu, at the pointer for a right click or under the ⋯ button that opened it. */
  const openMenu = (item: SavedItem, e: React.MouseEvent, fromButton = false): void => {
    e.preventDefault()
    e.stopPropagation()
    const rect = fromButton ? e.currentTarget.getBoundingClientRect() : null
    const blocked = item.type === 'folder' ? folderFamily(folders, item.folder.id) : new Set<string>()
    const current = itemParent(item)
    const target = (id: string, label: string, parentId: string | undefined, icon: ReactNode): UiMenuItem => ({
      id,
      label,
      icon,
      type: 'radio' as const,
      checked: parentId === current,
      onSelect: () => { if (parentId !== current) move(item, parentId, Number.MAX_SAFE_INTEGER) }
    })
    // A folder with subfolders opens its own submenu: the folder itself first, then its children, to any depth.
    const listed = new Set<string>()
    const folderTargets = (parentId: string | undefined): UiMenuItem[] => folders
      .filter((f) => f.parentId === parentId && !blocked.has(f.id) && !listed.has(f.id))
      .map((f) => {
        listed.add(f.id)
        const children = folderTargets(f.id)
        if (!children.length) return target(`move:${f.id}`, f.name, f.id, <FolderIcon />)
        return { id: `into:${f.id}`, label: f.name, icon: <FolderIcon />, submenu: [target(`move:${f.id}`, f.name, f.id, <FolderOpenIcon />), { type: 'separator' as const }, ...children] }
      })
    const topLevel = folderTargets(undefined)
    const items: UiMenuItem[] = [
      ...(item.type === 'page'
        ? [{ id: 'open', label: uiText('surfing.saved.openNewTab'), icon: <OpenTabIcon />, onSelect: () => { store?.openUrl(item.page.url, item.page.title) } }]
        : [{ id: 'subfolder', label: uiText('surfing.folder.newSub'), icon: <FolderPlusIcon />, onSelect: () => onNewFolder(item.folder.id) }]),
      { id: 'rename', label: uiText('surfing.saved.rename'), icon: <PencilIcon />, onSelect: () => setEditing(itemKey(item)) },
      {
        id: 'move',
        label: uiText('surfing.saved.moveTo'),
        icon: <FolderIcon />,
        submenu: [
          target('move:', uiText('surfing.saved.topLevel'), undefined, kind === 'favorite' ? <StarIcon /> : <EyeglassesIcon />),
          ...(topLevel.length ? [{ type: 'separator' as const }, ...topLevel] : [])
        ]
      },
      { type: 'separator' },
      { id: 'remove', label: uiText(item.type === 'page' ? 'auto.e963907dac5c' : 'surfing.folder.delete'), icon: <TrashIcon />, danger: true, onSelect: () => void remove(item) }
    ]
    void api.ui.openMenu(items, rect ? { x: rect.left, y: rect.bottom } : { x: e.clientX, y: e.clientY })
  }

  /** Right click on the list itself (not a row): New folder, plus what the list adds. */
  const openRootMenu = (e: React.MouseEvent): void => {
    e.preventDefault()
    void api.ui.openMenu([
      { id: 'new-folder', label: uiText('surfing.folder.new'), icon: <FolderPlusIcon />, onSelect: () => onNewFolder() },
      ...rootItems
    ], { x: e.clientX, y: e.clientY })
  }

  const moreButton = (item: SavedItem): ReactNode => (
    <button className="web-list-more" title={uiText('surfing.saved.more')} aria-label={uiText('surfing.saved.more')} aria-haspopup="menu" onClick={(e) => openMenu(item, e, true)}>
      <MoreIcon />
    </button>
  )

  /** Where a drop on `target` lands, or null when the dragged row cannot go there. */
  const zoneFor = (e: React.DragEvent, target: SavedItem): DropZone | null => {
    const moving = dragging.current
    if (!moving || itemKey(moving) === itemKey(target)) return null
    if (moving.type === 'folder') {
      const family = folderFamily(folders, moving.folder.id)
      const inside = target.type === 'folder' ? family.has(target.folder.id) : Boolean(target.page.folderId && family.has(target.page.folderId))
      if (inside) return null
    }
    const rect = e.currentTarget.getBoundingClientRect()
    const y = rect.height ? (e.clientY - rect.top) / rect.height : 0.5
    if (target.type === 'page') return y < 0.5 ? 'before' : 'after'
    if (y < 0.25) return 'before'
    return y > 0.75 && !expandedFolders.has(target.folder.id) ? 'after' : 'into'
  }

  const commitDrop = (target: SavedItem, zone: DropZone): void => {
    const moving = dragging.current
    if (!moving) return
    if (zone === 'into' && target.type === 'folder') { move(moving, target.folder.id, Number.MAX_SAFE_INTEGER); return }
    const parentId = itemParent(target)
    if (moving.type !== target.type) { move(moving, parentId, moving.type === 'page' ? 0 : Number.MAX_SAFE_INTEGER); return }
    const siblings = moving.type === 'page'
      ? pages.filter((p) => p.folderId === parentId && p.url !== moving.page.url).map((p) => `p:${p.url}`)
      : folders.filter((f) => f.parentId === parentId && f.id !== moving.folder.id).map((f) => `f:${f.id}`)
    move(moving, parentId, siblings.indexOf(itemKey(target)) + (zone === 'after' ? 1 : 0))
  }

  const dragProps = (item: SavedItem) => {
    const key = itemKey(item)
    return {
      draggable: editing !== key,
      onDragStart: (e: React.DragEvent) => {
        dragging.current = item
        e.dataTransfer.effectAllowed = 'move'
        e.dataTransfer.setData('text/plain', item.type === 'page' ? item.page.url : item.folder.name)
        setDragGhost(e, item.type === 'page' ? item.page.title || hostOf(item.page.url) : item.folder.name)
        setTimeout(() => { if (dragging.current === item) setDraggingKey(key) }, 0)
      },
      onDragEnd: endDrag,
      onDragOver: (e: React.DragEvent) => {
        const zone = zoneFor(e, item)
        if (!zone) return
        e.preventDefault()
        e.stopPropagation()
        e.dataTransfer.dropEffect = 'move'
        if (zone === 'into' && item.type === 'folder') springOpen(item.folder.id)
        else stopSpring()
        setDrop((prev) => prev?.key === key && prev.zone === zone ? prev : { key, zone })
      },
      onDrop: (e: React.DragEvent) => {
        const zone = zoneFor(e, item)
        if (!zone) return
        e.preventDefault()
        e.stopPropagation()
        commitDrop(item, zone)
        endDrag()
      }
    }
  }

  const dropClass = (key: string): string =>
    (drop?.key === key && drop.zone !== 'into' ? ` is-drop-${drop.zone}` : '') + (draggingKey === key ? ' is-dragging' : '')

  const renderLevel = (parentId: string | undefined, depth: number): ReactNode[] => [
    ...(levels.get(parentId)?.folders ?? []).map((folder) => {
      const item: SavedItem = { type: 'folder', folder }
      const key = itemKey(item)
      const open = expandedFolders.has(folder.id)
      const style = { '--web-depth': depth } as React.CSSProperties
      return (
        <div key={key} className={`web-folder-block${drop?.key === key && drop.zone === 'into' ? ' is-drop-into' : ''}`}>
          <div className={`web-list-row web-folder-row${dropClass(key)}`} style={style} {...dragProps(item)} onContextMenu={(e) => openMenu(item, e)}>
            {editing === key ? (
              <div className="web-list-open web-saved-open" style={style}>
                <ChevronRightIcon className={`web-folder-chevron${open ? ' is-open' : ''}`} />
                <FolderIcon className="web-folder-icon" />
                <RenameInput value={folder.name} label={uiText('surfing.folder.nameLabel')} onDone={(value) => rename(item, value)} />
              </div>
            ) : (
              <button className="web-list-open web-saved-open" style={style} aria-expanded={open} onClick={() => setOpen(folder.id, !open)}>
                <ChevronRightIcon className={`web-folder-chevron${open ? ' is-open' : ''}`} />
                <FolderIcon className="web-folder-icon" />
                <span className="web-list-title">{folder.name}</span>
                <span className="web-folder-count">{counts.get(folder.id) ?? 0}</span>
              </button>
            )}
            {moreButton(item)}
          </div>
          {open && renderLevel(folder.id, depth + 1)}
        </div>
      )
    }),
    ...(levels.get(parentId)?.pages ?? []).map((page) => {
      const item: SavedItem = { type: 'page', page }
      const key = itemKey(item)
      const style = { '--web-depth': depth } as React.CSSProperties
      const open = (e: React.MouseEvent): void => onOpen(page, e)
      return (
        <div key={key} className={`web-list-row web-saved-row${dropClass(key)}`} style={style} {...dragProps(item)} onContextMenu={(e) => openMenu(item, e)}>
          {editing === key ? (
            <div className="web-list-open web-saved-open" style={style}>
              <Favicon url={page.url} />
              <RenameInput value={page.title || page.url} label={uiText('surfing.saved.nameLabel')} onDone={(value) => rename(item, value)} />
            </div>
          ) : (
            <button className="web-list-open web-saved-open" style={style} onClick={open} onAuxClick={(e) => { if (e.button === 1) { e.preventDefault(); open(e) } }}>
              <Favicon url={page.url} />
              <span className="web-saved-text">
                <span className="web-list-title">{page.title || page.url}</span>
                <span className="web-list-url">{hostOf(page.url)}</span>
              </span>
            </button>
          )}
          {moreButton(item)}
        </div>
      )
    })
  ]

  return (
    <div
      className={`web-saved-tree${drop?.key === '' ? ' is-drop-root' : ''}`}
      onContextMenu={openRootMenu}
      onDragOver={(e) => {
        if (!dragging.current) return
        e.preventDefault()
        e.dataTransfer.dropEffect = 'move'
        stopSpring()
        if (drop?.key !== '') setDrop({ key: '', zone: 'into' })
      }}
      onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) { stopSpring(); setDrop(null) } }}
      onDrop={(e) => {
        const moving = dragging.current
        if (!moving) return
        e.preventDefault()
        move(moving, undefined, Number.MAX_SAFE_INTEGER)
        endDrag()
      }}
    >
      {pages.length || folders.length ? renderLevel(undefined, 0) : <div className="web-empty">{emptyText}</div>}
      {drop?.key === '' && <div className="web-drop-end" aria-hidden="true" />}
    </div>
  )
}

/**
 * `surfing.panel` (left_sidebar) — a browser-style sidebar: a profile dropdown that
 * picks the session new tabs open in (plus a permanent private-tab action), a
 * button that opens a fresh browser workspace tab (its own address bar takes the
 * url), and the active profile's Favorites, Reading list and Timeline. A private
 * profile (Incognito) keeps no Timeline.
 */
export const Panel: FC = () => {
  const HistoryRow = memoized(HistoryRowView), ActivityRow = memoized(ActivityRowView), SavedTree = memoized(SavedTreeView)
  const { snap } = useWeb()
  const [selectedList, setListKind] = React.useState<ListKind>('favorites')
  const [editing, setEditing] = React.useState<string | null>(null)
  const [foldRevision, redrawGroups] = React.useReducer((n: number) => n + 1, 0)
  const activeWeb = useActiveWebContext()
  const { dateFormat, timeFormat } = useHostDateFormat()
  const language = useLanguage()
  const activeId = snap.activeProfileId
  const activeProfile = snap.profiles.find((p) => p.id === activeId)
  const switcher = normalProfiles(snap.profiles)

  // The session the focused tab actually runs in. A private tab is not a profile
  // switch, so the sidebar (and its lists) stay on the user's own profile — but
  // the switcher must still say "Incognito" while that tab has focus, or there is
  // no way to tell a private tab from a normal one.
  const focusedProfileId = activeWeb ? snap.tabs[activeWeb.instanceId]?.profileId : undefined
  const focusedProfile = focusedProfileId ? snap.profiles.find((p) => p.id === focusedProfileId) : undefined
  const showingPrivate = isIncognito(focusedProfile)
  const shownProfile = showingPrivate ? focusedProfile : activeProfile
  // A profile with its Assistant switch off hides the Assistant list; a selected one falls back to Favorites.
  const assistantShown = !shownProfile || isIncognito(shownProfile) || shownProfile.assistant
  const listKind: ListKind = selectedList === 'assistant' && !assistantShown ? 'favorites' : selectedList
  React.useEffect(() => { if (!assistantShown && selectedList === 'assistant') setListKind('favorites') }, [assistantShown, selectedList])

  /** Open a fresh tab in the active profile — empty, so the guest loads the
   *  homepage and the tab's own address bar takes over from here. */
  const openNewTab = (): void => {
    getStore()?.openUrl('')
  }

  const switchProfile = (id: string): void => {
    const store = getStore()
    if (!store) return
    if (id !== activeId) store.setActiveProfile(id)
    if (!activeWeb || focusedProfileId === id) return
    const instanceId = store.openTab('', id)
    api.workspace.openMainTab({
      instanceId,
      title: uiText('auto.6f23a36f0aa1'),
      newTab: true
    })
  }

  /** Plain click stays in the current tab: it navigates the focused web tab, or opens the page in place of
   *  the focused tab. The platform Mod key (⌘ on macOS, Ctrl elsewhere) or a middle click opens a new tab. */
  const openPage = (page: SavedPage, e: React.MouseEvent): void => {
    const store = getStore()
    if (!store) return
    if (api.ui.hasModKey(e) || e.button === 1) {
      store.openUrl(page.url, page.title)
      return
    }
    if (activeWeb) {
      store.navigate(activeWeb.instanceId, page.url)
      return
    }
    const instanceId = store.openTab(page.url)
    api.workspace.openMainTab({ instanceId, title: store.openingTitle(instanceId, page.title || page.url) })
  }

  const addCurrentToFavorites = (): void => {
    const store = getStore()
    if (!activeWeb?.url || !store || store.isFavorite(activeId, activeWeb.url)) return
    void store.toggleFavorite(activeId, { url: activeWeb.url, title: activeWeb.title, ts: Date.now() })
  }

  const addCurrentToReading = (): void => {
    if (!activeWeb?.url) return
    void getStore()?.addToReadingList(activeId, { url: activeWeb.url, title: activeWeb.title, ts: Date.now() })
  }

  /** A rendered fetch reveals its visible tab; any other fetch opens its page like a saved row. */
  const openActivity = (entry: WebAgentActivity, e: React.MouseEvent): void => {
    if (entry.instanceId && snap.tabs[entry.instanceId] && !(api.ui.hasModKey(e) || e.button === 1)) {
      api.workspace.openMainTab({ instanceId: entry.instanceId })
      return
    }
    openPage({ url: entry.url, title: entry.title, ts: entry.ts }, e)
  }

  /** Create a folder (inside `parentId` when given) and open its name for typing. */
  const newFolder = async (kind: SavedKind, parentId?: string): Promise<void> => {
    const store = getStore()
    if (!store) return
    if (parentId) expandedFolders.add(parentId)
    const id = await store.createSavedFolder(activeId, kind, uiText('surfing.folder.new'), parentId)
    setEditing(`f:${id}`)
  }

  /** The Timeline's or the Assistant list's group state and delete. */
  const groupKind = (assistant: boolean) => assistant
    ? { folded: collapsedActivity, prefix: 'surfing.activity', remove: (ids: string[]) => getStore()?.deleteAgentActivity(ids) }
    : { folded: collapsedGroups, prefix: 'surfing.history', remove: (ids: string[]) => getStore()?.deleteHistoryEntries(activeId, ids) }

  const deleteGroup = async (key: TimelineGroupKey, items: Array<{ id?: string; state?: string }>, assistant = false): Promise<void> => {
    const ids = items.flatMap((entry) => entry.id && entry.state !== 'running' ? [entry.id] : [])
    if (!ids.length) return
    const { prefix, remove } = groupKind(assistant)
    const choice = await api.ui.confirm({
      title: uiText('surfing.history.deleteGroupTitle', { p0: timelineGroupLabel(key) }),
      message: uiText(ids.length === 1 ? `${prefix}.deleteGroupMessageOne` : `${prefix}.deleteGroupMessage`, { p0: String(ids.length) }),
      actions: [
        { label: uiText('auto.77dfd2135f4d'), value: 'cancel', variant: 'ghost' },
        { label: uiText('auto.f6fdbe48dc54'), value: 'delete', variant: 'danger' }
      ]
    })
    if (choice === 'delete') await remove(ids)
  }

  const toggleGroup = (key: TimelineGroupKey, assistant = false): void => {
    const { folded } = groupKind(assistant)
    if (folded.has(key)) folded.delete(key)
    else folded.add(key)
    redrawGroups()
  }

  const groupMenu = (key: TimelineGroupKey, items: Array<{ id?: string; state?: string }>, e: React.MouseEvent, assistant = false): void => {
    e.preventDefault()
    const { folded } = groupKind(assistant)
    void api.ui.openMenu([
      { id: 'toggle', label: uiText(folded.has(key) ? 'surfing.history.expandAll' : 'surfing.history.collapseAll'), icon: folded.has(key) ? <ExpandAllIcon /> : <CollapseAllIcon />, onSelect: () => toggleGroup(key, assistant) },
      { type: 'separator' },
      { id: 'delete', label: uiText('surfing.history.deleteGroup'), icon: <TrashIcon />, danger: true, onSelect: () => void deleteGroup(key, items, assistant) }
    ], { x: e.clientX, y: e.clientY })
  }

  const activityMenu = (entry: WebAgentActivity, e: React.MouseEvent): void => {
    e.preventDefault()
    void api.ui.openMenu([
      { id: 'open', label: uiText('surfing.saved.openNewTab'), icon: <OpenTabIcon />, onSelect: () => { getStore()?.openUrl(entry.url, entry.title) } },
      ...(entry.state !== 'running' ? [
        { type: 'separator' as const },
        { id: 'delete', label: uiText('surfing.activity.deleteEntry'), icon: <TrashIcon />, danger: true, onSelect: () => void getStore()?.deleteAgentActivity([entry.id]) }
      ] : [])
    ], { x: e.clientX, y: e.clientY })
  }

  const clearActivity = async (): Promise<void> => {
    const choice = await api.ui.confirm({
      title: uiText('surfing.activity.clearTitle'),
      message: uiText('surfing.activity.clearMessage'),
      actions: [
        { label: uiText('auto.77dfd2135f4d'), value: 'cancel', variant: 'ghost' },
        { label: uiText('auto.719ea396ad92'), value: 'clear', variant: 'danger' }
      ]
    })
    if (choice === 'clear') await getStore()?.clearAgentActivity()
  }

  const historyMenu = (page: SavedPage, e: React.MouseEvent): void => {
    e.preventDefault()
    void api.ui.openMenu([
      { id: 'open', label: uiText('surfing.saved.openNewTab'), icon: <OpenTabIcon />, onSelect: () => { getStore()?.openUrl(page.url, page.title) } },
      ...(page.id ? [
        { type: 'separator' as const },
        { id: 'delete', label: uiText('surfing.history.deleteEntry'), icon: <TrashIcon />, danger: true, onSelect: () => void getStore()?.deleteHistoryEntries(activeId, [page.id!]) }
      ] : [])
    ], { x: e.clientX, y: e.clientY })
  }

  const clearHistory = async (): Promise<void> => {
    const choice = await api.ui.confirm({
      title: uiText('surfing.history.clearTitle'),
      message: uiText('surfing.history.clearMessage'),
      actions: [
        { label: uiText('auto.77dfd2135f4d'), value: 'cancel', variant: 'ghost' },
        { label: uiText('auto.719ea396ad92'), value: 'clear', variant: 'danger' }
      ]
    })
    if (choice === 'clear') await getStore()?.clearHistory(activeId)
  }

  const latest = React.useRef<RowActions>(null!)
  latest.current = {
    openPage, historyMenu, openActivity, activityMenu, addCurrentToReading,
    deleteHistory: (id) => void getStore()?.deleteHistoryEntries(activeId, [id]),
    deleteActivity: (id) => void getStore()?.deleteAgentActivity([id]),
    newFolder: (kind, parentId) => void newFolder(kind, parentId)
  }
  const actions = React.useMemo<RowActions>(() => ({
    openPage: (page, e) => latest.current.openPage(page, e),
    historyMenu: (page, e) => latest.current.historyMenu(page, e),
    deleteHistory: (id) => latest.current.deleteHistory(id),
    openActivity: (entry, e) => latest.current.openActivity(entry, e),
    activityMenu: (entry, e) => latest.current.activityMenu(entry, e),
    deleteActivity: (id) => latest.current.deleteActivity(id),
    newFolder: (kind, parentId) => latest.current.newFolder(kind, parentId),
    addCurrentToReading: () => latest.current.addCurrentToReading()
  }), [])

  const showTimeline = listKind === 'timeline' && !shownProfile?.private
  const timelineDay = timelineKey()
  const historyGroups = React.useMemo(() => showTimeline ? groupHistory(snap.history) : [], [showTimeline, snap.history, timelineDay])
  const historyStamps = React.useMemo(() => historyGroups.map((group) => group.items.map((p) => formatHistoryTimestamp(p.ts, dateFormat, timeFormat))), [historyGroups, dateFormat, timeFormat])
  const anyGroupOpen = historyGroups.some((group) => !collapsedGroups.has(group.key))
  const showActivity = listKind === 'assistant'
  const activityGroups = React.useMemo(() => showActivity ? groupHistory(snap.agentActivity) : [], [showActivity, snap.agentActivity, timelineDay])
  const activityStamps = React.useMemo(() => activityGroups.map((group) => group.items.map((entry) => ['morning', 'afternoon', 'evening'].includes(group.key) ? formatHistoryTimestamp(entry.ts, dateFormat, timeFormat).split(' · ').at(-1)! : formatHistoryTimestamp(entry.ts, dateFormat, timeFormat))), [activityGroups, dateFormat, timeFormat])
  const hasCurrent = Boolean(activeWeb?.url)
  const readingRootItems = React.useMemo<UiMenuItem[]>(() => hasCurrent ? [{ id: 'add-current', label: uiText('surfing.reading.addCurrent'), icon: <PlusIcon />, onSelect: actions.addCurrentToReading }] : [], [hasCurrent, actions, language])
  const anyActivityOpen = activityGroups.some((group) => !collapsedActivity.has(group.key))
  const savedKind: SavedKind | null = listKind === 'favorites' ? 'favorite' : listKind === 'reading' ? 'reading' : null
  const savedFolders = listKind === 'favorites' ? snap.favoriteFolders : snap.readingFolders
  const anyFolderOpen = savedFolders.some((folder) => expandedFolders.has(folder.id))
  const canAddCurrent = Boolean(activeWeb?.url) && !(listKind === 'favorites' && getStore()?.isFavorite(activeId, activeWeb!.url))
  const listTools: ReactNode =
    savedKind ? (
      <>
        <ToolButton
          label={uiText(anyFolderOpen ? 'surfing.history.collapseAll' : 'surfing.history.expandAll')}
          disabled={!savedFolders.length}
          onClick={() => {
            for (const folder of savedFolders) {
              if (anyFolderOpen) expandedFolders.delete(folder.id)
              else expandedFolders.add(folder.id)
            }
            redrawGroups()
          }}
        >
          {anyFolderOpen ? <CollapseAllIcon /> : <ExpandAllIcon />}
        </ToolButton>
        <ToolButton label={uiText('surfing.folder.new')} onClick={() => void newFolder(savedKind)}><FolderPlusIcon /></ToolButton>
        <ToolButton label={uiText('surfing.reading.addCurrent')} disabled={!canAddCurrent} onClick={savedKind === 'favorite' ? addCurrentToFavorites : addCurrentToReading}><PlusIcon /></ToolButton>
      </>
    ) : listKind === 'timeline' && historyGroups.length > 0 ? (
      <>
        <ToolButton
          label={uiText(anyGroupOpen ? 'surfing.history.collapseAll' : 'surfing.history.expandAll')}
          onClick={() => {
            for (const group of historyGroups) {
              if (anyGroupOpen) collapsedGroups.add(group.key)
              else collapsedGroups.delete(group.key)
            }
            redrawGroups()
          }}
        >
          {anyGroupOpen ? <CollapseAllIcon /> : <ExpandAllIcon />}
        </ToolButton>
        <ToolButton label={uiText('surfing.history.clearAll')} danger onClick={() => void clearHistory()}><TrashIcon /></ToolButton>
      </>
    ) : listKind === 'assistant' && activityGroups.length > 0 ? (
      <>
        <ToolButton
          label={uiText(anyActivityOpen ? 'surfing.history.collapseAll' : 'surfing.history.expandAll')}
          onClick={() => {
            for (const group of activityGroups) {
              if (anyActivityOpen) collapsedActivity.add(group.key)
              else collapsedActivity.delete(group.key)
            }
            redrawGroups()
          }}
        >
          {anyActivityOpen ? <CollapseAllIcon /> : <ExpandAllIcon />}
        </ToolButton>
        <ToolButton label={uiText('surfing.activity.clearAll')} danger disabled={!snap.agentActivity.some((entry) => entry.state !== 'running')} onClick={() => void clearActivity()}><TrashIcon /></ToolButton>
      </>
    ) : null

  return (
    <div className="web-panel panel-body">
      <div className="web-topbar">
        <ProfileButton
          profiles={switcher}
          shown={shownProfile}
          isPrivate={showingPrivate}
          onSelect={switchProfile}
          onPrivate={openPrivateTab}
        />
        <button className="web-icon-btn" title={uiText('auto.7b144127f2b1')} aria-label={uiText('auto.7b144127f2b1')} onClick={openNewTab}>
          <ValleyIcon />
        </button>
      </div>

      <ListTabs active={listKind} fetching={snap.agentActivity.some((entry) => entry.state === 'running')} assistant={assistantShown} onSelect={setListKind} tools={listTools} />

      {listKind === 'favorites' && (
        <ListPane>
          <SavedTree
            kind="favorite"
            profileId={activeId}
            pages={snap.favorites}
            folders={snap.favoriteFolders}
            emptyText={uiText('auto.8410cec01806')}
            editing={editing}
            setEditing={setEditing}
            actions={actions}
            onFoldChange={redrawGroups}
            revision={foldRevision}
            language={language}
          />
        </ListPane>
      )}

      {listKind === 'reading' && (
        <ListPane>
          <SavedTree
            kind="reading"
            profileId={activeId}
            pages={snap.readingList}
            folders={snap.readingFolders}
            emptyText={uiText('auto.9fc82698d883')}
            editing={editing}
            setEditing={setEditing}
            actions={actions}
            onFoldChange={redrawGroups}
            rootItems={readingRootItems}
            revision={foldRevision}
            language={language}
          />
        </ListPane>
      )}

      {listKind === 'timeline' && (
        <ListPane>
          {shownProfile?.private ? (
            <div className="web-empty">{uiText('auto.29423e2bbd96')}</div>
          ) : snap.history.length === 0 ? (
            <div className="web-empty">{uiText('auto.933f417e014a')}</div>
          ) : (
            historyGroups.map((group, g) => (
              <TimeGroup
                key={group.key}
                label={timelineGroupLabel(group.key)}
                count={group.items.length}
                collapsed={collapsedGroups.has(group.key)}
                deleteLabel={uiText('surfing.history.deleteGroup')}
                onToggle={() => toggleGroup(group.key)}
                onDelete={() => void deleteGroup(group.key, group.items)}
                onMenu={(e) => groupMenu(group.key, group.items, e)}
              >
                {group.items.map((p, i) => (
                  <HistoryRow key={p.id ?? `${p.url}-${i}`} page={p} timestamp={historyStamps[g][i]} actions={actions} language={language} />
                ))}
              </TimeGroup>
            ))
          )}
        </ListPane>
      )}

      {listKind === 'assistant' && (
        <ListPane>
          {snap.agentActivity.length === 0 ? (
            <div className="web-empty">{uiText('surfing.activity.empty')}</div>
          ) : (
            activityGroups.map((group, g) => (
              <TimeGroup
                key={group.key}
                label={timelineGroupLabel(group.key)}
                count={group.items.length}
                collapsed={collapsedActivity.has(group.key)}
                deleteLabel={uiText('surfing.history.deleteGroup')}
                onToggle={() => toggleGroup(group.key, true)}
                onDelete={() => void deleteGroup(group.key, group.items, true)}
                onMenu={(e) => groupMenu(group.key, group.items, e, true)}
              >
                {group.items.map((entry, i) => (
                  <ActivityRow key={entry.id} entry={entry} timestamp={activityStamps[g][i]} actions={actions} language={language} />
                ))}
              </TimeGroup>
            ))
          )}
        </ListPane>
      )}
    </div>
  )
}
