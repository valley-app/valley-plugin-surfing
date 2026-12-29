import { React } from './runtime'
import { isUiVisual, type UiVisual, type ValleyPluginApi } from '@valley/plugin-sdk'
import type { ReactElement, ReactNode } from 'react'
import { uiText } from './localization'
import { surfingIconSvg, useSurfingIcons } from './profileIcons'

/**
 * Inline SVG glyphs drawn with the host's React. Plugins cannot bundle
 * react-icons (it would pull in a second React), so the glyphs are hand-rolled
 * and stay monochrome via `currentColor`. Each is a component so the JSX only
 * runs at render time — never at module top level.
 */
type IconProps = { className?: string }

const Svg = (props: IconProps & { children: ReactNode }): ReactElement =>
  React.createElement(
    'svg',
    {
      className: props.className,
      width: '1em',
      height: '1em',
      viewBox: '0 0 24 24',
      fill: 'none',
      stroke: 'currentColor',
      strokeWidth: 2,
      strokeLinecap: 'round',
      strokeLinejoin: 'round',
      'aria-hidden': true
    },
    props.children
  )

export const ValleyIcon = (p: IconProps): ReactElement => (
  <svg className={p.className} width="1em" height="1em" viewBox="0 0 24 24" aria-hidden="true"
    style={{ mask: 'var(--icon-open-in-new) center / contain no-repeat' }}>
    <rect width="24" height="24" fill="currentColor" />
  </svg>
)

const INCOGNITO_PATH = 'm4.736 1.968-.892 3.269-.014.058C2.113 5.568 1 6.006 1 6.5 1 7.328 4.134 8 8 8s7-.672 7-1.5c0-.494-1.113-.932-2.83-1.205l-.014-.058-.892-3.27c-.146-.533-.698-.849-1.239-.734C9.411 1.363 8.62 1.5 8 1.5s-1.411-.136-2.025-.267c-.541-.115-1.093.2-1.239.735m.015 3.867a.25.25 0 0 1 .274-.224c.9.092 1.91.143 2.975.143a30 30 0 0 0 2.975-.143.25.25 0 0 1 .05.498c-.918.093-1.944.145-3.025.145s-2.107-.052-3.025-.145a.25.25 0 0 1-.224-.274M3.5 10h2a.5.5 0 0 1 .5.5v1a1.5 1.5 0 0 1-3 0v-1a.5.5 0 0 1 .5-.5m-1.5.5q.001-.264.085-.5H2a.5.5 0 0 1 0-1h3.5a1.5 1.5 0 0 1 1.488 1.312 3.5 3.5 0 0 1 2.024 0A1.5 1.5 0 0 1 10.5 9H14a.5.5 0 0 1 0 1h-.085q.084.236.085.5v1a2.5 2.5 0 0 1-5 0v-.14l-.21-.07a2.5 2.5 0 0 0-1.58 0l-.21.07v.14a2.5 2.5 0 0 1-5 0zm8.5-.5h2a.5.5 0 0 1 .5.5v1a1.5 1.5 0 0 1-3 0v-1a.5.5 0 0 1 .5-.5'

/** A private/incognito glyph — the switcher's permanent "new private tab" row.
 *  Bootstrap's `incognito` artwork, inlined: it is filled (not stroked) and lives
 *  in a 16×16 box, so it draws its own `<svg>` instead of the shared one. */
export const IncognitoIcon = ({ className }: IconProps): ReactElement => (
  <svg className={className} width="1em" height="1em" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
    <path fillRule="evenodd" d={INCOGNITO_PATH} />
  </svg>
)

const visual = (svg: string): UiVisual => ({ kind: 'icon', src: `data:image/svg+xml,${encodeURIComponent(svg.trim())}` })
const stroked = (body: string): UiVisual => visual(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${body}</svg>`)

/** The glyphs of a website tab's header, which Valley draws from plain shapes. */
export const HEADER_ICONS = {
  reload: stroked('<polyline points="23 4 23 10 17 10"/><path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10"/>'),
  incognito: visual(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" fill="currentColor"><path fill-rule="evenodd" d="${INCOGNITO_PATH}"/></svg>`),
  profile: stroked('<circle cx="12" cy="12" r="10"/><circle cx="12" cy="10" r="3"/><path d="M6.2 18.7c1-2.2 3.2-3.7 5.8-3.7s4.8 1.5 5.8 3.7"/>')
}

/** A profile's own icon, or a person for one without an icon: a header button takes shapes, so no first letter. */
export function profileHeaderIcon(icon: string | undefined, owner: ValleyPluginApi): UiVisual {
  const svg = icon ? surfingIconSvg(icon, owner) : undefined
  const own = svg ? visual(svg) : undefined
  return isUiVisual(own) ? own : HEADER_ICONS.profile
}

export const TrashIcon = (p: IconProps): ReactElement => (
  <Svg {...p}>
    <path d="M4 7h16" />
    <path d="M10 11v6M14 11v6" />
    <path d="M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12" />
    <path d="M9 7V5a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2v2" />
  </Svg>
)

/** Reading-list glyph matching the eyeglasses shape used by Bootstrap Icons. */
export const EyeglassesIcon = (p: IconProps): ReactElement => (
  <Svg {...p}>
    <circle cx="7" cy="13" r="4" />
    <circle cx="17" cy="13" r="4" />
    <path d="M11 13h2M3.2 11.3 5 5h2M20.8 11.3 19 5h-2" />
  </Svg>
)

