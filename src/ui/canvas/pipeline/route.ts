import type { ReplayEvent } from '../../training-streams.js'
// The ids are shared with the canvas animation. Multiple branches can light up at once.
export type Input = {
  trace?: import('../../training-streams.js').Trace
  snapshot?: import('../../training-streams.js').Snapshot
  delivering?: boolean
  pending?: boolean
  stage?: string
  objective: string
  method: string
  running: boolean
  done: boolean
  dark: boolean
  english: boolean

  step?: number
  total?: number
  epoch?: number
  accumulation?: number
  batch?: number
  samples?: number
  rank?: number
}
type Phase = [zh: string, en: string, dark: string, light: string, formula: string]
type Book = Record<number, Phase>
const shared: Book = {
  0: ['数据加载', 'Data loading', '#ff76c6', '#ae166b', 'JSONL'],
  1: ['分词编码', 'Tokenization', '#64e7ff', '#036d86', 'TEXT → TOKENS'],
  2: ['批次组装', 'Batch assembly', '#8caaff', '#3854b9', '[ B × T ]'],
  3: ['前向传播', 'Forward pass', '#48dfff', '#006987', 'ŷ = fθ(x)'],
  4: ['损失计算', 'Loss', '#ff916d', '#a53f1f', 'L = CE(ŷ, y)'],
  5: ['反向传播', 'Backward pass', '#bf91ff', '#7238b5', '∇θ L'],
  6: ['梯度累积', 'Accumulate', '#9cafff', '#4657af', 'Σ ∇θ L'],
  7: ['参数更新', 'Update', '#ffcb62', '#8c5400', 'θ ← θ + Δθ'],
  8: ['模型验证', 'Evaluation', '#51f4bd', '#007352', 'EVAL'],
  9: ['保存检查点', 'Checkpoint', '#d7c5ff', '#674197', 'CHECKPOINT'],
  10: ['生成模型', 'Model output', '#93f3ff', '#006d7c', 'OUTPUT'],
}
const cpt: Book = {
  0: ['语料加载', 'Corpus input', '#47e7d1', '#00695e', 'CORPUS'],
  1: ['语料分词', 'Tokenization', '#5bd7ff', '#036d86', 'TEXT → TOKENS'],
  11: ['序列拼接', 'Packing', '#fac76c', '#905400', 'T₁ · T₂ · … · Tₙ'],
  2: ['序列分批', 'Batching', '#6bbcff', '#265c97', 'INPUT → TARGET'],
  3: ['预测下一词元', 'Next token', '#53f4dc', '#00695e', 'P(xₜ | x₁…xₜ₋₁)'],
  4: ['逐词损失', 'Token loss', '#ffd47d', '#905400', 'Σ CEₜ'],
}
const dpo: Book = {
  0: ['偏好数据', 'Pair input', '#ff8dd4', '#a21b74', 'PAIRS'],
  1: ['成对编码', 'Pair encoding', '#92bcff', '#265c97', 'x → y⁺ / y⁻'],
  2: ['偏好配对', 'Pair batch', '#7bceff', '#265c97', 'y⁺ / y⁻'],
  3: ['策略打分', 'Policy score', '#5aeedc', '#00695e', 'log πθ(y | x)'],
  11: ['参考打分', 'Reference score', '#b598ff', '#674197', 'log πref(y | x)'],
  4: ['偏好损失', 'DPO loss', '#ff96cd', '#a21b74', '−log σ(β Δ)'],
}
const grpo: Book = {
  0: ['问题加载', 'Prompt input', '#64d9ff', '#006987', 'PROMPTS'],
  1: ['提示编码', 'Tokenization', '#8fafff', '#3854b9', 'x → TOKENS'],
  2: ['提示组装', 'Prompt batch', '#69b8ff', '#265c97', 'PROMPT → GROUP'],
  3: ['分组采样', 'Group rollout', '#a39aff', '#674197', 'y₁ … yₙ'],
  11: ['奖励计算', 'Rewards', '#ffcb72', '#905400', 'R₁ … Rₙ'],
  12: ['组内优势', 'Advantage', '#60f2ca', '#00695e', '(R − μ) / σ'],
  4: ['策略损失', 'Policy loss', '#f19ecc', '#a21b74', 'L(πθ)'],
}
function recipe(input: Input) {
  const { objective, method, rank, batch } = input
  const book: Book = {
    ...shared,
    ...(objective === 'grpo' ? grpo : objective === 'dpo' ? dpo : objective === 'cpt' ? cpt : {}),
  }
  if (method === 'lora' || method === 'qlora') {
    const name = method === 'lora' ? 'LoRA' : 'QLoRA'
    book[7] = [`更新 ${name}`, `${name} update`, '#ffcb62', '#8c5400', `ΔW ∝ BA${rank ? ` · r=${rank}` : ''}`]
  } else if (method === 'full') book[7] = ['全量更新', 'Full update', '#ffcb62', '#8c5400', 'W ← W + ΔW']
  else if (method === 'freeze') book[7] = ['局部更新', 'Partial update', '#ffcb62', '#8c5400', 'ΔWfrozen = 0']
  if (batch) {
    book[2] = [...book[2]]
    book[2][4] = `[ ${batch} × T ]`
  }
  return book
}

