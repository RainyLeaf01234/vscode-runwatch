import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const RT_PATH = fileURLToPath(new URL('../helper/rt', import.meta.url));
const IS_WIN = process.platform === 'win32';
const PYTHON = process.env.PYTHON || (IS_WIN ? 'python' : 'python3');

function makeHome() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'runwatch-rt-test-'));
}

function makeEnv(home, extra = {}) {
  return {
    ...process.env,
    HOME: home,
    USERPROFILE: home,
    PYTHONDONTWRITEBYTECODE: '1',
    ...extra,
  };
}

function runRt(home, args, options = {}) {
  return spawnSync(PYTHON, [RT_PATH, ...args], {
    env: makeEnv(home, options.env),
    input: options.input,
    encoding: 'utf8',
    timeout: options.timeout ?? 15000,
    cwd: options.cwd,
  });
}

function resultDir(home) {
  return path.join(home, '.runwatch');
}

function resultFileNames(home) {
  try {
    return fs
      .readdirSync(resultDir(home))
      .filter((name) => /^result-.*\.json$/.test(name))
      .sort();
  } catch {
    return [];
  }
}

function readResults(home) {
  return resultFileNames(home).map((name) => ({
    name,
    data: JSON.parse(fs.readFileSync(path.join(resultDir(home), name), 'utf8')),
  }));
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function waitFor(check, timeoutMs, message) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() <= deadline) {
    if (check()) {
      return;
    }
    await sleep(25);
  }
  throw new Error(message || 'waitFor timeout');
}

test('rt (POSIX): 运行命令并写出完整结果文件', { skip: IS_WIN }, () => {
  const home = makeHome();
  try {
    const before = Date.now() / 1000;
    const res = runRt(home, [PYTHON, '-c', 'print("hello from rt")']);
    const after = Date.now() / 1000;
    assert.equal(res.error, undefined, String(res.error));
    assert.equal(res.status, 0, res.stderr);
    assert.equal(res.stdout, 'hello from rt\n');
    assert.equal(res.stderr, '');

    const results = readResults(home);
    assert.equal(results.length, 1);
    const { name, data } = results[0];
    const match = /^result-(\d+)-(\d+)\.json$/.exec(name);
    assert.ok(match, `结果文件名不符合 result-<ppid>-<pid>.json: ${name}`);
    assert.equal(Number(match[1]), process.pid);
    assert.equal(Number(match[2]), data.pid);
    assert.equal(data.ppid, process.pid);
    assert.ok(Number.isInteger(data.pid) && data.pid > 0);
    assert.equal(data.exitCode, 0);
    assert.equal(typeof data.cpuMs, 'number');
    assert.ok(Number.isFinite(data.cpuMs) && data.cpuMs >= 0);
    assert.ok(Number.isFinite(data.wallMs) && data.wallMs > 0);
    assert.ok(Number.isFinite(data.startTs) && data.startTs > 0);
    assert.ok(Number.isFinite(data.ts));
    assert.ok(data.startTs <= data.ts);
    assert.ok(data.startTs >= before - 1 && data.ts <= after + 1);
    assert.ok(Array.isArray(data.ancestors));
    assert.ok(data.ancestors.length > 0);
    assert.ok(data.ancestors.every((pid) => Number.isInteger(pid) && pid > 0));
    assert.ok(data.ancestors.includes(process.pid));
  } finally {
    fs.rmSync(home, { recursive: true, force: true });
  }
});

test('rt (POSIX): stdin/stdout 透传', { skip: IS_WIN }, () => {
  const home = makeHome();
  try {
    const res = runRt(
      home,
      [PYTHON, '-c', 'import sys; sys.stdout.write(sys.stdin.read().upper())'],
      { input: 'abc\ndef\n' }
    );
    assert.equal(res.error, undefined, String(res.error));
    assert.equal(res.status, 0, res.stderr);
    assert.equal(res.stdout, 'ABC\nDEF\n');
    assert.equal(res.stderr, '');
    assert.equal(resultFileNames(home).length, 1);
  } finally {
    fs.rmSync(home, { recursive: true, force: true });
  }
});

