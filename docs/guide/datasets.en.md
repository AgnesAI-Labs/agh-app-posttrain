# Prepare training data and benchmarks

[Workbench guide](../plugin.en.md) · [简体中文](datasets.md)

Use separate samples for training and evaluation. See the [ticket example](../README.en.md#routing-support-tickets) for UTF-8 JSON arrays and JSONL. To upload a file in the workbench, use the local file picker. Each file must be nonempty and no larger than 4 MiB.

The workbench validates the selected file, transfers it to the local service in 48 KiB chunks and verifies the reassembled file. You do not need to split it. If local transfer is interrupted, retry the transfer. The platform has not received the file yet.

## Upload training examples

1. In **My data**, select **Upload training data**. Each Alpaca example needs `instruction` and `output`. The `input` field is optional.
2. Check the file, project, and purpose. Prepare the upload and review the approval request.
3. Wait for platform validation. Choose a ready version that meets the training recipe requirements. If it is missing, check the project, purpose, format, and training eligibility.

**Training file format** defaults to SFT. For DPO, choose `alpaca-pairwise-v1` and supply preference data. The plugin uploads the original file for the platform to validate.

Multi-turn SFT and DPO examples can use `messages` in JSONL. In an `assistant` message, put reasoning in `reasoning_content` or use `<think>…</think>` inside `content`. Avoid duplicating it. After upload, dataset details show sample counts and reasoning ratios when the platform reports them. A missing ratio does not imply zero.

## Create a benchmark

1. Select **Create evaluation benchmark** and choose a source. Standard cases need nonempty `caseId`, `prompt`, and `answer` fields. Use a unique `caseId` for each case.
2. Read the scope of the approval. For a local import, check the name and case count. Find the imported benchmark in **My data**.
3. Cloud evaluation needs a cloud benchmark version. To publish a local benchmark, check the scorer and upload scope and approve version creation. Wait until the version is ready to [run an evaluation](evaluation.en.md).

For URL imports, check benchmark readiness and source archival separately. If only archival failed, retry archival to avoid creating a duplicate benchmark.
