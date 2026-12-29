import { Value } from '@sinclair/typebox/value'
import { projectReadTool } from '../src/project-tools.ts'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { invoke, toolsFor } from '../src/queries/project.ts'
const projectId = '00000000-0000-4000-8000-000000000001'
const leaseId = '00000000-0000-4000-8000-000000000002'

test('provider catalogs contain only read tools; local readiness is separate from upstream', async () => {
  const tool = projectReadTool(async () => assert.fail('describe should not contact the platform'))
  const valid = (value) => Value.Check(tool.parameters, value)
  assert.equal(valid({ query: 'read_training_job', args: {} }), false)
  assert.equal(valid({ query: 'read_training_job', args: { projectId, jobId: leaseId } }), true)
  assert.equal(
    valid({ query: 'read_training_report', args: { jobId: leaseId, projectId, projectName: 'both' } }),
    false,
  )
  assert.equal(
    valid({ query: 'read_training_report', args: { jobId: leaseId, projectName: 'project' } }),
    true,
  )
  const report = { trainer: { replyCharts: [] } }
  const reader = projectReadTool(async () => ({ query: async () => report }), 'chart rules')
  const read = async () =>
    (
      await reader.execute(
        { query: 'read_training_report', args: { jobId: leaseId, projectId } },
        { signal: new AbortController().signal },
      )
    ).structured
  assert.equal((await read()).replyGuide, undefined)
  report.trainer.replyCharts.push({ chartId: 'loss' })
  assert.equal((await read()).replyGuide, 'chart rules')
  for (const provider of ['ops', 'research']) {
    for (const spec of toolsFor(provider)) {
      const request = { query: spec.name, describe: true }
      assert.ok(valid(request))
      const result = await tool.execute(request, { signal: new AbortController().signal })
      assert.deepEqual(result.structured.args, spec.inputSchema)
    }
    assert.ok(toolsFor(provider).every((tool) => tool.annotations.readOnlyHint))
    for (const tool of toolsFor(provider)) assert.doesNotMatch(tool.description, /\b\d+\.\d+\.\d+\b/)
    const local = await invoke(provider, 'capabilities', {}, () => assert.fail('network called'))
    assert.equal(local.effectsEnabled, false)
    assert.equal(local.effectPolicy, 'controlled-public-mcp')
    assert.match(local.controlledEffects, /posttrain_training_prepare/)
    assert.equal(local.remoteHealth, 'not-checked')
    await assert.rejects(invoke(provider, 'submit_training', {}), { code: 'UNKNOWN_TOOL' })
  }
  const live = await invoke('research', 'check_connection', {}, async (path) => {
    assert.equal(path, '/v1/me')
    return { subject: 'a'.repeat(64), token: 'private' }
  })
  assert.equal(live.remoteHealth, 'reachable')
  assert.equal(live.token, undefined)
  await assert.rejects(
    invoke('research', 'check_connection', {}, async () => ({ subject: 'wrong' })),
    { code: 'UPSTREAM_CONTRACT_MISMATCH' },
  )
})
test('project/model/dataset queries preserve versions and pagination without privileged fields', async () => {
  const projects = await invoke('research', 'list_projects', {}, async () => ({
    items: [{ projectId, name: 'Synthetic project', role: 'viewer', apiKey: 'private' }],
  }))
  assert.deepEqual(projects.items[0], { projectId, name: 'Synthetic project', role: 'viewer' })
  const models = await invoke('research', 'list_base_models', { page: 2 }, async (path) => {
    assert.equal(path, '/v1/base-models?page=2')
    return {
      items: [{ id: leaseId, name: 'Synthetic model', size: 0, ready_at: null, download_url: 'private' }],
      next_page: 3,
    }
  })
  assert.equal(models.next_page, 3)
  assert.equal(models.items[0].ready_at, null)
  assert.equal(models.items[0].download_url, undefined)
  const deployable = await invoke(
    'research',
    'list_base_models',
    { availability: 'deployable' },
    async (path) => {
      assert.equal(path, '/v1/base-models?page=1&availability=deployable')
      return {
        items: [
          {
            id: leaseId,
            name: 'On demand',
            ready_at: null,
            archive_state: 'registered',
            trainable: false,
            type: 'hub',
            download_url: 'PRIVATE',
          },
        ],
        next_page: null,
      }
    },
  )
  assert.equal(deployable.items[0].trainable, false)
  assert.equal(deployable.items[0].archive_state, 'registered')
  for (const availability of ['training', ['deployable'], 1])
    await assert.rejects(
      invoke('research', 'list_base_models', { availability }, () =>
        assert.fail('invalid availability dispatched'),
      ),
      /INVALID_ARGUMENTS/,
    )

  const datasets = await invoke('research', 'list_datasets', { projectId }, async (path) => {
    assert.equal(path, `/v1/projects/${projectId}/datasets?page=1`)
    return {
      items: [
        {
          id: leaseId,
          name: 'Synthetic data',
          samples: null,
          can_train: false,
          state: 'verifying',
          thinking_stats: { total_samples: 10, thinking_samples: 0, thinking_ratio: 0, secret: 'PRIVATE' },
        },
        { id: projectId, thinking_stats: { thinking_samples: -3, thinking_ratio: 1.2 } },
      ],
      next_page: null,
    }
  })
  assert.equal(datasets.items[0].can_train, false)
  assert.deepEqual(datasets.items[0].thinking_stats, {
    total_samples: 10,
    thinking_samples: 0,
    thinking_ratio: 0,
  })
  assert.equal(datasets.items[1].thinking_stats, undefined)
  assert.equal(datasets.next_page, null)
  const result = {
    schema: 'agh-eval.training-result/v1',
    status: 'succeeded',
    jobId: leaseId,
    platform: { model_version_id: projectId },
    qualityWarnings: [{ code: 'legacy_model_thinking_data_sparse', severity: 'warning' }],
  }
  const quality = await invoke(
    'research',
    'read_training_result',
    { projectId, jobId: leaseId },
    async () => result,
  )
  assert.equal(quality.qualityWarnings[0]?.code, 'legacy_model_thinking_data_sparse')
  assert.equal(quality.qualityWarnings[0].message, undefined)
  assert.equal(
    (await invoke('research', 'read_training_result', { projectId, jobId: leaseId }, async () => result))
      .platform.model_version_id,
    projectId,
  )
  await assert.rejects(
    invoke('research', 'read_training_result', { projectId, jobId: leaseId }, async () => ({
      ...result,
      jobId: projectId,
    })),
    /UPSTREAM_JOB_MISMATCH/,
  )
})
test('capacity is eval-only, zero and unknown survive, lease release is not inferred', async () => {
  const capacity = await invoke('ops', 'read_capacity', { projectId }, async (path) => {
    assert.equal(path, `/v1/projects/${projectId}/benchmark/capacity`)
    return {
      gpuTotal: 0,
      memoryUnit: 'GiB',
      gpuAvailability: 'unknown',
      allocated: { cpu: 0, memoryGb: 0, gpu: 0 },
      available: { cpu: 0, memoryGb: 0, gpu: 0 },
      signed_url: 'private',
    }
  })
  assert.equal(capacity.supportedPurpose, 'eval_run')
  assert.equal(capacity.gpuTotal, 0)
  assert.equal(capacity.gpuAvailability, 'unknown')
  assert.equal(capacity.signed_url, undefined)
  const lease = await invoke('ops', 'read_lease', { projectId, leaseId }, async () => ({
    leaseId,
    status: 'active',
    releaseRequested: true,
    cloudJobId: null,
  }))
  assert.equal(lease.status, 'active')
  assert.equal(lease.releaseRequested, true)
  assert.equal(lease.billingSettled, undefined)
})
test('invalid parameters, cross-provider tools and malformed responses refuse before network or projection', async () => {
  const never = () => assert.fail('network called')
  for (const args of [
    {},
    { projectId: '../other' },
    { projectId, approved: true },
    { projectId, role: 'owner' },
  ])
    await assert.rejects(invoke('ops', 'read_capacity', args, never), { code: 'INVALID_ARGUMENTS' })
  for (const page of [0, '1', 1.5, 100001])
    await assert.rejects(invoke('research', 'list_base_models', { page }, never), {
      code: 'INVALID_ARGUMENTS',
    })
  await assert.rejects(invoke('ops', 'list_projects', {}, never), { code: 'UNKNOWN_TOOL' })
  await assert.rejects(
    invoke('research', 'list_projects', {}, async () => ({ items: [{ name: { token: 'private' } }] })),
    { code: 'UPSTREAM_CONTRACT_MISMATCH' },
  )
  await assert.rejects(
    invoke('research', 'list_base_models', {}, async () => ({ items: [], next_page: 0 })),
    { code: 'UPSTREAM_CONTRACT_MISMATCH' },
  )
})

