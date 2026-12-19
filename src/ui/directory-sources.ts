import type { Area } from './visual-model.js'
const queries: Record<Area, string[]> = {
  compute: [],
  management: [],
  experiments: [],
  training: ['list_training_jobs'],
  data: ['list_datasets', 'list_project_benchmarks'],
  models: ['list_project_models', 'list_deployments', 'list_model_imports'],
  evaluation: ['list_evaluations'],
}
export const directorySources = (area: Area, kind: string) =>
  queries[area].filter((name) =>
    area === 'models'
      ? kind === 'all' ||
        name ===
          (
            {
              versions: 'list_project_models',
              services: 'list_deployments',
              imports: 'list_model_imports',
            } as Record<string, string>
          )[kind]
      : area === 'data'
        ? kind !== 'training' || name === 'list_datasets'
        : true,
  )
export const prerequisites: Record<string, string[]> = {
  training: [
    'list_training_resources',
    'list_training_recipes',
    'read_training_inputs',
    'list_datasets',
    'list_base_models',
    'list_project_models',
  ],
  upload: [],
  benchmark: [],
  freeze: ['list_benchmark_catalog', 'list_datasets'],
  deployment: ['list_project_models', 'list_base_models', 'read_serving_profiles', 'read_capacity'],
  evaluation: ['list_benchmark_resource_profiles', 'list_benchmark_leases'],
  import: ['list_model_import_sources'],
  download: [],
  resources: ['read_capacity', 'list_benchmark_resource_profiles'],
  chat: ['list_deployments'],
  stop: ['list_deployments'],
  'model-release': ['list_project_models'],
  'benchmark-default': ['list_benchmark_catalog'],
}

export const sourceQuery = (name: string) =>
  (
    ({
      trainingObjective: 'list_training_recipes',
      updateMethod: 'list_training_recipes',
      recipeId: 'list_training_recipes',
      deploymentId: 'list_deployments',
      benchmarkVersionId: 'list_project_benchmarks',
      modelVersionId: 'list_project_models',
      datasetId: 'list_datasets',
      datasetVersionId: 'list_datasets',
      resourceProfile: 'list_benchmark_resource_profiles',
      leaseId: 'list_benchmark_leases',
      profile: 'list_benchmark_resource_profiles',
      catalogId: 'list_benchmark_catalog',
      scorer: 'list_benchmark_catalog',
      sourceRef: 'list_model_import_sources',
    }) as Record<string, string>
  )[name]
