# Check resources and tasks

[Workbench guide](../plugin.en.md) · [简体中文](resources.md)

1. Check the project in the header. Open **Resources and tasks**. Match the task ID, type, state, and last update.
2. If scheduling is pending, check the reported reason, project permissions, resource profile, and availability. Refreshing or filtering keeps the task running.
3. To reserve capacity separately, select **Request evaluation resources**. Review the profile and duration before approval. Evaluation capacity and training GPUs have separate allocations.
4. Check dependent jobs before selecting **Release evaluation resources**. Confirm the final service and resource states separately on the platform.

Stopping [agent notifications](agent-assistance.en.md) affects only the conversation subscription. To release deployment resources, [stop the service](deployment.en.md).

## Track a queue

Open the resource pools to see queue depth, capacity and estimated wait per pool. Estimates can change as resources become available. A missing estimate does not imply an immediate start.

Filter for queued workloads to see position, jobs ahead, estimated wait and time already spent waiting. The first job still needs an allocation. Once execution starts, the details show task progress.

If the queue is full, follow the suggested retry delay. The plugin will not resubmit automatically. If the outcome is unknown, check the original request first.
