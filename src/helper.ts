import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

export const RUNWATCH_DIR = path.join(os.homedir(), '.runwatch');

export function resultPath(dir: string, shellPid: number): string {
  return path.join(dir, `result-${shellPid}.json`);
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
      fs.chmodSync(tmp, 0o755);
      fs.renameSync(tmp, target);
    } else {
      fs.chmodSync(target, 0o755);
    }
  } catch {
    // 部署失败时扩展自动退回墙钟计时
  }
}
