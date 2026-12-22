const vscode = require('vscode');

const scenarios = [
  { file: 'hello_c.c', exitCode: 0, expectCpu: true, maxMs: 300 },
  { file: 'hello_cpp.cpp', exitCode: 0, expectCpu: true, maxMs: 300 },
  { file: 'hello_js.js', exitCode: 0 },
  { file: 'fail.js', exitCode: 4, minMs: 190 },
  { file: 'slow_test.cpp', exitCode: 3, expectCpu: true, maxMs: 300, wallMinMs: 780 },
  { file: 'hello_py.py', exitCode: 0 },
  { file: 'hello_rb.rb', exitCode: 0 },
  { file: 'hello_pl.pl', exitCode: 0 },
  { file: 'hello_swift.swift', exitCode: 0 },
  // 缓存命中：二进制比源码新，跳过编译
  { file: 'hello_c.c', exitCode: 0, expectCpu: true, maxMs: 300, wallMaxMs: 200 },
  { file: 'hello_cpp.cpp', exitCode: 0, expectCpu: true, maxMs: 300, wallMaxMs: 200 },
  { file: 'slow_test.cpp', exitCode: 3, expectCpu: true, maxMs: 300, wallMinMs: 780, wallMaxMs: 1800 },
  // 交互输入：3.5 秒后才喂输入，CPU 时间不应包含等待
  {
    file: 'echo_input.c',
    exitCode: 0,
    expectCpu: true,
    maxMs: 500,
    wallMinMs: 2500,
    input: { delayMs: 3500, text: '21' },
  },
];

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function mentionRegex(file) {
  const escaped = file.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp('\\b' + escaped + '\\b');
}

async function waitForResult(api, accept, timeoutMs, previous) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const result = api.getLastResult();
    if (result && result !== previous && accept(result)) {
      return result;
    }
    await sleep(100);
  }
  throw new Error('timed out waiting for runwatch result');
}

async function runFile(folder, name) {
  const fileUri = vscode.Uri.joinPath(folder.uri, name);
  const doc = await vscode.workspace.openTextDocument(fileUri);
  await vscode.window.showTextDocument(doc);
  await vscode.commands.executeCommand('code-runner.run');
}

async function run() {
  const folder = vscode.workspace.workspaceFolders[0];

  const ext = vscode.extensions.getExtension('rainleaf.runwatch');
  if (!ext) {
    throw new Error('runwatch extension not found');
  }
  const api = await ext.activate();
  if (!api || typeof api.getLastResult !== 'function') {
    throw new Error('runwatch API getLastResult missing');
  }

  if (process.env.RUNWATCH_E2E_PHASE === 'empty') {
    const groups = api.getHistory();
    if (!Array.isArray(groups) || groups.length !== 0) {
      throw new Error(
        `history: expected no records after restart, got ${JSON.stringify(groups)}`
      );
    }
    if (api.getLastResult() !== undefined) {
      throw new Error('history: last result should not survive restart');
    }
    console.log('E2E_EMPTY_OK');
    return;
  }

  for (const scenario of scenarios) {
    const previous = api.getLastResult();
    await runFile(folder, scenario.file);
    if (scenario.input) {
      await sleep(200);
      const term = vscode.window.terminals.find((t) => t.name === 'Code');
      if (!term) {
        throw new Error('Code Runner terminal "Code" not found');
      }
      await sleep(scenario.input.delayMs);
      term.sendText(scenario.input.text);
    }
    const pattern = mentionRegex(scenario.file);
    const result = await waitForResult(
      api,
      (r) => typeof r.command === 'string' && pattern.test(r.command),
      40000,
      previous
    );
    console.log('E2E_RESULT ' + scenario.file + ' ' + JSON.stringify(result));

    if (result.exitCode !== scenario.exitCode) {
      throw new Error(
        `${scenario.file}: unexpected exitCode ${result.exitCode}, want ${scenario.exitCode}`
      );
    }
    if (scenario.expectCpu) {
      if (typeof result.cpuMs !== 'number') {
        throw new Error(`${scenario.file}: expected cpuMs, got ${result.cpuMs}`);
      }
      if (result.durationMs !== result.cpuMs) {
        throw new Error(
          `${scenario.file}: durationMs ${result.durationMs} should equal cpuMs ${result.cpuMs}`
        );
      }
    } else if (result.cpuMs !== undefined) {
      throw new Error(`${scenario.file}: unexpected cpuMs ${result.cpuMs}`);
    }
    if (typeof result.durationMs !== 'number' || result.durationMs <= 0) {
      throw new Error(`${scenario.file}: bad duration ${result.durationMs}`);
    }
    if (scenario.minMs !== undefined && result.durationMs < scenario.minMs) {
      throw new Error(
        `${scenario.file}: duration ${result.durationMs} below expected minimum ${scenario.minMs}`
      );
    }
    if (scenario.maxMs !== undefined && result.durationMs > scenario.maxMs) {
      throw new Error(
        `${scenario.file}: duration ${result.durationMs} above expected maximum ${scenario.maxMs}`
      );
    }
    if (typeof result.wallMs !== 'number' || result.wallMs <= 0) {
      throw new Error(`${scenario.file}: bad wallMs ${result.wallMs}`);
    }
    if (scenario.wallMinMs !== undefined && result.wallMs < scenario.wallMinMs) {
      throw new Error(
        `${scenario.file}: wallMs ${result.wallMs} below expected minimum ${scenario.wallMinMs}`
      );
    }
    if (scenario.wallMaxMs !== undefined && result.wallMs > scenario.wallMaxMs) {
      throw new Error(
        `${scenario.file}: wallMs ${result.wallMs} above expected maximum ${scenario.wallMaxMs}`
      );
    }
  }

  verifyHistory(api.getHistory());
}

