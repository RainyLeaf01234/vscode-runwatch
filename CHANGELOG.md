# Changelog

## 0.4.1

- 修正 Windows 首次启动提示：Windows PowerShell 5.1 支持 Shell Integration，只有 cmd 才会提示切换终端

## 0.4.0

- Windows 原生 CPU 计时：`rt` 用 Job 对象统计整棵进程树，支持 `.exe` 启动器、`.cmd`/`.bat` 包装器和 PowerShell 7 / Git Bash
- 首次启动引导：Code Runner 没开 `runInTerminal` 或 Windows 默认终端不支持时弹出一次性提示，可一键修改
- 结果匹配加固：结果文件名带子进程 pid，校验开始和结束时间，子 shell 和包装器沿父进程链匹配
- CPU 计时命中时「实际耗时」改为程序自身墙钟时间（不含编译和 `rt` 启动），历史记录同步
- 完善命令识别：更多 Code Runner 默认 runner、shell `-c`/`-Command` 嵌套、`time`/`env`/`npx` 等前缀命令
- 修复 POSIX 下 `rt` 收到 SIGTERM 留下孤儿进程、连续运行结果互相覆盖等问题
- 打包时排除测试、缓存和工作流文件，发布前强制编译

## 0.3.1

- README 开头补上普通用户快速安装说明，写明 CPU 计时的 `rt` 会自动部署、不用自己构建
- 「构建」一节改名「开发与自己打包（普通用户不用看）」

## 0.3.0

- 状态栏只保留一个 RunWatch 条目，点击打开运行记录（按文件名分组，列出各轮耗时）
- 运行记录只保留在当前 VSCode 会话，退出后自动清空；每个文件最近 20 次，最多 50 个文件
- `rt` 改用 `posix_spawnp`，去掉 `fork` 复制 Python 解释器带来的约 0.6–0.9 ms 额外 CPU 时间

## 0.2.0

- 新增 `rt` 包装器，只计程序运行段的 CPU 时间（user + sys），不把等输入、sleep 算进去
- 悬停显示实际耗时、命令和退出码

## 0.1.0

- 初版：终端命令结束时在状态栏显示耗时（ms）
