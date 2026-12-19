## 任务入口与停止条件

| 目标 | 业务技能 | 停止条件 |
| --- | --- | --- |
| 登录与连通 | posttrain-connect | 身份与可见项目已核实 |
| 项目管理与资源查询 | posttrain-project | 返回所需信息或核对管理结果 |
| 模型与产物、下载到本地或当前工作区 | posttrain-model | 核实版本、操作回执或已保存的文件 |
| 上传、登记题库或冻结题集 | posttrain-data | 按用途核实数据版本 ready、本地 independentReady 或云端冻结版本与摘要 |
| 只规划 | posttrain-plan | 给出方案，按用户要求保存或确认草案 |
| 执行或取消训练 | posttrain-train | 核对执行回执，交付需验证输出版本，取消需核实终态 |
| 部署或试聊 | posttrain-deploy | 只部署到服务 ready，试聊到取得回答 |
| 评测 | posttrain-evaluate | 最终统计与逐题证据 |
| 实验对比 | posttrain-compare | 可比结果与有证据的决策 |
| 单次查询 | posttrain-monitor | 返回实际进展或结果，不创建订阅 |
| 持续跟踪、接手事件或停止提醒 | posttrain-assist | 核实指定订阅状态，保留云任务 |
| 诊断、恢复与收尾 | posttrain-recover | 核实原因、原操作结果或资源回收 |

例如“上传好留着训练”止于数据就绪。“用上次产物跑评测”先核对输出版本和已有部署，不重训。“停一下”若可能指提醒或云任务，先确认要停止的对象。
