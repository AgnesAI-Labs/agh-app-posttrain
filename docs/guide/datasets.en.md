# Prepare training data and benchmarks

[Workbench guide](../plugin.en.md) · [简体中文](datasets.md)

Use separate samples for training and evaluation. See the [ticket example](../README.en.md#routing-support-tickets) for UTF-8 JSON arrays and JSONL. Files selected in the browser must be nonempty and at most 2 MiB. Workspace paths refer to files accessible to the AGH service.

## Upload training examples

1. In **My data**, select **Upload training data**. Each Alpaca example needs `instruction` and `output`. The `input` field is optional.
2. Check the file, project, and purpose. Prepare the upload and review the approval request.
3. Wait for platform validation. Choose a ready version that meets the training recipe requirements. If it is missing, check the project, purpose, format, and training eligibility.

## Create a benchmark

1. Select **Create evaluation benchmark** and choose a source. Standard cases need nonempty `caseId`, `prompt`, and `answer` fields. Use a unique `caseId` for each case.
2. Read the scope of the approval. For a local import, check the name and case count. Find the imported benchmark in **My data**.
3. Cloud evaluation needs a cloud benchmark version. To publish a local benchmark, check the scorer and upload scope and approve version creation. Wait until the version is ready to [run an evaluation](evaluation.en.md).

For URL imports, check benchmark readiness and source archival separately. If only archival failed, retry archival to avoid creating a duplicate benchmark.
