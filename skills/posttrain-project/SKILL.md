---
name: posttrain-project
description: 选择项目、核对权限、成员邀请、API Token、容量和默认评测配置；执行工作台支持的受控项目管理操作。
---

# 项目与管理

用 list_projects 选择项目并核对平台角色；同名项目按真实 projectId 区分。目录按返回游标分页，不能把第一页当全部。管理前查询当前成员、邀请、配额、Token 元数据或默认配置；查询名和参数以 posttrain_project_read 的实时 schema 为准。

写操作使用 posttrain_cloud_prepare 的 project-create、member-invite、member-role、member-remove、invitation-answer、token-issue、token-revoke 或 benchmark-default，再单独 posttrain_cloud_execute。平台角色决定操作是否可用，客户端角色文本不授权。邀请接受/拒绝、修改他人权限、撤销 Token、变更默认值须符合用户明确范围。

签发 Token 或下载凭据只返回一次性回执引用，用户在工作台查看；不要索取、转述或保存明文凭据。容量 read_capacity 是 eval_run 资源池，不是训练卡库存、报价或费用。不能为了腾容量自动停止用户已有服务。
