# 1.4.50 资源与任务接入

## 归属与兼容

只修改插件。平台目录和资源观测是事实来源，UI不存Token或权威任务状态。新只读查询经现有MCP查询服务；写操作仍受控冻结、原生审批、服务端复核。未修改持久记录格式；旧记录缺少选卡字段时按原正文和原幂等键恢复。未接入配方版本管理、自动预算调整、逐题恢复、硬预算或结算。

## 工作台与工具

训练选卡先读training-resources，site/gpuModel/gpuCount或互斥preferredGpuModels写入草案、审批摘要与固定提交正文。选卡组合在准备和实际提交前重新读取目录。部署基于serving-profiles，CPU不能带卡型，卡数和resourceProfile不能冲突。

新增资源与任务页：资源池分别展示训练/部署/评测容量、队列、健康度、新鲜度、采样时间与价格；缺测/过期不视为空闲。统一任务按kind/status/site/createdFrom/createdTo筛选，offset/limit服务端分页，默认界面10条，summary只按平台返回展示；读取详情按需发起。

评测规格由benchmark/resource-profiles提供，可选租约从benchmark/leases查询；已绑定、过期、释放中和selectable=false不可选。准备/执行都复核，未知写结果不自动重提。合同预算上限262144，仍受评分器/模型/实际部署容量限制。benchmark-default支持maxCompletionTokens与stopSequences独立调整；null恢复默认、[]禁用自定义停止序列。

报价保留十进制字符串及币种，0.0000显示待定价，null显示暂无报价。报价不是累计费用、免费承诺、锁卡或硬预算。管理单价接口不向项目Token开放，插件不增加此权限。

聚合、训练、部署投影保留site/gpuModel/gpuCount/gpuIds/price及Runner诊断executorStage/failedStage/errorType/attempts。技能按实际reason/retryAction解释4409–4413/5607，不凭409重新提交。

## 验收

校验选卡正文、审批摘要、跨项目清理、历史恢复、CPU冲突、预算与停止条件、资源缺测、分页与租约失效；浏览器走工作台真实目录和表单，另用合成环境覆盖失败与窄屏。
