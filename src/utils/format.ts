export function formatBytes(bytes: number, decimals: number = 1): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '—';
  const unit = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), 4);
  return `${(bytes / 1024 ** unit).toFixed(unit === 0 ? 0 : decimals)} ${['B', 'KB', 'MB', 'GB', 'TB'][unit]}`;
}

export function formatUptime(seconds: number): string {
  const hours = Math.floor(seconds / 3600);
  return hours >= 24 ? `${Math.floor(hours / 24)} 天 ${hours % 24} 小时` : `${hours} 小时 ${Math.floor(seconds % 3600 / 60)} 分钟`;
}

export function formatTime(iso: string | undefined): string {
  return iso ? new Date(iso).toLocaleTimeString('zh-CN', { hour12: false }) : '等待采集';
}

export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : '操作未完成，请重试';
}
