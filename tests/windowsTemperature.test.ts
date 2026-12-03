import { describe, expect, it } from 'vitest';
import { createHardwareService, type HardwareSource } from '../electron/hardware';
import { findWindowsDiskTemperature, isVirtualGraphicsController, parseWindowsTemperature, type WindowsTemperatureData } from '../electron/windowsTemperature';

function supplementalFixture(): WindowsTemperatureData {
  return parseWindowsTemperature({ CpuStatus: 'permission', Disks: [
    { DeviceId: '0', Name: 'NVMe Test SSD', Serial: 'serial-0', Celsius: 48, Status: 'ok' },
    { DeviceId: '1', Name: 'NVMe Test SSD', Serial: 'serial-1', Celsius: 0, Status: 'permission' },
  ] });
}

function sourceFixture(windows: WindowsTemperatureData): HardwareSource {
  return {
    cpu: async (): Promise<object> => ({}), graphics: async (): ReturnType<HardwareSource['graphics']> => ({ controllers: [
      { model: 'GameViewer Virtual Display Adapter' }, { model: 'OrayIddDriver Device' }, { model: 'Todesk Virtual Display Adapter' },
      { model: 'Intel Iris Xe Graphics', vendor: 'Intel' }, { model: 'NVIDIA Test', temperatureGpu: 65 },
    ], displays: [] }),
    memLayout: async (): Promise<[]> => [], diskLayout: async (): ReturnType<HardwareSource['diskLayout']> => [
      { name: 'NVMe Test SSD', serialNum: 'serial-0' }, { name: 'NVMe Test SSD', serialNum: 'serial-1' },
    ], baseboard: async (): Promise<object> => ({}), system: async (): Promise<object> => ({}),
    osInfo: async (): Promise<object> => ({}), bios: async (): Promise<object> => ({}),
    cpuTemperature: async (): ReturnType<HardwareSource['cpuTemperature']> => ({ main: null }),
    currentLoad: async (): ReturnType<HardwareSource['currentLoad']> => ({ currentLoad: 20 }), windowsTemperature: async (): Promise<WindowsTemperatureData> => windows,
  };
}

describe('Windows 温度接口诊断', (): void => {
  it('保留权限诊断与合法存储温度，并拒绝把零温度当作测量值', (): void => {
    const data = supplementalFixture();
    expect(data.cpuReason).toContain('拒绝访问');
    expect(data.disks[0]?.celsius).toBe(48);
    expect(data.disks[1]?.celsius).toBeNull();
    expect(data.disks[1]?.reason).toContain('拒绝访问');
    expect(parseWindowsTemperature(null).cpuSensors).toEqual([]);
  });

  it('ACPI 热区不能冒充 CPU 温度，只接受已确认提供器的 CPU 专用温度', (): void => {
    const data = parseWindowsTemperature({ CpuStatus: 'thermalZoneOnly', CpuSensors: [
      { Id: '/cpu/0/package', Label: 'CPU Package', Celsius: 61.14, Provider: 'LibreHardwareMonitor' },
      { Id: '/acpi/zone', Label: 'ACPI Zone', Celsius: 58, Provider: 'ACPI' },
      { Id: '/cpu/1/package', Celsius: -1, Provider: 'OpenHardwareMonitor' },
    ] });
    expect(data.cpuReason).toContain('不能确认为 CPU');
    expect(data.cpuSensors).toHaveLength(1);
    expect(data.cpuSensors[0]?.celsius).toBe(61.1);
  });

  it('双盘同型号时按序列号匹配，缺失身份时不交叉套用读数', (): void => {
    const data = supplementalFixture();
    expect(findWindowsDiskTemperature({ name: 'NVMe Test SSD', serialNum: 'serial-1' }, data.disks)?.celsius).toBeNull();
    expect(findWindowsDiskTemperature({ name: 'NVMe Test SSD' }, data.disks)).toBeUndefined();
    expect(findWindowsDiskTemperature({ name: 'NVMe Other SSD', device: '\\\\.\\PHYSICALDRIVE0' }, data.disks)).toBeUndefined();
    expect(findWindowsDiskTemperature({ name: 'NVMe Test SSD', serialNum: 'different-serial' }, [data.disks[0]!])).toBeUndefined();
  });

  it('排除虚拟显示驱动，保留实体核显和独显的准确状态及存储补充温度', async (): Promise<void> => {
    const live = await createHardwareService(sourceFixture(supplementalFixture())).getLive();
    expect(live.sensors).toHaveLength(5);
    expect(live.sensors.some((sensor): boolean => isVirtualGraphicsController(sensor.label))).toBe(false);
    expect(live.sensors.find((sensor): boolean => sensor.kind === 'cpu')?.source).toContain('拒绝访问');
    expect(live.sensors.find((sensor): boolean => sensor.label === 'Intel Iris Xe Graphics')?.source).toContain('Intel 核显');
    expect(live.sensors.find((sensor): boolean => sensor.label === 'NVIDIA Test')?.celsius).toBe(65);
    expect(live.sensors.find((sensor): boolean => sensor.id === 'disk-0')?.celsius).toBe(48);
    expect(live.sensors.find((sensor): boolean => sensor.id === 'disk-0')?.source).toContain('存储可靠性');
    expect(live.sensors.find((sensor): boolean => sensor.id === 'disk-1')?.source).toContain('拒绝访问');
    expect(live.warnings.some((warning: string): boolean => warning.includes('3 个虚拟显示'))).toBe(true);
  });
});
