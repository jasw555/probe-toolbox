import { describe, expect, it } from 'vitest';
import type { NetworkAdapter } from '../shared/contracts';
import { applyNetworkConfiguration, parsePingOutput, validateNetworkTarget } from '../electron/diagnostics/network';
import { deviceConnection, parseExternalDevices } from '../electron/diagnostics/devices';
import { parseSystemDiagnostics, validateDiagnosticHours } from '../electron/diagnostics/events';
import { aggregateNetworkRates, parsePerformance } from '../electron/diagnostics/resources';
import { listSystemTools, resolveToolCommand } from '../electron/diagnostics/tools';

describe('网络目标与原始回复', (): void => {
  it('只接受主机名与 IP，拒绝 URL、命令参数和 PowerShell 字符', (): void => {
    expect(validateNetworkTarget('Example.COM')).toBe('example.com');
    expect(validateNetworkTarget('127.0.0.1')).toBe('127.0.0.1');
    expect(validateNetworkTarget('::1')).toBe('::1');
    ['https://example.com', '-t', 'example.com;calc', 'a$(whoami)', 'localhost:80', 'a b', 'a\nb', '', ' a', 'a'.repeat(254)].forEach((value: string): void => {
      expect((): string => validateNetworkTarget(value)).toThrow();
    });
  });
  it('解析中文和英文 ping，不把小于 1ms 伪造成精确数字', (): void => {
    const english = parsePingOutput('Reply from 127.0.0.1: bytes=32 time<1ms TTL=128\nReply from 127.0.0.1: bytes=32 time<1ms TTL=128\nReply from 127.0.0.1: bytes=32 time<1ms TTL=128\nMinimum = 0ms, Maximum = 0ms, Average = 0ms');
    expect(english.received).toBe(3);
    expect(english.latencyMs).toBeNull();
    expect(english.lossPercent).toBe(0);
    const chinese = parsePingOutput('来自 1.1.1.1 的回复: 字节=32 时间=23ms TTL=57\n请求超时。\n来自 1.1.1.1 的回复: 字节=32 时间=25ms TTL=57\n最短 = 23ms，最长 = 25ms，平均 = 24ms');
    expect(chinese.received).toBe(2);
    expect(chinese.latencyMs).toBe(24);
    expect(chinese.lossPercent).toBe(33);
    expect(parsePingOutput('Reply from ::1: time<1ms\nReply from ::1: time=2ms\nReply from ::1: time=3ms\nMínimo = 0ms, Máximo = 3ms').latencyMs).toBeNull();
    expect(parsePingOutput('Reply from ::1: time<1ms\nMínimo = 0ms, Máximo = 3ms').received).toBe(1);
  });
  it('不可达消息不算成功回复', (): void => {
    const result = parsePingOutput('Reply from 192.168.1.1: Destination host unreachable.\nRequest timed out.');
    expect(result.received).toBe(0);
    expect(result.latencyMs).toBeNull();
  });
  it('按本机地址合并网关与 DNS，不错配其他网卡', (): void => {
    const adapter: NetworkAdapter = { name: 'Ethernet', kind: 'wired', state: 'up', ipv4: '192.168.1.5', subnet: '255.255.255.0', gateway: '', dns: [], speedMbps: 1000, virtual: false };
    expect(applyNetworkConfiguration([adapter], [{ Name: 'Vendor Ethernet', Address: ['192.168.1.5'], Gateway: ['192.168.1.1'], Dns: ['1.1.1.1'] }])[0]).toMatchObject({ gateway: '192.168.1.1', dns: ['1.1.1.1'] });
    expect(applyNetworkConfiguration([adapter], null)[0]?.gateway).toBe('');
  });
});

describe('设备与事件归一化', (): void => {
  it('区分接口类型，并保留设备未知状态', (): void => {
    expect(deviceConnection('USB\\VID_1234')).toBe('USB');
    expect(deviceConnection('BTHENUM\\device')).toBe('蓝牙');
    expect(deviceConnection('DISPLAY\\panel')).toBe('显示接口');
    const list = parseExternalDevices([{ Id: 'USB\\one', Name: 'Camera', Code: 0 }, { Id: 'USB\\one', Name: 'duplicate' }, { Id: 'HID\\two', Name: 'Keyboard', Code: 28 }, { Name: 'no ID' }]);
    expect(list).toHaveLength(2);
    expect(list.find((item): boolean => item.name === 'Camera')).toMatchObject({ problemCode: 0, driverVersion: '未知' });
    expect(parseExternalDevices({ Id: 'USB\\single' })[0]?.problemCode).toBeNull();
  });
  it('限制事件查询时间范围并过滤损坏项，不将 0 当异常设备', (): void => {
    expect(validateDiagnosticHours(168)).toBe(168);
    [0, 2, -1, 1000, '24', Number.NaN].forEach((value: unknown): void => { expect((): number => validateDiagnosticHours(value)).toThrow(); });
    const result = parseSystemDiagnostics({ Events: [{ Id: 'System-1', EventId: 41, OccurredAt: '2026-10-23T00:00:00.000Z', Message: '<script>' }, { EventId: 2, OccurredAt: 'invalid' }], Devices: [{ Id: 'ok', Code: 0 }, { Id: 'problem', Code: 28 }], Warnings: ['restricted'] }, 24);
    expect(result.events).toHaveLength(1);
    expect(result.events[0]?.message).toBe('<script>');
    expect(result.problemDevices).toHaveLength(1);
    expect(result.problemDevices[0]?.problemCode).toBe(28);
    expect(result.warnings).toEqual(['restricted']);
    expect((): unknown => parseSystemDiagnostics(null, 24)).toThrow();
  });
});

