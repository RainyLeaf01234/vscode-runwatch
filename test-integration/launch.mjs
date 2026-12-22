import { spawn } from 'node:child_process';
import { mkdtempSync, mkdirSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const projectRoot = dirname(here);
const vscodeBin = process.env.VSCODE_BIN || '/Applications/Visual Studio Code.app/Contents/MacOS/Code';

const base = mkdtempSync(join(tmpdir(), 'runwatch-e2e-'));
const workspace = join(base, 'workspace');
const userData = join(base, 'user-data');
const extensions = join(base, 'extensions');
// 隔离测试宿主的 HOME，扩展部署的 rt 与结果文件都落在临时目录，不碰真实 ~/.runwatch
const testHome = join(base, 'home');
mkdirSync(workspace, { recursive: true });
mkdirSync(join(userData, 'User'), { recursive: true });
mkdirSync(extensions, { recursive: true });
mkdirSync(testHome, { recursive: true });

// 只挂 Code Runner，避免用户其它扩展干扰测试宿主
const userExtensions = join(process.env.HOME, '.vscode', 'extensions');
const codeRunner = readdirSync(userExtensions).find((name) => name.startsWith('formulahendry.code-runner-'));
if (!codeRunner) {
  throw new Error('Code Runner extension not found in ' + userExtensions);
}
symlinkSync(join(userExtensions, codeRunner), join(extensions, codeRunner));

const files = {
  'hello_c.c': '#include <stdio.h>\nint main(void) { printf("c ok\\n"); return 0; }\n',
  'hello_cpp.cpp': '#include <cstdio>\nint main() { std::printf("cpp ok\\n"); return 0; }\n',
  'slow_test.cpp': '#include <cstdio>\n#include <unistd.h>\nint main() { usleep(800000); std::printf("slow\\n"); return 3; }\n',
  'hello_js.js': 'console.log("js ok");\n',
  'fail.js': 'setTimeout(() => process.exit(4), 200);\n',
  'hello_py.py': 'print("py ok")\n',
  'hello_rb.rb': 'puts "ruby ok"\n',
  'hello_pl.pl': 'print "perl ok\\n";\n',
  'hello_swift.swift': 'print("swift ok")\n',
  'echo_input.c': '#include <stdio.h>\nint main(void) { int n; if (scanf("%d", &n) != 1) return 9; printf("%d\\n", n * 2); return 0; }\n',
};
for (const [name, content] of Object.entries(files)) {
  writeFileSync(join(workspace, name), content);
}

writeFileSync(
  join(userData, 'User', 'settings.json'),
  JSON.stringify(
    {
      'code-runner.runInTerminal': true,
      'code-runner.executorMap': {
        // 本机没有 python 命令，模拟把 python 执行器改成 python3
        python: 'python3 -u',
        // 二进制比源码新就跳过编译；rt 包装器（扩展激活时部署到 ~/.runwatch/rt）按 CPU 计时
        c: 'cd $dir && ([ "$fileNameWithoutExt" -nt "$fileName" ] || gcc -g "$fileName" -o "$fileNameWithoutExt") && ~/.runwatch/rt $dir$fileNameWithoutExt',
        cpp: 'cd $dir && ([ "$fileNameWithoutExt" -nt "$fileName" ] || g++ "$fileName" -o "$fileNameWithoutExt") && ~/.runwatch/rt $dir$fileNameWithoutExt',
      },
    },
    null,
    2
  )
);

const args = [
  `--extensionDevelopmentPath=${projectRoot}`,
  `--extensionTestsPath=${join(here, 'runTest.js')}`,
  `--user-data-dir=${userData}`,
  `--extensions-dir=${extensions}`,
  '--disable-workspace-trust',
  '--use-inmemory-secretstorage',
  workspace,
];

function cleanup() {
  rmSync(base, { recursive: true, force: true });
}

function launchHost(phase) {
  return new Promise((resolve, reject) => {
    console.log(`[e2e] launching vscode test host (${phase})...`);
    const child = spawn(vscodeBin, args, {
      stdio: 'inherit',
      env: { ...process.env, HOME: testHome, USERPROFILE: testHome, RUNWATCH_E2E_PHASE: phase },
    });
    const killer = setTimeout(() => {
      console.error(`[e2e] timeout (${phase}), killing`);
      child.kill('SIGKILL');
    }, 150000);

    child.on('error', (err) => {
      clearTimeout(killer);
      reject(new Error(`failed to launch vscode (${phase}): ${err.message}`));
    });

    child.on('exit', (code, signal) => {
      clearTimeout(killer);
      console.log(`[e2e] vscode exited (${phase}) code=${code} signal=${signal}`);
      resolve(code);
    });
  });
}

let exitCode = 1;
try {
  exitCode = await launchHost('main');
  if (exitCode === 0) {
    exitCode = await launchHost('empty');
  }
} catch (err) {
  console.error('[e2e] ' + err.message);
} finally {
  cleanup();
}
process.exit(exitCode === 0 ? 0 : 1);
