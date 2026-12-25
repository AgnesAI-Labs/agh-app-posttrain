// Transient views only. Drafts, credentials and effects retain the ticket path.
export type FormLookup = { flow: string; query: string; sources: string[] }
export const formLookups: Record<string, FormLookup> = {
  training: {
    flow: 'training',
    query: 'read_training_form',
    sources: [
      'list_training_recipes',
      'read_training_inputs',
      'list_base_models',
      'list_datasets',
      'list_training_resources',
    ],
  },
  deployment: {
    flow: 'deployment',
    query: 'read_deployment_form',
    sources: ['list_project_models', 'list_base_models', 'read_serving_profiles', 'read_capacity'],
  },
  evaluation: {
    flow: 'evaluation',
    query: 'read_evaluation_form',
    sources: [
      'list_deployments',
      'list_project_benchmarks',
      'list_benchmark_resource_profiles',
      'read_capacity',
    ],
  },
}

// Shared with single-directory refreshes. The backend always constructs its own first-page arguments.
export function optionArgs(name: string, projectId: string, flow?: string, page = 1) {
  if (name === 'list_base_models')
    return { page, availability: flow === 'training' ? 'prepared' : 'deployable' }
  if (name === 'list_benchmark_leases') return { projectId, unboundOnly: true, offset: 0, limit: 200 }
  const paged = [
    'list_project_models',
    'list_datasets',
    'list_deployments',
    'list_project_benchmarks',
    'list_model_imports',
    'read_model_quota',
  ].includes(name)
  return { projectId, ...(paged ? { page } : {}) }
}

export const transientReads = [
  'estimate_training_steps',
  'read_model_structure',
  'read_weight_analysis',
  'read_weight_tensors',
  'read_structure_graph',
  'read_weight_tiles',
  'read_weight_values',
  'read_training_compute_events',
  'read_training_series',
  'read_training_checkpoints',
  'read_training_upload_progress',
  ...Object.values(formLookups).map(({ query }) => query),
  ...formLookups.training.sources,
  'list_projects',
  'list_project_members',
  'list_project_invitations',
  'list_failure_events',
  'read_workload_trace',
  'read_benchmark_import',
  'read_model_training_result',
  'list_project_models',
  'list_training_jobs',
  'read_training_job',
  'read_training_logs',
  'read_training_observations',
  'read_training_gpu_metrics',
  'read_training_result',
  'list_training_artifacts',
  'list_model_imports',
  'read_model_import',
  'read_project_benchmark',
  'read_model_quota',
  'list_resource_pools',
  'read_lease',
  'read_serving_profiles',
  'list_project_benchmarks',
  'list_benchmark_catalog',
  'list_benchmark_resource_profiles',
  'list_benchmark_leases',
  'list_model_import_sources',
  'read_capacity',
  'list_workloads',
  'list_deployments',
  'list_evaluations',
  'read_workload_observation',
  'read_evaluation',
  'read_evaluation_cases',
  'read_evaluation_logs',
  'read_evaluation_observations',
  'read_deployment',
  'read_deployment_metrics',
  'read_deployment_logs',
]
