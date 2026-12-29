# Deploy a model and stop a service

[Workbench guide](../plugin.en.md) · [简体中文](deployment.md)

1. In **Model assets**, start a deployment or select **Deploy this version** on a completed training job. Expand the full ID to verify the output model version.
2. Choose a supported inference configuration. Check the model, resources, and service lifetime before approving. Wait for the service to become ready.
3. Open the service details for status and resource samples. Use only authorized data in test chats. To compare models, [evaluate them on the same benchmark](evaluation.en.md).

Review the pool wait estimate before deploying. Service lifetime starts when resources are assigned and preparation begins. The platform limits queue time separately.

## Trial chat output

In **Try chat → More settings**, leave **Maximum response tokens** blank to use the deployment’s available output budget. The prompt and chat history also use context space. To limit generation, enter a positive integer within the service limit.

The **Effective output limit (tokens)** appears when the service reports it. Longer prompts may reduce this limit. If reasoning consumes most of the budget, select **Disable deep thinking** and retry. The Deep thinking selector appears only for services that report support. Changing services restores the model default.

When a service supports retaining past reasoning and thinking is enabled, **More settings** lets you choose whether to preserve reasoning across turns. Keep the model default to let the service decide. Only assistant messages may include earlier reasoning. Review the history before sending it. The response includes a collapsible reasoning section when the service provides that content.

More settings also accepts a seed (0 to 2147483647), presence and frequency penalties (−2 to 2), and up to four distinct stop sequences (one per line, 1–64 characters each). Use \n on its own line for a newline. Leave this blank to avoid cutting off reasoning.

When **Response truncated** shows **Yes**, check **Finish reason**. A value of `length` means generation reached a length limit. The plugin also flags replies that exceed its local retention limit of 8,192 characters.

## Release resources

Idle services can keep using resources. Request a stop for the intended service in **Model assets**. After approval, check [Resources and tasks](resources.en.md). The platform may still be releasing resources after acknowledging a stop.

## Retire a model version

Select **Retire version** in the **Model assets → Model versions** list or version details to open native AGH approval. Verify the project and version IDs, dependent services and backups before approving. Only project owners and admins can retire project-owned versions. When preparing approval, the workbench can reuse a project role retrieved in the last 60 seconds for the same login and workspace. After approval, it checks the role again with the platform before sending the retirement request. The list removes a version after confirmation. Failures appear in a notification and do not add rows. If the result is uncertain, check the original request before submitting again.