test('failure events retain structured correlation, page cursors and scope while removing secrets', async () => {
  const traceId = 'a'.repeat(32)
  const args = { projectId, traceId, workloadId: leaseId, cursor: 8, limit: 2 }
  const result = await invoke('research', 'list_failure_events', args, async (path) => {
    assert.equal(
      path,
      `/v1/projects/${projectId}/failure-events?traceId=${traceId}&workloadId=${leaseId}&cursor=8&limit=2`,
    )
    return {
      projectId,
      items: [
        {
          eventId: 8,
          recordedAt: '2026-12-07T00:00:00Z',
          traceId,
          code: 'runner_failed',
          step: 'training',
          source: 'trainer',
          historical: true,
          httpStatus: 500,
          errorNumber: 123,
          causeErrorNumber: 4413,
          message: 'Bearer PRIVATE token=PRIVATE https://test.invalid/?secret=PRIVATE',
          token: 'PRIVATE',
        },
      ],
      nextCursor: 7,
    }
  })
  assert.equal(result.items[0].causeMeaning, 'gpu_model_mismatch')
  assert.equal(result.items[0].errorMeaning, undefined)
  assert.equal(result.items[0].historical, true)
  assert.equal(result.nextCursor, 7)
  assert.equal(result.items[0].errorNumber, 123)
  assert.equal(result.items[0].traceId, traceId)
  assert.doesNotMatch(JSON.stringify(result), /PRIVATE|https:/)
  for (const change of [
    { traceId: 'bad' },
    { cursor: 0 },
    { limit: 201 },
    { approved: true },
    { workloadId: '../x' },
  ])
    await assert.rejects(
      invoke('research', 'list_failure_events', { ...args, ...change }, () =>
        assert.fail('invalid query dispatched'),
      ),
      /INVALID_ARGUMENTS/,
    )
  await assert.rejects(
    invoke('ops', 'list_failure_events', args, () => assert.fail('wrong provider')),
    /UNKNOWN_TOOL/,
  )
  await assert.rejects(
    invoke('research', 'list_failure_events', { projectId }, async () => ({
      projectId: leaseId,
      items: [],
      nextCursor: null,
    })),
    /CONTRACT/,
  )
  await assert.rejects(
    invoke('research', 'list_failure_events', { projectId }, async () => ({
      projectId,
      items: [],
      nextCursor: 0,
    })),
    /CONTRACT/,
  )
  const empty = await invoke('research', 'list_failure_events', { projectId }, async () => ({
    projectId,
    items: [],
    nextCursor: null,
  }))
  assert.deepEqual(empty, { projectId, items: [], nextCursor: null })
})

