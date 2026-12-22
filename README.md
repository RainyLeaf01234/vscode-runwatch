# RunWatch

VSCode 扩展：程序运行结束时，在状态栏右侧显示耗时（ms）。

- 监听终端里每条命令的开始/结束事件（Shell 集成 API，需 VSCode ≥ 1.93）；终端里所有命令都会计时，不只 Code Runner，没有 Shell 集成的终端不计
- 图标 `watch` 表示正常退出，非零退出码时变为错误标记
- 悬停查看实际耗时、命令与退出码

## 安装

在扩展市场搜 RunWatch，或 `code --install-extension rainyleaf.runwatch`。

## 前置

Code Runner 需开启 `code-runner.runInTerminal: true`，默认的输出面板模式不经过终端，无法捕获。

## 纯运行段计时（CPU 时间）

默认测的是整条命令的墙钟耗时，等键盘输入、编译、sleep 都会算进去。想让状态栏只显示程序真正跑的 CPU 时间（user + sys，和 OJ 口径接近），在要计时的命令前加 `~/.runwatch/rt`：

- 扩展激活时会把内置的 `helper/rt` 部署到 `~/.runwatch/rt`（需要 python3）
- `rt` 用 `fork` + `wait4` 拿微秒级 rusage，结果写到 `~/.runwatch/result-<shell pid>.json`，扩展在命令结束时读取
- 有 CPU 结果时状态栏显示 CPU 时间，悬停里另给「实际耗时」；没加 `rt` 的命令照旧显示墙钟时间
- 等输入、sleep、阻塞 I/O 不计入 CPU 时间；程序启动开销照常计入

C/C++ 示例（跳过重复编译 + CPU 计时）：

```json
"c": "cd $dir && ([ \"$fileNameWithoutExt\" -nt \"$fileName\" ] || gcc -g \"$fileName\" -o \"$fileNameWithoutExt\") && ~/.runwatch/rt $dir$fileNameWithoutExt",
"cpp": "cd $dir && ([ \"$fileNameWithoutExt\" -nt \"$fileName\" ] || g++ \"$fileName\" -o \"$fileNameWithoutExt\") && ~/.runwatch/rt $dir$fileNameWithoutExt"
```

其它语言同理，在执行器前加 `~/.runwatch/rt ` 即可（如 `"python": "~/.runwatch/rt python3 -u"`）。

注意：同目录同名的 a.c / a.cpp 共用输出文件名 a，编译缓存会互相顶掉。

## 构建

```sh
npm install
npm run compile
npm test
npm run package   # 生成 .vsix
```
