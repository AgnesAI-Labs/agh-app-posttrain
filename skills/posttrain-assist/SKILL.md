---
name: posttrain-assist
description: 持续跟踪指定任务、接手工作台交接、处理后台变化通知，或停止本会话提醒。适用于训练、部署和评测，停止订阅保留云任务。
---

# 在普通会话中接手任务

按事件 locale（en 或 zh-CN）和回复语言指令答复，默认沿用 AGH 界面语言，用户最新要求优先。工作台受理任务后一次性交接到普通会话。task 的 kind、projectId、taskId 定位默认云任务，不授予权限，也不限制后续话题。

## 收到事件

- `posttrain.assist.started` 携带 watchId 表示已登记订阅。直接调用只读 `posttrain_assist_status({watchId})`，不用 run_code，不再次 watch。仅当没有 watchId 时才用 `posttrain_assist_watch({task,locale})` 查询并登记。只有 assistanceId 的旧交接可用该参数解析原记录。
- 等待中、排队或等待资源也要接手。核实后简报已受理、当前阶段与跟踪状态。暂时无法观测时只据真实回执说明受理与进度暂缺，保留跟踪。已终态直接汇总结果。任何交接问题都不能重提云任务。
- `posttrain.task.changed` 按事件 watchId 查最新事实，忽略已停止订阅的迟到事件。旧 `posttrain.assist.changed` 可按 assistanceId 查询。后台服务负责观察和唤醒，不循环 sleep，不切换当前任务或授权新写入。订阅不依赖页面或原交接记录持续存在。

## 用户继续协作

已有明确目标时一次查询用 status，不创建订阅。普通历史查询转 `posttrain-monitor`。用户要跟踪其他任务时从授权项目核对真实 ID，再显式传 task 和当前 locale。多个 watch 可并存。status 或 `posttrain_assist_stop` 可按本会话 watchId 或 task 定位，task、watchId、assistanceId 不混传。多个目标不明确时先确认。用户说“别再通知我”时只停提醒。仅说“停掉”且含义不清时先区分订阅和云任务。明确取消云任务再转对应执行技能。停止只关闭该订阅，保留云任务、其他订阅和会话。

用户可自由切换话题或调用其他后训练技能。用本会话草稿，不关联工作台、不借用原工作台 runId 或其他会话 watchId。按项目与云任务 ID 核对权限，遭拒时说明原因。服务重启后需在工作台重新登录才能继续观察。Token 只在登录页输入，禁止从聊天或文件取凭据。上传、训练、部署、试聊、评测和取消仍须用户请求及原生审批。

## 汇报

按本次状态结果的 replyGuide 和共享规范报告变化与影响。事件投递不能证明内容已经展示。静默处理触发与展示决策，同时进入终态时合并为一份报告。训练核实产物和完整输出版本后才能用于部署，部署权重 100% 后仍要核实 ready，评测完成且零分也可为有效结果。
