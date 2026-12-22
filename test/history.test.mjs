import test from 'node:test';
import assert from 'node:assert/strict';
import hist from '../dist/history.js';

const { extractSourceFile, RunHistory, MAX_RUNS_PER_FILE, MAX_FILES } = hist;

function makeEntry(file, ts, extra = {}) {
  return { file, ts, durationMs: 1, wallMs: 1, ...extra };
}

test('extractSourceFile: 识别 Code Runner 的 C 编译+运行命令', () => {
  const cmd =
    'cd "/Users/alex/Documents/C_Code/" && ([ "Eratosthenes" -nt "Eratosthenes.c" ] || ' +
    '/opt/homebrew/opt/llvm/bin/clang -g -Wall -Wextra -fsanitize=address,undefined "Eratosthenes.c" ' +
    '-o "Eratosthenes") && ~/.runwatch/rt "/Users/alex/Documents/C_Code/"Eratosthenes';
  assert.equal(extractSourceFile(cmd), 'Eratosthenes.c');
});

test('extractSourceFile: 带空格和单引号的路径', () => {
  assert.equal(extractSourceFile("python3 -u '/tmp/my dir/demo.py'"), 'demo.py');
  assert.equal(extractSourceFile('node "/tmp/x/hello.js"'), 'hello.js');
});

test('extractSourceFile: Java 编译运行取源文件', () => {
  assert.equal(extractSourceFile('cd /tmp/x && javac Main.java && java Main'), 'Main.java');
});

test('extractSourceFile: 没有源文件时取 rt 后的可执行文件', () => {
  assert.equal(extractSourceFile('~/.runwatch/rt "/tmp/x/"hello_c'), 'hello_c');
  assert.equal(extractSourceFile('~/.runwatch/rt ./a.out --flag'), 'a.out');
  assert.equal(extractSourceFile('/Users/alex/.runwatch/rt ./bin/prog'), 'prog');
  assert.equal(
    extractSourceFile('cd "/a/" && ~/.runwatch/rt "/a/"prog && echo done'),
    'prog'
  );
});

test('extractSourceFile: 普通 shell 命令不归类', () => {
  for (const cmd of [
    'git status',
    'ls -la',
    'cd "/tmp/x"',
    'echo hello',
    '~/.runwatch/rt',
    '',
    undefined,
  ]) {
    assert.equal(extractSourceFile(cmd), undefined);
  }
});

test('extractSourceFile: 普通命令里的源码参数不算运行目标', () => {
  assert.equal(extractSourceFile('vim a.c'), undefined);
  assert.equal(extractSourceFile('cat src/main.ts'), undefined);
  assert.equal(extractSourceFile('grep rt README'), undefined);
  assert.equal(extractSourceFile('git log rt foo'), undefined);
});

test('extractSourceFile: 目录名带后缀时仍取真正脚本', () => {
  assert.equal(extractSourceFile('cd "/tmp/foo.js/" && node b.js'), 'b.js');
});

test('extractSourceFile: rt 包解释器时取脚本名', () => {
  assert.equal(extractSourceFile('~/.runwatch/rt python3 -u "/tmp/x/solve.py"'), 'solve.py');
});

test('extractSourceFile: 直接执行脚本或交给解释器', () => {
  assert.equal(extractSourceFile('./run.sh'), 'run.sh');
  assert.equal(extractSourceFile('bash "/tmp/x/build.sh"'), 'build.sh');
});

test('extractSourceFile: 无 rt 的编译+运行命令取源文件', () => {
  assert.equal(extractSourceFile('cd /tmp/x && g++ -g -Wall a.cpp -o a && ./a'), 'a.cpp');
});

test('RunHistory: 按文件分组，组内最新在前，文件按最近运行排序', () => {
  const h = new RunHistory();
  h.add(makeEntry('a.c', 100, { durationMs: 5 }));
  h.add(makeEntry('b.py', 200, { durationMs: 7 }));
  h.add(makeEntry('a.c', 300, { durationMs: 9 }));
  const groups = h.groups();
  assert.deepEqual(
    groups.map((g) => g.file),
    ['a.c', 'b.py']
  );
  assert.deepEqual(
    groups[0].runs.map((r) => r.ts),
    [300, 100]
  );
  assert.deepEqual(
    groups[1].runs.map((r) => r.ts),
    [200]
  );
  assert.deepEqual(new RunHistory().groups(), []);
});

test('RunHistory: 每个文件只保留最近 MAX_RUNS_PER_FILE 次', () => {
  const h = new RunHistory();
  for (let i = 0; i < MAX_RUNS_PER_FILE + 5; i++) {
    h.add(makeEntry('a.c', i));
  }
  const runs = h.groups()[0].runs;
  assert.equal(runs.length, MAX_RUNS_PER_FILE);
  assert.equal(runs[0].ts, MAX_RUNS_PER_FILE + 4);
  assert.equal(runs[runs.length - 1].ts, 5);
});

test('RunHistory: 文件数超过 MAX_FILES 时丢弃最久没运行的', () => {
  const h = new RunHistory();
  for (let i = 0; i < MAX_FILES + 3; i++) {
    h.add(makeEntry(`f${i}.c`, 1000 + i));
  }
  const groups = h.groups();
  assert.equal(groups.length, MAX_FILES);
  assert.equal(groups[0].file, `f${MAX_FILES + 2}.c`);
  assert.ok(!groups.some((g) => g.file === 'f0.c'));
});
