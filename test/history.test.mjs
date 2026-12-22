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

test('extractSourceFile: Windows 下用 python 调 rt 取脚本或目标', () => {
  assert.equal(
    extractSourceFile('python "$env:USERPROFILE\\.runwatch\\rt" -u "C:\\Users\\me\\solve.py"'),
    'solve.py'
  );
  assert.equal(
    extractSourceFile('python "$env:USERPROFILE\\.runwatch\\rt" "C:\\Users\\me\\a.exe"'),
    'a.exe'
  );
  assert.equal(
    extractSourceFile(
      'cd "C:\\Users\\me\\C_Code" && python "$env:USERPROFILE\\.runwatch\\rt" ".build\\Eratosthenes.exe"'
    ),
    'Eratosthenes.exe'
  );
});

test('extractSourceFile: Windows 路径里的反斜杠不丢', () => {
  assert.equal(
    extractSourceFile('g++ "C:\\Users\\me\\C_Code\\main.cpp" -o "C:\\Users\\me\\C_Code\\main.exe"'),
    'main.cpp'
  );
});

test('extractSourceFile: Code Runner 在 PowerShell 下改写的 cd 和 if ($?) 包装', () => {
  assert.equal(
    extractSourceFile(
      'cd "C:\\Users\\me\\C_Code\\" ; if ($?) { g++ hello.cpp -o hello } ; if ($?) { .\\hello }'
    ),
    'hello.cpp'
  );
  assert.equal(
    extractSourceFile(
      'cd "C:\\Users\\me\\C_Code\\" ; if ($?) { g++ "hello.cpp" -o "hello.exe" } ; if ($?) { python "$env:USERPROFILE\\.runwatch\\rt" ".\\hello.exe" }'
    ),
    'hello.cpp'
  );
  assert.equal(
    extractSourceFile(
      'cd "C:\\Users\\me\\java\\" ; if ($?) { javac Main.java } ; if ($?) { java Main }'
    ),
    'Main.java'
  );
});

test('extractSourceFile: PowerShell 路径末尾反斜杠紧挨引号时仍能继续解析', () => {
  assert.equal(
    extractSourceFile('cd "C:\\Users\\me\\C_Code\\" ; python -u "C:\\Users\\me\\C_Code\\hello.py"'),
    'hello.py'
  );
});

test('extractSourceFile: 识别 .exe 和 .cmd 解释器名以及 & 调用运算符', () => {
  assert.equal(extractSourceFile('python.exe -u "C:\\Users\\me\\hello.py"'), 'hello.py');
  assert.equal(
    extractSourceFile(
      'python.exe "$env:USERPROFILE\\.runwatch\\rt" -u "C:\\Users\\me\\solve.py"'
    ),
    'solve.py'
  );
  assert.equal(
    extractSourceFile(
      '& "C:\\Program Files\\Python311\\python.exe" -u "C:\\Users\\me\\hello.py"'
    ),
    'hello.py'
  );
  assert.equal(
    extractSourceFile(
      '& "C:\\Program Files\\Python311\\python.exe" "$env:USERPROFILE\\.runwatch\\rt" "C:\\Users\\me\\solve.py"'
    ),
    'solve.py'
  );
  assert.equal(extractSourceFile('ts-node.cmd "C:\\Users\\me\\main.ts"'), 'main.ts');
});

test('extractSourceFile: 直接执行脚本或交给解释器', () => {
  assert.equal(extractSourceFile('./run.sh'), 'run.sh');
  assert.equal(extractSourceFile('bash "/tmp/x/build.sh"'), 'build.sh');
});

test('extractSourceFile: Windows py 启动器与 PowerShell 脚本', () => {
  assert.equal(extractSourceFile('py -3 "C:\\Users\\me\\solve.py"'), 'solve.py');
  assert.equal(extractSourceFile('py "$HOME/.runwatch/rt" "$HOME/solve.py"'), 'solve.py');
  assert.equal(extractSourceFile('pwsh -File "C:\\Users\\me\\build.ps1"'), 'build.ps1');
  assert.equal(extractSourceFile('powershell -ExecutionPolicy ByPass -File "C:\\x\\a.ps1"'), 'a.ps1');
});

test('extractSourceFile: README 里的 Windows 示例命令能识别出源文件', () => {
  assert.equal(
    extractSourceFile(
      'cd "C:\\Users\\me\\C_Code\\" ; if ($?) { g++ "hello.cpp" -o "hello.exe" } ; if ($?) { python "$HOME/.runwatch/rt" ".\\hello.exe" }'
    ),
    'hello.cpp'
  );
  assert.equal(
    extractSourceFile(
      'cd "/c/Users/me/C_Code/" && gcc "hello.cpp" -o "hello.exe" && python "$HOME/.runwatch/rt" "./hello.exe"'
    ),
    'hello.cpp'
  );
  assert.equal(
    extractSourceFile('python "$HOME/.runwatch/rt" python -u "C:\\Users\\me\\hello.py"'),
    'hello.py'
  );
});

