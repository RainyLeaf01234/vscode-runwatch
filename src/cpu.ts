export interface CpuResult {
  cpuMs: number;
  wallMs: number;
}

export const START_SLACK_MS = 100;
export const TIME_SLACK_MS = 500;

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
  const ancestors = Array.isArray(r.ancestors) ? r.ancestors : [];
  if (r.ppid !== expectedPpid && !ancestors.includes(expectedPpid)) {
    return undefined;
  }
  const { cpuMs, wallMs, startTs, ts } = r;
  if (
    typeof cpuMs !== 'number' ||
    typeof wallMs !== 'number' ||
    typeof startTs !== 'number' ||
    typeof ts !== 'number' ||
    !Number.isFinite(cpuMs) ||
    !Number.isFinite(wallMs) ||
    !Number.isFinite(startTs) ||
    !Number.isFinite(ts) ||
    cpuMs < 0 ||
    wallMs < 0 ||
    startTs < 0 ||
    ts < 0
  ) {
    return undefined;
  }
  const startTsMs = startTs * 1000;
  const tsMs = ts * 1000;
  if (
    startTsMs < startMs - START_SLACK_MS ||
    startTsMs > endMs + START_SLACK_MS
  ) {
    return undefined;
  }
  if (tsMs < startMs - TIME_SLACK_MS || tsMs > endMs + TIME_SLACK_MS) {
    return undefined;
  }
  return { cpuMs, wallMs };
}
