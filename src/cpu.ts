export interface CpuResult {
  cpuMs: number;
  wallMs: number;
}

const TIME_SLACK_MS = 1000;

export function readCpuResult(
  raw: string,
  expectedPpid: number,
  startMs: number,
  endMs: number
): CpuResult | undefined {
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return undefined;
  }
  if (typeof data !== 'object' || data === null) {
    return undefined;
  }
  const r = data as Record<string, unknown>;
  if (r.ppid !== expectedPpid) {
    return undefined;
  }
  const { cpuMs, wallMs, ts } = r;
  if (
    typeof cpuMs !== 'number' ||
    typeof wallMs !== 'number' ||
    typeof ts !== 'number' ||
    !Number.isFinite(cpuMs) ||
    !Number.isFinite(wallMs) ||
    !Number.isFinite(ts) ||
    cpuMs < 0 ||
    wallMs < 0
  ) {
    return undefined;
  }
  const tsMs = ts * 1000;
  if (tsMs < startMs - TIME_SLACK_MS || tsMs > endMs + TIME_SLACK_MS) {
    return undefined;
  }
  return { cpuMs, wallMs };
}
