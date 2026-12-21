# Deploy a model and stop a service

[Workbench guide](../plugin.en.md) · [简体中文](deployment.md)

1. In **Model assets**, start a deployment or select **Deploy this version** on a completed training job. Expand the full ID to verify the output model version.
2. Choose a supported inference configuration. Check the model, resources, and service lifetime before approving. Wait for the service to become ready.
3. Open the service details for status and resource samples. Use only authorized data in test chats. To compare models, [evaluate them on the same benchmark](evaluation.en.md).

## Release resources

Idle services can keep using resources. Request a stop for the intended service in **Model assets**. After approval, check [Resources and tasks](resources.en.md). The platform may still be releasing resources after acknowledging a stop.