// Phase identifiers come from the trainer. Canvas ids also drive the central animation.
const tail = { backward: 5, optimizer_step: 7, evaluate: 8, save_checkpoint: 9, export_model: 10 }
const stages: Record<string, Record<string, number>> = {
  sft: { ...tail, load_data: 0, tokenize: 1, batch: 2, forward: 3, loss: 4, accumulate: 6 },
  cpt: { ...tail, load_corpus: 0, tokenize: 1, pack: 11, batch: 2, next_token: 3, token_loss: 4 },
  dpo: {
    ...tail,
    load_pairs: 0,
    encode_pairs: 1,
    pair_batch: 2,
    policy_score: 3,
    reference_score: 11,
    preference_loss: 4,
  },
  grpo: {
    ...tail,
    load_prompts: 0,
    encode_prompts: 1,
    prompt_batch: 2,
    rollout: 3,
    reward: 11,
    advantage: 12,
    policy_loss: 4,
  },
}
export type Frame = ReplayEvent & { parallel?: string }

// A readable dwell time even for sub-millisecond events. Trainers may report
// the same estimated duration across all phases within an optimizer step.
export function replayDelay(frame: Frame) {
  const base =
    {
      forward: 1300,
      next_token: 1300,
      rollout: 1450,
      backward: 1560,
      policy_score: 1350,
      reference_score: 1350,
      reward: 1230,
      loss: 1020,
      token_loss: 1020,
      preference_loss: 1120,
      policy_loss: 1120,
      accumulate: 950,
      optimizer_step: 1200,
      evaluate: 1370,
      save_checkpoint: 1100,
      tokenize: 1150,
      encode_pairs: 1150,
      encode_prompts: 1150,
      pack: 1270,
      batch: 970,
    }[frame.phase] ?? 1220
  const elapsed = Math.max(0, frame.duration_ms ?? 0)
  return Math.min(2300, base + Math.round(205 * Math.log1p(elapsed / 100)))
}

function sameStep(a: Frame, b: Frame) {
  return (
    a.step === b.step &&
    a.micro_step === b.micro_step &&
    (!a.group_id || !b.group_id || a.group_id === b.group_id)
  )
}

// Keep the loop being shown and the newest complete update. Coalesce polling
// pages without restarting the visible frame or dropping one-off milestones.
export function queueReplay(objective: string, pending: Frame[], incoming: ReplayEvent[]) {
  if (!Object.hasOwn(stages, objective)) return []
  const ids = stages[objective]
  const frames = pending.slice()
  for (const event of incoming) {
    if (!Object.hasOwn(ids, event.phase)) continue
    const prev = frames.at(-1)
    if (prev && sameStep(prev, event)) {
      if (
        objective === 'dpo' &&
        ['policy_score', 'reference_score'].includes(event.phase) &&
        ['policy_score', 'reference_score'].includes(prev.phase)
      ) {
        if (prev.phase !== event.phase && !prev.parallel)
          frames[frames.length - 1] = {
            ...prev,
            parallel: event.phase,
            duration_ms: Math.max(prev.duration_ms ?? 0, event.duration_ms ?? 0),
          }
        continue
      }
      if (prev.phase === event.phase) continue
    }
    frames.push(event)
  }
  const loops: Frame[][] = []
  const milestones = new Map<number, Frame>()
  for (const frame of frames) {
    const id = ids[frame.phase]
    if (id <= 2 || (objective === 'cpt' && id === 11) || (id >= 8 && id <= 10)) {
      milestones.set(id, frame)
      continue
    }
    let loop = loops.at(-1)
    if (!loop || !sameStep(loop[0], frame) || loop.some((f) => f.phase === frame.phase)) {
      loop = []
      loops.push(loop)
    }
    loop.push(frame)
  }
  const latest =
    loops.findLast(
      (loop) => loop.some((f) => ids[f.phase] === 3) && loop.at(-1)?.phase === 'optimizer_step',
    ) ?? loops.at(-1)
  const playing = pending.length && loops[0]?.[0] === pending[0] ? loops[0] : undefined
  const keep = new Set([...milestones.values(), ...(playing ?? []), ...(latest ?? [])])
  // A partial next step may continue on the next page.
  if (latest === playing) for (const f of loops.at(-1) ?? []) keep.add(f)
  return frames.filter((frame) => keep.has(frame))
}

