---
name: posttrain-recover
description: 恢复已有任务观察，核对未知提交、分片续传、取消和资源收尾。
---

# 后训练 recover

先读本会话 execution/cloud 记录，不重建请求。REST/MCP 共享项目身份和对象，原冻结正文/摘要/幂等键保持不变；未知不自动换键。仅明确再次执行且原请求已解决时 newAttempt=true。旧会话升级经 AGH 正式迁移；旧 Harness 扩展不在 1.4.19 公网合同内，保留历史并阻止未支持分派。取消核对终态，部署核对物理释放，租约核对 released；模型退役需 owner/admin 和无活跃依赖。停用插件不自动停止云端任务。
