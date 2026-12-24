type Link = [number, number, string]
type Node = { id: number; x: number; y: number; width: number }
export function graph(objective: string) {
  const nodes: Node[] = []
  const links: Link[] = []
  const node = (id: number, x: number, y: number, width = 120) => nodes.push({ id, x, y, width })
  const edge = (a: number, b: number, d: string) => links.push([a, b, d])
  if (!['sft', 'cpt', 'dpo', 'grpo'].includes(objective)) return { nodes, links, height: 60 }
  if (objective === 'sft') {
    node(0, 0, 0, 195)
    node(1, 225, 0, 195)
    for (let i = 0; i < 3; i++) {
      node(2 + i, 150 * i, 94)
      node(5 + i, 300 - 150 * i, 188)
      node(8 + i, 150 * i, 280)
    }
    links.push(
      [0, 1, 'M195 30H222'],
      [1, 2, 'M322 60V67Q322 76 313 76H69Q60 76 60 85V91'],
      [2, 3, 'M120 124H147'],
      [3, 4, 'M270 124H297'],
      [4, 5, 'M360 154V185'],
      [5, 6, 'M300 218H273'],
      [6, 7, 'M150 218H123'],

      [7, 3, 'M85 188V173H174V157'],
      [7, 8, 'M60 248V277'],
      [8, 9, 'M120 310H147'],
      [9, 10, 'M270 310H297'],
    )
    return { nodes, links, height: 60 }
  }
  const cpt = objective === 'cpt',
    h = cpt ? 60 : 48
  const first = [0, 1, cpt ? 11 : 2]
  first.forEach((id, i) => {
    node(id, i * 150, 0)
  })
  edge(0, 1, `M120 ${h / 2}H147`)
  edge(1, first[2], `M270 ${h / 2}H297`)
  if (cpt) {
    ;[4, 3, 2, 5, 7, 8].forEach((id, i) => {
      node(id, (i % 3) * 150, i < 3 ? 94 : 188)
    })
    node(9, 225, 280, 195)
    node(10, 0, 280, 195)
    edge(11, 2, 'M360 60V91')
    edge(2, 3, 'M300 124H273')
    edge(3, 4, 'M150 124H123')
    edge(4, 5, 'M60 154V185')
    edge(5, 7, 'M120 218H147')
    edge(7, 8, 'M270 218H297')
    edge(7, 3, 'M210 188V157')
    edge(8, 9, 'M360 248V277')
    edge(9, 10, 'M225 310H198')
  } else if (objective === 'dpo') {
    // Two scorers see the same pair; both results feed the preference loss.
    for (const [id, x] of [
      [3, 0],
      [11, 225],
    ]) {
      node(id, x, 73, 195)
      const mid = x + 97.5
      edge(2, id, `M360 48V60H${mid}V70`)
      edge(id, 4, `M${mid} 121V133H${id === 3 ? 175 : 245}V143`)
    }
    node(4, 112.5, 146, 195)
    node(5, 225, 219, 195)
    node(7, 0, 219, 195)
    edge(4, 5, 'M210 194V206H322V216')
    edge(5, 7, 'M225 243H198')
    edge(7, 3, 'M0 235H-9V97H-3')
    edge(7, 11, 'M0 235H-9V60H322V70')
    ;[8, 9, 10].forEach((id, i) => {
      node(id, i * 150, 292)
    })
    edge(7, 8, 'M60 267V289')
    edge(8, 9, 'M120 316H147')
    edge(9, 10, 'M270 316H297')
  } else {
    // One rollout event describes the whole group. Members appear in the score table.
    ;[12, 11, 3, 4, 5, 7, 10, 9, 8].forEach((id, i) => {
      node(id, (i % 3) * 150, 97 + Math.floor(i / 3) * 97)
    })
    edge(2, 3, 'M360 48V94')
    edge(3, 11, 'M300 121H273')
    edge(11, 12, 'M150 121H123')
    edge(12, 4, 'M60 145V191')
    edge(4, 5, 'M120 218H147')
    edge(5, 7, 'M270 218H297')
    edge(7, 3, 'M360 194V148')
    edge(7, 8, 'M360 242V288')
    edge(8, 9, 'M300 315H273')
    edge(9, 10, 'M150 315H123')
  }
  return { nodes, links, height: h }
}
