# 维护技能与工具

## 修改技能

1. 在 `skills/catalog.json` 中核对技能名称、用途和引用。更新对应的 `SKILL.md`。把通用规则放在 `skills/references/` 下，避免多处维护同一约束。
2. 在提示中区分单次查询、订阅和写操作。要求模型核对项目与完整任务标识。查询失败时保留未知状态，缺少审批时停止执行。
3. 对照实际工具契约检查参数、范围和互斥条件。检查 `src/index.ts` 注册的工具以及 `package.json` 中的共享工具声明。发现工具不代表获得调用授权。
4. 运行[构建和测试](testing.md)。构建器 `scripts/skill-bundle.mjs` 检查引用、内容和字节预算。单元测试核对工具、查询及操作覆盖。

## 选择验证方法

- **参数校验**。使用合成项目检查缺失参数、项目不匹配、审批拒绝和账号切换。把拒绝路径加入已有测试。
- **任务协助**。分别验证单次状态、持续跟踪和停止提醒。核对通知是否对应原任务。检查终态卡片、会话中断与超时。
- **技能选择**。用独立会话测试相同用户意图的不同表达。分开记录是否选对技能、是否读到正文、是否正确选择工具以及是否完成请求。

## 离线评测

在已构建的插件目录旁准备一个尚不存在的输出路径。从 AGH 源码根目录执行导出。沿用[构建指南](source-build.md)中的 `PLUGIN` 变量。

```sh
OUT="/path/to/new-evaluation"
node tools/toolchain/run.mjs --dir "$PLUGIN" exec node --import tsx scripts/eval-skills.mjs export "$OUT"
```

按导出说明准备答案文件，再评分。使用合成任务，避免将真实账号、审批记录和业务数据带入测试。

```sh
node tools/toolchain/run.mjs --dir "$PLUGIN" exec node --import tsx scripts/eval-skills.mjs score "$OUT/answers.json"
```
