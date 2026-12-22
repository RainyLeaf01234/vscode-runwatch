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
  'rb', 'pl', 'pm', 'php', 'lua', 'r', 'jl', 'cs', 'csx', 'fs', 'fsx',
  'hs', 'ml', 'mli', 'ex', 'exs', 'erl', 'clj', 'cljs', 'dart', 'zig', 'nim',
  'd', 'f', 'f77', 'f90', 'f95', 'f03', 'f08', 'for', 'pas', 'pp', 'sh', 'bash', 'zsh', 'fish',
  'asm', 's', 'v', 'sv', 'sql', 'ps1', 'bat', 'cmd',
  'vbs', 'wsf', 'p6', 'pl6', 'pm6', 'coffee', 'cr',
  'applescript', 'scpt', 'rkt', 'scm', 'ss', 'ahk', 'au3',
  'lisp', 'lsp', 'sml', 'mojo', 'pkl',
]);

const RUNNERS = new Set([
  'python', 'node', 'nodejs', 'ruby', 'perl', 'perl6', 'swift', 'swiftc', 'java', 'javac',
  'gcc', 'g++', 'cc', 'c++', 'clang', 'clang++', 'rustc', 'go', 'bash', 'sh', 'zsh', 'fish',
  'lua', 'php', 'rscript', 'julia', 'kotlinc', 'scalac', 'dart', 'deno', 'bun', 'ts-node', 'tsx', 'tsc',
  'ghc', 'runhaskell', 'runghc', 'ocaml', 'erl', 'escript', 'elixir', 'clojure', 'fpc', 'dmd', 'ldc2', 'zig', 'nim',
  'py', 'pwsh', 'powershell', 'cmd',
  'fsi', 'scriptcs', 'csc', 'dotnet', 'gfortran', 'scala', 'groovy', 'cscript',
  'lein', 'v', 'racket', 'csi', 'sbcl', 'sml', 'mojo', 'pkl',
  'crystal', 'coffee', 'osascript', 'autohotkey', 'autoit3',
]);

