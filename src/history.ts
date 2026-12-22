export interface HistoryEntry {
  file: string;
  durationMs: number;
  wallMs: number;
  cpuMs?: number;
  exitCode?: number;
  command?: string;
  ts: number;
}

export interface FileHistory {
  file: string;
  runs: HistoryEntry[];
}

export const MAX_RUNS_PER_FILE = 20;
export const MAX_FILES = 50;

const SOURCE_EXTENSIONS = new Set([
  'c', 'cc', 'cpp', 'cxx', 'c++', 'm', 'mm', 'swift',
  'py', 'js', 'mjs', 'cjs', 'jsx', 'ts', 'tsx',
  'java', 'kt', 'kts', 'scala', 'groovy', 'go', 'rs',
  'rb', 'pl', 'pm', 'php', 'lua', 'r', 'jl', 'cs', 'fs', 'fsx',
  'hs', 'ml', 'mli', 'ex', 'exs', 'erl', 'clj', 'cljs', 'dart', 'zig', 'nim',
  'd', 'f', 'f90', 'f95', 'pas', 'pp', 'sh', 'bash', 'zsh', 'fish',
  'asm', 's', 'v', 'sv', 'sql', 'ps1', 'bat', 'cmd',
]);

const RUNNERS = new Set([
  'python', 'node', 'nodejs', 'ruby', 'perl', 'swift', 'swiftc', 'java', 'javac',
  'gcc', 'g++', 'cc', 'c++', 'clang', 'clang++', 'rustc', 'go', 'bash', 'sh', 'zsh', 'fish',
  'lua', 'php', 'rscript', 'julia', 'kotlinc', 'scalac', 'dart', 'deno', 'bun', 'ts-node', 'tsx', 'tsc',
  'ghc', 'runhaskell', 'ocaml', 'erl', 'escript', 'elixir', 'clojure', 'fpc', 'dmd', 'ldc2', 'zig', 'nim',
]);

function splitSegments(command: string): string[][] {
  const segments: string[][] = [];
  let words: string[] = [];
  let current = '';
  let started = false;
  let quote: '"' | "'" | undefined;

  const flushWord = () => {
    if (started) {
      words.push(current);
      current = '';
      started = false;
    }
  };
  const flushSegment = () => {
    flushWord();
    if (words.length > 0) {
      segments.push(words);
      words = [];
    }
  };

  for (let i = 0; i < command.length; i++) {
    const ch = command[i];
    if (quote !== undefined) {
      if (ch === quote) {
        quote = undefined;
      } else if (ch === '\\' && quote === '"' && i + 1 < command.length) {
        current += command[++i];
      } else {
        current += ch;
      }
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      started = true;
      continue;
    }
    if (ch === '\\' && i + 1 < command.length) {
      current += command[++i];
      started = true;
      continue;
    }
    if (ch === ' ' || ch === '\t' || ch === '\r') {
      flushWord();
      continue;
    }
    if (
      ch === '\n' ||
      ch === ';' ||
      ch === '|' ||
      ch === '&' ||
      ch === '(' ||
      ch === ')' ||
      ch === '<' ||
      ch === '>'
    ) {
      flushSegment();
      continue;
    }
    current += ch;
    started = true;
  }
  flushSegment();
  return segments;
}

function baseName(token: string): string {
  const trimmed = token.replace(/[/\\]+$/, '');
  const idx = Math.max(trimmed.lastIndexOf('/'), trimmed.lastIndexOf('\\'));
  return idx >= 0 ? trimmed.slice(idx + 1) : trimmed;
}

function isRtWrapper(token: string): boolean {
  return token.endsWith('/.runwatch/rt') || token.endsWith('\\.runwatch\\rt');
}

function sourceBaseName(token: string): string | undefined {
  if (token === '' || token.startsWith('-')) {
    return undefined;
  }
  if (token.endsWith('/') || token.endsWith('\\')) {
    return undefined;
  }
  const base = baseName(token);
  const dot = base.lastIndexOf('.');
  if (dot > 0 && SOURCE_EXTENSIONS.has(base.slice(dot + 1).toLowerCase())) {
    return base;
  }
  return undefined;
}

function isRunner(base: string): boolean {
  const lower = base.toLowerCase();
  if (RUNNERS.has(lower)) {
    return true;
  }
  return RUNNERS.has(lower.replace(/[-.]?\d+(\.\d+)*$/, ''));
}

function sourceInArgs(words: string[]): string | undefined {
  for (const word of words) {
    const base = sourceBaseName(word);
    if (base !== undefined) {
      return base;
    }
  }
  return undefined;
}

export function extractSourceFile(command: string | undefined): string | undefined {
  if (command === undefined) {
    return undefined;
  }
  let rtTarget: string | undefined;
  for (const segment of splitSegments(command)) {
    let idx = 0;
    while (idx < segment.length && /^[A-Za-z_][A-Za-z0-9_]*=/.test(segment[idx])) {
      idx++;
    }
    if (idx >= segment.length) {
      continue;
    }
    const first = segment[idx];
    if (isRtWrapper(first)) {
      let j = idx + 1;
      while (j < segment.length && segment[j].startsWith('-')) {
        j++;
      }
      if (j >= segment.length) {
        continue;
      }
      const target = segment[j];
      if (isRunner(baseName(target))) {
        const src = sourceInArgs(segment.slice(j + 1));
        if (src !== undefined) {
          return src;
        }
      }
      if (rtTarget === undefined) {
        rtTarget = baseName(target);
      }
      continue;
    }
    if (isRunner(baseName(first))) {
      const src = sourceInArgs(segment.slice(idx + 1));
      if (src !== undefined) {
        return src;
      }
      continue;
    }
    const direct = sourceBaseName(first);
    if (direct !== undefined) {
      return direct;
    }
  }
  return rtTarget;
}

export class RunHistory {
  private readonly files = new Map<string, HistoryEntry[]>();

  add(entry: HistoryEntry): void {
    let runs = this.files.get(entry.file);
    if (runs === undefined) {
      runs = [];
      this.files.set(entry.file, runs);
    }
    runs.push({ ...entry });
    if (runs.length > MAX_RUNS_PER_FILE) {
      runs.splice(0, runs.length - MAX_RUNS_PER_FILE);
    }
    this.trimFiles();
  }

  private trimFiles(): void {
    while (this.files.size > MAX_FILES) {
      let oldestFile: string | undefined;
      let oldestTs = Infinity;
      for (const [file, runs] of this.files) {
        let latestTs = -Infinity;
        for (const run of runs) {
          latestTs = Math.max(latestTs, run.ts);
        }
        if (latestTs < oldestTs) {
          oldestTs = latestTs;
          oldestFile = file;
        }
      }
      if (oldestFile === undefined) {
        break;
      }
      this.files.delete(oldestFile);
    }
  }

  groups(): FileHistory[] {
    const groups: FileHistory[] = [];
    for (const [file, runs] of this.files) {
      const sorted = runs
        .slice()
        .sort((a, b) => b.ts - a.ts)
        .map((run) => ({ ...run }));
      groups.push({ file, runs: sorted });
    }
    groups.sort((a, b) => {
      const diff = (b.runs[0]?.ts ?? 0) - (a.runs[0]?.ts ?? 0);
      return diff !== 0 ? diff : a.file.localeCompare(b.file);
    });
    return groups;
  }
}
