import test from 'node:test';
import assert from 'node:assert/strict';
import onboarding from '../dist/onboarding.js';

const { isUnsupportedWindowsShell } = onboarding;

test('isUnsupportedWindowsShell: Windows 的 cmd 不支持', () => {
  assert.equal(isUnsupportedWindowsShell('win32', 'C:\\Windows\\System32\\cmd.exe'), true);
  assert.equal(isUnsupportedWindowsShell('win32', 'C:/Windows/System32/CMD.EXE'), true);
  assert.equal(isUnsupportedWindowsShell('win32', 'cmd.exe'), true);
});

test('isUnsupportedWindowsShell: Windows PowerShell 5.1、PowerShell 7、Git Bash 和非 Windows 不提示', () => {
  assert.equal(
    isUnsupportedWindowsShell(
      'win32',
      'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe'
    ),
    false
  );
  assert.equal(
    isUnsupportedWindowsShell('win32', 'C:/Windows/System32/WindowsPowerShell/v1.0/POWERSHELL.EXE'),
    false
  );
  assert.equal(
    isUnsupportedWindowsShell('win32', 'C:\\Program Files\\PowerShell\\7\\pwsh.exe'),
    false
  );
  assert.equal(isUnsupportedWindowsShell('win32', 'C:\\Program Files\\Git\\bin\\bash.exe'), false);
  assert.equal(isUnsupportedWindowsShell('win32', 'C:\\Program Files\\Git\\usr\\bin\\bash.exe'), false);
  assert.equal(isUnsupportedWindowsShell('darwin', '/bin/zsh'), false);
  assert.equal(isUnsupportedWindowsShell('darwin', 'C:\\Windows\\System32\\cmd.exe'), false);
  assert.equal(isUnsupportedWindowsShell('win32', undefined), false);
  assert.equal(isUnsupportedWindowsShell('win32', ''), false);
});
