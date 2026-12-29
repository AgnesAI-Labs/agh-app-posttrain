# Run an evaluation

[Workbench guide](../plugin.en.md) · [简体中文](evaluation.md)

1. Start an evaluation under **Model evaluation**. Select a ready [service](deployment.en.md) and a [cloud benchmark](datasets.en.md). You can reuse an existing service.
2. Check the benchmark version, scoring method, and scope. Try a small sample to verify the response format. Keep the sample within the benchmark size.
3. Choose an available resource profile if needed. Check the target service, project, and scope in the approval request.
4. Open the evaluation details to inspect progress, answers, and scores. For unscored cases, check for empty answers and format mismatches with the scorer.

Use the same benchmark version and scope for both models before [comparing results](experiments.en.md).

Check the estimated wait for the evaluation pool before submitting. Track the queue in the evaluation details.

## Deep thinking and scoring

When thinking is enabled and the service supports retaining past reasoning, **More settings** lets you choose whether to keep it. Leave the setting at its default to use the service policy. When comparing versions, check the settings reported by each evaluation job.

For supported services, open **More settings → Deep thinking** to use the model default or turn thinking on or off. You can disable thinking on a frozen benchmark. Explicitly enabling it conflicts with a newline stop sequence. Disable thinking or freeze a new version with an empty stop list.

The overview shows platform diagnostics for removed reasoning, incomplete reasoning and truncation. Case results show the text used for scoring. Expand the original response to compare. An empty scored response is labeled explicitly. Older results may contain only the original answer.
