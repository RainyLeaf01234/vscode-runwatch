# RunWatch

VSCode 扩展：程序运行结束时，在状态栏右侧显示耗时（ms）。

## 安装（普通用户）

1. 打开 VSCode 扩展面板，搜索 **RunWatch**，点「安装」
2. 或在终端执行 `code --install-extension rainleaf.runwatch`
3. 用 Code Runner 运行时，确认设置里 `code-runner.runInTerminal` 为 `true`（默认的输出面板模式不经过终端，无法捕获）

装好就能用，不用自己构建。CPU 计时用的 `~/.runwatch/rt` 是扩展内置的 Python 脚本，激活时会自动部署，只要本机有 `python3`。

## 功能

- 状态栏只保留一个 RunWatch 条目：正常退出是 `watch` 图标，非零退出码变错误图标
- 点击图标打开运行记录：按文件名分组，列出每一轮的耗时、时间和退出码
- 监听终端里每条命令的开始/结束事件（Shell 集成 API，需 VSCode ≥ 1.93）；没有 Shell 集成的终端不计
- 悬停查看实际耗时、命令与退出码

## 运行记录

点状态栏图标，或在命令面板里执行「RunWatch: 显示运行记录」。记录按文件名分组，最新的在最上面；每条显示耗时、时间、退出码，CPU 计时的还附带实际耗时。

- 只记录认得出文件名的命令：命令里出现带源码后缀的文件，或 `~/.runwatch/rt` 后面跟的可执行文件
- 每个文件保留最近 20 次，最多 50 个文件；记录只保留在当前 VSCode 会话，退出或重启后自动清空

## 纯运行段计时（CPU 时间）

默认测的是整条命令的墙钟耗时，等键盘输入、编译、sleep 都会算进去。想让状态栏只显示程序真正跑的 CPU 时间（user + sys，和 OJ 口径接近），在要计时的命令前加 `~/.runwatch/rt`：

- 扩展激活时会把内置的 `helper/rt` 部署到 `~/.runwatch/rt`（需要 python3）
- `rt` 用 `posix_spawnp` 拉起目标进程、`wait4` 拿微秒级 rusage，结果写到 `~/.runwatch/result-<shell pid>.json`，扩展在命令结束时读取
- 有 CPU 结果时状态栏显示 CPU 时间，悬停里另给「实际耗时」；没加 `rt` 的命令照旧显示墙钟时间
- 等输入、sleep、阻塞 I/O 不计入 CPU 时间；程序启动开销照常计入（约 1–2 ms，和 OJ 口径一致）
- 测出来偏大先看编译参数：`-fsanitize=address,undefined` 光启动就要多 80–90 ms CPU，没开 `-O2` 的循环还会慢 2–3 倍；要和 OJ 对时，用 `-O2` 且别带 sanitizer 编译

C/C++ 示例（跳过重复编译 + CPU 计时）：

```json
"c": "cd $dir && ([ \"$fileNameWithoutExt\" -nt \"$fileName\" ] || gcc -g \"$fileName\" -o \"$fileNameWithoutExt\") && ~/.runwatch/rt $dir$fileNameWithoutExt",
"cpp": "cd $dir && ([ \"$fileNameWithoutExt\" -nt \"$fileName\" ] || g++ -g \"$fileName\" -o \"$fileNameWithoutExt\") && ~/.runwatch/rt $dir$fileNameWithoutExt"
```

其它语言同理，在执行器前加 `~/.runwatch/rt ` 即可（如 `"python": "~/.runwatch/rt python3 -u"`）。

注意：同目录同名的 a.c / a.cpp 共用输出文件名 a，编译缓存会互相顶掉。

## 开发与自己打包（普通用户不用看）

改代码或自己打 `.vsix` 时看这里，普通用户装扩展市场版本就行。

```sh
npm install
npm run compile
npm test
npm run package   # 生成 .vsix
```
