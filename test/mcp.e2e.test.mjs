import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createServer } from 'node:http'
import { Server } from '@modelcontextprotocol/sdk/server/index.js'
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js'
import { ListToolsRequestSchema, CallToolRequestSchema } from '@modelcontextprotocol/sdk/types.js'
import { createPublicMcp } from '../src/adapters/public-mcp.ts'
import { TrainingEngine } from '../src/training/engine.ts'
import { trainingTools } from '../src/training/tools.ts'
import { Type } from '@sinclair/typebox'
import { defineTool, defineAgnesPlugin } from '@agnes/plugin-runtime'
import { createAuthorTestkit } from '@agnes/host/author-testkit'
const project = '11111111-1111-4111-8111-111111111111',
  model = '22222222-2222-4222-8222-222222222222',
  data = '33333333-3333-4333-8333-333333333333',
  job = '44444444-4444-4444-8444-444444444444'
async function platform() {
  const calls = [],
    transports = new Set()
  const http = createServer(async (req, res) => {
    assert.equal(req.headers.authorization, 'Bearer synthetic-private')
    const server = new Server(
      { name: 'synthetic-platform', version: '1.4.19' },
      { capabilities: { tools: {} } },
    )
    const transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
      enableJsonResponse: true,
    })
    transports.add(transport)
    server.setRequestHandler(ListToolsRequestSchema, () => ({
      tools: [
        'readApiSubject',
        'listProjects',
        'listProjectDatasets',
        'readProjectTrainingInputs',
        'listProjectModels',
        'submitProjectTrainingJob',
      ].map((name) => ({
        name: 'agh.' + name,
        inputSchema: {
          type: 'object',
          properties: {
            path: { type: 'object' },
            query: { type: 'object' },
            body: { type: 'object' },
            idempotencyKey: { type: 'string' },
          },
          additionalProperties: false,
        },
      })),
    }))
    server.setRequestHandler(CallToolRequestSchema, (request) => {
      calls.push(structuredClone(request.params))
      const name = request.params.name
      let value
      if (name === 'agh.readApiSubject') value = { subject: 'a'.repeat(64) }
      if (name === 'agh.listProjects') value = { items: [{ projectId: project, role: 'editor' }] }
      if (name === 'agh.listProjectDatasets')
        value = { items: [{ id: data, state: 'ready', can_train: true }], next_page: null }
      if (name === 'agh.readProjectTrainingInputs') value = { models: [model], datasets: [data] }
      if (name === 'agh.listProjectModels')
        value = {
          items: [{ id: model, name: 'Synthetic imported model', ready_at: '2026-12-01T00:00:00Z' }],
          next_page: null,
        }
      if (name === 'agh.submitProjectTrainingJob')
        value = {
          id: job,
          state: 'queued',
          phase: 'cpu_prepare',
          stages: [],
          observed_at: null,
          poll_after_seconds: 3,
        }
      return {
        content: [],
        structuredContent: { status: name === 'agh.submitProjectTrainingJob' ? 202 : 200, data: value },
      }
    })
    try {
      await server.connect(transport)
      res.on('close', () => {
        transports.delete(transport)
        void server.close()
      })
      await transport.handleRequest(req, res)
    } catch {
      if (!res.headersSent) res.writeHead(500)
      res.end()
    }
  })
  await new Promise((resolve, reject) => {
    http.once('error', reject)
    http.listen(0, '127.0.0.1', resolve)
  })
  const url = 'http://127.0.0.1:' + http.address().port + '/mcp'
  return {
    calls,
    fetcher: (_url, init) => {
      assert.equal(String(_url), 'https://aicloud.agnes-ai.cn/api/agh-eval/v1/mcp')
      return fetch(url, init)
    },
    async close() {
      for (const t of transports) await t.close()
      http.closeAllConnections()
      await new Promise((resolve) => http.close(resolve))
    },
  }
}
test('public MCP uses an actual SDK Streamable HTTP server and closes its profile-owned connection', async () => {
  const p = await platform(),
    controller = new AbortController(),
    client = createPublicMcp(() => 'synthetic-private', controller.signal, p.fetcher)
  try {
    assert.equal((await client.api('/v1/me')).subject, 'a'.repeat(64))
    assert.equal(client.status().catalogSize, 6)
    assert.deepEqual(
      p.calls.map((x) => x.name),
      ['agh.readApiSubject'],
    )
  } finally {
    controller.abort()
    await client.close()
    await p.close()
  }
})
test('actual Host approval gates a frozen request all the way to public MCP; denial emits no platform write', async () => {
  for (const verdict of ['rejected', 'allowed-once']) {
    const p = await platform(),
      controller = new AbortController(),
      client = createPublicMcp(() => 'synthetic-private', controller.signal, p.fetcher)
    let record, engine
    const plugin = defineAgnesPlugin({
      inject: ['tools'],
      apply(ctx) {
        ctx.tools.register(
          defineTool({
            name: 'synthetic_freeze',
            description: 'Freeze a synthetic local request for this isolated approval test.',
            parameters: Type.Object({}, { additionalProperties: false }),
            meta: {
              isReadOnly: false,
              isDestructive: false,
              isConcurrencySafe: false,
              isOpenWorld: false,
              requiresApproval: 'never',
            },
            async execute(_input, context) {
              const scope = (await import('../src/planning/state.ts')).keyFor(context)
              engine = new TrainingEngine(context.store, client.api, controller.signal)
              record = engine.prepare(
                scope,
                {
                  projectId: project,
                  modelId: model,
                  datasetId: data,
                  modelPage: 1,
                  datasetPage: 1,
                  goal: 'synthetic',
                  successCriteria: 'synthetic',
                },
                null,
              )
              return { structured: { runId: record.id, specDigest: record.digest }, content: [] }
            },
          }),
        )
        for (const tool of trainingTools(async () => engine))
          if (tool.name === 'posttrain_training_submit')
            ctx.tools.register({
              ...tool,
              async execute(input, context) {
                engine = new TrainingEngine(context.store, client.api, controller.signal)
                return tool.execute(input, context)
              },
            })
      },
    })
    let kit
    try {
      kit = await createAuthorTestkit({
        plugin,
        version: '0.4.0',
        capabilities: { store: true, ui: true },
        approval: async () => ({
          verdict,
          answeredBy: { id: 'synthetic-reviewer', org: 'local', role: 'owner', deptPath: [], attrs: {} },
        }),
      })
      const session = await kit.openSession()
      const frozen = await session.invoke('synthetic_freeze', {})
      const baselineEffects = await session.effects()
      const result = await session.invoke('posttrain_training_submit', {
        ...frozen.structured,
        platformDefaults: true,
      })
      await session.assertApproval(verdict)
      const writes = p.calls.filter((x) => x.name === 'agh.submitProjectTrainingJob')
      assert.equal(writes.length, verdict === 'allowed-once' ? 1 : 0)
      if (verdict === 'allowed-once') {
        assert.equal(result.structured.phase, 'queued')
        assert.equal(writes[0].arguments.idempotencyKey, record.id)
        assert.deepEqual(writes[0].arguments.body, { dataset_version_id: data, model_version_id: model })
      } else {
        assert.equal(result.isError, true)
        assert.deepEqual(await session.effects(), baselineEffects)
      }
    } finally {
      controller.abort()
      await kit?.dispose()
      await client.close()
      await p.close()
    }
  }
})
