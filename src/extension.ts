import * as fs from 'node:fs';
import * as path from 'node:path';
import * as vscode from 'vscode';
import { RunTimer } from './timer';
import { formatHistoryMeta, formatStatusText, formatTooltip, TooltipInfo } from './format';
import { CpuResult, readCpuResult } from './cpu';
import { extractSourceFile, FileHistory, HistoryEntry, RunHistory } from './history';
import { RUNWATCH_DIR, ensureHelper, resultPath } from './helper';

const LEGACY_HISTORY_KEY = 'runwatch.history';
const SHOW_HISTORY_COMMAND = 'runwatch.showHistory';

export interface RunRecord {
  durationMs: number;
  wallMs: number;
  cpuMs: number | undefined;
  command: string | undefined;
  exitCode: number | undefined;
}

export interface RunTimerApi {
  getLastResult(): RunRecord | undefined;
  getHistory(): FileHistory[];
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

function renderStatusItem(statusItem: vscode.StatusBarItem, info: TooltipInfo): void {
  statusItem.text = formatStatusText(info.durationMs, info.exitCode);
  statusItem.tooltip = `${formatTooltip(info)}\n点击查看运行记录`;
  statusItem.show();
}

function buildHistoryItems(groups: FileHistory[], now: number): vscode.QuickPickItem[] {
  const items: vscode.QuickPickItem[] = [];
  for (const group of groups) {
    items.push({
      label: `${group.file}（${group.runs.length} 次）`,
      kind: vscode.QuickPickItemKind.Separator,
    });
    for (const run of group.runs) {
      items.push({
        label: formatStatusText(run.durationMs, run.exitCode),
        description: formatHistoryMeta(run, now),
      });
    }
  }
  return items;
}

async function showHistory(history: RunHistory): Promise<void> {
  const groups = history.groups();
  if (groups.length === 0) {
    await vscode.window.showInformationMessage('RunWatch：还没有运行记录');
    return;
  }
  const totalRuns = groups.reduce((sum, group) => sum + group.runs.length, 0);
  await vscode.window.showQuickPick(buildHistoryItems(groups, Date.now()), {
    title: 'RunWatch 运行记录',
    placeHolder: `共 ${totalRuns} 次记录，按文件名分组，最新在前`,
    matchOnDescription: true,
  });
}

export function activate(context: vscode.ExtensionContext): RunTimerApi {
  ensureHelper(context.asAbsolutePath(path.join('helper', 'rt')));
  const timer = new RunTimer();
  const history = new RunHistory();
  if (context.globalState.get(LEGACY_HISTORY_KEY) !== undefined) {
    void Promise.resolve(context.globalState.update(LEGACY_HISTORY_KEY, undefined)).catch(
      () => {
        // 清理旧版遗留记录失败不影响使用
      }
    );
  }
  const startEpoch = new WeakMap<object, number>();
  const statusItem = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 100);
  statusItem.name = 'RunWatch';
  statusItem.command = SHOW_HISTORY_COMMAND;
  let lastResult: RunRecord | undefined;
  let updateSeq = 0;

  context.subscriptions.push(
    statusItem,
    vscode.commands.registerCommand(SHOW_HISTORY_COMMAND, () => showHistory(history)),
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
      const command = event.execution.commandLine?.value;
      const durationMs = cpu !== undefined ? cpu.cpuMs : wallMs;

      const file = extractSourceFile(command);
      if (file !== undefined) {
        const entry: HistoryEntry = { file, durationMs, wallMs, ts: endMs };
        if (cpu !== undefined) {
          entry.cpuMs = cpu.cpuMs;
        }
        if (event.exitCode !== undefined) {
          entry.exitCode = event.exitCode;
        }
        if (command !== undefined) {
          entry.command = command;
        }
        history.add(entry);
      }

      if (seq !== updateSeq) {
        return;
      }
      lastResult = {
        durationMs,
        wallMs,
        cpuMs: cpu?.cpuMs,
        command,
        exitCode: event.exitCode,
      };
      renderStatusItem(statusItem, lastResult);
    })
  );

  return {
    getLastResult: () => lastResult,
    getHistory: () => history.groups(),
  };
}