test('extractSourceFile: 无 rt 的编译+运行命令取源文件', () => {
  assert.equal(extractSourceFile('cd /tmp/x && g++ -g -Wall a.cpp -o a && ./a'), 'a.cpp');
});

test('extractSourceFile: Code Runner 默认执行器（H-01）', () => {
  assert.equal(extractSourceFile('runghc Main.hs'), 'Main.hs');
  assert.equal(extractSourceFile('fsi Main.fsx'), 'Main.fsx');
  assert.equal(extractSourceFile('gfortran Main.f90 -o Main'), 'Main.f90');
  assert.equal(extractSourceFile('scala Main.scala'), 'Main.scala');
  assert.equal(extractSourceFile('groovy Main.groovy'), 'Main.groovy');
  assert.equal(extractSourceFile('scriptcs Main.cs'), 'Main.cs');
  assert.equal(extractSourceFile('scriptcs Main.csx'), 'Main.csx');
  assert.equal(extractSourceFile('cscript //nologo main.vbs'), 'main.vbs');
  assert.equal(extractSourceFile('csc Main.cs'), 'Main.cs');
  assert.equal(extractSourceFile('dotnet run app.cs'), 'app.cs');
  assert.equal(extractSourceFile('lein exec Main.clj'), 'Main.clj');
  assert.equal(extractSourceFile('v run main.v'), 'main.v');
  assert.equal(extractSourceFile('racket main.rkt'), 'main.rkt');
  assert.equal(extractSourceFile('csi -script main.scm'), 'main.scm');
  assert.equal(extractSourceFile('sbcl --script main.lisp'), 'main.lisp');
  assert.equal(extractSourceFile('sml main.sml'), 'main.sml');
  assert.equal(extractSourceFile('mojo run main.mojo'), 'main.mojo');
  assert.equal(extractSourceFile('pkl eval -f yaml main.pkl -o main.yaml'), 'main.pkl');
  assert.equal(extractSourceFile('crystal main.cr'), 'main.cr');
  assert.equal(extractSourceFile('coffee main.coffee'), 'main.coffee');
  assert.equal(extractSourceFile('osascript main.applescript'), 'main.applescript');
  assert.equal(extractSourceFile('autohotkey main.ahk'), 'main.ahk');
  assert.equal(extractSourceFile('autoit3 main.au3'), 'main.au3');
  assert.equal(extractSourceFile('perl6 main.p6'), 'main.p6');
});

test('extractSourceFile: shell -c/-Command 递归解析（H-02）', () => {
  assert.equal(extractSourceFile('bash -c "cd /tmp && python3 a.py"'), 'a.py');
  assert.equal(extractSourceFile('powershell -Command "node app.js"'), 'app.js');
  assert.equal(extractSourceFile('pwsh -Command "python -u x.py"'), 'x.py');
  assert.equal(extractSourceFile('sh -c "node /tmp/app.js"'), 'app.js');
  assert.equal(extractSourceFile('bash -lc "python3 a.py"'), 'a.py');
  assert.equal(extractSourceFile('cmd.exe /c "python a.py"'), 'a.py');
  assert.equal(extractSourceFile('powershell -NoProfile -Command "node app.js"'), 'app.js');
  assert.equal(extractSourceFile("sh -c 'cd /tmp && python3 a.py'"), 'a.py');
  assert.equal(extractSourceFile('bash -c "python3 -u \\"/tmp/my dir/demo.py\\""'), 'demo.py');
});

test('extractSourceFile: shell -c 里的伪命令串不当作文件名（H-02）', () => {
  assert.equal(extractSourceFile('bash -c "echo foo.py"'), undefined);
  assert.equal(extractSourceFile('bash -c "echo hello"'), undefined);
  assert.equal(extractSourceFile('powershell -Command "Write-Output app.js"'), undefined);
  assert.equal(extractSourceFile('cmd /c "echo C:\\tmp\\a.py"'), undefined);
  assert.equal(extractSourceFile('bash -c'), undefined);
});