test('recipe axes, runtime and OpenAPI 3.0 option bounds survive the read facade', async () => {
  const recipes = await invoke('research', 'list_training_recipes', { projectId }, async () => ({
    items: [
      {
        recipeId: 'sft-lora-v1',
        trainingObjective: 'sft',
        updateMethod: 'lora',
        runtimeDigest: null,
        optionsRuntimeDigest: 'a'.repeat(64),
        options: {
          num_train_epochs: { type: 'number', minimum: 0, exclusiveMinimum: true, maximum: 5 },
          max_steps: { type: 'integer', minimum: 1, maximum: 100, enum: [10, 20] },
          token: { default: 'PRIVATE' },
        },
      },
    ],
  }))
  await assert.rejects(
    invoke('research', 'list_training_recipes', { projectId }, async () => ({
      items: [{ recipeId: 'sft-lora-v1', options: { learning_rate: { default: { token: 'PRIVATE' } } } }],
    })),
    /NOT_ADVERTISED/,
  )
  const sft = { recipeId: 'sft-lora-v1', trainingObjective: 'sft', updateMethod: 'lora' }
  const grpo = { recipeId: 'grpo-lora-v1', trainingObjective: 'grpo', updateMethod: 'lora' }
  const readRecipes = (data) => invoke('research', 'list_training_recipes', { projectId }, async () => data)
  const gated = await readRecipes({
    items: [sft, grpo],
    recipes: [
      { ...grpo, available: false, unavailableMessage: 'PRIVATE' },
      { ...sft, available: true, policyMode: 'internal_only' },
      { recipeId: 'dpo-full-v1', trainingObjective: 'dpo', updateMethod: 'full', status: 'unavailable' },
    ],
  })
  assert.deepEqual(
    gated.recipes.map((r) => [r.recipeId, r.available]),
    [
      ['grpo-lora-v1', false],
      ['sft-lora-v1', true],
      ['dpo-full-v1', false],
    ],
  )
  assert.deepEqual(
    gated.items.map((r) => r.recipeId),
    [sft.recipeId],
  )
  assert.doesNotMatch(JSON.stringify(gated), /PRIVATE/)
  const legacy = await readRecipes({ items: [sft], unavailable: [grpo] })
  assert.deepEqual(
    legacy.recipes.map((r) => r.available),
    [true, false],
  )
  const closed = await readRecipes({ recipes: [{ ...sft, available: false }] })
  assert.deepEqual(closed.items, [])
  assert.equal(recipes.items[0].optionsRuntimeDigest, 'a'.repeat(64))
  assert.equal(recipes.items[0].trainingObjective, 'sft')
  assert.equal(recipes.items[0].updateMethod, 'lora')
  assert.deepEqual(recipes.items[0].options.num_train_epochs, {
    type: 'number',
    exclusiveMinimum: 0,
    maximum: 5,
  })
  assert.doesNotMatch(JSON.stringify(recipes), /PRIVATE/)
  const { validateTrainingOptions } = await import('../src/contracts/training-options.ts')
  validateTrainingOptions(
    { num_train_epochs: 1.5 },
    { num_train_epochs: { type: 'number', minimum: 0, exclusiveMinimum: true } },
  )
  assert.throws(
    () =>
      validateTrainingOptions(
        { num_train_epochs: 0 },
        { num_train_epochs: { minimum: 0, exclusiveMinimum: true } },
      ),
    /INVALID/,
  )
  assert.throws(() => validateTrainingOptions({ max_steps: 15 }, recipes.items[0].options), /INVALID/)
})
test('1.4.30 read evidence retains pagination, zero samples and partial results; refuses invalid ranges and identities', async () => {
  const { mcpArguments } = await import('../src/adapters/public-mcp.ts')
  const result = await invoke(
    'research',
    'read_deployment_metrics',
    {
      projectId,
      deploymentId: leaseId,
      from: '2026-12-08T00:00:00Z',
      to: '2026-12-08T01:00:00Z',
      stepSeconds: 60,
      metric: ['gpu.utilization', 'gpu.memory.used'],
    },
    async (path) => {
      const call = await mcpArguments(path)
      assert.equal(call.name, 'agh.readProjectDeploymentMetrics')
      assert.deepEqual(call.args.query.metric, ['gpu.utilization', 'gpu.memory.used'])
      return {
        deploymentId: leaseId,
        traceId: null,
        series: [
          {
            name: 'gpu.utilization',
            unit: '%',
            deviceRef: 'GPU-0',
            availability: 'partial',
            sampleCount: 1,
            samples: [{ at: '2026-12-08T00:00:00Z', value: 0 }],
          },
        ],
      }
    },
  )
  assert.equal(result.series[0].samples[0].value, 0)
  assert.equal(result.series[0].availability, 'partial')
  assert.equal(result.replyCharts, undefined)
  const samples = Array.from({ length: 10 }, (_, i) => ({
    at: new Date(Date.UTC(2026, 0, 1, 0, i)).toISOString(),
    value: i,
  }))
  const series = ['GPU-0', 'GPU-1'].map((deviceRef) => ({
    deviceRef,
    name: 'gpu.utilization',
    unit: '%',
    source: 'dcgm',
    availability: 'available',
    samples,
  }))
  const deployed = await invoke(
    'research',
    'read_deployment_metrics',
    { projectId, deploymentId: leaseId },
    async () => ({ deploymentId: leaseId, stepSeconds: 60, series }),
  )
  assert.equal(deployed.replyCharts.length, 2)
  assert.notEqual(deployed.replyCharts[0].id, deployed.replyCharts[1].id)
  const trainer = await invoke(
    'research',
    'read_training_observations',
    { projectId, jobId: leaseId },
    async () => ({
      id: leaseId,
      state: 'running',
      phase: 'training',
      trainer_state: 'available',
      trainer_summary: {
        trend: samples.map((p, i) => ({ step: i + 1, loss: p.value, learning_rate: 1e-7 })),
      },
    }),
  )
  assert.ok(trainer.replyCharts.some((chart) => chart.metric === 'Learning Rate'))
  const gpu = await invoke(
    'research',
    'read_training_gpu_metrics',
    { projectId, jobId: leaseId },
    async () => ({
      jobId: leaseId,
      stepSeconds: 60,
      status: 'ok',
      quality: 'fresh',
      devices: [{ deviceRef: 'GPU-0', metrics: { util_percent: samples } }],
    }),
  )
  assert.equal(gpu.replyCharts[0].metric, 'GPU Utilization')
  const partialGpu = async (values, stepSeconds = 60) =>
    invoke('research', 'read_training_gpu_metrics', { projectId, jobId: leaseId }, async () => ({
      jobId: leaseId,
      stepSeconds,
      status: 'partial',
      quality: 'historical',
      devices: [{ deviceRef: 'GPU-0', metrics: { fb_used_mib: values } }],
    }))
  for (const input of [
    [],
    samples.slice(0, 1),
    samples.slice(0, 7),
    samples.toReversed(),
    samples.toSpliced(3, 1),
  ])
    assert.equal((await partialGpu(input)).replyCharts, undefined)
  assert.equal(
    (
      await partialGpu(
        samples.map((p, i) => ({ ...p, at: new Date(i * 1000).toISOString() })),
        1,
      )
    ).replyCharts,
    undefined,
  )
  assert.match((await partialGpu(samples)).replyCharts[0].mermaid, /historical/)
  for (const args of [
    { stepSeconds: 44 },
    { from: 'bad' },
    { from: '2026-12-06T00:00:00Z', to: '2026-12-08T00:00:00Z' },
    { metric: ['wrong'] },
  ])
    await assert.rejects(
      invoke('research', 'read_deployment_metrics', { projectId, deploymentId: leaseId, ...args }, () =>
        assert.fail('invalid dispatched'),
      ),
      /INVALID/,
    )
  await assert.rejects(
    invoke('research', 'read_deployment_metrics', { projectId, deploymentId: leaseId }, async () => ({
      deploymentId: projectId,
      series: [],
    })),
    /MISMATCH/,
  )
  const logs = await invoke(
    'research',
    'read_evaluation_logs',
    { projectId, cloudJobId: leaseId, offset: 20, limit: 2 },
    async (path) => {
      assert.match(path, /offset=20&limit=2/)
      return {
        cloudJobId: leaseId,
        items: [
          {
            event: 'failed',
            at: '2026-12-08T00:00:00Z',
            diagnostic: { message: 'token=PRIVATE', errorNumber: 5607, causeErrorNumber: 5008 },
          },
        ],
        nextOffset: 22,
      }
    },
  )
  assert.equal(logs.items[0].diagnostic.errorMeaning, 'gpu_model_unavailable')
  assert.equal(logs.nextOffset, 22)
  assert.doesNotMatch(JSON.stringify(logs), /PRIVATE/)
  const partial = await invoke(
    'research',
    'read_evaluation',
    { projectId, cloudJobId: leaseId },
    async () => ({
      cloudJobId: leaseId,
      state: 'running',
      partialMetrics: { completedCases: 2, totalCases: 5, summaryMetrics: { accuracy: 0 } },
      summaryMetrics: {},
    }),
  )
  assert.equal(partial.partialMetrics.summaryMetrics.accuracy, 0)
  assert.deepEqual(partial.summaryMetrics, {})
  const observations = await invoke(
    'research',
    'read_training_observations',
    { projectId, jobId: leaseId, round_id: projectId },
    async (path) => {
      assert.match(path, new RegExp('round_id=' + projectId))
      return { id: leaseId, state: 'running', phase: 'training', stages: [] }
    },
  )
  assert.equal(observations.id, leaseId)
})

