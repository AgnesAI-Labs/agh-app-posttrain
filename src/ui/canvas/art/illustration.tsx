import * as React from 'react'
const palettes = [
  ['#c1ffff', '#19dbff', '#064688'],
  ['#ffe5fc', '#fb57ba', '#651867'],
  ['#fff3bd', '#ffb347', '#733014'],
  ['#e5f5ff', '#679eff', '#15368a'],
]
const daylight = ['#039cbf', '#d52f89', '#e68a23', '#427ad8']
function repeat(n: number, fn: (i: number) => React.ReactNode) {
  return React.Children.toArray(Array.from({ length: n }, (_, i) => fn(i)))
}
export function Illustration({ index, dark: night }: { index: number; dark: boolean }) {
  const id = `pt-canvas-${React.useId().replaceAll(':', '')}`
  const [light, neon, dark] = palettes[index]
  const mid = night ? neon : daylight[index]
  const url = (k: string) => `url(#${id}${k})`
  const rim = url('rim'),
    glass = url('glass'),
    wall = url('wall'),
    orb = url('orb')
  let body: React.ReactNode
  if (index === 0) {
    const points = [
      [19, 47],
      [39, 23],
      [73, 18],
      [99, 39],
      [102, 74],
      [81, 98],
      [48, 102],
      [20, 81],
      [47, 48],
      [78, 54],
      [60, 76],
    ]
    const edges = [
      [0, 1],
      [1, 2],
      [2, 3],
      [3, 4],
      [4, 5],
      [5, 6],
      [6, 7],
      [7, 0],
      [0, 8],
      [1, 8],
      [8, 2],
      [2, 9],
      [3, 9],
      [9, 4],
      [4, 10],
      [9, 5],
      [5, 10],
      [10, 6],
      [10, 7],
      [7, 8],
      [8, 9],
      [8, 10],
      [9, 10],
    ]
    body = (
      <>
        <circle cx="60" cy="60" r="44" stroke={rim} fill={glass} fillOpacity=".27" />
        <g className="meridians" transform="rotate(32 60 60)" stroke={mid} opacity=".45">
          {repeat(7, (i) => (
            <>
              <ellipse cx="60" cy="60" rx={4 + i * 6} ry="44" strokeWidth=".65" />
            </>
          ))}
          <ellipse cx="60" cy="60" rx="54" ry="22" stroke={light} />
        </g>
        <g className="networkBody">
          <path
            d="M19 47 39 23 47 48 60 76 20 81Z M73 18 99 39 78 54Z M78 54 102 74 81 98Z"
            fill={glass}
            opacity=".65"
          />
          <g stroke={rim} strokeWidth="1.6">
            {edges.map(([a, b]) => (
              <path d={`M${points[a]}L${points[b]}`} key={`${a}-${b}`} />
            ))}
          </g>
          <path
            className="firing"
            d="M19 47L47 48 73 18 78 54 60 76 20 81 19 47Z M39 23L47 48 78 54 99 39 102 74 60 76 48 102"
            stroke="#f4ffff"
            strokeWidth="2.6"
          />
          {points.map(([x, y], i) => (
            <React.Fragment key={`${x}-${y}`}>
              <circle
                className="synapse"
                style={{ '--delay': `-${i * 0.31}s` } as React.CSSProperties}
                cx={x}
                cy={y}
                r={i >= 8 ? 9 : 7}
                fill={mid}
                opacity=".2"
              />
              <circle cx={x} cy={y} r={i >= 8 ? 5.8 : 4.6} stroke={rim} fill={orb} />
            </React.Fragment>
          ))}
        </g>
      </>
    )
  } else if (index === 1) {
    body = (
      <>
        {repeat(3, (i) => (
          <>
            <g transform={`translate(0 ${80 - i * 23})`}>
              <path d="M22 0v15a38 13 0 0 0 76 0V0Z" fill={wall} stroke={rim} strokeWidth="1.5" />
              <path d="M22 10a38 13 0 0 0 76 0" stroke={mid} strokeWidth="1" opacity=".55" />
              <ellipse cx="60" cy="0" rx="38" ry="13" fill={dark} stroke={rim} strokeWidth="2" />
              <ellipse cx="60" cy="0" rx="37" ry="12" fill={glass} />
              <path
                className="diskRead"
                style={{ '--delay': `-${i * 0.68}s` } as React.CSSProperties}
                d="M23 3Q45 24 96 5"
                stroke={light}
                strokeWidth="1.2"
              />
              {repeat(3, (j) => (
                <>
                  <circle
                    className="readLed"
                    style={{ '--delay': `-${0.53 * i + 0.2 * j}s` } as React.CSSProperties}
                    cx={74 + j * 6}
                    cy={18 - j * 1.45}
                    r="1.6"
                    fill={light}
                  />
                </>
              ))}
            </g>
          </>
        ))}
        <ellipse cx="60" cy="34" rx="29" ry="9" stroke={light} opacity=".58" />
        <ellipse cx="60" cy="34" rx="20" ry="6" fill={glass} />
        {repeat(2, (i) => (
          <>
            <ellipse
              className="diskRing"
              style={{ '--delay': `-${i * 1.8}s` } as React.CSSProperties}
              cx="60"
              cy="34"
              rx="33"
              ry="11.5"
              stroke={light}
              strokeWidth="2"
            />
          </>
        ))}
      </>
    )
  } else if (index === 2) {
    body = (
      <g transform="translate(60 60) skewY(-13) scale(.96 .94)">
        {repeat(3, (i) => (
          <>
            <g transform={`translate(${7 - 7 * i} ${-8 + 8 * i})`}>
              <rect
                x="-40"
                y="-39"
                width="80"
                height="78"
                rx="10"
                fill={dark}
                stroke={rim}
                strokeWidth="1.6"
              />
              <rect x="-39" y="-38" width="78" height="76" rx="9" fill={glass} opacity=".74" />
            </g>
          </>
        ))}
        {[4, -14, 12].map((x, i) => (
          <g key={x} transform={`translate(-7 ${-13 + 21 * i})`}>
            <path d="M-27 0H27" stroke={dark} strokeWidth="6" />
            <path
              d={`M-27 0H${x}`}
              stroke={light}
              strokeWidth="3"
              className="rail"
              pathLength="1"
              style={
                {
                  '--delay': `-${i * 1.35}s`,
                  '--ratio': `${[14 / 31, 37 / 13, 27 / 39][i]}`,
                } as React.CSSProperties
              }
            />
            <g
              className="controlKnob"
              style={{ '--gap': `${[-17, 24, -12][i]}px`, '--delay': `-${i * 1.35}s` } as React.CSSProperties}
            >
              <circle cx={x} cy="0" r="7.3" fill={orb} stroke={light} strokeWidth="1.25" />
            </g>
          </g>
        ))}
      </g>
    )
  } else {
    body = (
      <g transform="translate(60 60)">
        {repeat(4, (j) => (
          <>
            <g transform={`rotate(${j * 90})`}>
              {repeat(11, (i) => (
                <>
                  <path d={`M${(i - 5) * 6} -37v-9l${(i - 5) * 1.5} -7`} stroke={mid} strokeWidth="1.3" />
                  <path d={`M${(i - 5) * 6} -37v-6`} stroke={rim} strokeWidth="3" />
                </>
              ))}
            </g>
          </>
        ))}
        <rect x="-38" y="-36" width="76" height="78" rx="8" fill={wall} stroke={mid} />
        <rect x="-38" y="-39" width="76" height="76" rx="8" fill={glass} stroke={rim} strokeWidth="2" />
        <rect x="-31" y="-32" width="62" height="62" rx="5" fill="#0b2256" stroke={light} />
        <rect x="-24" y="-25" width="48" height="48" rx="3" fill={glass} stroke={mid} />
        {repeat(4, (i) => (
          <>
            <g transform={`translate(${-21 + (i % 2) * 22} ${-22 + Math.floor(i / 2) * 22})`}>
              {repeat(3, (j) => (
                <>
                  <rect
                    className="computeCell"
                    style={{ '--delay': `-${((3 - i) * 3 + j) * 0.18}s` } as React.CSSProperties}
                    y={j * 7}
                    width="20"
                    height="5"
                    rx="1"
                    fill={(j + i) % 3 ? mid : light}
                    opacity=".85"
                  />
                </>
              ))}
            </g>
          </>
        ))}
        <path className="chipTrace" d="M-27 -27H27V27H-27Z" stroke="#d9fdff" strokeWidth="2" />
        <path d="M-26 -15v-12h12M26 14v12H14" stroke={light} strokeWidth="2" />
      </g>
    )
  }
  return (
    <svg
      className="pt-canvas-art"
      style={{ display: 'block', width: '100%', height: '100%', pointerEvents: 'none' }}
      viewBox="0 0 120 120"
      fill="none"
      aria-hidden="true"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <defs>
        <radialGradient id={`${id}halo`}>
          <stop stopColor={mid} stopOpacity=".37" />
          <stop offset="1" stopColor={mid} stopOpacity="0" />
        </radialGradient>
        <linearGradient id={`${id}rim`} x1="0" x2="1" y1="0" y2="1">
          <stop stopColor={light} />
          <stop offset=".36" stopColor={mid} />
          <stop offset=".67" stopColor={light} />
          <stop offset="1" stopColor={mid} />
        </linearGradient>
        <linearGradient id={`${id}wall`}>
          <stop stopColor={mid} />
          <stop offset=".1" stopColor={dark} />
          <stop offset=".33" stopColor={mid} stopOpacity=".7" />
          <stop offset=".7" stopColor={dark} />
          <stop offset=".93" stopColor={mid} stopOpacity=".55" />
          <stop offset="1" stopColor={dark} />
        </linearGradient>
        <linearGradient id={`${id}glass`} x1="0" y1="0" x2=".75" y2="1">
          <stop stopColor={light} stopOpacity=".94" />
          <stop offset=".23" stopColor={mid} stopOpacity=".64" />
          <stop offset=".7" stopColor={dark} stopOpacity=".9" />
          <stop offset="1" stopColor={mid} stopOpacity=".7" />
        </linearGradient>
        <radialGradient id={`${id}orb`} cx=".33" cy=".25" r=".78">
          <stop stopColor="#fff" />
          <stop offset=".38" stopColor={light} />
          <stop offset=".8" stopColor={mid} />
          <stop offset="1" stopColor={dark} />
        </radialGradient>
      </defs>
      <circle cx="60" cy="60" r="60" fill={url('halo')} />
      {body}
    </svg>
  )
}