function verifyHistory(groups) {
  if (!Array.isArray(groups)) {
    throw new Error('history: getHistory() should return an array');
  }
  const byFile = new Map(groups.map((g) => [g.file, g.runs]));
  const expectedCounts = new Map([
    ['hello_c.c', 2],
    ['hello_cpp.cpp', 2],
    ['slow_test.cpp', 2],
    ['hello_js.js', 1],
    ['fail.js', 1],
    ['hello_py.py', 1],
    ['hello_rb.rb', 1],
    ['hello_pl.pl', 1],
    ['hello_swift.swift', 1],
    ['echo_input.c', 1],
  ]);
  if (groups.length !== expectedCounts.size) {
    throw new Error(
      `history: expected ${expectedCounts.size} groups, got ${groups.length}: ${groups
        .map((g) => g.file)
        .join(', ')}`
    );
  }
  for (const [file, count] of expectedCounts) {
    const runs = byFile.get(file);
    if (!runs) {
      throw new Error(`history: missing group ${file}`);
    }
    if (runs.length !== count) {
      throw new Error(`history: ${file} expected ${count} runs, got ${runs.length}`);
    }
    for (let i = 1; i < runs.length; i++) {
      if (runs[i - 1].ts < runs[i].ts) {
        throw new Error(`history: ${file} runs should be newest first`);
      }
    }
  }
  for (const run of byFile.get('hello_c.c')) {
    if (typeof run.cpuMs !== 'number' || run.durationMs !== run.cpuMs) {
      throw new Error(`history: hello_c.c run should have CPU time: ${JSON.stringify(run)}`);
    }
  }
  for (const run of byFile.get('slow_test.cpp')) {
    if (run.exitCode !== 3 || run.wallMs < 780) {
      throw new Error(`history: bad slow_test.cpp run: ${JSON.stringify(run)}`);
    }
  }
  const pyRun = byFile.get('hello_py.py')[0];
  if (pyRun.cpuMs !== undefined || pyRun.durationMs !== pyRun.wallMs) {
    throw new Error(`history: hello_py.py should be wall-clock only: ${JSON.stringify(pyRun)}`);
  }
  if (groups[0].file !== 'echo_input.c') {
    throw new Error(`history: expected newest group echo_input.c, got ${groups[0].file}`);
  }
  for (let i = 1; i < groups.length; i++) {
    if (groups[i - 1].runs[0].ts < groups[i].runs[0].ts) {
      throw new Error('history: groups should be sorted by latest run');
    }
  }
}

module.exports = { run };
