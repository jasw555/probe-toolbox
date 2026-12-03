/** 将时域采样转换成真实 RMS；空采样和非法值按静音处理。 */
export function calculateRms(samples: Float32Array): number {
  if (!samples.length) return 0;
  let squares = 0;
  for (const sample of samples) squares += Number.isFinite(sample) ? sample * sample : 0;
  return Math.min(1, Math.sqrt(squares / samples.length));
}

export function rmsToDecibels(rms: number): number | null {
  return Number.isFinite(rms) && rms > 0 ? Math.min(0, 20 * Math.log10(rms)) : null;
}

export function meterPercent(rms: number): number {
  const decibels = rmsToDecibels(rms);
  return decibels === null ? 0 : Math.max(0, Math.min(100, (decibels + 60) / 60 * 100));
}

export function mediaErrorMessage(error: unknown): string {
  if (error instanceof Error) {
    if (error.name === 'NotAllowedError' || error.name === 'SecurityError') return '访问被拒绝。请检查 Windows 隐私设置，然后重新开始检测。';
    if (error.name === 'NotFoundError' || error.name === 'DevicesNotFoundError') return '没有找到可用设备，请确认设备已连接并启用。';
    if (error.name === 'NotReadableError' || error.name === 'TrackStartError') return '设备暂时无法读取，可能正被其他程序占用。关闭相关程序后重试。';
    if (error.name === 'OverconstrainedError') return '所选设备已不可用，请刷新设备列表后重试。';
    if (error.name === 'AbortError') return '设备启动被中断，请重新连接后重试。';
    return error.message || '媒体设备启动失败，请重试。';
  }
  return '媒体设备启动失败，请重试。';
}

export interface StoppableStream { getTracks: () => ReadonlyArray<Pick<MediaStreamTrack, 'stop'>> }

export function stopStream(stream: StoppableStream | null): void {
  stream?.getTracks().forEach((track: Pick<MediaStreamTrack, 'stop'>): void => track.stop());
}
