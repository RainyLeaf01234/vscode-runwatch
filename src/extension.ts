import * as fs from 'node:fs';
import * as path from 'node:path';
import * as vscode from 'vscode';
import { RunTimer } from './timer';
import { formatStatusText, formatTooltip } from './format';
import { CpuResult, readCpuResult } from './cpu';
import { RUNWATCH_DIR, ensureHelper, resultPath } from './helper';

export interface RunRecord {
  durationMs: number;
  wallMs: number;
  cpuMs: number | undefined;
  command: string | undefined;
  exitCode: number | undefined;
}

export interface RunTimerApi {
  getLastResult(): RunRecord | undefined;
}

async function readCpuResultForExecution(
  terminal: vscode.Terminal,
  startMs: number | undefined,
  endMs: number
): Promise<CpuResult | undefined> {
  if (startMs === undefined) {
    return undefined;
  }
  let file: string | undefined;
  try {
    const shellPid = await terminal.processId;
    if (shellPid === undefined) {
      return undefined;
    }
    file = resultPath(RUNWATCH_DIR, shellPid);
    return readCpuResult(fs.readFileSync(file, 'utf8'), shellPid, startMs, endMs);
  } catch {
    return undefined;
  } finally {
    if (file !== undefined) {
      try {
        fs.rmSync(file, { force: true });
      } catch {
        // 清理失败不影响显示
      }
    }
  }
}

export function activate(context: vscode.ExtensionContext): RunTimerApi {
  ensureHelper(context.asAbsolutePath(path.join('helper', 'rt')));
  const timer = new RunTimer();
  const startEpoch = new WeakMap<object, number>();
  const statusItem = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 100);
  statusItem.name = 'RunWatch';
  let lastResult: RunRecord | undefined;
  let updateSeq = 0;

  context.subscriptions.push(
    statusItem,
    vscode.window.onDidStartTerminalShellExecution((event) => {
      startEpoch.set(event.execution, Date.now());
      timer.start(event.execution);
    }),
    vscode.window.onDidEndTerminalShellExecution(async (event) => {
      const wallMs = timer.end(event.execution);
      if (wallMs === undefined) {
        return;
      }
      const seq = ++updateSeq;
      const endMs = Date.now();
      const cpu = await readCpuResultForExecution(event.terminal, startEpoch.get(event.execution), endMs);
      if (seq !== updateSeq) {
        return;
      }
      const command = event.execution.commandLine?.value;
      const durationMs = cpu !== undefined ? cpu.cpuMs : wallMs;
      lastResult = {
        durationMs,
        wallMs,
        cpuMs: cpu?.cpuMs,
        command,
        exitCode: event.exitCode,
      };
      statusItem.text = formatStatusText(durationMs, event.exitCode);
      statusItem.tooltip = formatTooltip({
        durationMs,
        wallMs,
        cpuMs: cpu?.cpuMs,
        command,
        exitCode: event.exitCode,
      });
      statusItem.show();
    })
  );

  return { getLastResult: () => lastResult };
}

export function deactivate(): void {}
