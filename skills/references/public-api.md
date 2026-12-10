# 当前工作台与会话共用的公开接口（按 1.4.40 核对）

只读使用 posttrain_project_read(query,args)。query 是封闭枚举：项目、成员/邀请、Token 元数据、容量/配额、模型与数据目录、训练配方/输入/结果/产物、阶段/Trainer/GPU/日志、工作负载、部署规格/状态/日志/指标、题集目录/冻结模板/生成默认、评测列表/逐题/日志和失败事件。先看实时 schema；不要猜 URL 或旧 MCP 名称。分页使用服务端 next_page/nextOffset，保留 partial/unavailable 和观测时间。

写操作使用 posttrain_cloud_prepare(request={operation,...}) 冻结；返回 runId/specDigest 后 posttrain_cloud_execute 申请原生审批。当前 operation 覆盖：

- 项目/成员/凭据：project-create、member-invite、member-role、member-remove、invitation-answer、token-issue、token-revoke。
- 模型/产物：model-import、model-download、model-release、artifact-download、artifact-sign。
- 训练取消：training-cancel。新上传与训练使用专用 upload/training 工具。旧扩展记录只读，不准备或重放旧接口操作。
- 评测：freeze-benchmark、benchmark-default、evaluation、evaluation-scale、evaluation-cancel、lease-acquire、lease-release。
- 服务：deployment、stop-deployment、chat。

专用 training/upload 工具同样先 prepare 后原生审批执行。实验 read/save 只读平台结果或保存本地受校验元数据，不隐含云操作授权。项目历史原生 ID 可用于受支持的查询及操作，本地 runId 只属于当前后端空间。

## 选项与版本边界

部署的站点、框架、启动配置、资源规格与上下文/输出/TTL 上限必须来自当前项目 serving profiles，不能把协议枚举当作项目可用列表。训练以 recipeId 为入口，目标、更新方式、数据格式和可调超参来自当前配方和训练输入；不再用固定 SFT ID 映射限制可用目录。自定义只是基于基础配方的参数覆盖，提交仍重新校验当前目录，不增加新参数或绕过审批。评测 Submission.resourceProfile 是可选字符串，没有评测规格目录；不套用租约枚举，不默认填 cpu-small。用户未指定且未引用租约时省略该字段，由平台处理；有租约时沿用冻结的租约规格。

租约 profile 的四项枚举是协议值，不保证当前容量可用。插件租约 TTL 策略为 3600 秒（接口默认 21600）；部署 TTL 默认 1800 秒，试聊 max_tokens 默认 128，有接口依据，仍受实际规格限制。评分器候选与可配置生成预算分开验证；协议允许的名称可能因运行时缺失返回 409。

1.4.40 新增 workload-traces、benchmark context-check 和训练配方版本管理的七个操作尚未接入当前工具；不能声称已执行这些预检或管理。旧模型体检、原件准备、数据质检、探针规划及计划训练操作已停用，仅可读取已保存历史。
