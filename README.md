# RunWatch

VSCode 扩展：程序运行结束时，在状态栏右侧显示耗时（ms）。

## 安装（普通用户）

1. 打开 VSCode 扩展面板，搜索 **RunWatch**，点「安装」
2. 或在终端执行 `code --install-extension rainleaf.runwatch`
3. 用 Code Runner 的话，装好 Code Runner 并把设置里的 `code-runner.runInTerminal` 设为 `true`（默认是 false，输出面板模式抓不到）
4. 终端要支持 Shell 集成（VSCode ≥ 1.93）：Windows 用 PowerShell 7（在终端执行 `winget install --id Microsoft.PowerShell --source winget` 安装，再在命令面板选 `Terminal: Select Default Profile` 切到 PowerShell 7）或 Git Bash，cmd 和自带的 Windows PowerShell 不计时；Linux/macOS 用 bash、zsh、fish 或 pwsh

装完 PowerShell 7 或切换默认终端后要重开 VS Code。Code Runner 会复用已经开着的终端，运行前先把旧的 “Code” 终端关掉（或在命令面板执行 `Developer: Reload Window` 重载窗口）。

装好就能用，不用自己构建。基础计时不需要 Python，Windows 原生可用，不需要 Linux 模拟器。CPU 计时用的 `~/.runwatch/rt` 是扩展内置的 Python 脚本，激活时自动部署，需要本机有 `python3`（Windows 上为 `python` 或 `py`，见下面 Windows 一节）。Windows 上 pwsh 若提示执行策略不允许，先执行 `Set-ExecutionPolicy RemoteSigned -Scope CurrentUser`。

## 功能

- 状态栏只保留一个 RunWatch 条目：启动后先显示等待占位图标；正常退出是 `watch` 图标，非零退出码变错误图标
- 只有集成终端里、能认出源码文件（或用 `rt` 包装的目标）的命令才计时：命令结束时更新状态栏并写入运行记录，`ls`、`git` 这类普通命令不更新也不记录
- 点击图标打开运行记录：按文件名分组，列出每一轮的耗时、时间和退出码
- 悬停查看实际耗时、命令与退出码
- VS Code 自带 C/C++ 扩展的「运行」按钮走调试控制台，不经过集成终端，不计时；Code Runner 没开 `runInTerminal` 时也不计时
- 没装 Python 时 CPU 计时用不了；`rt` 拿不到 CPU 数据时自动退回墙钟，运行过程中不会弹窗
- 默认终端是 cmd / Windows PowerShell 5.1，或 Code Runner 没开 `code-runner.runInTerminal`，第一次启动时会弹一次提示告诉你怎么改，之后不再弹

## 运行记录

点状态栏图标，或在命令面板里执行「RunWatch: 显示运行记录」。记录按文件名分组，最新的在最上面；每条显示耗时、时间、退出码，CPU 计时的还附带实际耗时。

- 只记录认得出源码文件（或 `rt` 包装目标）的命令
- 每个文件保留最近 20 次，最多 50 个文件；记录只保留在当前 VSCode 会话，退出或重启后自动清空

## 纯运行段计时（CPU 时间）

默认测的是整条命令的墙钟耗时，等键盘输入、编译、sleep 都会算进去。想让状态栏只显示程序真正跑的 CPU 时间（user + sys，和 OJ 口径接近），在要计时的命令前加 `~/.runwatch/rt`（macOS/Linux 写法；Windows 写 `python "$HOME/.runwatch/rt" <命令>`，见下面）：

- 扩展激活时会把内置的 `helper/rt` 部署到 `~/.runwatch/rt`（需要 python3）
- `rt` 在 macOS/Linux 用 `posix_spawnp` + `wait4`，Windows 用 Job 对象统计整棵进程树；结果写到 `~/.runwatch/result-<shell pid>-<目标 pid>.json`，扩展在命令结束时按 shell pid 读取并删除（子 shell 或 Windows 包装器则沿父进程链找）
- 有 CPU 结果时状态栏显示 CPU 时间，悬停里另给「实际耗时」：CPU 计时成功时它是程序自身实际耗时（不含编译和 `rt` 启动），退回墙钟时是整条命令的墙钟；没加 `rt` 的命令照旧显示墙钟时间
- 等输入、sleep、阻塞 I/O 不计入 CPU 时间；程序启动开销照常计入（约 1–2 ms，和 OJ 口径一致）。Windows 上系统 CPU 时间粒度较粗（常见约 15.6 ms），短程序可能显示 0 或 15.6 的倍数，想看短程序耗时看悬停里的「实际耗时」
- 测出来偏大先看编译参数：`-fsanitize=address,undefined` 光启动就要多 80–90 ms CPU，没开 `-O2` 的循环还会慢 2–3 倍；要和 OJ 对时，用 `-O2` 且别带 sanitizer 编译

