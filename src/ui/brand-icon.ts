import { createElement as h } from 'react'

// Original PostTrain mark: model layers and a refinement sparkle (selected proposal A).
const geometry =
  'M10.5 3.5 3 7.9 10.5 12.3 18 7.9 10.5 3.5Z M3 12.3l7.5 4.4 7.5-4.4 M3 16.7l7.5 4.4 7.5-4.4 M20 2l.65 1.85 1.85.65-1.85.65L20 7l-.65-1.85-1.85-.65 1.85-.65L20 2Z'

/** Decorative; the surrounding heading/control owns the accessible name. */
export function PosttrainBrandIcon({ size = 20 }: { size?: number }) {
  return h(
    'svg',
    {
      viewBox: '0 0 24 24',
      width: size,
      height: size,
      fill: 'none',
      stroke: 'currentColor',
      strokeWidth: 1.7,
      strokeLinecap: 'round',
      strokeLinejoin: 'round',
      'aria-hidden': true,
      focusable: false,
      'data-posttrain-brand': 'model-refinement',
    },
    h('path', { d: geometry }),
  )
}

// API 5.29 accepts catalog names only for navigation icons. Keep the catalog route fallback;
// adapt just our two Host controls, without mutating the shared catalog or requesting image URLs.
// These Host control IDs must be rechecked when upgrading the matching Host UI contract.
const navigationIcon =
  ':is([data-testid="home-entry-posttrain-workbench"],[data-testid="workbench-tab-posttrain-workbench"]) > [data-agnes-region="icon"]'
export const brandIconCss = `@supports (d:path("M0 0h1")) {
  ${navigationIcon} {fill:none;stroke:currentColor;stroke-width:1.7}
  ${navigationIcon} > :not(path), ${navigationIcon} > path ~ path {display:none}
  ${navigationIcon} > path {d:path("${geometry}")}
}`
