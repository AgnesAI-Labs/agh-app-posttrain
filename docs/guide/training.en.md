# Submit training and verify the result

[Workbench guide](../plugin.en.md) · [简体中文](training.md)

1. Open **My training → New training**. Choose the base model and [dataset](datasets.en.md). Describe your goal and acceptance criteria. **Platform base models** lists trainable platform versions. **Project models** lists only retained training outputs and imports eligible for further training in the current project. A new project may have none.
2. Choose a recipe offered by the project. In **My training** and **Visual training**, unavailable recipes, objectives, and update methods appear in gray with a lock icon. An objective stays selectable as long as it has at least one available recipe. If multiple recipes match a changed objective or update method, select an **Execution recipe**. The recipe determines the available models and editable parameters. If the selected model becomes incompatible after a recipe change, choose another base model. Check platform defaults after a reset.
3. Review the site, GPU model, and count. The platform assigns any automatic selections.
4. Select **Submit training**. The plugin validates and prepares a fixed request. Check the project, model, dataset, and resources in the AGH approval. Declining prevents submission.
5. When the platform accepts the job, save its ID. Select it in **Live monitor** to inspect loss, GPU samples, and logs. Missing samples have no measured value.

Check the queue estimate in the form or canvas compute settings. A wait estimate may be available even when the step count is unknown. Once queued, check the bottom of the canvas or the training details for position and wait time.

When you return to the list, the workbench matches platform updates by project and job ID. Once training succeeds and the platform reports an output version, you can deploy it from the row. If the version is missing, request it from the row without resubmitting training.

## Choose a thinking policy

Select a recipe in **My training** or **Visual training**. By default, training inherits the base model’s behavior. CPT only supports inheritance. For direct answers, disable thinking. For multi-turn tasks, retain the current turn’s reasoning or keep reasoning from every turn. Longer histories can consume more context at inference time.

Review the policy before submission. Job details show the policy reported by the platform. A sparse reasoning data warning does not block training. Consider adding examples with reasoning before another run. Model version details show the thinking contract, origin and template digest when reported.

## Configure and inspect training on the canvas

Open **Visual training** and select the model, dataset, recipe, and compute nodes. Use **Apply to canvas** to keep your edits. Choose **Start training** to review the full form, enter the goal and acceptance criteria, and submit for approval.

The settings panel opens beside the canvas. The diagram scales to fit. Select another node or a panel tab to switch sections while keeping your edits. Press Esc or use the close button to dismiss the panel. On narrow screens the panel sits below the diagram.

Select a dataset and recipe, then expand **Assumptions** to check sample count, batch size per GPU and epochs. With automatic GPU allocation, you may submit training even if the step count is unavailable. The job reports actual steps. The canvas retries while waiting for events and checks for delayed events after training ends. The gray diagram shows the recipe. Only reported events or snapshots highlight stages. DPO can show parallel policy and reference scores. Expand group scores for GRPO. Reported timing modes distinguish measured and estimated durations. During publishing, the progress bar tracks the upload. Retry from Architecture if metadata is unavailable. For frozen fine-tuning, the platform identifies frozen and trainable layers. Unreported or conflicting layers remain unmarked.

When a batch of completed events arrives, the canvas marks the sequence as **Replay**. The central animation follows the highlighted stage. A pulse follows the connector between consecutive stages. Replay speed adapts to each stage and its reported duration. Repeated steps are condensed into representative cycles. The replay step identifies the event on screen. The Step counter, progress, metrics and cumulative times reflect the latest observations. Publishing or ending a job stops replay immediately. With reduced motion enabled, the canvas shows the latest state directly.

Open an existing run under **Training jobs**. Use the monitor to inspect the pipeline, metrics, overview, and logs. The platform reports task progress. Once the job succeeds and a version is registered, open **Architecture** to explore layers and projections or start deployment from the output.

Open **Training history** to inspect checkpoints, resumability and uploaded bytes. Select a sample to see its speed in MiB/s. Missing speeds stay blank.

Open graph replay from the architecture view. Choose an event and select an operator to inspect its timing across steps or filter by trace. Replay uses events matching the first layer’s verified weight graph. Animation speed is illustrative. LoRA bindings come from the training manifest or adapter file.

The architecture view uses the reported layer count. Select a layer to load verified tensors, static connections and aggregated weight maps. Templates alone do not produce a layer diagram. Training and export counts are separate. Without a baseline only output weights are available. Authorized users can request a single value by zero-based row and column. Closing the inspector clears it.

The overview shows the output head and token embedding only when identified in the weight inventory. Neither counts toward the layer total. Each particle represents one valid aggregated cell. Motion is decorative and respects the system reduced motion setting. Click to pin a cell, use the arrow keys to move, and click again or press Esc to release.

All workbench sections show operation messages in floating notifications. Routine receipts disappear automatically. Choose × to dismiss a notification. For pending approvals, select **Needs verification** to check the original request again. Dismissing a message leaves the operation running. When an approval resumes on a blank canvas, the canvas opens the matching accepted job in the current project.

## Cancellation and retries

Closing the drawer during validation or preparation stops later steps. If approval has started, respond to the original request. Closing the page leaves accepted jobs running.

After a disconnect, check the original request and job list under the same account and project. Avoid resubmitting while the outcome is unknown. Once training succeeds and registers an output version, download artifacts or [deploy that version](deployment.en.md).

## Training quality

After training, check the task in My training or Visual training, or open the model version. If the platform flags possible underfitting, review the step count and final loss. The absence of a warning does not confirm convergence.
