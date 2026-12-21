# Follow tasks in chat

[Workbench guide](../plugin.en.md) · [简体中文](agent-assistance.md)

Select **Agent assistance** when submitting a job, or provide the project and full task ID in chat. Replace the placeholders below. Keep tokens out of chat.

- For a single check, ask “Check the latest loss and GPU utilization for training job [ID] in project [name] once.”
- For updates, ask “Track deployment [ID] in project [name]. Notify me when it is ready or fails.”
- To unsubscribe, ask “Stop notifications about deployment [ID] in this conversation. Keep the service running.”

Open the task card to return to details. Historical samples describe the time of collection. If the platform accepted the task but chat handoff failed, check the original task before retrying assistance. Resubmission could create another job.

The plugin suppresses a duplicate notification after a turn finishes normally with the same final status card. You may still receive a background notification after an interruption or timeout.