test('rt (POSIX): 传播退出码', { skip: IS_WIN }, () => {
  const home = makeHome();
  try {
    const res = runRt(home, [PYTHON, '-c', 'import sys; sys.exit(7)']);
    assert.equal(res.status, 7, res.stderr);
    const results = readResults(home);
    assert.equal(results.length, 1);
    assert.equal(results[0].data.exitCode, 7);
  } finally {
    fs.rmSync(home, { recursive: true, force: true });
  }
});

test('rt (POSIX): 找不到命令返回 127 且不写结果文件', { skip: IS_WIN }, () => {
  const home = makeHome();
  try {
    const missing = path.join(home, 'definitely-missing-command');
    const res = runRt(home, [missing]);
    assert.equal(res.status, 127);
    assert.match(res.stderr, /^rt: /);
    assert.equal(resultFileNames(home).length, 0);
  } finally {
    fs.rmSync(home, { recursive: true, force: true });
  }
});

test('rt (POSIX): 无参数时返回 2 且不写结果文件', { skip: IS_WIN }, () => {
  const home = makeHome();
  try {
    const res = runRt(home, []);
    assert.equal(res.status, 2);
    assert.match(res.stderr, /usage: rt/);
    assert.equal(resultFileNames(home).length, 0);
  } finally {
    fs.rmSync(home, { recursive: true, force: true });
  }
});

test('rt (POSIX): 子进程被信号终止时重放信号并记录 128+sig', { skip: IS_WIN }, () => {
  const home = makeHome();
  try {
    const res = runRt(home, [
      PYTHON,
      '-c',
      'import os, signal; os.kill(os.getpid(), signal.SIGTERM)',
    ]);
    assert.equal(res.error, undefined, String(res.error));
    assert.equal(res.status, null);
    assert.equal(res.signal, 'SIGTERM');
    assert.equal(res.stderr, '');
    const results = readResults(home);
    assert.equal(results.length, 1);
    assert.equal(results[0].data.exitCode, 128 + os.constants.signals.SIGTERM);
  } finally {
    fs.rmSync(home, { recursive: true, force: true });
  }
});

test('rt (POSIX): 子进程崩溃（SIGABRT）时正常退出 134，不再重放崩溃信号', { skip: IS_WIN }, () => {
  const home = makeHome();
  try {
    const res = runRt(home, [
      PYTHON,
      '-c',
      'import os, signal; os.kill(os.getpid(), signal.SIGABRT)',
    ]);
    assert.equal(res.error, undefined, String(res.error));
    assert.equal(res.signal, null);
    assert.equal(res.status, 128 + os.constants.signals.SIGABRT);
    assert.equal(res.stderr, '');
    const results = readResults(home);
    assert.equal(results.length, 1);
    assert.equal(results[0].data.exitCode, 128 + os.constants.signals.SIGABRT);
  } finally {
    fs.rmSync(home, { recursive: true, force: true });
  }
});

test('rt (POSIX): 转发 SIGTERM，不留孤儿并写出结果', { skip: IS_WIN }, async () => {
  const home = makeHome();
  const pidFile = path.join(home, 'child.pid');
  let child;
  try {
    const script =
      'import os, sys, time; ' +
      'open(sys.argv[1], "w").write(str(os.getpid())); ' +
      'time.sleep(30)';
    child = spawn(PYTHON, [RT_PATH, PYTHON, '-c', script, pidFile], {
      env: makeEnv(home),
      stdio: ['ignore', 'ignore', 'pipe'],
    });
    let stderr = '';
    child.stderr.on('data', (chunk) => {
      stderr += chunk;
    });
    const closed = new Promise((resolve) => {
      child.on('close', (code, signal) => resolve({ code, signal }));
    });
    const killTimer = setTimeout(() => {
      child.kill('SIGKILL');
    }, 8000);
    try {
      await waitFor(
        () =>
          fs.existsSync(pidFile) &&
          /^\d+$/.test(fs.readFileSync(pidFile, 'utf8').trim()),
        5000,
        '子进程未启动'
      );
      const childPid = Number(fs.readFileSync(pidFile, 'utf8').trim());
      assert.ok(childPid > 0);
      // 子进程此时仍在运行
      process.kill(childPid, 0);

      child.kill('SIGTERM');
      const { code, signal } = await closed;
      assert.equal(stderr, '');
      assert.equal(signal, 'SIGTERM');
      assert.equal(code, null);

      const results = readResults(home);
      assert.equal(results.length, 1);
      assert.equal(results[0].data.exitCode, 128 + os.constants.signals.SIGTERM);

      await waitFor(
        () => {
          try {
            process.kill(childPid, 0);
            return false;
          } catch (err) {
            return err.code === 'ESRCH';
          }
        },
        3000,
        `子进程 ${childPid} 仍存活`
      );
    } finally {
      clearTimeout(killTimer);
    }
  } finally {
    if (child && child.exitCode === null && child.signalCode === null) {
      child.kill('SIGKILL');
    }
    fs.rmSync(home, { recursive: true, force: true });
  }
});

