import { describe, expect, it } from 'vitest';
import { mergeWindowsDisplayData, parseWindowsDisplays } from '../electron/windowsDisplay';

describe('Windows 显示器属性归一化', (): void => {
  it('保留 EDID 原生分辨率、当前物理输出与系统逻辑桌面分辨率', (): void => {
    const values = parseWindowsDisplays({
      Modes: [{ DeviceName: '\\\\.\\DISPLAY1', Width: 3840, Height: 2160, RefreshRate: 60 }],
      Monitors: [{ DisplayId: 'DISPLAY\\DEL4277\\5&abc_0', Vendor: 'DEL', Model: 'DELL U2723QX', Serial: '2GH5YN3', ProductionYear: 2022, SizeXmm: 600, SizeYmm: 340 }],
      Native: [{ Key: 'DEL4277\\5&abc', Width: 3840, Height: 2160 }],
    });
    const displays = mergeWindowsDisplayData([{ displayId: 'display\\del4277\\5&abc_0', model: 'DELL U73QX', currentResX: 1920, currentResY: 1080, resolutionX: 1920, resolutionY: 1080 }], values);
    expect(displays[0]?.model).toBe('DELL U2723QX');
    expect(displays[0]?.nativeResolutionX).toBe(3840);
    expect(displays[0]?.currentOutputResolutionX).toBe(3840);
    expect(displays[0]?.currentResX).toBe(1920);
    expect(displays[0]?.scalingPercent).toBe(200);
    expect(displays[0]?.physicalSizeXmm).toBe(600);
  });
});