function quoteDouble(text) {
  return `"${text.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
}

function nestedShell(depth) {
  let cmd = 'python3 a.py';
  for (let i = 0; i < depth; i++) {
    cmd = `bash -c ${quoteDouble(cmd)}`;
  }
  return cmd;
}

test('extractSourceFile: shell 递归有深度上限（H-02）', () => {
  assert.equal(extractSourceFile(nestedShell(2)), 'a.py');
  assert.equal(extractSourceFile(nestedShell(4)), 'a.py');
  assert.equal(extractSourceFile(nestedShell(10)), undefined);
});

test('extractSourceFile: rt 接解释器但无源码时不记录解释器名（H-03）', () => {
  assert.equal(extractSourceFile('~/.runwatch/rt python -c "print(1)"'), undefined);
  assert.equal(extractSourceFile('~/.runwatch/rt java Main'), undefined);
  assert.equal(extractSourceFile('$HOME/.runwatch/rt node -e "console.log(1)"'), undefined);
  assert.equal(extractSourceFile('~/.runwatch/rt python3 -u "/tmp/x/solve.py"'), 'solve.py');
  assert.equal(extractSourceFile('~/.runwatch/rt ./app'), 'app');
  assert.equal(extractSourceFile('~/.runwatch/rt hello_c'), 'hello_c');
  assert.equal(extractSourceFile('python3 "/tmp/.runwatch/rt" java Main'), undefined);
  assert.equal(extractSourceFile('python3 "/tmp/.runwatch/rt" ./app'), 'app');
});

test('extractSourceFile: 解释器带值选项在 rt 前仍能识别（H-04）', () => {
  assert.equal(extractSourceFile('python -X utf8 "$HOME/.runwatch/rt" a.exe'), 'a.exe');
  assert.equal(extractSourceFile('node --inspect "$HOME/.runwatch/rt" app.js'), 'app.js');
  assert.equal(
    extractSourceFile('python -X utf8 "$HOME/.runwatch/rt" python3 -u solve.py'),
    'solve.py'
  );
  assert.equal(
    extractSourceFile('python -X utf8 solve.py "$HOME/.runwatch/rt" a.exe'),
    'solve.py'
  );
  assert.equal(extractSourceFile('python -u "$HOME/.runwatch/rt" -u solve.py'), 'solve.py');
  assert.equal(extractSourceFile('python -X utf8 "$HOME/.runwatch/rt" python3 -c "print(1)"'), undefined);
});

test('extractSourceFile: 前缀包装命令与重定向（H-05）', () => {
  assert.equal(extractSourceFile('time python3 a.py'), 'a.py');
  assert.equal(extractSourceFile('time -p python3 a.py'), 'a.py');
  assert.equal(extractSourceFile('env FOO=1 python3 a.py'), 'a.py');
  assert.equal(extractSourceFile('env -u FOO python3 a.py'), 'a.py');
  assert.equal(extractSourceFile('env FOO=1 BAR=2 python3 a.py'), 'a.py');
  assert.equal(extractSourceFile('npx tsx main.ts'), 'main.ts');
  assert.equal(extractSourceFile('npx -y tsx main.ts'), 'main.ts');
  assert.equal(extractSourceFile('sudo ./run.sh'), 'run.sh');
  assert.equal(extractSourceFile('sudo -E ./app'), undefined);
  assert.equal(extractSourceFile('sudo -u root python3 a.py'), 'a.py');
  assert.equal(extractSourceFile('nohup python3 a.py'), 'a.py');
  assert.equal(extractSourceFile('command python3 a.py'), 'a.py');
  assert.equal(extractSourceFile('nice -n 10 python3 a.py'), 'a.py');
  assert.equal(extractSourceFile('timeout 5s python3 a.py'), 'a.py');
  assert.equal(extractSourceFile('timeout -s KILL 5s python3 a.py'), 'a.py');
  assert.equal(extractSourceFile('> out.txt python3 a.py'), 'a.py');
  assert.equal(extractSourceFile('2> out.txt python3 a.py'), 'a.py');
  assert.equal(extractSourceFile('python3 a.py > out.txt'), 'a.py');
  assert.equal(extractSourceFile('time ~/.runwatch/rt ./app'), 'app');
  assert.equal(extractSourceFile('env FOO=1 ~/.runwatch/rt python3 a.py'), 'a.py');
});

test('extractSourceFile: 前缀包装改动后 PowerShell/普通命令不回归（H-05）', () => {
  assert.equal(
    extractSourceFile(
      'cd "C:\\Users\\me\\C_Code\\" ; if ($?) { g++ hello.cpp -o hello } ; if ($?) { .\\hello }'
    ),
    'hello.cpp'
  );
  assert.equal(
    extractSourceFile('powershell -ExecutionPolicy ByPass -File "C:\\x\\a.ps1"'),
    'a.ps1'
  );
  assert.equal(extractSourceFile('pwsh -NoProfile -File "C:\\x\\a.ps1"'), 'a.ps1');
  assert.equal(extractSourceFile('git status'), undefined);
  assert.equal(extractSourceFile('vim a.c'), undefined);
  assert.equal(extractSourceFile('cat src/main.ts'), undefined);
  assert.equal(extractSourceFile('grep rt README'), undefined);
  assert.equal(extractSourceFile('git log rt foo'), undefined);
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
