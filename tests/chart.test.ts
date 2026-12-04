import { describe, expect, it } from 'vitest';
import { createLineSegments } from '../src/utils/chart';
import { formatBytes } from '../src/utils/format';

describe('监测读数展示', (): void => {
  it('缺失读数切断趋势，避免伪造连续温度', (): void => {
    const segments = createLineSegments([40, 42, null, 55, Number.NaN, null]);
    expect(segments).toHaveLength(2);
    expect(segments[0].split(' ')).toHaveLength(2);
    expect(segments[1].split(' ')).toHaveLength(1);
  });
  it('没有读数时不绘制曲线', (): void => { expect(createLineSegments([null, null])).toEqual([]); });
  it('首次采样位于现在，后续采样按 60 次采集的间隔向左排布', (): void => {
    expect(createLineSegments([50])).toEqual(['635.0,100.0']);
    expect(createLineSegments([50, 50])).toEqual(['624.8,100.0 635.0,100.0']);
    expect(createLineSegments(Array<number>(60).fill(50))[0].split(' ')[0]).toBe('32.0,100.0');
  });
  it('最后一次采集缺测时，历史读数停在原来的采样位置', (): void => {
    expect(createLineSegments([50, null])).toEqual(['624.8,100.0']);
  });
  it('高于 100 度的实际读数按轴上限绘制，不截成 100 度', (): void => {
    expect(createLineSegments([110], 125)).toEqual(['635.0,43.0']);
  });
  it('正确换算内存与存储容量', (): void => {
    expect(formatBytes(1024 ** 3 * 16)).toBe('16.0 GB');
    expect(formatBytes(1024 ** 2 * 512)).toBe('512.0 MB');
    expect(formatBytes(0)).toBe('—');
  });
});
