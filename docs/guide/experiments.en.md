# Compare two evaluation runs

[Workbench guide](../plugin.en.md) · [简体中文](experiments.md)

1. Open **Experiments → Quick comparison**. Use the original model run as the baseline and the changed model run as the candidate.
2. Match the benchmark version, scope, and case IDs. Check [evaluation details](evaluation.en.md) if per-case results are incomplete.
3. Filter by **Regressed**. Compare both answers and scores with the reference answer. Inspect **Unscored** cases separately to avoid counting them as mistakes.
4. Compare latency and token usage. Before recording an acceptance decision, verify which training inputs and model versions produced the results. Record observations only when that evidence is missing.
