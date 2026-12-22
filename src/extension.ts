import * as path from 'node:path';
import * as vscode from 'vscode';
import { RunTimer } from './timer';
import { formatHistoryMeta, formatStatusText, formatTooltip, TooltipInfo } from './format';
import { CpuResult } from './cpu';
import { extractSourceFile, FileHistory, HistoryEntry, RunHistory } from './history';
import { RUNWATCH_DIR, consumeCpuResult, ensureHelper } from './helper';
import { isUnsupportedWindowsShell } from './onboarding';

const LEGACY_HISTORY_KEY = 'runwatch.history';
const SHOW_HISTORY_COMMAND = 'runwatch.showHistory';
const ONBOARDED_CODE_RUNNER_KEY = 'runwatch.onboarded.codeRunner';
const ONBOARDED_SHELL_KEY = 'runwatch.onboarded.shell';
const WAITING_TOOLTIP = 'RunWatch：等待运行命令\n点击查看运行记录';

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
  try {
    const shellPid = await terminal.processId;
    if (shellPid === undefined) {
      return undefined;
    }
    return consumeCpuResult(RUNWATCH_DIR, shellPid, startMs, endMs);
  } catch {
    return undefined;
  }
}

function promptOnce(
  context: vscode.ExtensionContext,
  key: string,
  action: () => void
): void {
  if (context.globalState.get<boolean>(key)) {
    return;
  }
  void Promise.resolve(context.globalState.update(key, true)).catch(() => {
    // 记录已提示失败不影响主流程
  });
  action();
}

function checkOnboarding(context: vscode.ExtensionContext): void {
  const codeRunner = vscode.extensions.getExtension('formulahendry.code-runner');
  const runInTerminal = vscode.workspace
    .getConfiguration('code-runner')
    .get<boolean>('runInTerminal');
  if (codeRunner && runInTerminal !== true) {
    promptOnce(context, ONBOARDED_CODE_RUNNER_KEY, () => {
      void vscode.window
        .showWarningMessage(
          'RunWatch：Code Runner 默认在“输出”面板运行，需要在集成终端运行才能计时。',
          '设为 true'
        )
        .then((choice) => {
          if (choice === '设为 true') {
            return vscode.workspace
              .getConfiguration('code-runner')
              .update('runInTerminal', true, vscode.ConfigurationTarget.Global);
          }
          return undefined;
        }, () => undefined);
    });
  }
  if (isUnsupportedWindowsShell(process.platform, vscode.env.shell)) {
    promptOnce(context, ONBOARDED_SHELL_KEY, () => {
      void vscode.window
        .showWarningMessage(
          'RunWatch：Windows PowerShell 5.1 和 cmd 不支持终端 Shell Integration，无法计时。请安装 PowerShell 7 并设为默认终端，或改用 Git Bash。',
          '选择默认终端'
        )
        .then((choice) => {
          if (choice === '选择默认终端') {
            return vscode.commands.executeCommand('workbench.action.terminal.selectDefaultShell');
          }
          return undefined;
        }, () => undefined);
    });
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
  statusItem.text = '$(watch)';
  statusItem.tooltip = WAITING_TOOLTIP;
  statusItem.show();
  checkOnboarding(context);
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
      const eventWallMs = timer.end(event.execution);
      if (eventWallMs === undefined) {
        return;
      }
      const command = event.execution.commandLine?.value;
      const file = extractSourceFile(command);
      if (file === undefined) {
        return;
      }
      const seq = ++updateSeq;
      const endMs = Date.now();
      const cpu = await readCpuResultForExecution(
        event.terminal,
        startEpoch.get(event.execution),
        endMs
      );
      const wallMs = cpu !== undefined ? cpu.wallMs : eventWallMs;
      const durationMs = cpu !== undefined ? cpu.cpuMs : eventWallMs;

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
