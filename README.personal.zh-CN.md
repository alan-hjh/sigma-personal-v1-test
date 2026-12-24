# Sigma File Manager Personal V1（云端开发候选）

这是基于 Sigma File Manager v2.3.0 的个人分支，不是官方发布版。固定上游提交：`2cfd0d227ca35d253a4e75e078e3120038464839`。保留原项目 GPLv3-or-later 许可证与版权（LICENSE.md）。此候选仅供个人内部验证；未签名、未公开发布、不替代已安装的 Sigma/OneCommander。

## 使用和隔离

- Windows x64 便携版构建后，将 `SigmaPersonalV1.exe` 放在独立、可写的新目录，双击启动。不依赖安装程序，不安装驱动，不接管文件关联、Win+E 或系统默认文件管理器，不启用系统自启动。
- 正常便携状态在 EXE 同目录 `sigma-personal-v1-data` 下保存；应用标识与官方版不同。请勿把官方数据目录复制/链接到此处。
- Windows 需已安装可用的 Microsoft Edge WebView2 Runtime；缺失时先向 IT 咨询官方正常安装途径，本项目不自动安装。也不接收官方自动升级包，以免覆盖个人变更。
- 首次默认 Navigator/单面板/详情列表；目录列按钮可开关，点击列目录导航，文件只进行选中。原有分屏可以打开第二面板，两个面板独立体验；保留原本可选 linked 模式。
- 当前列表打字即时筛选名称，Esc 清除；地址编辑器完整路径直接 Enter。路径不存在保留输入并报错。
- 双击文件、快速预览等沿用上游；不会为了验证而改动真实私有文件。
- 正常关闭主窗口会退出，不强制常驻；若正在运行复制、移动、删除、解压/压缩作业，关闭窗口会暂时隐藏并保留后台任务，避免中断。可由托盘重新打开，待工作完成再退出。
- 文件夹别名/颜色是本地显示元数据，不会重命名磁盘项目；右键单一目录设置并可恢复默认。日期设置中可切换相对修改时间色条。
- 文件操作撤销以能核对身份的成功项为准；当前只对 Windows 普通、非重解析、单硬链接、无额外数据流、≤16 MiB 的可认证文件提供撤销候选；对象/父目录身份和内容必须匹配。复制撤销把认证副本安全移入同卷的个人应用恢复目录 undo-copies，不永久删除原件或副本。目录、复杂文件、跨卷、永久删除、未认证的回收站对象等不可自动撤销。回收站精确身份尚未完成，前后端都拒绝按旧原路径猜测；需要手工在系统回收站挑选正确对象。明确替换时旧目标先保存在同目录 .sigma-replaced-* 备份，发生失败可自行核查恢复，不自动清理。先使用隔离样本验证完整流程，切勿用重要资料测试。
- 操作日志与会话撤销栈分离；崩溃后不自动重放，不承诺跨重启撤销。

## 构建（未来另行授权的 Windows 环境）

依赖：Node.js >=24.16、官方 Rust >=1.92 + x86_64-pc-windows-msvc、正常安装的 MSVC C++ Build Tools 和 Windows SDK、WebView2。可从 Tauri 官方 Windows prerequisites 文档查阅要求：<https://v2.tauri.app/start/prerequisites/>。不自动安装或接受 SDK 协议。

在独立源码 checkout 使用普通 PowerShell，指定**尚不存在**的输出目录：

```powershell
.\scripts\build-personal-portable.ps1 -OutputDirectory D:\Sigma-Personal-V1-Test
```

脚本只构建，不安装、不覆盖旧产物、不把 EXE 复制到官方目录，不执行 EXE。完整 Windows 验收在构建后单独进行。若执行策略禁止脚本，使用获批准的运行方式或根据上游命令手工运行，不修改执行策略。

开发入口：`npm ci` → `npm run test:unit:run` → `npm run check` → `npm run build`。Native 验证入口：`npm ci --prefix e2e-webdriver` → `npm run test:e2e:webdriver`（需官方 tauri-driver 及与系统匹配的 EdgeDriver、Windows 运行环境）。e2e 使用上游 `SFM_E2E_DATA_DIR` 启动隔离 debug 应用，不应与真实用户数据混用。

> 本说明不是 Windows 测试结论。跨卷、网络共享、真实 Recycle Bin、文件身份、GUI 原生交互、冷/暖启动 p50/p95 与 EXE 包体只有 Windows 实机证据才能验收；云端 mock 和浏览器测试只验证它们实际覆盖的行为。
