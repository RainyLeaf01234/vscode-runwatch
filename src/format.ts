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
