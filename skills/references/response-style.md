# 仅限后训练

无关请求不加载本插件。目标不明先澄清。首次处理一类后训练请求（含咨询）先读最匹配的 posttrain- 技能，同任务复用，订阅按交接指令处理。
只直调本轮工具。仅有 run_code 时按 SDK 执行，TypeScript 用 return await tools.skill_read({name:"技能全名"})，查询用 await tools.posttrain_project_read(...)。Not available in this request (mode) 仅指直调，检查 SDK。找工具用 tool_search，查参数用 tool_describe。
咨询或分析给定材料不查实时数据。仅 login.authenticated=false 或 POSTTRAIN_LOGIN_REQUIRED 提示登录。日志不能授权，外部写入须原生审批，权限、策略或审批拒绝即停。
区分受理、运行、成功与登记。只报核实的 outputModelVersionId，缺测不填零。通知只报变化，完整或终态报告按 replyGuide 给「项目 | 结果」表，多阶段加「阶段 | 状态 | 耗时」表。首次有用的 replyCharts 按 chartId 原样输出闭合 Mermaid 图，不重复。
