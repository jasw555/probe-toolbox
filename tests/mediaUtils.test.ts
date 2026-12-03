import { describe, expect, it } from 'vitest';
import { calculateRms, mediaErrorMessage, meterPercent, rmsToDecibels, stopStream } from '../src/features/media/mediaUtils';

describe('音频信号测量', (): void => {
  it('按真实时域采样计算 RMS，并处理空值与非法采样', (): void => {
    expect(calculateRms(new Float32Array([1, -1, 1, -1]))).toBe(1);
    expect(calculateRms(new Float32Array([0.5, -0.5]))).toBe(0.5);
    expect(calculateRms(new Float32Array())).toBe(0);
    expect(calculateRms(new Float32Array([Number.NaN, Number.POSITIVE_INFINITY]))).toBe(0);
  });
  it('以 dBFS 展示电平，静音不伪造数值', (): void => {
    expect(rmsToDecibels(1)).toBe(0);
    expect(rmsToDecibels(0.1)).toBeCloseTo(-20);
    expect(rmsToDecibels(0)).toBeNull();
    expect(rmsToDecibels(Number.NaN)).toBeNull();
    expect(meterPercent(0)).toBe(0);
    expect(meterPercent(0.001)).toBe(0);
    expect(meterPercent(0.1)).toBeCloseTo(66.66667);
    expect(meterPercent(2)).toBe(100);
  });
});

describe('媒体设备故障与释放', (): void => {
  it('将拒绝权限、缺失设备与占用设备分别说明', (): void => {
    expect(mediaErrorMessage(new DOMException('', 'NotAllowedError'))).toContain('访问被拒绝');
    expect(mediaErrorMessage(new DOMException('', 'NotFoundError'))).toContain('没有找到可用设备');
    expect(mediaErrorMessage(new DOMException('', 'NotReadableError'))).toContain('占用');
    expect(mediaErrorMessage(new DOMException('', 'OverconstrainedError'))).toContain('刷新设备列表');
    expect(mediaErrorMessage(new Error('测试错误'))).toBe('测试错误');
    expect(mediaErrorMessage(null)).toContain('启动失败');
  });
  it('停止所有轨道并接受尚未获得媒体流的状态', (): void => {
    let count = 0;
    const stream = { getTracks: (): Array<Pick<MediaStreamTrack, 'stop'>> => [{ stop: (): void => { count += 1; } }, { stop: (): void => { count += 1; } }] };
    stopStream(stream);
    stopStream(null);
    expect(count).toBe(2);
  });
});