export const StarIcon = ({ className, filled }: IconProps & { filled?: boolean }): ReactElement => (
  <svg className={className} width="1em" height="1em" viewBox="0 0 24 24" fill={filled ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2" />
  </svg>
)

export const PencilIcon = (p: IconProps): ReactElement => (
  <Svg {...p}>
    <path d="M12 20h9" />
    <path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z" />
  </Svg>
)

export const ChevronIcon = (p: IconProps): ReactElement => (
  <Svg {...p}>
    <polyline points="6 9 12 15 18 9" />
  </Svg>
)

export const FolderIcon = (p: IconProps): ReactElement => (
  <Svg {...p}>
    <path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z" />
  </Svg>
)

export const FolderOpenIcon = (p: IconProps): ReactElement => (
  <Svg {...p}>
    <path d="M3 17V7a2 2 0 0 1 2-2h4l2 2h6a2 2 0 0 1 2 2v1" />
    <path d="M3 17l2.4-5.6A2 2 0 0 1 7.2 10H20a1 1 0 0 1 .9 1.4l-2.5 5.4A2 2 0 0 1 16.6 18H4a1 1 0 0 1-1-1Z" />
  </Svg>
)

export const FolderPlusIcon = (p: IconProps): ReactElement => (
  <Svg {...p}>
    <path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z" />
    <path d="M12 10v6M9 13h6" />
  </Svg>
)

export const PlusIcon = (p: IconProps): ReactElement => (
  <Svg {...p}>
    <path d="M12 5v14M5 12h14" />
  </Svg>
)

/** Valley Files' expand-all and collapse-all glyphs. */
export const ExpandAllIcon = (p: IconProps): ReactElement => (
  <Svg {...p}>
    <path d="m7 15 5 5 5-5" />
    <path d="m7 9 5-5 5 5" />
  </Svg>
)

export const CollapseAllIcon = (p: IconProps): ReactElement => (
  <Svg {...p}>
    <path d="m7 20 5-5 5 5" />
    <path d="m7 4 5 5 5-5" />
  </Svg>
)

export const MoreIcon = (p: IconProps): ReactElement => (
  <Svg {...p}>
    <circle cx="5" cy="12" r="1" />
    <circle cx="12" cy="12" r="1" />
    <circle cx="19" cy="12" r="1" />
  </Svg>
)

export const OpenTabIcon = (p: IconProps): ReactElement => (
  <Svg {...p}>
    <path d="M14 4h6v6" />
    <path d="M20 4l-9 9" />
    <path d="M18 14v4a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4" />
  </Svg>
)

export const GlobeIcon = (p: IconProps): ReactElement => (
  <Svg {...p}>
    <circle cx="12" cy="12" r="9" />
    <path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18" />
  </Svg>
)

/** Row affordance on a settings list page — "this opens its own page". */
export const ChevronRightIcon = (p: IconProps): ReactElement => (
  <Svg {...p}>
    <polyline points="9 6 15 12 9 18" />
  </Svg>
)

/** The back chevron in a list page's sub-page band. */
export const ChevronLeftIcon = (p: IconProps): ReactElement => (
  <Svg {...p}>
    <polyline points="15 6 9 12 15 18" />
  </Svg>
)

/**
 * The pickable profile marks, built per call so the labels follow the app
 * language. A profile with no icon falls back to the first letter of its name.
 */
function profileGlyphs(): { id: string; label: string }[] {
  return [
    { id: 'person', label: uiText('auto.8c41ae88467f') },
    { id: 'home', label: uiText('auto.70f8bb9a8a53') },
    { id: 'work', label: uiText('auto.00040bab8a78') },
    { id: 'school', label: uiText('auto.f2f3d66a7978') },
    { id: 'globe', label: uiText('auto.03e00429aeff') },
    { id: 'star', label: uiText('auto.85a7de6e2705') },
    { id: 'shield', label: uiText('auto.08271419319f') },
    { id: 'flask', label: uiText('auto.be601df25eea') },
    { id: 'cart', label: uiText('auto.96a0dc481b16') },
    { id: 'heart', label: uiText('auto.2a37335eebda') }
  ]
}

/** The label of a pickable icon: the built-in glyph's name, else the file name with spaces. */
export function profileIconLabel(id: string): string {
  return profileGlyphs().find((glyph) => glyph.id === id)?.label ?? id.replace(/[-_]/g, ' ')
}

/** A profile's icon from the realm icon folder (built-in artwork when its file is missing or invalid);
 *  unknown/empty ids render nothing (letter fallback). Hook-free, so menus can draw it. */
export const ProfileGlyph = ({ id, className }: { id?: string; className?: string }): ReactElement | null => {
  const svg = id ? surfingIconSvg(id) : undefined
  return svg
    ? React.createElement('svg', {
        className,
        width: '1em',
        height: '1em',
        viewBox: '0 0 24 24',
        fill: 'none',
        stroke: 'currentColor',
        strokeWidth: 2,
        strokeLinecap: 'round',
        strokeLinejoin: 'round',
        'aria-hidden': true,
        dangerouslySetInnerHTML: { __html: svg }
      })
    : null
}

/** The square mark for a menu row: its glyph, else its first letter. Hook-free. */
export const MenuProfileMark = ({
  icon,
  name,
  className = 'web-profile-mark'
}: {
  icon?: string
  name?: string
  className?: string
}): ReactElement => (
  <span className={className}>
    {icon && surfingIconSvg(icon) ? <ProfileGlyph id={icon} /> : (name?.trim()[0] ?? '?').toUpperCase()}
  </span>
)

/** The square mark that stands for a profile, redrawn when the icon folder changes. */
export const ProfileMark = (props: { icon?: string; name?: string; className?: string }): ReactElement => {
  useSurfingIcons()
  return <MenuProfileMark {...props} />
}
