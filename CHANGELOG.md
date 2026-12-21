# 更新记录与 Release notes

## 0.23.33

- 会话进度面板将已停用的任务标为只读历史，保留最后记录的状态。查询旧任务立即返回。旧凭据签发记录可与当前任务一起查看。
- 评测资源说明明确申请与释放均需原生审批。移除已失效的凭据目录设置。请在工作台登录。
- 插件帮助页提供独立的中文和英文指南。安装包只附带用户文档。

### English

- The conversation panel labels retired tasks as read-only history and shows their last recorded state. Queries return immediately. Historical credential issuance records can appear alongside current tasks.
- Resource requests and releases require native approval. The obsolete credential directory setting has been removed. Sign in through the workbench.
- The plugin includes separate Chinese and English help pages. Developer documentation stays in the source repository.

## 0.23.32

- 本地题集导入审批显示题集名、实际题数和写入范围。导入成功后，列表按同一请求的回执更新状态。
- 修复切换部署与评测卡片时重复读取详情的问题。
- 增加只读 `turn_end` 钩子。对话正常结束且已返回相同终态卡片时，跳过重复提醒。升级时请核对新增权限。

### English

- Local benchmark approvals show the name, actual case count, and write scope. The list reflects the matching import receipt.
- Switching deployment or evaluation cards no longer triggers duplicate detail reads.
- Review the new read-only `turn_end` hook when upgrading. It suppresses duplicate notifications after a normal turn ends with the same final status card.

## 0.23.29 至 0.23.31

七个模块采用统一布局。长列表在表格内滚动。训练页面新增分栏监控。审批前关闭准备中的抽屉时，列表不再误报连接变化。

### English

The seven modules share a layout. Long tables scroll within the page. Training now has a split monitoring view. Closing the drawer during preparation no longer reports a connection change.

## 0.23.28 及更早的预览版

工作台支持 Token 登录、切换账号和选择项目。可上传训练数据、微调模型、部署服务、创建评测题集并对比结果。对话支持查询进度和订阅提醒。提交、停止等操作需要核对原生审批。

### English

Preview versions introduced token sign-in, account switching, and project selection. The workbench supports data uploads, fine-tuning, deployment, benchmarks, and result comparison. Chat supports status checks and notifications. Review native approvals before submitting or stopping tasks.
