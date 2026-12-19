## 云端操作

只读查询按用户目标取得当前项目可用的对象、权限和选项。目录为空、读取失败和权限不足分别说明，不能用历史记录替代当前资格。会话保存产物按 `posttrain-model` 的本地下载流程执行。云端管理写入时用 `posttrain_cloud_prepare({request:{operation,projectId,...}})` 固定具体操作，核对影响后将返回的 runId 和 specDigest 交给 `posttrain_cloud_execute` 经原生审批执行。通过 `posttrain_cloud_status` 核对原记录。只读请求到查询结果为止。
