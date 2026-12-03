import { describe, expect, it } from 'vitest';
import type { DeviceSnapshot, ExternalDevice, NetworkDiagnosis, ResourceProcess } from '../shared/contracts';
import { checkDetails, compareDevices, filterDevices, formatRate, networkStatus, percent, sortProcesses } from '../src/features/system/systemView';

function device(id: string, name: string, category: string = 'USB'): ExternalDevice {
  return { id, name, category, connection: 'USB', manufacturer: 'Acme', status: 'OK', driverVersion: '1.2', problemCode: 0 };
}
function snapshot(devices: ExternalDevice[]): DeviceSnapshot { return { capturedAt: '2026-10-23T00:00:00Z', devices, warnings: [] }; }

describe('系统诊断界面数据处理', (): void => {
  it('超大诊断依据保留摘要与省略提示，满足统一结果边界', (): void => {
    expect(checkDetails(['', '  ', '  正常说明  '])).toEqual(['正常说明']);
    const result = checkDetails(Array.from({ length: 100 }, (): string => 'a'.repeat(5000)));
    expect(result).toHaveLength(40);
    expect(result[0]).toHaveLength(4000);
    expect(result[39]).toContain('另有 61 条');
    expect(checkDetails(Array.from({ length: 40 }, (): string => '已读取'))).toHaveLength(40);
  });
  it('首次枚举不是新接入，后续只按稳定设备 ID 比较增减', (): void => {
    const first = snapshot([device('a', '键盘'), device('b', '鼠标')]);
    expect(compareDevices(null, first)).toEqual({ added: [], removed: [] });
    const second = snapshot([device('b', '鼠标新名称'), device('c', '摄像头')]);
    expect(compareDevices(first, second)).toEqual({ added: [second.devices[1]], removed: [first.devices[0]] });
    expect(compareDevices(first, snapshot([...first.devices].reverse()))).toEqual({ added: [], removed: [] });
  });
  it('设备类别和不区分大小写的字段搜索可组合，不改变原列表', (): void => {
    const devices = [device('a', 'Camera'), device('b', 'Mouse', 'HID')];
    expect(filterDevices(devices, ' caM ', 'all')).toEqual([devices[0]]);
    expect(filterDevices(devices, 'ACME', 'HID')).toEqual([devices[1]]);
    expect(filterDevices(devices, '1.2', 'USB')).toEqual([devices[0]]);
    expect(filterDevices(devices, '', 'all')).toHaveLength(2);
    expect(filterDevices(devices, 'absent', 'all')).toEqual([]);
    expect(devices).toHaveLength(2);
  });
  it('进程排序保留真零和未知的区别，限制到前 20 项且不改变源数组', (): void => {
    const processes: ResourceProcess[] = [
      { pid: 1, name: 'unknown', cpuPercent: null, memoryBytes: null },
      { pid: 2, name: 'idle', cpuPercent: 0, memoryBytes: 0 },
      { pid: 3, name: 'busy', cpuPercent: 80, memoryBytes: 100 },
      { pid: 4, name: 'memory', cpuPercent: 10, memoryBytes: 1000 },
    ];
    expect(sortProcesses(processes, 'cpu').map((process): number => process.pid)).toEqual([3, 4, 2, 1]);
    expect(sortProcesses(processes, 'memory').map((process): number => process.pid)).toEqual([4, 3, 2, 1]);
    expect(processes[0].pid).toBe(1);
    expect(sortProcesses(Array.from({ length: 25 }, (_, pid): ResourceProcess => ({ pid, name: 'p', cpuPercent: pid, memoryBytes: pid })), 'cpu')).toHaveLength(20);
  });
  it('网络只有每步通过才算通过，警告、未知与完全不可检测不会判为正常', (): void => {
    const diagnosis: NetworkDiagnosis = { capturedAt: '', target: 'localhost', warnings: [], steps: [{ id: 'adapter', title: '网卡', status: 'passed', summary: '', details: [] }] };
    expect(networkStatus(diagnosis)).toBe('passed');
    expect(networkStatus({ ...diagnosis, warnings: ['读取部分配置失败'] })).toBe('warning');
    expect(networkStatus({ ...diagnosis, steps: [{ ...diagnosis.steps[0], status: 'warning' }] })).toBe('warning');
    expect(networkStatus({ ...diagnosis, steps: [{ ...diagnosis.steps[0], status: 'failed' }] })).toBe('failed');
    expect(networkStatus({ ...diagnosis, steps: [{ ...diagnosis.steps[0], status: 'unavailable' }] })).toBe('unavailable');
    expect(networkStatus({ ...diagnosis, steps: [] })).toBe('unavailable');
    expect(networkStatus({ ...diagnosis, steps: [...diagnosis.steps, { id: 'dns', title: 'DNS', status: 'unavailable', summary: '', details: [] }] })).toBe('manual');
  });
  it('速率格式保留零，缺失、负数和非法值只显示未知', (): void => {
    expect(formatRate(0)).toBe('0 B/s');
    expect(formatRate(0.1)).toBe('0.1 B/s');
    expect(formatRate(1024)).toBe('1.0 KB/s');
    expect(formatRate(null)).toBe('—');
    expect(formatRate(-1)).toBe('—');
    expect(formatRate(Number.NaN)).toBe('—');
    expect(percent(0)).toBe('0.0%');
    expect(percent(null)).toBe('—');
    expect(percent(Number.NaN)).toBe('—');
  });
});
