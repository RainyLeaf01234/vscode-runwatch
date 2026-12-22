export function formatDuration(ms: number): string {
  const rounded = Math.max(0, Math.round(ms));
  return `${rounded} ms`;
}

export function formatStatusText(durationMs: number, exitCode: number | undefined): string {
  const icon = exitCode !== undefined && exitCode !== 0 ? '$(error)' : '$(watch)';
  return `${icon} ${formatDuration(durationMs)}`;
}

export interface TooltipInfo {
  durationMs: number;
  wallMs: number;
  cpuMs?: number;
  command?: string;
  exitCode?: number;
}

export function formatTooltip(info: TooltipInfo): string {
  const lines: string[] = [];
  if (info.cpuMs !== undefined) {
    lines.push(`运行耗时 ${formatDuration(info.cpuMs)}（CPU）`);
    lines.push(`实际耗时：${formatDuration(info.wallMs)}`);
  } else {
    lines.push(`运行耗时 ${formatDuration(info.durationMs)}`);
  }
  if (info.command !== undefined) {
    lines.push(`命令：${info.command}`);
  }
  if (info.exitCode !== undefined) {
    lines.push(`退出码：${info.exitCode}`);
  }
  return lines.join('\n');
}

export interface HistoryMetaInfo {
  ts: number;
  wallMs: number;
  cpuMs?: number;
  exitCode?: number;
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

export function formatClock(ts: number, now: number = Date.now()): string {
  const d = new Date(ts);
  const time = `${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}`;
  const n = new Date(now);
  if (d.getFullYear() !== n.getFullYear()) {
    return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())} ${time}`;
  }
  if (d.getMonth() !== n.getMonth() || d.getDate() !== n.getDate()) {
    return `${pad2(d.getMonth() + 1)}-${pad2(d.getDate())} ${time}`;
  }
  return time;
}

export function formatHistoryMeta(info: HistoryMetaInfo, now: number = Date.now()): string {
  const parts = [formatClock(info.ts, now)];
  if (info.cpuMs !== undefined) {
    parts.push('CPU');
  }
  parts.push(`实际 ${formatDuration(info.wallMs)}`);
  if (info.exitCode !== undefined && info.exitCode !== 0) {
    parts.push(`退出码 ${info.exitCode}`);
  }
  return parts.join(' · ');
}
