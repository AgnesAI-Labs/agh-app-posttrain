# Submit training and verify the result

[Workbench guide](../plugin.en.md) · [简体中文](training.md)

1. Open **My training → New training**. Choose the base model and [dataset](datasets.en.md). Describe your goal and acceptance criteria.
2. Choose a recipe offered by the project. If multiple recipes match a changed objective or update method, select an **Execution recipe**. The recipe determines which parameters you can edit. Check platform defaults after a reset.
3. Review the site, GPU model, and count. The platform assigns any automatic selections. Use GPU hourly prices for estimates only.
4. Select **Submit training**. The plugin validates and prepares a fixed request. Check the project, model, dataset, and resources in the AGH approval. Declining prevents submission.
5. When the platform accepts the job, save its ID. Select it in **Live monitor** to inspect loss, GPU samples, and logs. Missing samples have no measured value.

## Cancellation and retries

Closing the drawer during validation or preparation stops later steps. If approval has started, respond to the original request. Closing the page leaves accepted jobs running.

After a disconnect, check the original request and job list under the same account and project. Avoid resubmitting while the outcome is unknown. Once training succeeds and registers an output version, download artifacts or [deploy that version](deployment.en.md).
