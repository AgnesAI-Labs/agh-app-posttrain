// Reviewed baseline routes plus explicitly integrated OpenAPI 1.4.45 observation/import operations.
export const mcpRoutes = [
{"method": "GET", "path": "/v1/projects/{projectId}/training-resources", "operation": "listProjectTrainingResources", "key": false, "query": {}},
{"method": "GET", "path": "/v1/projects/{projectId}/resource-pools", "operation": "listProjectResourcePools", "key": false, "query": {"purpose": "string"}},
{"method": "GET", "path": "/v1/projects/{projectId}/workloads", "operation": "listProjectWorkloads", "key": false, "query": {"kind": "string", "status": "string", "site": "string", "createdFrom": "string", "createdTo": "string", "offset": "integer", "limit": "integer"}},
{"method": "GET", "path": "/v1/projects/{projectId}/benchmark/resource-profiles", "operation": "listProjectBenchmarkResourceProfiles", "key": false, "query": {}},
{"method": "GET", "path": "/v1/projects/{projectId}/benchmark/leases", "operation": "listProjectLeases", "key": false, "query": {"status": "string", "unboundOnly": "boolean", "offset": "integer", "limit": "integer"}},
  {
    "method": "GET",
    "path": "/v1/me",
    "operation": "readApiSubject",
    "key": false,
    "query": {}
  },
  {
    "method": "GET",
    "path": "/v1/base-models",
    "operation": "listPreparedPlatformBaseModels",
    "key": false,
    "query": {
      "page": "integer",
      "availability": "string"
    }
  },
  {
    "method": "GET",
    "path": "/v1/projects",
    "operation": "listProjects",
    "key": false,
    "query": {}
  },
  {
    "method": "POST",
    "path": "/v1/projects",
    "operation": "createProject",
    "key": true,
    "query": {}
  },
  {
    "method": "GET",
    "path": "/v1/projects/{projectId}/members",
    "operation": "listProjectMembers",
    "key": false,
    "query": {}
  },
  {
    "method": "POST",
    "path": "/v1/projects/{projectId}/members",
    "operation": "inviteProjectMember",
    "key": false,
    "query": {}
  },
  {
    "method": "PATCH",
    "path": "/v1/projects/{projectId}/members/{subject}",
    "operation": "updateProjectRole",
    "key": false,
    "query": {}
  },
  {
    "method": "DELETE",
    "path": "/v1/projects/{projectId}/members/{subject}",
    "operation": "removeProjectMember",
    "key": false,
    "query": {}
  },
  {
    "method": "GET",
    "path": "/v1/project-invitations",
    "operation": "listProjectInvitations",
    "key": false,
    "query": {}
  },
  {
    "method": "POST",
    "path": "/v1/project-invitations/{projectId}",
    "operation": "answerProjectInvitation",
    "key": false,
    "query": {}
  },
  {
    "method": "GET",
    "path": "/v1/projects/{projectId}/inputs",
    "operation": "readProjectTrainingInputs",
    "key": false,
    "query": {}
  },
  {
    "method": "GET",
    "path": "/v1/projects/{projectId}/datasets",
    "operation": "listProjectDatasets",
    "key": false,
    "query": {
      "page": "integer"
    }
  },
  {
    "method": "POST",
    "path": "/v1/projects/{projectId}/datasets",
    "operation": "publishProjectDataset",
    "key": false,
    "query": {}
  },
  {
    "method": "POST",
    "path": "/v1/projects/{projectId}/dataset-uploads",
    "operation": "createProjectDatasetUpload",
    "key": true,
    "query": {}
  },
  {
    "method": "GET",
    "path": "/v1/projects/{projectId}/dataset-uploads/{uploadId}",
    "operation": "readProjectDatasetUpload",
    "key": false,
    "query": {}
  },
  {
    "method": "POST",
    "path": "/v1/projects/{projectId}/dataset-uploads/{uploadId}/parts",
    "operation": "signProjectDatasetUploadParts",
    "key": false,
    "query": {}
  },
  {
    "method": "POST",
    "path": "/v1/projects/{projectId}/dataset-uploads/{uploadId}/finish",
    "operation": "finishProjectDatasetUpload",
    "key": false,
    "query": {}
  },
  {
    "method": "GET",
    "path": "/v1/projects/{projectId}/training-jobs",
    "operation": "listProjectTrainingJobs",
    "key": false,
    "query": {
      "page": "integer"
    }
  },
  {
    "method": "POST",
    "path": "/v1/projects/{projectId}/training-jobs",
    "operation": "submitProjectTrainingJob",
    "key": true,
    "query": {}
  },
  {
    "method": "GET",
    "path": "/v1/projects/{projectId}/workload-observations/{kind}/{workloadId}",
    "operation": "readProjectWorkloadObservation",
    "key": false,
    "query": {}
  },
  {
    "method": "GET",
    "path": "/v1/projects/{projectId}/training-jobs/{jobId}",
    "operation": "readProjectTrainingJob",
    "key": false,
    "query": {}
  },
  {
    "method": "POST",
    "path": "/v1/projects/{projectId}/training-jobs/{jobId}/cancel",
    "operation": "cancelProjectTrainingJob",
    "key": false,
    "query": {}
  },
  {
    "method": "GET",
    "path": "/v1/projects/{projectId}/training-jobs/{jobId}/observations",
    "operation": "readProjectTrainingObservations",
    "key": false,
    "query": {
      "round_id": "string"
    }
  },
  {
    "method": "GET",
    "path": "/v1/projects/{projectId}/training-jobs/{jobId}/metrics",
    "operation": "readProjectTrainingMetrics",
    "key": false,
    "query": {
      "round_id": "string",
      "attempt_id": "string"
    }
  },
  {
    "method": "GET",
    "path": "/v1/projects/{projectId}/training-jobs/{jobId}/logs",
    "operation": "readProjectTrainingLogs",
    "key": false,
    "query": {
      "round_id": "string"
    }
  },
  {
    "method": "GET",
    "path": "/v1/projects/{projectId}/training-jobs/{jobId}/artifacts",
    "operation": "listProjectTrainingArtifacts",
    "key": false,
    "query": {
      "page": "integer"
    }
  },
  {
    "method": "GET",
    "path": "/v1/projects/{projectId}/training-jobs/{jobId}/results",
    "operation": "readProjectTrainingResult",
    "key": false,
    "query": {}
  },
  {
    "method": "GET",
    "path": "/v1/projects/{projectId}/training-jobs/{jobId}/results/{artifactId}",
    "operation": "readProjectTrainingArtifact",
    "key": false,
    "query": {}
  },
  {
    "method": "GET",
    "path": "/v1/projects/{projectId}/models",
    "operation": "listProjectModels",
    "key": false,
    "query": {
      "page": "integer"
    }
  },
  {
    "method": "GET",
    "path": "/v1/projects/{projectId}/model-quota",
    "operation": "getProjectModelQuota",
    "key": false,
    "query": {
      "page": "integer"
    }
  },
  {
    "method": "POST",
    "path": "/v1/projects/{projectId}/models/{modelVersionId}/release",
    "operation": "releaseProjectModelVersion",
    "key": false,
    "query": {}
  },
  {
    "method": "GET",
    "path": "/v1/projects/{projectId}/model-import-sources",
    "operation": "listProjectModelImportSources",
    "key": false,
    "query": {}
  },
  {
    "method": "GET",
    "path": "/v1/projects/{projectId}/model-imports",
    "operation": "listProjectModelImports",
    "key": false,
    "query": {
      "page": "integer"
    }
  },
  {
    "method": "POST",
    "path": "/v1/projects/{projectId}/model-imports",
    "operation": "startProjectModelImport",
    "key": true,
    "query": {}
  },
  {
    "method": "POST",
    "path": "/v1/projects/{projectId}/model-downloads",
    "operation": "startProjectModelDownload",
    "key": true,
    "query": {}
  },
  {
    "method": "GET",
    "path": "/v1/projects/{projectId}/model-imports/{importId}",
    "operation": "readProjectModelImport",
    "key": false,
    "query": {}
  },
  {
    "method": "GET",
    "path": "/v1/projects/{projectId}/benchmark/capacity",
    "operation": "readCapacityInProject",
    "key": false,
    "query": {}
  },
  {
    "method": "POST",
    "path": "/v1/projects/{projectId}/benchmark/leases",
    "operation": "acquireLeaseInProject",
    "key": false,
    "query": {}
  },
  {
    "method": "GET",
    "path": "/v1/projects/{projectId}/benchmark/leases/{leaseId}",
    "operation": "readLeaseInProject",
    "key": false,
    "query": {}
  },
  {
    "method": "DELETE",
    "path": "/v1/projects/{projectId}/benchmark/leases/{leaseId}",
    "operation": "releaseLeaseInProject",
    "key": false,
    "query": {}
  },
  {
    "method": "POST",
    "path": "/v1/projects/{projectId}/benchmark/v1/eval-jobs",
    "operation": "submitEvaluationInProject",
    "key": false,
    "query": {}
  },
  {
    "method": "GET",
    "path": "/v1/projects/{projectId}/benchmark/v1/eval-jobs",
    "operation": "listOrRecoverEvaluationsInProject",
    "key": false,
    "query": {
      "idempotencyKey": "string",
      "state": "string",
      "offset": "integer",
      "limit": "integer"
    }
  },
  {
    "method": "GET",
    "path": "/v1/projects/{projectId}/benchmark/v1/eval-jobs/{cloudJobId}",
    "operation": "readEvaluationInProject",
    "key": false,
    "query": {}
  },
  {
    "method": "POST",
    "path": "/v1/projects/{projectId}/benchmark/v1/eval-jobs/{cloudJobId}/cancel",
    "operation": "cancelEvaluationInProject",
    "key": false,
    "query": {}
  },
  {
    "method": "POST",
    "path": "/v1/projects/{projectId}/benchmark/v1/eval-jobs/{cloudJobId}/scale",
    "operation": "scaleEvaluationInProject",
    "key": false,
    "query": {}
  },
  {
    "method": "GET",
    "path": "/v1/projects/{projectId}/benchmark/v1/eval-jobs/{cloudJobId}/observations",
    "operation": "getBenchmarkObservationsInProject",
    "key": false,
    "query": {}
  },
  {
    "method": "GET",
    "path": "/v1/projects/{projectId}/benchmark/v1/eval-jobs/{cloudJobId}/logs",
    "operation": "listEvaluationLifecycleLogsInProject",
    "key": false,
    "query": {
      "offset": "integer",
      "limit": "integer"
    }
  },
  {
    "method": "GET",
    "path": "/v1/projects/{projectId}/benchmark/v1/model-versions/{versionId}/training-result",
    "operation": "exportTrainingResultInProject",
    "key": false,
    "query": {}
  },
  {
    "method": "GET",
    "path": "/v1/projects/{projectId}/benchmark/v1/model-versions/{versionId}/artifacts/{artifactId}",
    "operation": "signArtifactInProject",
    "key": false,
    "query": {}
  },
  {
    "method": "POST",
    "path": "/v1/projects/{projectId}/deployments/{deploymentId}/chat/completions",
    "operation": "createProjectDeploymentChatCompletion",
    "key": false,
    "query": {}
  },
  {
    "method": "GET",
    "path": "/v1/projects/{projectId}/serving-profiles",
    "operation": "listProjectServingProfiles",
    "key": false,
    "query": {}
  },
  {
    "method": "GET",
    "path": "/v1/projects/{projectId}/deployments",
    "operation": "listProjectDeployments",
    "key": false,
    "query": {
      "page": "integer"
    }
  },
  {
    "method": "POST",
    "path": "/v1/projects/{projectId}/deployments",
    "operation": "createProjectDeployment",
    "key": true,
    "query": {}
  },
  {
    "method": "GET",
    "path": "/v1/projects/{projectId}/deployments/{deploymentId}",
    "operation": "readProjectDeployment",
    "key": false,
    "query": {}
  },
  {
    "method": "DELETE",
    "path": "/v1/projects/{projectId}/deployments/{deploymentId}",
    "operation": "releaseProjectDeployment",
    "key": false,
    "query": {}
  },
  {
    "method": "GET",
    "path": "/v1/projects/{projectId}/deployments/{deploymentId}/metrics",
    "operation": "readProjectDeploymentMetrics",
    "key": false,
    "query": {
      "from": "string",
      "to": "string",
      "stepSeconds": "integer",
      "metric": "array"
    }
  },
  {
    "method": "GET",
    "path": "/v1/projects/{projectId}/deployments/{deploymentId}/logs",
    "operation": "readProjectDeploymentLogs",
    "key": false,
    "query": {
      "offset": "integer",
      "limit": "integer"
    }
  },
  {
    "method": "GET",
    "path": "/v1/projects/{projectId}/benchmark/catalog",
    "operation": "listProjectBenchmarkCatalog",
    "key": false,
    "query": {}
  },
  {
    "method": "GET",
    "path": "/v1/projects/{projectId}/benchmark/generation-defaults/{scorer}",
    "operation": "readProjectBenchmarkGenerationDefault",
    "key": false,
    "query": {}
  },
  {
    "method": "PATCH",
    "path": "/v1/projects/{projectId}/benchmark/generation-defaults/{scorer}",
    "operation": "updateProjectBenchmarkGenerationDefault",
    "key": false,
    "query": {}
  },
  {
    "method": "GET",
    "path": "/v1/projects/{projectId}/benchmark/benchmarks",
    "operation": "listFrozenProjectBenchmarks",
    "key": false,
    "query": {
      "page": "integer"
    }
  },
  {
    "method": "POST",
    "path": "/v1/projects/{projectId}/benchmark/benchmarks",
    "operation": "freezeProjectBenchmark",
    "key": true,
    "query": {}
  },
  {
    "method": "GET",
    "path": "/v1/projects/{projectId}/benchmark/benchmarks/{benchmarkVersionId}",
    "operation": "readFrozenProjectBenchmark",
    "key": false,
    "query": {}
  },
  {
    "method": "GET",
    "path": "/v1/projects/{projectId}/benchmark/v1/eval-jobs/{cloudJobId}/cases",
    "operation": "listProjectEvaluationCases",
    "key": false,
    "query": {
      "offset": "integer",
      "limit": "integer"
    }
  },
  {
    "method": "GET",
    "path": "/v1/projects/{projectId}/training-recipes",
    "operation": "listProjectTrainingRecipes",
    "key": false,
    "query": {}
  },
  {
    "method": "GET",
    "path": "/v1/projects/{projectId}/failure-events",
    "operation": "listProjectFailureEvents",
    "key": false,
    "query": {
      "traceId": "string",
      "workloadId": "string",
      "cursor": "integer",
      "limit": "integer"
    }
  },
  {
    "method": "GET",
    "path": "/v1/projects/{projectId}/workload-traces",
    "operation": "readProjectWorkloadTrace",
    "key": false,
    "query": {
      "jobId": "string",
      "traceId": "string",
      "offset": "integer",
      "limit": "integer"
    }
  },
  {
    "method": "GET",
    "path": "/v1/projects/{projectId}/benchmark/benchmarks/{benchmarkVersionId}/context-check",
    "operation": "checkProjectBenchmarkContext",
    "key": false,
    "query": {
      "targetId": "string",
      "caseLimit": "integer",
      "offset": "integer",
      "limit": "integer",
      "maxCompletionTokens": "integer"
    }
  },
  {
    "method": "GET",
    "path": "/v1/projects/{projectId}/benchmark/imports/{importId}",
    "operation": "readProjectBenchmarkImport",
    "key": false,
    "query": {}
  },
  {
    "method": "POST",
    "path": "/v1/projects/{projectId}/benchmark/imports/{importId}/retry-archive",
    "operation": "retryProjectBenchmarkImportArchive",
    "key": false,
    "query": {}
  },
  {
    "method": "GET",
    "path": "/projects/{projectId}/data/v1/jobs/{jobId}",
    "operation": "readProjectHarnessDataJob",
    "key": false,
    "query": {}
  }
] as const
