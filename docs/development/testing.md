# 验证插件改动

先按[构建指南](source-build.md)准备 SDK 和依赖。在 AGH 源码根目录使用同一组 `PLUGIN` 和 `SDK` 变量。测试使用隔离配置与合成身份。

## 检查公开文档

```sh
node tools/toolchain/run.mjs --dir "$PLUGIN" run check:docs
```

修改功能时同步更新中英文使用指南。两种语言的插件帮助页由 `package.json` 中的 `agnesDocs` 指定。每个入口都需要可独立阅读的正文。将随包分发的文档逐个列入 `files`。发行包内的相对链接只能指向包内文件。

开发说明放在 `docs/development/`。在根目录的 `CHANGELOG.md` 记录用户能感知的变更和升级注意事项。内部验收截图、联调回执、个人待办和本机路径留在仓库外。提交前检查差异中的凭据和私有数据。

## 检查源码与安装包

```sh
node tools/toolchain/run.mjs --dir "$PLUGIN" run format:check
node tools/toolchain/run.mjs --dir "$PLUGIN" run typecheck
node tools/toolchain/run.mjs --dir "$PLUGIN" run build
node tools/toolchain/run.mjs --dir "$PLUGIN" test
node tools/toolchain/run.mjs --dir "$PLUGIN" run test:e2e
node tools/toolchain/run.mjs --dir "$PLUGIN" run check:package
```

构建包含 lint。打包检查使用 AGH 的打包器生成临时归档，核对实际文件清单、界面入口、权限和依赖。检查输出中的归档路径和告警。

## 验证浏览器与发布流程

先安装匹配 SDK 的 Chromium。选择与改动相关的工作台场景。

```sh
node tools/toolchain/run.mjs exec playwright install chromium
node tools/toolchain/run.mjs --dir "$PLUGIN" run test:browser --monitor-only --loading-only --assistance-only --reconnect-only
```

验证完整候选包时执行以下命令。它会在临时目录重建插件，核对运行文件，再使用同一归档验证安装和激活。

```sh
node tools/toolchain/run.mjs --dir "$PLUGIN" run verify:release --candidate "$SDK"
```

候选包在 `artifacts/candidates/` 下。正式验收要求发布输入已提交。查看[构建指南](source-build.md)了解兼容版本与发布流程。
