import { hostPath } from '../scripts/sdk.mjs'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createAuthorTestkit } from '@agnes/host/author-testkit'
import { defineAgnesPlugin, defineTool } from '@agnes/plugin-runtime'
import { Type } from '@sinclair/typebox'
import { evalBenchmarkTools, evalRecords } from '../src/eval-benchmark.ts'
import { publishWorkbench } from '../src/workbench.ts'
import { readRegisteredBenchmark } from '../src/benchmarks/library.ts'
import { keyFor, read as readPlan } from '../src/planning/state.ts'

test('standalone actual Host imports 950 cases with own native approval, keeps one workbench and survives reopen', async () => {
  for (const verdict of ['rejected', 'allowed-once']) {
    let snapshotDigest
    const tools = evalBenchmarkTools(publishWorkbench)
    const plugin = defineAgnesPlugin({
      inject: ['tools'],
      apply(ctx) {
        for (const tool of tools) ctx.tools.register(tool)
        ctx.tools.register(
          defineTool({
            name: 'synthetic_prepare_benchmark',
            description: 'Create synthetic heldout input, prepare through the real filesystem port.',
            parameters: Type.Object({}),
            meta: {
              isReadOnly: false,
              isDestructive: false,
              isConcurrencySafe: false,
              isOpenWorld: false,
              replay: 'never',
              requiresApproval: 'never',
            },
            async execute(_input, context) {
              const rows =
                Array.from({ length: 950 }, (_, i) =>
                  JSON.stringify({
                    caseId: String(i),
                    prompt: `Synthetic question ${i}`,
                    answer: `Expected ${i}`,
                  }),
                ).join('\n') + '\n'
              await context.fs.write('heldout.jsonl', rows)
              return tools
                .find((t) => t.name === 'posttrain_eval_prepare')
                .execute(
                  {
                    path: 'heldout.jsonl',
                    inputFormat: 'benchmark-cases-v1',
                    benchmarkId: 'synthetic-heldout',
                    name: 'Synthetic heldout',
                    expectedCases: 950,
                  },
                  context,
                )
            },
          }),
        )
        ctx.tools.register(
          defineTool({
            name: 'synthetic_check_snapshot',
            description: 'Verify owned snapshot without any Eval tool.',
            parameters: Type.Object({ runId: Type.String() }),
            meta: {
              isReadOnly: true,
              isDestructive: false,
              isConcurrencySafe: true,
              isOpenWorld: false,
              replay: 'safe',
              requiresApproval: 'never',
            },
            async execute(input, context) {
              const snapshot = readRegisteredBenchmark(context.store, keyFor(context), input.runId)
              assert.equal(snapshot.cases.length, 950)
              assert.deepEqual(snapshot.cases[949].reference, { expected: 'Expected 949' })
              assert.equal(evalRecords(context).length, 1)
              assert.equal(
                readPlan(context),
                undefined,
                'Local benchmark import must not create a training draft',
              )
              snapshotDigest = snapshot.snapshotDigest
              return { content: [{ type: 'text', text: 'verified' }], structured: { count: 950 } }
            },
          }),
        )
      },
    })
    const kit = await createAuthorTestkit({
      plugin,
      version: '0.4.2',
      packageDirs: { '@agnes/base': hostPath('packages/base') },
      capabilities: {
        store: true,
        ui: true,
        'tools.invoke': true,
        filesystem: { read: ['workspace/*'], write: ['workspace/*'] },
      },
      approval: async () => ({
        verdict,
        answeredBy: { id: 'synthetic-reviewer', org: 'local', role: 'owner', deptPath: [], attrs: {} },
      }),
    })
    try {
      let session = await kit.openSession({ key: 'native-benchmark-session' })
      const prepared = (await session.invoke('synthetic_prepare_benchmark', {})).structured
      assert.equal(prepared.caseCount, 950, JSON.stringify(prepared))
      assert.equal(prepared.registry, 'posttrain-local')
      const result = await session.invoke('posttrain_eval_import', {
        runId: prepared.runId,
        specDigest: prepared.specDigest,
      })
      await session.assertApproval(verdict)
      if (verdict === 'rejected') {
        assert.equal(result.isError, true)
        await session.assertRefused('posttrain_eval_import')
      } else {
        assert.equal(result.structured?.independentReady, true, JSON.stringify(result))
        assert.equal(
          (await session.invoke('synthetic_check_snapshot', { runId: prepared.runId })).structured?.count,
          950,
        )
        assert.equal(result.structured.snapshotDigest, snapshotDigest)
        const before = (await session.uiRead()).surfaces.filter((s) => s.status === 'open')
        assert.equal(before.length, 0)
        await session.close()
        session = await kit.openSession({ key: 'native-benchmark-session' })
        const status = await session.invoke('posttrain_eval_status', { runId: prepared.runId })
        assert.equal(status.structured.independentReady, true, JSON.stringify(status))
        const after = (await session.uiRead()).surfaces.filter((s) => s.status === 'open')
        assert.equal(after.length, 0)
      }
      const facts = await session.facts()
      assert.ok(!facts.some((r) => r.type === 'tool/call' && r.data.name.startsWith('eval_')))
      assert.ok(
        !facts.some(
          (r) =>
            r.type === 'tool/call' &&
            (r.data.name === 'posttrain_plan' ||
              r.data.name.startsWith('posttrain_training_') ||
              r.data.name.startsWith('posttrain_cloud_')),
        ),
        'Standalone import never deploys, trains or submits evaluation',
      )
    } finally {
      await kit.dispose()
    }
  }
})
