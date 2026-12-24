# 云端 Windows 闭环（仅草稿，默认不运行）

原版中的 CI、Release、MSIX、SignPath、Winget 工作流已原样移至 `upstream-workflows/*.reference`，作为审查参考，不再放于激活目录。这是为了避免未来私有仓库误触发旧上游发布、签名或消耗运行额度。

`windows-personal-verification.yml.example` 为仅手工启动的候选验证流程：

- 只有项目所有者明确批准把**该公开上游衍生个人源码**放入指定私有仓库、明确允许占用一个 GitHub hosted Windows job 后，才可把它复制为该仓库 `.github/workflows/windows-personal-verification.yml`，审核并固定全部 action 的精确可信 commit，然后以手工 dispatch 选择确认项。GitHub runner 可能消耗分钟及存储额度；60 分钟超时是执行时间上限，不是免费保证。未批准之前不得上传、推送或执行。
- 私有仓库布尔检查、只读 contents 权限、checkout 不保留凭据；不自动创建 Release、签名、上传公共包、发 PR、修改注册表/默认关联，不启用定时任务。仅保留 3 天的私有候选 ZIP 与验证日志。先检查用户的 Actions 使用政策和预算。
- 使用固定上游衍生源码、Node 24.24.0、Rust 1.100.1、官方 tauri-driver 2.1.0、上游匹配 WebView2 的 EdgeDriver 脚本，通过普通测试入口运行，不替用户电脑搭建环境。
- WebView2 150+ 的 elevated host 会忽略用户级浏览器参数。此草稿**不修改任何调试/安全策略**，也不降级 WebView2。原生 E2E 入口先验证标准/medium integrity 的交互 Windows token；如果当前 runner 不满足，应在获授权的标准用户交互测试环境中重跑。每个 spec 使用新隔离 app 根目录，并以 WebView2 原生 API 实际返回的 profile 路径作为隔离证据，不能仅根据环境变量或编译成功判定 PASS。
- Windows portable smoke: 通过 `scripts/test-personal-portable-close.ps1` 以候选 PID、可见主窗口及非 toolwindow/非零尺寸定位真实 HWND；两份新临时副本分别用系统 WM_CLOSE 与可访问性树中的真实标题栏 X 验证。每条保持 15 秒正常进程退出门槛，随后单独观察相关子进程是否退出；失败清理不计 PASS。
- 真实 Windows native Rust tests 与 WebDriver 测试、release portable 编译、SHA 和候选包互相独立记录；另在独立 runner 临时目录双击等效启动实际 release EXE，观察原生窗口句柄、独立 sidecar 与空闲关闭退出。单次窗口可见不等于键盘可交互或 p95。Native E2E 失败时仍可留编译出的候选以供修复，但 workflow 结果为失败，不称正式版。没有冷/暖启动 30 轮 p95、物理拖放、网络共享及精确回收站证据，不可宣称所有 V1 门槛通过。

参考：GitHub 官方 [workflow 语法](https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-syntax)、[runner 选择](https://docs.github.com/en/actions/how-tos/write-workflows/choose-where-workflows-run/choose-the-runner-for-a-job)、[artifact 保留期限](https://docs.github.com/en/actions/tutorials/store-and-share-data)。Tauri 官方 Windows 环境要求见项目 README。草稿未执行或上传。