完整 settings.json 示例（macOS/Linux）。先打开用户设置 JSON：命令面板里搜 `Preferences: Open User Settings (JSON)`（中文界面是“首选项: 打开用户设置(JSON)”），把下面内容合并进去：

```json
{
  "code-runner.runInTerminal": true,
  "code-runner.executorMap": {
    "c": "cd $dir && ([ \"$fileNameWithoutExt\" -nt \"$fileName\" ] || gcc -g \"$fileName\" -o \"$fileNameWithoutExt\") && ~/.runwatch/rt $dir$fileNameWithoutExt",
    "cpp": "cd $dir && ([ \"$fileNameWithoutExt\" -nt \"$fileName\" ] || g++ -g \"$fileName\" -o \"$fileNameWithoutExt\") && ~/.runwatch/rt $dir$fileNameWithoutExt",
    "python": "~/.runwatch/rt python3 -u"
  }
}
```

其它语言同理，在执行器前加 `~/.runwatch/rt ` 即可。

### Windows

CPU 计时在 Windows 上也是原生的，不用 Linux/WSL。Windows 上 `~/.runwatch/rt` 不能直接执行，要写成 `python "$HOME/.runwatch/rt" <命令>`（下面示例已改好）。

先装 Python：在终端执行 `winget install --id Python.Python.3.12 --source winget`，或用 python.org 的安装器并勾选 **Add python.exe to PATH**。装完重开终端，确认 `python --version` 能打印版本；如果只有 `py` 启动器，把下面示例里的 `python` 换成 `py`。

Git Bash 里如果自己改过 `HOME`、和 Windows 用户目录不一致，`rt` 部署在 Windows 用户目录（`USERPROFILE`）下，`$HOME/.runwatch/rt` 可能找不到；把 HOME 改回去，或用 `$USERPROFILE/.runwatch/rt`。

Windows 同样在命令面板打开用户设置 JSON（`Preferences: Open User Settings (JSON)`，中文是“首选项: 打开用户设置(JSON)”），把下面内容合并进去（PowerShell 7 和 Git Bash 用同一套；`cd $dir` 不用自己加引号，Code Runner 会处理）：

```json
{
  "code-runner.runInTerminal": true,
  "code-runner.executorMap": {
    "c": "cd $dir && gcc \"$fileName\" -o \"$fileNameWithoutExt.exe\" && python \"$HOME/.runwatch/rt\" \".\\$fileNameWithoutExt.exe\"",
    "cpp": "cd $dir && g++ \"$fileName\" -o \"$fileNameWithoutExt.exe\" && python \"$HOME/.runwatch/rt\" \".\\$fileNameWithoutExt.exe\"",
    "python": "python \"$HOME/.runwatch/rt\" python -u"
  }
}
```

- Windows 所有子进程都用 Job 对象统计整棵进程树：`py` 启动器、Scoop/Chocolatey 的 exe shim、`.cmd`/`.bat` 包装器（比如 npm 装的 `ts-node`）都能计入 CPU 时间，不过会带上启动器或 cmd 外壳自身的少量开销；拿不到 Job 统计时自动退回墙钟，不显示 CPU
- Git Bash 里跑 Code Runner 要把 `"code-runner.terminalRoot"` 设为 `"/"`，不然 `$dir` 的 `C:\...` 不会转成 `/c/...`。切回 PowerShell 前必须删掉这一项，否则 Code Runner 会把盘符路径改写成 `/c/...`，全部失败
- 同目录同名的 a.c / a.cpp 共用输出文件名 a，编译缓存会互相顶掉。

## 开发与自己打包（普通用户不用看）

改代码或自己打 `.vsix` 时看这里，普通用户装扩展市场版本就行。

```sh
npm install
npm run compile
npm test
npm run package   # 生成 .vsix
```