test('1.4.45 diagnosis exposes only project-scoped typed reads, validates selectors and never follows provider URLs', async () => {
  const { mcpArguments } = await import('../src/adapters/public-mcp.ts'),
    traceId = 'a'.repeat(32),
    at = '2026-12-10T00:00:00Z'
  const entry = {
    kind: 'benchmark-import',
    jobId: leaseId,
    traceId,
    createdAt: at,
    observationPath: 'https://attacker.invalid/token=PRIVATE',
  }
  const value = await invoke(
    'research',
    'read_workload_trace',
    { projectId, jobId: leaseId, limit: 1 },
    async (path) => {
      const call = await mcpArguments(path)
      assert.equal(call.name, 'agh.readProjectWorkloadTrace')
      assert.equal(call.args.query.jobId, leaseId)
      return {
        projectId,
        traceId,
        anchor: entry,
        items: [entry],
        nextOffset: null,
        failureEventsPath: 'https://attacker.invalid/PRIVATE',
        token: 'PRIVATE',
      }
    },
  )
  assert.equal(value.items[0].kind, 'benchmark-import')
  assert.ok(!JSON.stringify(value).includes('PRIVATE'))
  for (const args of [
    { projectId },
    { projectId, jobId: leaseId, traceId },
    { projectId, traceId: '0'.repeat(32) },
  ])
    await assert.rejects(
      invoke('research', 'read_workload_trace', args, () =>
        assert.fail('Invalid selectors must not dispatch'),
      ),
    )
  await assert.rejects(
    invoke('research', 'read_workload_trace', { projectId, traceId }, async () => ({
      projectId: leaseId,
      traceId,
      items: [],
      anchor: null,
      nextOffset: null,
    })),
    /PROJECT_MISMATCH/,
  )
  const data = await invoke(
    'research',
    'read_harness_data_job',
    { projectId, jobId: leaseId },
    async (path) => {
      const call = await mcpArguments(path)
      assert.equal(call.name, 'agh.readProjectHarnessDataJob')
      return {
        job_id: leaseId,
        state: 'running',
        phase: 'validating',
        progress: { unit: 'stages', completed: 1, total: 4 },
        result: { token: 'PRIVATE' },
      }
    },
  )
  assert.equal(data.progress.completed, 1)
  assert.equal(data.result, undefined)
  const targetId = 'agh-' + traceId
  const context = await invoke(
    'research',
    'check_benchmark_context',
    { projectId, benchmarkVersionId: 'bmv_fixed', targetId, caseLimit: 4, offset: 0, limit: 1 },
    async (path) => {
      assert.equal((await mcpArguments(path)).name, 'agh.checkProjectBenchmarkContext')
      return {
        benchmarkVersionId: 'bmv_fixed',
        targetId,
        status: 'estimated',
        contextIncludesTemplate: false,
        items: [
          { caseId: 'one', promptTextTokens: 0, estimatedStatus: 'within_text_budget', prompt: 'PRIVATE' },
        ],
        nextOffset: null,
      }
    },
  )
  assert.equal(context.contextIncludesTemplate, false)
  assert.equal(context.items[0].promptTextTokens, 0)
  assert.ok(!JSON.stringify(context).includes('PRIVATE'))
  for (const source of ['dcgm_prometheus', 'runner_nvml', 'training_pod_nvidia_smi']) {
    const gpu = await invoke(
      'research',
      'read_training_gpu_metrics',
      { projectId, jobId: leaseId },
      async () => ({
        jobId: leaseId,
        source,
        status: 'ok',
        quality: 'stale',
        latestSampleAt: at,
        devices: [],
      }),
    )
    assert.equal(gpu.source, source)
    assert.equal(gpu.quality, 'stale')
  }
  const observed = await invoke(
    'research',
    'read_workload_observation',
    { projectId, kind: 'training', workloadId: leaseId },
    async () => ({
      workloadId: leaseId,
      kind: 'training',
      state: 'running',
      terminal: false,
      lossSeries: [{ step: 1, value: 0, observedAt: at, source: 'native_workflow_logs', token: 'PRIVATE' }],
    }),
  )
  for (const [errorNumber, meaning] of [
    [4409, 'invalid_gpu_count'],
    [4410, 'invalid_gpu_model'],
    [4411, 'training_site_unavailable'],
    [4412, 'gpu_count_unavailable'],
    [4413, 'gpu_model_mismatch'],
    [5607, 'gpu_model_unavailable'],
    [5522, 'deployment_expired'],
    [9999, undefined],
  ]) {
    const reason = { errorNumber, retryAction: 'poll', causeErrorNumber: 4411 }
    const task = await invoke(
      'research',
      'read_workload_observation',
      { projectId, kind: 'training', workloadId: leaseId },
      async () => ({ workloadId: leaseId, kind: 'training', state: 'running', terminal: false, reason }),
    )
    assert.equal(task.reason.errorMeaning, meaning)
    assert.equal(task.reason.causeMeaning, 'training_site_unavailable')
    assert.equal(task.reason.retryAction, 'poll')
    assert.equal(task.reason.errorNumber, errorNumber)
  }
  assert.equal(observed.lossSeries[0].value, 0)
  assert.ok(!JSON.stringify(observed).includes('PRIVATE'))
  await assert.rejects(
    invoke(
      'research',
      'read_workload_observation',
      { projectId, kind: 'training', workloadId: leaseId },
      async () => ({
        workloadId: leaseId,
        kind: 'training',
        state: 'running',
        terminal: false,
        lossSeries: [{ step: 0, value: 4, observedAt: at, source: 'unverified' }],
      }),
    ),
    /METRICS_INVALID/,
  )
})
