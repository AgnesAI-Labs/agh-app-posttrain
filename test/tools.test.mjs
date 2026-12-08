import assert from 'node:assert/strict'
import { test } from 'node:test'
import { invoke, toolsFor } from '../src/queries/project.ts'
const projectId = '00000000-0000-4000-8000-000000000001'
const leaseId = '00000000-0000-4000-8000-000000000002'

test('provider catalogs contain only read tools; local readiness is separate from upstream', async () => {
  for (const provider of ['ops', 'research']) {
    assert.ok(toolsFor(provider).every(tool => tool.annotations.readOnlyHint))
    const local = await invoke(provider, 'capabilities', {}, () => assert.fail('network called'))
    assert.equal(local.effectsEnabled, false)
    assert.equal(local.effectPolicy, 'controlled-public-mcp')
    assert.match(local.controlledEffects, /posttrain_training_prepare/)
    assert.equal(local.remoteHealth, 'not-checked')
    await assert.rejects(invoke(provider, 'submit_training', {}), { code: 'UNKNOWN_TOOL' })
  }
  const live = await invoke('research', 'check_connection', {}, async path => {
    assert.equal(path, '/v1/me'); return { subject: 'a'.repeat(64), token: 'private' }
  })
  assert.equal(live.remoteHealth, 'reachable')
  assert.equal(live.token, undefined)
  await assert.rejects(invoke('research', 'check_connection', {}, async () => ({ subject: 'wrong' })), { code: 'UPSTREAM_CONTRACT_MISMATCH' })
})
test('project/model/dataset queries preserve versions and pagination without privileged fields', async () => {
  const projects = await invoke('research', 'list_projects', {}, async () => ({ items: [{ projectId, name: 'Synthetic project', role: 'viewer', apiKey: 'private' }] }))
  assert.deepEqual(projects.items[0], { projectId, name: 'Synthetic project', role: 'viewer' })
  const models = await invoke('research', 'list_base_models', { page: 2 }, async path => {
    assert.equal(path, '/v1/base-models?page=2')
    return { items: [{ id: leaseId, name: 'Synthetic model', size: 0, ready_at: null, download_url: 'private' }], next_page: 3 }
  })
  assert.equal(models.next_page, 3)
  assert.equal(models.items[0].ready_at, null)
  assert.equal(models.items[0].download_url, undefined)
  const deployable = await invoke('research','list_base_models',{availability:'deployable'},async path=>{
    assert.equal(path,'/v1/base-models?page=1&availability=deployable')
    return {items:[{id:leaseId,name:'On demand',ready_at:null,archive_state:'registered',trainable:false,type:'hub',download_url:'PRIVATE'}],next_page:null}
  })
  assert.equal(deployable.items[0].trainable,false);assert.equal(deployable.items[0].archive_state,'registered')
  for (const availability of ['training', ['deployable'], 1]) await assert.rejects(invoke('research','list_base_models',{availability},()=>assert.fail('invalid availability dispatched')), /INVALID_ARGUMENTS/)

  const datasets = await invoke('research', 'list_datasets', { projectId }, async path => {
    assert.equal(path, `/v1/projects/${projectId}/datasets?page=1`)
    return { items: [{ id: leaseId, name: 'Synthetic data', samples: null, can_train: false, state: 'verifying' }], next_page: null }
  })
  assert.equal(datasets.items[0].can_train, false)
  assert.equal(datasets.next_page, null)
})
test('capacity is eval-only, zero and unknown survive, lease release is not inferred', async () => {
  const capacity = await invoke('ops', 'read_capacity', { projectId }, async path => {
    assert.equal(path, `/v1/projects/${projectId}/benchmark/capacity`)
    return { gpuTotal: 0, memoryUnit: 'GiB', gpuAvailability: 'unknown', allocated: { cpu: 0, memoryGb: 0, gpu: 0 }, available: { cpu: 0, memoryGb: 0, gpu: 0 }, signed_url: 'private' }
  })
  assert.equal(capacity.supportedPurpose, 'eval_run')
  assert.equal(capacity.gpuTotal, 0)
  assert.equal(capacity.gpuAvailability, 'unknown')
  assert.equal(capacity.signed_url, undefined)
  const lease = await invoke('ops', 'read_lease', { projectId, leaseId }, async () => ({ leaseId, status: 'active', releaseRequested: true, cloudJobId: null }))
  assert.equal(lease.status, 'active')
  assert.equal(lease.releaseRequested, true)
  assert.equal(lease.billingSettled, undefined)
})
test('invalid parameters, cross-provider tools and malformed responses refuse before network or projection', async () => {
  const never = () => assert.fail('network called')
  for (const args of [{}, { projectId: '../other' }, { projectId, approved: true }, { projectId, role: 'owner' }])
    await assert.rejects(invoke('ops', 'read_capacity', args, never), { code: 'INVALID_ARGUMENTS' })
  for (const page of [0, '1', 1.5, 100001])
    await assert.rejects(invoke('research', 'list_base_models', { page }, never), { code: 'INVALID_ARGUMENTS' })
  await assert.rejects(invoke('ops', 'list_projects', {}, never), { code: 'UNKNOWN_TOOL' })
  await assert.rejects(invoke('research', 'list_projects', {}, async () => ({ items: [{ name: { token: 'private' } }] })), { code: 'UPSTREAM_CONTRACT_MISMATCH' })
  await assert.rejects(invoke('research', 'list_base_models', {}, async () => ({ items: [], next_page: 0 })), { code: 'UPSTREAM_CONTRACT_MISMATCH' })
})

test('failure events retain structured correlation, page cursors and scope while removing secrets',async()=>{
 const traceId='a'.repeat(32)
 const args={projectId,traceId,workloadId:leaseId,cursor:8,limit:2}
 const result=await invoke('research','list_failure_events',args,async path=>{
  assert.equal(path,`/v1/projects/${projectId}/failure-events?traceId=${traceId}&workloadId=${leaseId}&cursor=8&limit=2`)
  return {projectId,items:[{eventId:8,recordedAt:'2026-12-07T00:00:00Z',traceId,code:'runner_failed',step:'training',source:'trainer',httpStatus:500,errorNumber:123,causeErrorNumber:45,message:'Bearer PRIVATE token=PRIVATE https://test.invalid/?secret=PRIVATE',token:'PRIVATE'}],nextCursor:7}
 })
 assert.equal(result.nextCursor,7);assert.equal(result.items[0].errorNumber,123);assert.equal(result.items[0].traceId,traceId)
 assert.doesNotMatch(JSON.stringify(result),/PRIVATE|https:/)
 for(const change of [{traceId:'bad'},{cursor:0},{limit:201},{approved:true},{workloadId:'../x'}])await assert.rejects(invoke('research','list_failure_events',{...args,...change},()=>assert.fail('invalid query dispatched')), /INVALID_ARGUMENTS/)
 await assert.rejects(invoke('ops','list_failure_events',args,()=>assert.fail('wrong provider')), /UNKNOWN_TOOL/)
 await assert.rejects(invoke('research','list_failure_events',{projectId},async()=>({projectId:leaseId,items:[],nextCursor:null})), /CONTRACT/)
 await assert.rejects(invoke('research','list_failure_events',{projectId},async()=>({projectId,items:[],nextCursor:0})), /CONTRACT/)
 const empty=await invoke('research','list_failure_events',{projectId},async()=>({projectId,items:[],nextCursor:null}))
 assert.deepEqual(empty,{projectId,items:[],nextCursor:null})
})
