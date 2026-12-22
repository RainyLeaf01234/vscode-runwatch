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

  const ext = vscode.extensions.getExtension('rainyleaf.runwatch');
  if (!ext) {
    throw new Error('runwatch extension not found');
  }
  const api = await ext.activate();
  if (!api || typeof api.getLastResult !== 'function') {
    throw new Error('runwatch API getLastResult missing');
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
}

module.exports = { run };
