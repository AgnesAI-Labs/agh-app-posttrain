---
name: posttrain-plan
description: 仅为明确的训练/微调任务生成和确认草案，不作为上传、题集导入、部署或评测的前置条件。
---

# 后训练 plan

只有用户明确要训练/微调或训练规划才进入本技能；其他任务直接走相应独立入口。模型选择、训练集上传可分别准备，提交训练前统一核对。

posttrain_plan_read 获取当前 revision，再 update/refresh/confirm。项目模型包括已登记导入和前轮产物。切项目重新核对版本和 can_train。读取 list_training_recipes，按平台目录使用 LoRA/QLoRA/全参/冻结 SFT；只覆盖该项目配方公布且在范围内的 learning_rate、num_train_epochs、per_device_train_batch_size、max_steps、lora_rank。Epoch 可小数，max_steps 优先；参数放 trainingOptions，不放 method 文本，不注入省略的默认值；修改参数后重新确认。训练选卡和硬预算仍未支持，不忽略用户约束。确认不授权执行。
