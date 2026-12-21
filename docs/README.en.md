# AGH Post-training Workbench

[简体中文](../README.md) · **English**

Fine-tune a model on your own data, deploy it for inference, and compare it with the original model on the same benchmark. This plugin brings all three steps into [Agnes Harness](https://github.com/AgnesAI-Labs/agnes-harness) (AGH). Inspect individual predictions in the workbench or ask an agent to follow a long-running job from chat.

[Quick start](#quick-start) · [User guide](plugin.en.md) · [Example](#routing-support-tickets) · [Contributing](#contributing) · [Changelog](../CHANGELOG.md)

## Where to start

| What you have | What you can do |
| --- | --- |
| Labeled examples | Fine-tune a base model and monitor loss, GPU utilization, and training logs. |
| A model version | Deploy it, try it in a chat, and inspect service health and resource usage. |
| A running service | Run a benchmark and review the model’s answer and score for each case. |
| Two evaluation runs | Compare predictions side by side and filter for improvements, regressions, or unscored cases. |

## Quick start

`@agh/posttrain-plugin` connects AGH to a **hosted platform for training, deployment, and evaluation**. You need a platform access token and permission to use the relevant project resources. Model weights and compute are provided separately.

Use AGH with Extension API `^5.31.0`. We recommend API `5.32.0` for on-demand tool discovery and custom task cards. The main branch includes the runtime files, so you can install directly from Git.

1. Open **Plugins → Add plugin**, select **Git** and enter `https://github.com/AgnesAI-Labs/agh-app-posttrain.git`. For an archive, choose **Local file** and enter the absolute path to the `.tgz` file on the AGH host.
2. Review the source and permissions. If you trust the package, enable it and allow it to add its interface to the current workbench.
3. Open **Post-training workbench** in the sidebar. Enter your token on the sign-in page and select a project. Use **Project management** to create a project or accept an invitation.

You can also install from the AGH host’s command line. To pin a revision, append `#` and its full commit SHA to the Git URL.

```sh
agh plugins add https://github.com/AgnesAI-Labs/agh-app-posttrain.git
```

If the sidebar entry is missing, open the plugin details and select **Review and add interface**. You’ll need to approve the interface again after an upgrade.

## Routing support tickets

**The overall score went up. Does the model still recognize refund requests?** Suppose you route tickets to Shipping (A), Refunds (B), or Accounts (C). Run both models on the same set of held-out tickets to see which predictions changed.

<details>
<summary>View sample training and evaluation files in JSONL</summary>

Both files accept UTF-8 JSON arrays or JSONL. The snippets below show one record each. For an actual run, include training examples for every category and reserve a separate set of tickets for evaluation.

**`train.jsonl`** uses the Alpaca format. Include `instruction` and `output`. The `input` field is optional.

```json
{"instruction":"Route the ticket. A Shipping, B Refunds, C Accounts. Reply with the letter only.","input":"My tracking information hasn't changed in three days.","output":"A"}
```

**`eval.jsonl`** uses standard evaluation cases. All three fields must be nonempty strings, and each `caseId` must be unique within the benchmark. Choose **Multiple choice** (`multiple-choice-v1`) as the scorer.

```json
{"caseId":"ticket-001","prompt":"Route the ticket. A Shipping, B Refunds, C Accounts. Reply with the letter only. You received my return, but I still haven't got my money back.","answer":"B"}
```

</details>

**Run the comparison**

1. In **My data**, upload your training data and create a benchmark. Fine-tune the base model in **My training**. Once training succeeds and the output version is registered, select **Deploy this version**.
2. In **Model assets**, check that both the base model and the fine-tuned model have a ready service. Reuse existing services where possible.
3. In **Model evaluation**, run one evaluation per service with the same benchmark version and scope. Review the project, model version, and resources before submitting each job.

**Interpret the results**

Open **Experiments → Quick comparison**. Use the base model as the baseline and the fine-tuned model as the candidate. Filter by **Regressed** and expand a case to see both answers. If `ticket-001` changed from `B` to `A`, the new model sent a refund request to Shipping. Review **Unscored** cases separately and check whether the scorer could parse the response.

When you’re done, stop any services you no longer need in **Model assets**. Check **Resources and tasks** to confirm the platform has released the resources.

## Follow a job in chat

Select **Agent assistance** when submitting a job, or start a new conversation with the project and job IDs. Try these requests.

> Is training loss still falling? Check once and show me the latest samples.
>
> Track this deployment and let me know when it’s ready or if it fails.

Open a task card to return to the job details. Stopping notifications leaves the cloud job running. See the [agent guide](guide/agent-assistance.en.md) for more examples.

## Data and permissions

- Enter your token only on the workbench sign-in page. The plugin keeps tokens in service memory. Sign in again after signing out or restarting the service.
- Conversations and the workbench share the active account within an AGH profile. The plugin separates jobs and experiments by platform identity. Chat history and local files remain visible after an account switch. On shared machines, use separate profiles and working directories.
- Project permissions and AGH approval policies govern uploads, job submissions, and service shutdowns. Only upload data you’re authorized to use.

[Workbench guide](plugin.en.md) · [Account isolation](guide/login.en.md) · [Training and retries](guide/training.en.md)

## Contributing

Unit tests and isolated integration tests use synthetic data and run without a platform token. For changes to skill selection or tool use, see [Developing skills and tools](https://github.com/AgnesAI-Labs/agh-app-posttrain/blob/main/docs/development/skill-maintenance.md). The [architecture](https://github.com/AgnesAI-Labs/agh-app-posttrain/blob/main/docs/development/architecture.md) and [testing notes](https://github.com/AgnesAI-Labs/agh-app-posttrain/blob/main/docs/development/testing.md) are in Simplified Chinese.

Follow the [build guide](https://github.com/AgnesAI-Labs/agh-app-posttrain/blob/main/docs/development/source-build.md) to prepare the AGH source tree, preview SDK, and dependencies. Then run these commands from the plugin repository root.

```sh
PLUGIN="$PWD"
cd /path/to/agnes-harness
node tools/toolchain/run.mjs --dir "$PLUGIN" run build
node tools/toolchain/run.mjs --dir "$PLUGIN" test
```

When reporting a bug, include the plugin and AGH versions, steps to reproduce, and what you expected and observed. Remove tokens, signed URLs, customer data, and private logs before sharing.

## License

Licensed under the [Apache License 2.0](../LICENSE). See [NOTICE](../NOTICE) and [third-party notices](../THIRD-PARTY-NOTICES.md) for attribution.
