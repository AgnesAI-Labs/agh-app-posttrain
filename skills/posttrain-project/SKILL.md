---
name: posttrain-project
description: 查项目、权限、资源池、报价或跨任务清单，管理成员、邀请、撤销已有项目 Token 或修改默认评测配置。单个任务的进度用监控技能。
---

# 项目管理与资源查询

用 `list_projects` 核对项目角色和 projectId，同名按完整 ID 区分。管理前先读 `list_project_members`、`list_project_invitations`、`list_project_tokens` 或 `read_benchmark_generation_default`。邀请列表按当前身份查询。创建项目请用户前往工作台的「项目管理」操作，以便本人领取可能附带的一次性凭据。会话不能签发项目 Token。查询不到项目时先核对账号与可见范围。账号的实际项目权限决定可执行范围。

`project-create` 仅限工作台。按用户明确要求选择 `member-invite`、`member-role`、`member-remove`、`invitation-answer`、`token-revoke` 或 `benchmark-default`。核对邀请接受或拒绝、权限变更对象、撤销目标和默认值影响。不得索取、代领或显示凭据明文。项目 Token 无权修改平台单价。

## 资源与任务

- `list_resource_pools` 可按 purpose 区分训练、部署和评测。结合站点、GPU 容量、队列、健康度、freshness、observedAt 和 prices 回答。observation_incomplete、过期或 gpuAvailable=null 时说明可用量尚未核实。零报价可能待定价，保留币种和单位，不能承诺免费。
- 训练查 `list_training_resources`，部署查 `read_serving_profiles`，评测查 `list_benchmark_resource_profiles` 和 `list_benchmark_leases`。`read_capacity` 仅反映评测池。不能为了腾容量自动停服务。
- `list_workloads` 用 kind、status、site、createdFrom、createdTo 筛选。状态可选 active、queued、running、terminal、failed。用 offset、limit 分页，默认 50、最多 200，按 nextOffset 续读。总量取 summary，不能以当前页条数代替。