test('rt (POSIX): 同一 shell 连续两次运行产生两个不同结果文件', { skip: IS_WIN }, () => {
  const home = makeHome();
  try {
    const first = runRt(home, [PYTHON, '-c', 'pass']);
    const second = runRt(home, [PYTHON, '-c', 'pass']);
    assert.equal(first.status, 0, first.stderr);
    assert.equal(second.status, 0, second.stderr);
    const results = readResults(home);
    assert.equal(results.length, 2);
    const childPids = new Set();
    for (const { name, data } of results) {
      const match = /^result-(\d+)-(\d+)\.json$/.exec(name);
      assert.ok(match, name);
      assert.equal(Number(match[1]), process.pid);
      assert.equal(Number(match[2]), data.pid);
      assert.equal(data.ppid, process.pid);
      assert.equal(data.exitCode, 0);
      childPids.add(data.pid);
    }
    assert.equal(childPids.size, 2);
  } finally {
    fs.rmSync(home, { recursive: true, force: true });
  }
});

test('rt (POSIX): Windows batch 命令构造只把用户数据放进环境变量', { skip: IS_WIN }, () => {
  const home = makeHome();
  try {
    const resolved = 'C:\\Program Files\\My Tools\\run me & more.cmd';
    const args = [
      'a&b',
      'x|y',
      '<in>',
      '^caret',
      '(paren)',
      '100%PATH%',
      'space arg',
      'C:\\dir with space\\file.txt',
    ];
    const comspec = 'C:\\Windows\\system32\\cmd.exe';
    const baseEnv = { PATH: '/usr/bin', KEEP: 'yes' };
    const spacedTarget = 'C:\\Program Files\\tool.cmd';
    const spacedComspec = 'C:\\Program Files\\cmd wrapper\\cmd.exe';

    const script = [
      'import importlib.util, json, sys',
      'from importlib.machinery import SourceFileLoader',
      'loader = SourceFileLoader("runwatch_rt_test", sys.argv[1])',
      'spec = importlib.util.spec_from_loader("runwatch_rt_test", loader)',
      'mod = importlib.util.module_from_spec(spec)',
      'loader.exec_module(mod)',
      'resolved = json.loads(sys.argv[2])',
      'args = json.loads(sys.argv[3])',
      'comspec = json.loads(sys.argv[4])',
      'base_env = json.loads(sys.argv[5])',
      'spaced_target = json.loads(sys.argv[6])',
      'spaced_comspec = json.loads(sys.argv[7])',
      'cmdline, env = mod._build_batch_command(resolved, args, comspec=comspec, base_env=base_env)',
      'spaced_cmdline, spaced_env = mod._build_batch_command(spaced_target, ["x"], comspec=spaced_comspec, base_env={})',
      'out = {',
      '  "cmdline": cmdline,',
      '  "target": env.get("RUNWATCH_RT_TARGET"),',
      '  "args": [env.get("RUNWATCH_RT_ARG_%d" % i) for i in range(len(args))],',
      '  "base_val": env.get("KEEP"),',
      '  "base_has_target": "RUNWATCH_RT_TARGET" in base_env,',
      '  "base_env_keys": sorted(base_env.keys()),',
      '  "spaced_cmdline": spaced_cmdline,',
      '  "spaced_target": spaced_env.get("RUNWATCH_RT_TARGET"),',
      '  "spaced_args": [spaced_env.get("RUNWATCH_RT_ARG_%d" % i) for i in range(1)],',
      '  "spaced_env_keys": sorted(spaced_env.keys()),',
      '  "ancestors": mod._posix_ancestors(),',
      '  "merged": mod._merge_ancestors([1, 2, 3], [2, 4], [], None),',
      '}',
      'print(json.dumps(out))',
    ].join('\n');

    const res = spawnSync(
      PYTHON,
      [
        '-B',
        '-c',
        script,
        RT_PATH,
        JSON.stringify(resolved),
        JSON.stringify(args),
        JSON.stringify(comspec),
        JSON.stringify(baseEnv),
        JSON.stringify(spacedTarget),
        JSON.stringify(spacedComspec),
      ],
      { env: makeEnv(home), encoding: 'utf8', timeout: 15000 }
    );
    assert.equal(res.error, undefined, String(res.error));
    assert.equal(res.status, 0, res.stderr);
    const out = JSON.parse(res.stdout);

    const expectedInner = [
      '"%RUNWATCH_RT_TARGET%"',
      ...args.map((_, index) => `"%RUNWATCH_RT_ARG_${index}%"`),
    ].join(' ');
    assert.equal(
      out.cmdline,
      `${comspec} /d /s /v:off /c "${expectedInner}"`
    );
    const tokens = out.cmdline.split(' ');
    for (const flag of ['/d', '/s', '/v:off', '/c']) {
      assert.ok(tokens.includes(flag), `缺少 ${flag}: ${out.cmdline}`);
    }

    // 用户数据不出现在命令行字面量中
    assert.equal(out.cmdline.includes(resolved), false);
    for (const arg of args) {
      assert.equal(out.cmdline.includes(arg), false, `命令行泄露参数: ${arg}`);
    }
    assert.equal(out.cmdline.includes('%PATH%'), false);

    // 用户数据完整进入环境变量
    assert.equal(out.target, resolved);
    assert.deepEqual(out.args, args);
    assert.equal(out.base_val, 'yes');
    assert.equal(out.base_has_target, false);
    assert.deepEqual(out.base_env_keys, ['KEEP', 'PATH']);

    // ComSpec 含空格时加引号
    assert.equal(
      out.spaced_cmdline,
      '"C:\\Program Files\\cmd wrapper\\cmd.exe" /d /s /v:off /c ""%RUNWATCH_RT_TARGET%" "%RUNWATCH_RT_ARG_0%""'
    );
    assert.equal(out.spaced_target, spacedTarget);
    assert.deepEqual(out.spaced_args, ['x']);
    assert.equal(out.spaced_cmdline.includes(spacedTarget), false);
    assert.ok(out.spaced_env_keys.includes('RUNWATCH_RT_TARGET'));

    // 工具函数：祖先链合并去重保序、_posix_ancestors 至少包含父进程
    assert.deepEqual(out.merged, [1, 2, 3, 4]);
    assert.ok(Array.isArray(out.ancestors));
    assert.ok(out.ancestors.length >= 1);
    assert.ok(out.ancestors.every((pid) => Number.isInteger(pid) && pid > 0));
    assert.equal(out.ancestors[0], process.pid);
  } finally {
    fs.rmSync(home, { recursive: true, force: true });
  }
});

