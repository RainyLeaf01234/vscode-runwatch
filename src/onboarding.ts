const UNSUPPORTED_WINDOWS_SHELLS = new Set(['powershell.exe', 'powershell', 'cmd.exe', 'cmd']);

export function shellBaseName(shellPath: string): string {
  const parts = shellPath.replace(/\\/g, '/').split('/');
  return (parts[parts.length - 1] ?? '').toLowerCase();
}

export function isUnsupportedWindowsShell(
  platform: NodeJS.Platform,
  shell: string | undefined
): boolean {
  if (platform !== 'win32' || !shell) {
    return false;
  }
  return UNSUPPORTED_WINDOWS_SHELLS.has(shellBaseName(shell));
}
