import { useEffect, useRef, useState } from 'react'
import type { Responses } from '../api/wire.js'
import { useLatestEvent, useReadScope } from './effect-scope.js'
import type { Row } from './view-data.js'

type Events = import('../queries/visual-training.js').ComputePage
type Event = Events['events'][number]
export type Snapshot = NonNullable<Responses['readProjectTrainingObservations']['compute_snapshot']> & {
  timing_mode?: Event['timing_mode']
}
type Series = Responses['read_training_series']
type Read = (name: string, args: Row) => Promise<Row>
export type ReplayEvent = Pick<Event, 'phase' | 'step' | 'micro_step' | 'group_id' | 'duration_ms'>
export type Trace = {
  stream: object
  replay: ReplayEvent[]
  coverage?: Events['coverage']
  latest?: Event
  pipeline?: string
  live: Map<string, string>
  modes: Map<string, Event['timing_mode']>
  totals: Map<string, number>
  states: Map<string, string>
  groupId?: string
  groupSize?: number
  members?: Event['members']
}
export function traceState(): Trace {
  return { stream: {}, replay: [], live: new Map(), modes: new Map(), totals: new Map(), states: new Map() }
}
export function foldEvents(previous: Trace, page: Events) {
  const value: Trace = {
    ...previous,
    replay: [],
    coverage: page.coverage,
    pipeline: page.pipeline_version,
    live: new Map(previous.live),
    totals: new Map(previous.totals),
    modes: new Map(previous.modes),
    states: new Map(previous.states),
  }
  if (page.coverage === 'unavailable') {
    // Keep elapsed time and the sequence boundary, but don't highlight a stale span.
    value.live.clear()
    return value
  }
  for (const e of page.events) {
    if (e.seq <= (value.latest?.seq ?? 0)) continue
    if (e.step !== value.latest?.step || (e.group_id != null && e.group_id !== value.groupId)) {
      value.members = undefined
      value.groupId = undefined
      value.groupSize = undefined
    }
    if (e.group_id != null) value.groupId = e.group_id
    if (e.group_size != null) value.groupSize = e.group_size
    value.latest = e
    if (!value.states.has(e.phase) && value.states.size >= 128) continue
    value.states.set(e.phase, e.state)
    if (e.state === 'completed') {
      const { phase, step, micro_step, group_id, duration_ms } = e
      value.replay.push({ phase, step, micro_step, group_id, duration_ms })
    }
    if (e.state === 'started') {
      if (value.live.size >= 128) value.live.clear()
      value.live.set(e.span_id, e.phase)
    } else value.live.delete(e.span_id)
    if (e.members?.length) {
      const members = new Map(value.members?.map((m) => [m.index, m]))
      for (const m of e.members) {
        const prev = members.get(m.index)
        members.set(m.index, {
          ...m,
          reward: m.reward ?? prev?.reward,
          advantage: m.advantage ?? prev?.advantage,
        })
      }
      value.members = [...members.values()].sort((a, b) => a.index - b.index)
    }
    if (e.duration_ms != null && e.state === 'completed') {
      const old = value.modes.get(e.phase)
      value.modes.set(e.phase, value.totals.has(e.phase) && old !== e.timing_mode ? null : e.timing_mode)
      value.totals.set(e.phase, (value.totals.get(e.phase) ?? 0) + e.duration_ms)
    }
  }
  return value
}
type History = {
  trainWindow?: string
  evaluationWindow?: string
  train?: Row[]
  evaluation?: Row[]
  downsampled?: boolean
}
export function mergePoints(prior: Row[] = [], points: Row[] = []) {
  const steps = new Map<number, Row>()
  for (const p of [...prior, ...points]) {
    if (typeof p.step !== 'number') continue
    const old = steps.get(p.step)
    steps.set(p.step, {
      ...old,
      ...p,
      loss: p.loss ?? old?.loss,
      learning_rate: p.learning_rate ?? old?.learning_rate,
    })
  }
  return [...steps.values()].sort((a, b) => Number(a.step) - Number(b.step))
}
export function useTrainingStreams(
  read: Read,
  target: Row | undefined,
  terminal: boolean,
  delay: number,
  enabled: boolean,
  refresh: string,
  visual: boolean,
) {
  const key = JSON.stringify(target)
  const scope = useReadScope(JSON.stringify([key, refresh, enabled, visual]))
  const wait = useLatestEvent(() => Math.min(60000, Math.max(3000, delay * 1000 || 5000)))
  const resume = useRef<{ scope: object; after?: string; trace: Trace }>()
  const [current, set] = useState<{ scope: object; history: History; trace?: Trace; snapshot?: Snapshot }>()
  useEffect(() => {
    if (!enabled || !key) return
    const args = JSON.parse(key)
    let stopped = false
    const alive = () => scope.active && !stopped
    const timers = new Set<ReturnType<typeof setTimeout>>()
    const later = (fn: () => void, ms: number) => {
      const timer = setTimeout(() => {
        timers.delete(timer)
        if (alive()) fn()
      }, ms)
      timers.add(timer)
    }
    const publish = (patch: Partial<History>, trace?: Trace, snapshot?: Snapshot) => {
      if (!alive()) return
      set((old) => {
        const prior = old?.scope === scope ? old : undefined
        return {
          scope,
          history:
            prior && Object.keys(patch).length === 0
              ? prior.history
              : { ...prior?.history, ...patch, downsampled: prior?.history.downsampled || patch.downsampled },
          trace: trace ?? prior?.trace,
          snapshot: snapshot ?? prior?.snapshot,
        }
      })
    }
    async function series(kind: Series['kind']) {
      if (document.hidden) {
        later(() => void series(kind), 2000)
        return
      }
      const seen = new Set<string>()
      const rows: Row[] = []
      let cursor: string | undefined
      let downsampled = false
      let retention: string | undefined
      try {
        do {
          const page = (await read('read_training_series', {
            ...args,
            kind,
            ...(cursor ? { cursor } : {}),
          })) as Series
          if (!alive() || !Array.isArray(page.points)) return
          retention = page.retention_window || retention
          downsampled ||= page.downsampled
          for (const p of page.points) {
            const loss = kind === 'evaluation' ? (p.eval_loss ?? p.loss) : p.loss
            if (loss != null || p.learning_rate != null)
              rows.push({
                step: p.step,
                loss: loss ?? undefined,
                learning_rate: p.learning_rate ?? undefined,
                observedAt: p.observed_at ?? undefined,
              })
          }
          cursor = page.has_more ? (page.next_cursor ?? undefined) : undefined
          if (!cursor || seen.has(cursor)) {
            if (page.has_more) downsampled = true
            break
          }
          seen.add(cursor)
        } while (seen.size < 100)
        if (cursor) downsampled = true
        if (rows.length) publish({ [kind]: mergePoints([], rows), [kind + 'Window']: retention, downsampled })
      } catch {
        /* Keep the last valid series or the existing summary. */
      } finally {
        if (alive() && !terminal) later(() => void series(kind), 60000)
      }
    }
    // A terminal transition restarts this effect. Continue only within the same job/attempt.
    const prior = resume.current?.scope === scope ? resume.current : undefined
    let after = prior?.after
    let trace = prior?.trace ?? traceState()
    let finalRetries = 2
    let misses = 0
    let recovered = false
    let pages = 0
    async function events() {
      if (document.hidden) {
        later(events, 2000)
        return
      }
      let again = !terminal
      let pause = wait()
      try {
        const result = await read('read_training_compute_events', { ...args, ...(after ? { after } : {}) })
        if (!alive()) return
        if (result.expired) {
          if (recovered) {
            after = undefined
            pause = Math.max(10000, wait())
            return
          }
          recovered = true
          after = undefined
          trace = traceState()
          publish({}, trace)
          const data = await read('read_training_observations', {
            projectId: args.projectId,
            jobId: args.jobId,
            ...(args.round_id ? { round_id: args.round_id } : {}),
          })
          if (
            !alive() ||
            data.id !== args.jobId ||
            (args.round_id && args.round_id !== data.round_id) ||
            (args.attempt_id && args.attempt_id !== data.attempt_id)
          )
            return
          const fresh = data.compute_snapshot as Snapshot | undefined
          after = fresh?.coverage === 'unavailable' ? undefined : (fresh?.event_cursor ?? undefined)
          publish({}, trace, fresh)
          again = true
          pause = 100
          return
        }
        const page = result as Events
        if (!Array.isArray(page.events)) return
        recovered = false
        trace = foldEvents(trace, page)
        publish({}, trace)
        if (page.coverage === 'unavailable' || (!trace.latest && !page.has_more)) {
          pause = Math.max(wait(), ++misses === 1 ? 8000 : 15000)
          if (page.coverage === 'unavailable') return
        } else misses = 0
        if (page.next_cursor && page.next_cursor !== after) {
          after = page.next_cursor
          if (page.has_more && ++pages < 100) {
            again = true
            pause = 100
          } else pages = 0
        }
      } catch {
        /* Observation and task state continue independently. */
      } finally {
        // The last events can arrive after the job status has already become terminal.
        if (
          terminal &&
          !again &&
          finalRetries > 0 &&
          (!trace.latest || prior || trace.coverage === 'unavailable')
        ) {
          pause = finalRetries === 2 ? 3000 : 6000
          finalRetries--
          again = true
        }
        if (alive() && again) later(events, pause)
      }
    }
    if (visual) void events()
    void series('train')
    void series('evaluation')
    return () => {
      resume.current = { scope, after, trace }
      stopped = true
      for (const timer of timers) clearTimeout(timer)
    }
  }, [scope, read, key, enabled, visual, terminal, wait])
  return current?.scope === scope ? current : undefined
}
