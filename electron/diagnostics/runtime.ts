import { execFile } from 'node:child_process';
import path from 'node:path';

export interface CommandOutput { stdout: string; succeeded: boolean }

export function systemExecutable(file: string): string {
  return path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', file);
}

/** 仅由固定查询和工具白名单使用，主进程不向页面暴露命令执行接口。 */
export function runCommand(file: string, args: string[], timeoutMs = 10_000, encoding = 'utf-8'): Promise<CommandOutput> {
  return new Promise((resolve): void => {
    execFile(file, args, { encoding: 'buffer', shell: false, windowsHide: true, timeout: timeoutMs, maxBuffer: 4 * 1024 * 1024 },
      (error, stdout): void => { resolve({ stdout: new TextDecoder(encoding).decode(stdout), succeeded: !error }); });
  });
}

export async function queryWindows(script: string, timeoutMs = 12_000): Promise<unknown> {
  if (process.platform !== 'win32') throw new Error('当前查询需要 Windows');
  const preamble = "$ErrorActionPreference='Stop'; [Console]::OutputEncoding=New-Object System.Text.UTF8Encoding($false); ";
  const encoded = Buffer.from(preamble + script, 'utf16le').toString('base64');
  const result = await runCommand(systemExecutable('WindowsPowerShell\\v1.0\\powershell.exe'), ['-NoLogo', '-NoProfile', '-NonInteractive', '-EncodedCommand', encoded], timeoutMs);
  if (!result.succeeded || !result.stdout.trim()) throw new Error('Windows 查询失败或超时');
  return JSON.parse(result.stdout.replace(/^\uFEFF/, '').trim());
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function records(value: unknown): Record<string, unknown>[] {
  return (Array.isArray(value) ? value : value === null || value === undefined ? [] : [value]).filter(isRecord);
}

export function stringValue(value: unknown, fallback = '未知'): string {
  return typeof value === 'string' && value.trim() ? value.trim().slice(0, 6000) : fallback;
}

export function numericValue(value: unknown): number | null {
  const number = typeof value === 'number' ? value : typeof value === 'string' && /^\d+(?:\.\d+)?$/.test(value) ? Number(value) : Number.NaN;
  return Number.isFinite(number) && number >= 0 ? number : null;
}

export function percentage(value: unknown): number | null {
  const number = numericValue(value);
  return number !== null && number <= 100 ? number : null;
}
