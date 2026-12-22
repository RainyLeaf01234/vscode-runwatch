import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { CpuResult, readCpuResult } from './cpu';

export const RUNWATCH_DIR = path.join(os.homedir(), '.runwatch');

// 新命名 result-<ppid>-<child pid>.json，兼容旧命名 result-<ppid>.json
const RESULT_FILE_RE = /^result-(\d+)(?:-(\d+))?\.json$/;
const STALE_RESULT_MS = 60 * 60 * 1000;

export function resultPath(dir: string, shellPid: number, childPid: number): string {
  return path.join(dir, `result-${shellPid}-${childPid}.json`);
}

interface ParsedResult extends CpuResult {
  ts: number;
}

function removeQuietly(file: string): void {
  try {
    fs.rmSync(file, { force: true });
  } catch {
    // 清理失败不影响显示
  }
}

function readResultFile(
  file: string,
  shellPid: number,
  startMs: number,
  endMs: number
): ParsedResult | undefined {
  try {
    const raw = fs.readFileSync(file, 'utf8');
    const result = readCpuResult(raw, shellPid, startMs, endMs);
    if (result === undefined) {
      return undefined;
    }
    const data = JSON.parse(raw) as { ts: number };
    return { cpuMs: result.cpuMs, wallMs: result.wallMs, ts: data.ts };
  } catch {
    return undefined;
  }
}

export function consumeCpuResult(
  dir: string,
  shellPid: number,
  startMs: number,
  endMs: number,
  scanOthers: boolean = true
): CpuResult | undefined {
  let names: string[];
  try {
    names = fs.readdirSync(dir);
  } catch {
    return undefined;
  }

  let best: (ParsedResult & { file: string; name: string }) | undefined;
  for (const name of names) {
    const match = RESULT_FILE_RE.exec(name);
    if (match === null) {
      continue;
    }
    const ownPrefix = Number(match[1]) === shellPid;
    if (!ownPrefix && !scanOthers) {
      continue;
    }
    const file = path.join(dir, name);
    const parsed = readResultFile(file, shellPid, startMs, endMs);
    if (ownPrefix) {
      // 本 shell 前缀的结果无论有效与否都清理，避免旧结果残留
      removeQuietly(file);
      if (parsed === undefined) {
        continue;
      }
    } else if (parsed === undefined) {
      // 其它 shell 的无效/不在窗口内的结果留给 cleanupStaleResults
      continue;
    }
    if (
      best === undefined ||
      parsed.ts > best.ts ||
      (parsed.ts === best.ts && name > best.name)
    ) {
      best = { ...parsed, file, name };
    }
  }

  if (best === undefined) {
    return undefined;
  }
  removeQuietly(best.file);
  return { cpuMs: best.cpuMs, wallMs: best.wallMs };
}

function cleanupStaleResults(dir: string, now: number): void {
  let names: string[];
  try {
    names = fs.readdirSync(dir);
  } catch {
    return;
  }
  for (const name of names) {
    if (!RESULT_FILE_RE.test(name)) {
      continue;
    }
    const file = path.join(dir, name);
    try {
      if (now - fs.statSync(file).mtimeMs > STALE_RESULT_MS) {
        fs.rmSync(file, { force: true });
      }
    } catch {
      // 清理失败不影响使用
    }
  }
}

export function ensureHelper(sourcePath: string, dir: string = RUNWATCH_DIR): void {
  try {
    fs.mkdirSync(dir, { recursive: true });
    const target = path.join(dir, 'rt');
    const content = fs.readFileSync(sourcePath, 'utf8');
    let same = false;
    try {
      same = fs.readFileSync(target, 'utf8') === content;
    } catch {
      same = false;
    }
    if (!same) {
      const tmp = `${target}.tmp`;
      fs.writeFileSync(tmp, content, { mode: 0o755 });
      try {
        fs.chmodSync(tmp, 0o755);
      } catch {
        // Windows 上 chmod 可能不受支持，不应阻止部署
      }
      fs.renameSync(tmp, target);
    } else {
      try {
        fs.chmodSync(target, 0o755);
      } catch {
        // Windows 上 chmod 可能不受支持，忽略即可
      }
    }
    cleanupStaleResults(dir, Date.now());
  } catch {
    // 部署失败时扩展自动退回墙钟计时
  }
}
