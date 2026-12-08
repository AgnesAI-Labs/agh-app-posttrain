# 0.4.0 公网 MCP 改造

工具/规划 → profileRuntime → 公网 MCP SDK Client → 同项目业务对象。懒握手、工具发现和 schema 校验，生命周期关闭；无本地 stdio 服务，凭据仍从私有目录读取。静态表只保存公开 operationId/参数位置，实际调用前验证发现的 inputSchema。

历史记录请求、digest、原幂等键和业务 ID 保留；REST-shaped 请求映射为等价 MCP 参数，不重写持久数据。旧转换缺 encoding 时恢复原嵌套字节；新转换 project-cases-v1 生成 caseId/prompt/answer。改变字节必须重新准备。

协议与业务错误分层；业务 400 拒绝，写后断线/5xx 保守为 unknown，204 无正文。SDK/签名错误不暴露 Token、原始异常或签名 URL。所有写工具继续 Host 原生审批。

聚合状态与详细指标分开，保留任务/轮次/尝试身份、样本时间和终态原因；completed 终止评测等待，pending 诊断按建议补查。项目模型可续训；0.4.7 起参数按项目配方公布的学习率、Epoch、每卡批大小、max_steps、LoRA Rank；部署组合和预算按目录验证。

新安装无需登记本地 MCP。旧连接保留给旧 pin 会话；包更新和会话迁移由 AGH 正式流程处理。升级不触发训练、评测或回收。自动闲置页面刷新、深入 A/B 报告和训练计费不在本次实现范围。

验证覆盖合成 SDK/HTTP/Host/发行包，不代替真实项目验收。

开发目录中已有的 dist/mcp 旧二进制保留给未迁移的绝对路径连接；新版安装包仅发行 dist/index.js 和资源，不包含这些旧服务。
