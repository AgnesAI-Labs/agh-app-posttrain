---
name: posttrain-train
description: 冻结确认的配方和参数，经原生审批提交训练并追踪实际结果。
---

# 后训练 train

用户明确要求执行后 training_prepare 冻结确认草案，再 training_submit 原生审批。第二轮显式选前轮登记的 modelVersionId。保存 runId/specDigest、项目、输入和配方参数。受理不等于训练成功，Trainer 100% 后仍等导出、登记、succeeded 和固定清单。未知结果仅原键/原正文经审批核对。

自定义参数先用 posttrain_project_read(query="list_training_recipes",args={projectId}) 取当前项目配方。只接受该配方实际列出的 learning_rate、num_train_epochs（可小数）、per_device_train_batch_size、max_steps、lora_rank 及其范围，未列出则不承诺可用。max_steps 优先于 Epoch；不注入默认值。用 posttrain_plan update 的 recipeId/trainingOptions 保存，重新请用户确认，再 prepare。不要把参数藏在 method 文本里。submit 自定义参数时 platformDefaults=false，审批内容及工作台核对冻结参数；策略变动时停止，未知结果保留原请求和幂等键。
