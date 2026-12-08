---
name: posttrain-data
description: 独立上传训练集或导入本地题集；不要求模型选择或训练草案。
---

# 后训练 data

只上传训练集时，仅核对项目、文件和格式，数据 ready 后停止，不创建训练草案或要求选择模型。只上传题集时默认独立本地导入，按 posttrain-evaluate 处理，不走训练数据上传。

posttrain_upload_prepare 固定原件身份，upload_execute 单独原生审批。默认 multipart；MCP 管理会话/签名/finish，字节直传 COS。工作区文件最多 512 MiB，附件 32 MiB，MCP 小文件最多 512 KiB。本地评测使用 posttrain_eval_prepare → posttrain_eval_import → posttrain_eval_status，详见 posttrain-evaluate；直接登记后训练内置题库（不需要 Eval 插件），不走 dataset-uploads。以下评测上传仅保留给明确要求的兼容云端路径，不能自动选用：评测显式 purpose=evaluation 和 inputFormat=alpaca-sft-v1 或 benchmark-cases-v1。新转换输出顶层 caseId/prompt/answer；prompt<=16000、answer<=4000，源及输出各 32 MiB/100000 条，任一坏行停止、不删行。purpose 不发送到平台，format 决定格式。旧编码/摘要/幂等键不可改写；从原文件新准备评测上传，不复用训练记录。100% 字节不等于 ready。invalid 不盲目重传，paused 经新审批沿原会话续传。只要求上传/登记时登记后停止。