function splitSegments(command: string, windowsSyntax: boolean): string[][] {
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

  const skipRedirection = (start: number): number => {
    let j = start;
    while (j + 1 < command.length && /[<>&]/.test(command[j + 1])) {
      j++;
    }
    while (j + 1 < command.length && /[ \t\r]/.test(command[j + 1])) {
      j++;
    }
    let targetQuote: '"' | "'" | undefined;
    while (j + 1 < command.length) {
      const next = command[j + 1];
      if (targetQuote !== undefined) {
        if (next === targetQuote) {
          targetQuote = undefined;
        } else if (
          !windowsSyntax &&
          targetQuote === '"' &&
          next === '\\' &&
          j + 2 < command.length &&
          /["\\$`]/.test(command[j + 2])
        ) {
          j++;
        }
        j++;
        continue;
      }
      if (next === '"' || next === "'") {
        targetQuote = next;
        j++;
        continue;
      }
      if (/[\s;|&()<>]/.test(next)) {
        break;
      }
      j++;
    }
    return j;
  };

  for (let i = 0; i < command.length; i++) {
    const ch = command[i];
    if (quote !== undefined) {
      if (ch === quote) {
        quote = undefined;
      } else if (!windowsSyntax && ch === '\\' && quote === '"' && i + 1 < command.length) {
        const next = command[i + 1];
        if (next === '"' || next === '\\' || next === '$' || next === '`') {
          current += next;
          i++;
        } else {
          current += ch;
        }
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
    if (!windowsSyntax && ch === '\\' && i + 1 < command.length) {
      const next = command[i + 1];
      if (/[\s"'$`;&|()<>]/.test(next)) {
        current += next;
        i++;
      } else {
        current += ch;
      }
      started = true;
      continue;
    }
    if (ch === ' ' || ch === '\t' || ch === '\r') {
      flushWord();
      continue;
    }
    if (ch === '<' || ch === '>') {
      flushSegment();
      i = skipRedirection(i);
      continue;
    }
    if (ch === '&' && command[i + 1] === '>') {
      flushSegment();
      i = skipRedirection(i + 1);
      continue;
    }
    if (
      ch === '\n' ||
      ch === ';' ||
      ch === '|' ||
      ch === '&' ||
      ch === '(' ||
      ch === ')' ||
      (windowsSyntax && (ch === '{' || ch === '}'))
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

function normalizedCommandName(token: string): string {
  return baseName(token).toLowerCase().replace(/\.(exe|cmd|bat|com)$/, '');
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
  if (/\s/.test(token) && /&&|\|\||[;|]/.test(token)) {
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
  const lower = base.toLowerCase().replace(/\.(exe|cmd|bat|com)$/, '');
  if (RUNNERS.has(lower)) {
    return true;
  }
  return RUNNERS.has(lower.replace(/[-.]?\d+(\.\d+)*$/, ''));
}

const SHELL_RUNNERS = new Set([
  'bash', 'sh', 'zsh', 'fish', 'dash', 'ksh', 'csh', 'tcsh', 'ash',
  'pwsh', 'powershell', 'cmd',
]);

const MAX_SHELL_DEPTH = 4;

function isShellRunner(runner: string): boolean {
  return SHELL_RUNNERS.has(runner.toLowerCase().replace(/\.(exe|cmd|bat|com)$/, ''));
}

function isShellCommandFlag(runner: string, token: string): boolean {
  const lower = token.toLowerCase();
  if (runner === 'cmd') {
    return lower === '/c' || lower === '/k';
  }
  if (lower === '-c' || lower === '-command' || lower === '--command') {
    return true;
  }
  if (runner === 'powershell' || runner === 'pwsh') {
    return false;
  }
  return /^-[a-z]*c[a-z]*$/.test(lower);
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

const WRAPPER_VALUE_OPTIONS: Record<string, Set<string>> = {
  env: new Set(['-u', '--unset', '-C', '--chdir', '-S', '--split-string']),
  time: new Set(['-f', '-o', '--format', '--output']),
  npx: new Set(['-p', '--package', '-c', '--call']),
  sudo: new Set([
    '-u', '-g', '-C', '-p', '-h', '-T', '-r', '-t', '-U',
    '--user', '--group', '--close-from', '--prompt', '--host',
    '--command-timeout', '--role', '--type', '--other-user',
  ]),
  exec: new Set(['-a']),
  nice: new Set(['-n', '--adjustment']),
  timeout: new Set(['-s', '--signal', '-k', '--kill-after']),
  stdbuf: new Set(['-i', '-o', '-e']),
  ionice: new Set(['-c', '-n', '--class', '--classdata']),
};

const SIMPLE_WRAPPERS = new Set(['nohup', 'command', 'builtin', 'setsid']);

function skipWrapperOptions(segment: string[], start: number, name: string): number | undefined {
  const valueOptions = WRAPPER_VALUE_OPTIONS[name];
  if (valueOptions === undefined && !SIMPLE_WRAPPERS.has(name)) {
    return undefined;
  }
  let j = start + 1;
  if (SIMPLE_WRAPPERS.has(name)) {
    while (j < segment.length) {
      const token = segment[j];
      if (token === '--') {
        j++;
        break;
      }
      if (token.startsWith('-')) {
        j++;
        continue;
      }
      break;
    }
    return j;
  }
  while (j < segment.length) {
    const token = segment[j];
    if (token === '--') {
      j++;
      break;
    }
    if (valueOptions.has(token)) {
      j += 2;
      continue;
    }
    if (token.startsWith('-')) {
      j++;
      continue;
    }
    if (name === 'env' && /^[A-Za-z_][A-Za-z0-9_]*=/.test(token)) {
      j++;
      continue;
    }
    break;
  }
  if (name === 'timeout' && j < segment.length) {
    j++;
  }
  return j;
}

function skipPrefixWrappers(segment: string[], start: number): number {
  let idx = start;
  let progressed = true;
  while (progressed && idx < segment.length) {
    progressed = false;
    while (idx < segment.length && /^[A-Za-z_][A-Za-z0-9_]*=/.test(segment[idx])) {
      idx++;
      progressed = true;
    }
    if (idx >= segment.length) {
      break;
    }
    const next = skipWrapperOptions(segment, idx, normalizedCommandName(segment[idx]));
    if (next !== undefined) {
      idx = next;
      progressed = true;
    }
  }
  return idx;
}

interface RunnerExtraction {
  file?: string;
  rtTarget?: string;
}

function extract(command: string, depth: number): string | undefined {
  const posix = extractFromSegments(command, false, depth);
  if (posix !== undefined) {
    return posix;
  }
  return extractFromSegments(command, true, depth);
}

function extractRunnerArgs(runnerBase: string, args: string[], depth: number): RunnerExtraction {
  const runner = runnerBase.toLowerCase().replace(/\.(exe|cmd|bat|com)$/, '');
  if (isShellRunner(runner)) {
    for (let i = 0; i < args.length; i++) {
      if (isShellCommandFlag(runner, args[i])) {
        if (depth >= MAX_SHELL_DEPTH || i + 1 >= args.length) {
          return {};
        }
        const inner = extract(args[i + 1], depth + 1);
        return inner !== undefined ? { file: inner } : {};
      }
    }
  }
  let rtIdx = -1;
  for (let j = 0; j < args.length; j++) {
    if (!args[j].startsWith('-') && isRtWrapper(args[j])) {
      rtIdx = j;
      break;
    }
  }
  if (rtIdx >= 0) {
    const before = sourceInArgs(args.slice(0, rtIdx));
    if (before !== undefined) {
      return { file: before };
    }
    let j = rtIdx + 1;
    while (j < args.length && args[j].startsWith('-')) {
      j++;
    }
    if (j < args.length) {
      const target = args[j];
      if (isRunner(baseName(target))) {
        const inner = extractRunnerArgs(baseName(target), args.slice(j + 1), depth);
        if (inner.file !== undefined) {
          return { file: inner.file };
        }
        if (inner.rtTarget !== undefined) {
          return { rtTarget: inner.rtTarget };
        }
      } else {
        return { rtTarget: baseName(target) };
      }
    }
    return {};
  }
  const src = sourceInArgs(args);
  if (src !== undefined) {
    return { file: src };
  }
  return {};
}

function extractFromSegments(
  command: string,
  windowsSyntax: boolean,
  depth: number
): string | undefined {
  let rtTarget: string | undefined;
  for (const segment of splitSegments(command, windowsSyntax)) {
    const idx = skipPrefixWrappers(segment, 0);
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
      const targetBase = baseName(target);
      if (isRunner(targetBase)) {
        const res = extractRunnerArgs(targetBase, segment.slice(j + 1), depth);
        if (res.file !== undefined) {
          return res.file;
        }
        if (res.rtTarget !== undefined && rtTarget === undefined) {
          rtTarget = res.rtTarget;
        }
      } else if (rtTarget === undefined) {
        rtTarget = targetBase;
      }
      continue;
    }
    if (isRunner(baseName(first))) {
      const res = extractRunnerArgs(baseName(first), segment.slice(idx + 1), depth);
      if (res.file !== undefined) {
        return res.file;
      }
      if (res.rtTarget !== undefined && rtTarget === undefined) {
        rtTarget = res.rtTarget;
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

export function extractSourceFile(command: string | undefined): string | undefined {
  if (command === undefined) {
    return undefined;
  }
  return extract(command, 0);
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