describe('资源计数器语义', (): void => {
  it('按逻辑核数归一化进程 CPU，排除 Idle 并保留未知值', (): void => {
    const result = parsePerformance({ Cores: 20, Processes: [{ Pid: 0, Name: 'Idle', Cpu: 2000 }, { Pid: 30, Name: 'app', Cpu: 100, Memory: 1234 }, { Pid: 40, Name: 'unknown' }], Disk: { Read: 0, Write: '200' }, Warnings: [] });
    expect(result.processes).toHaveLength(2);
    expect(result.processes[0]).toEqual({ pid: 30, name: 'app', cpuPercent: 5, memoryBytes: 1234 });
    expect(result.processes[1]?.cpuPercent).toBeNull();
    expect(result.diskRead).toBe(0);
    expect(result.diskWrite).toBe(200);
    expect(parsePerformance({}).diskRead).toBeNull();
  });
  it('仅汇总活动物理网卡，首样本未知与真实零速率分别处理', (): void => {
    const interfaces = [{ iface: 'wifi', internal: false, virtual: false, operstate: 'up' }, { iface: 'vpn', internal: false, virtual: true, operstate: 'up' }];
    expect(aggregateNetworkRates([{ iface: 'wifi', rx_sec: null, tx_sec: null }], interfaces)).toEqual({ receive: null, transmit: null });
    expect(aggregateNetworkRates([{ iface: 'wifi', rx_sec: 0, tx_sec: 100 }, { iface: 'vpn', rx_sec: 500, tx_sec: 700 }], interfaces)).toEqual({ receive: 0, transmit: 100 });
    expect(aggregateNetworkRates([], [])).toEqual({ receive: null, transmit: null });
  });
  it('保留 CPU 与内存两种排序的真实前20项，避免低CPU高内存进程消失', (): void => {
    const processes = Array.from({ length: 60 }, (_value: unknown, index: number): Record<string, unknown> => ({ Pid: index + 1, Name: `fixture-${index}`, Cpu: 60 - index, Memory: index * 1024 }));
    const result = parsePerformance({ Cores: 20, Processes: processes });
    expect(result.processes).toHaveLength(40);
    expect(result.processes.some((item): boolean => item.pid === 1)).toBe(true);
    expect(result.processes.some((item): boolean => item.pid === 60)).toBe(true);
    expect(new Set(result.processes.map((item): number => item.pid)).size).toBe(40);
  });
});

describe('系统工具白名单', (): void => {
  it('提供全部 13 个入口且不暴露命令，返回值不能改动白名单', (): void => {
    const tools = listSystemTools();
    expect(tools).toHaveLength(13);
    expect(new Set(tools.map((item): string => item.id)).size).toBe(13);
    expect(tools.every((item): boolean => !('command' in item))).toBe(true);
    tools[0]!.title = 'modified';
    expect(listSystemTools()[0]?.title).toBe('控制面板');
  });
  it('仅接受白名单标识，MSC 文件使用绝对系统路径', (): void => {
    ['cmd', 'controlPanel && calc', '__proto__', '', null, 123].forEach((value: unknown): void => { expect((): unknown => resolveToolCommand(value)).toThrow(); });
    expect(resolveToolCommand('deviceManager').args[0]).toMatch(/System32[\\/]devmgmt\.msc$/i);
    expect(resolveToolCommand('controlPanel').executable).toMatch(/System32[\\/]control\.exe$/i);
    expect(resolveToolCommand('displaySettings').args).toEqual(['ms-settings:display']);
    const mutable = resolveToolCommand('soundSettings');
    mutable.args.push('cmd');
    expect(resolveToolCommand('soundSettings').args).toEqual(['mmsys.cpl']);
  });
});