test('rt (Windows): 原生 python.exe 用 Job 统计整棵进程树 CPU', { skip: !IS_WIN }, () => {
  const idleHome = makeHome();
  const home = makeHome();
  try {
    const idle = runRt(idleHome, [PYTHON, '-c', 'pass']);
    assert.equal(idle.error, undefined, String(idle.error));
    assert.equal(idle.status, 0, idle.stderr);
    const idleResults = readResults(idleHome);
    assert.equal(idleResults.length, 1);
    const idleCpuMs = idleResults[0].data.cpuMs;
    assert.ok(Number.isFinite(idleCpuMs) && idleCpuMs >= 0);

    const busyCode =
      'import time\n' +
      't = time.process_time()\n' +
      'while time.process_time() - t < 0.2:\n' +
      '    pass\n';
    const res = runRt(home, [PYTHON, '-c', busyCode]);
    assert.equal(res.error, undefined, String(res.error));
    assert.equal(res.status, 0, res.stderr);
    assert.equal(res.stderr, '');

    const results = readResults(home);
    assert.equal(results.length, 1);
    const { name, data } = results[0];
    const match = /^result-(\d+)-(\d+)\.json$/.exec(name);
    assert.ok(match, name);
    assert.equal(Number(match[1]), process.pid);
    assert.equal(Number(match[2]), data.pid);
    assert.equal(data.ppid, process.pid);
    assert.equal(data.exitCode, 0);
    assert.ok(data.startTs <= data.ts);
    assert.ok(Array.isArray(data.ancestors));
    assert.ok(data.ancestors.includes(process.pid));
    assert.ok(data.cpuMs >= 150, `cpuMs 过低: ${data.cpuMs}`);
    assert.ok(data.cpuMs > idleCpuMs + 80, `busy=${data.cpuMs} idle=${idleCpuMs}`);
    assert.ok(data.cpuMs < 5000, `cpuMs 过高: ${data.cpuMs}`);
    assert.ok(data.wallMs >= 150, `wallMs 过低: ${data.wallMs}`);
  } finally {
    fs.rmSync(idleHome, { recursive: true, force: true });
    fs.rmSync(home, { recursive: true, force: true });
  }
});

