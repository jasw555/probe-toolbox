import { describe, expect, it } from 'vitest';
import { buildHardwareAssessment } from '../electron/hardwareAssessment';

describe('本地配置评分', (): void => {
  it('实体显卡参与评分，集成显卡保留为独立分项', (): void => {
    const assessment = buildHardwareAssessment({
      cpu: { brand: 'Intel Core i7-13700H', physicalCores: 6, cores: 14 },
      graphics: [{ model: 'Intel Iris Xe Graphics' }, { model: 'NVIDIA GeForce RTX 4060 Laptop GPU' }],
      memory: [{ size: 32 * 1024 ** 3, type: 'DDR5' }],
      disks: [{ name: 'NVMe SSD', size: 1024 ** 4, type: 'SSD', interfaceType: 'NVMe' }],
      displays: [{ model: 'DELL U2723QX', nativeResolutionX: 3840, nativeResolutionY: 2160, currentRefreshRate: 60 }],
    });
    expect(assessment.scoreItems.find((item): boolean => item.id === 'gpu-1')?.score).toBeGreaterThan(assessment.scoreItems.find((item): boolean => item.id === 'gpu-0')?.score ?? 0);
    expect(assessment.totalScore).toBeGreaterThan(0);
    expect(assessment.totalGrade).toMatch(/^[SABCD]$/);
    expect(assessment.note).not.toContain('价格');
  });

  it('无法从型号或规格得到评分时保留分项并标记无法评级', (): void => {
    const assessment = buildHardwareAssessment({ cpu: { brand: 'Unknown Processor' }, graphics: [{ model: 'Unknown Adapter' }], memory: [], disks: [], displays: [] });
    expect(assessment.scoreItems[0]?.score).toBeNull();
    expect(assessment.totalScore).toBeNull();
    expect(assessment.totalGrade).toBe('—');
  });
});