export function playback(input: Input, queue: Frame[] = []) {
  const { trace, objective } = input
  const snapshot = input.snapshot?.coverage === 'unavailable' ? undefined : input.snapshot
  const book = recipe(input)
  const ids = Object.hasOwn(stages, objective) ? stages[objective] : {}
  const estimated = new Set<number>()
  const measured = new Set<number>()
  const latest = trace?.coverage === 'unavailable' ? undefined : trace?.latest
  const newer = !!latest && (!snapshot?.updated_at || Date.parse(latest.at) > Date.parse(snapshot.updated_at))
  const coverage = newer
    ? trace?.coverage
    : (snapshot?.coverage ?? trace?.coverage ?? input.snapshot?.coverage)
  const available = !!(
    latest ||
    trace?.totals.size ||
    snapshot?.current_phase ||
    snapshot?.active_spans?.length ||
    Object.keys(snapshot?.phase_totals_ms ?? {}).length ||
    snapshot?.micro_step != null ||
    snapshot?.accumulation_done != null
  )
  const spans =
    !newer && snapshot?.active_spans != null
      ? snapshot.active_spans.map((s) => s.phase)
      : [...(trace?.live.values() ?? [])]
  const current = (!newer && snapshot?.current_phase) || spans.at(-1)
  const active = new Set<number>()
  const states = new Map<number, string>()
  const times: number[] = []
  const totals = new Map(trace?.totals)
  if (available) {
    if (input.running && !input.done && !input.delivering)
      for (const p of [...spans, current]) if (p && Object.hasOwn(ids, p)) active.add(ids[p])
    for (const [key, v] of trace?.states ?? []) if (Object.hasOwn(ids, key)) states.set(ids[key], v)
    for (const [key, v] of Object.entries(snapshot?.phase_totals_ms ?? {}))
      totals.set(key, Math.max(totals.get(key) ?? 0, v))
    for (const [key, v] of totals)
      if (Object.hasOwn(ids, key)) {
        times[ids[key]] = v / 1000
        const mode = snapshot?.phase_totals_ms?.[key] === v ? snapshot.timing_mode : trace?.modes?.get(key)
        if (['load_data', 'tokenize', 'batch'].includes(key)) continue
        if (mode === 'estimated') estimated.add(ids[key])
        if (mode === 'measured') measured.add(ids[key])
      }
  }
  // Only the highlight follows the replay clock. Counts, time and metrics stay live.
  const replay =
    input.running && !input.done && !input.delivering && available && trace?.coverage !== 'unavailable'
      ? queue[0]
      : undefined
  if (replay && Object.hasOwn(ids, replay.phase)) {
    active.clear()
    active.add(ids[replay.phase])
    if (replay.parallel) active.add(ids[replay.parallel])
    for (const frame of queue) {
      for (const key of [frame.phase, frame.parallel]) {
        if (key && states.get(ids[key]) === 'completed') states.delete(ids[key])
      }
    }
  }
  const index = [...active].at(-1) ?? (input.delivering || input.done ? 10 : 3)
  return {
    book,
    replay,
    estimated,
    measured,
    index,
    active,
    times,
    states,
    detail: active.size > 0,
    available,
    coverage,
    micro: !available ? undefined : newer ? latest.micro_step : snapshot?.micro_step,
    accumulated: !available ? undefined : newer ? latest.accumulation_done : snapshot?.accumulation_done,
    target: !available ? undefined : newer ? latest.accumulation_target : snapshot?.accumulation_target,
  }
}