test('rt (Windows): .cmd 批处理通过 Job 统计子进程 python 的 CPU', { skip: !IS_WIN }, () => {
  const home = makeHome();
  try {
    const pyProbe = spawnSync(
      PYTHON,
      ['-c', 'import sys; sys.stdout.write(sys.executable)'],
      { env: makeEnv(home), encoding: 'utf8', timeout: 15000 }
    );
    assert.equal(pyProbe.status, 0, pyProbe.stderr);
    const pyExe = pyProbe.stdout.trim();
    assert.ok(pyExe && fs.existsSync(pyExe), `找不到 python 解释器: ${pyExe}`);

    const scriptPath = path.join(home, 'busy.py');
    fs.writeFileSync(
      scriptPath,
      'import time\n' +
        't = time.process_time()\n' +
        'while time.process_time() - t < 0.2:\n' +
        '    pass\n'
    );
    const cmdPath = path.join(home, 'run-busy.cmd');
    fs.writeFileSync(
      cmdPath,
      `@echo off\r\n"${pyExe}" "${scriptPath}"\r\nexit /b %ERRORLEVEL%\r\n`
    );

    const res = runRt(home, [cmdPath]);
    assert.equal(res.error, undefined, String(res.error));
    assert.equal(res.status, 0, res.stderr);
    assert.equal(res.stderr, '');

    const results = readResults(home);
    assert.equal(results.length, 1);
    const { name, data } = results[0];
    const match = /^result-(\d+)-(\d+)\.json$/.exec(name);
    assert.ok(match, name);
    assert.equal(Number(match[1]), process.pid);
    assert.equal(Number(match[2]), data.pid);
    assert.equal(data.ppid, process.pid);
    assert.equal(data.exitCode, 0);
    assert.ok(data.startTs <= data.ts);
    assert.ok(Array.isArray(data.ancestors));
    assert.ok(data.ancestors.includes(process.pid));
    assert.ok(data.cpuMs >= 150, `cpuMs 过低: ${data.cpuMs}`);
    assert.ok(data.cpuMs < 5000, `cpuMs 过高: ${data.cpuMs}`);
    assert.ok(data.wallMs >= 150, `wallMs 过低: ${data.wallMs}`);
  } finally {
    fs.rmSync(home, { recursive: true, force: true });
  }
});
