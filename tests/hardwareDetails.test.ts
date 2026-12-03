import { describe, expect, it, vi } from 'vitest';
import type { HardwareGroup, HardwareSnapshot, InfoRow } from '../shared/contracts';
import { createHardwareService, type HardwareSource } from '../electron/hardware';
import { normalizeBatteryProvider, normalizeCpuProvider, normalizeGraphicsProvider, normalizeMemoryProvider } from '../electron/hardwareTypes';

function fixture(overrides: Partial<HardwareSource> = {}): HardwareSource {
  return {
    cpu: async (): ReturnType<HardwareSource['cpu']> => ({ brand: 'Fixture CPU', manufacturer: 'Fixture Vendor', cores: 16, physicalCores: 8,
      speed: 2.4, speedMin: 0.8, speedMax: 4.8, processors: 1, socket: 'Fixture Socket', vendor: 'GenuineFixture',
      family: '6', model: '170', stepping: '0', revision: '1', virtualization: true,
      cache: { l1d: 64 * 1024, l1i: 32 * 1024, l2: 2 * 1024 ** 2, l3: 16 * 1024 ** 2 } }),
    graphics: async (): ReturnType<HardwareSource['graphics']> => ({ controllers: [
      { model: 'Discrete Fixture', vendor: 'GPU Vendor', vram: 8192, vramDynamic: false, memoryTotal: 12288, driverVersion: '1.2', vendorId: '0x10de', deviceId: '0x1234' },
      { model: 'Shared Fixture', vram: 0, vramDynamic: true },
    ], displays: [
      { model: 'Internal Fixture', currentResX: 1920, currentResY: 1080, sizeX: 340, sizeY: 190, currentRefreshRate: 144, pixelDepth: 32, main: true, builtin: true, positionX: 0, positionY: 0, connection: 'Internal' },
      { model: 'External Fixture', currentResX: 2560, currentResY: 1440, main: false, builtin: false, positionX: -2560, positionY: 0, connection: 'DisplayPort' },
    ] }),
    memLayout: async (): ReturnType<HardwareSource['memLayout']> => [
      { bank: 'BANK 0', size: 16 * 1024 ** 3, type: 'DDR5', formFactor: 'SODIMM', clockSpeed: 4800, manufacturer: 'Memory Vendor', partNum: 'PART-A', voltageConfigured: 1.1, voltageMin: 1.1, voltageMax: 1.2, ecc: true },
      { bank: 'BANK 1', size: 16 * 1024 ** 3, type: 'DDR5', partNum: 'PART-B', ecc: false },
    ],
    diskLayout: async (): ReturnType<HardwareSource['diskLayout']> => [
      { name: 'NVMe Fixture', size: 1024 ** 4, type: 'SSD', interfaceType: 'NVMe', firmwareRevision: 'FW-1', bytesPerSector: 512, totalSectors: 2147483648, smartStatus: 'unknown', temperature: null },
      { name: 'SATA Fixture', size: 512 * 1024 ** 3, interfaceType: 'SATA', smartStatus: 'Ok', temperature: 37.25 },
    ],
    baseboard: async (): ReturnType<HardwareSource['baseboard']> => ({ model: 'Board Fixture', memMax: 64 * 1024 ** 3, memSlots: 2 }),
    system: async (): ReturnType<HardwareSource['system']> => ({ model: 'PC Fixture', virtual: true, virtualHost: 'Hyper-V' }),
    osInfo: async (): ReturnType<HardwareSource['osInfo']> => ({ distro: 'Fixture OS', release: '1.0', arch: 'x64', uefi: true, remoteSession: false }),
    bios: async (): ReturnType<HardwareSource['bios']> => ({ vendor: 'Firmware Vendor', version: 'BIOS-2', revision: '1', releaseDate: '2026-01-01' }),
    cpuTemperature: async (): ReturnType<HardwareSource['cpuTemperature']> => ({ main: 51 }),
    currentLoad: async (): ReturnType<HardwareSource['currentLoad']> => ({ currentLoad: 0 }),
    cpuFlags: async (): Promise<string> => 'sse sse2',
    fsSize: async (): ReturnType<NonNullable<HardwareSource['fsSize']>> => [
      { fs: 'C:', mount: 'C:', type: 'NTFS', size: 1024, used: 0, available: 1024, use: 0, rw: true },
      { fs: 'D:', mount: 'D:', type: 'NTFS', size: 2048, used: 2048, available: 0, use: 100, rw: false },
    ],
    networkInterfaces: async (): ReturnType<NonNullable<HardwareSource['networkInterfaces']>> => [
      { iface: 'Ethernet', ifaceName: 'Wired Fixture', type: 'wired', speed: 1000, virtual: false, default: true, operstate: 'up', dhcp: true },
      { iface: 'Virtual', ifaceName: 'Virtual Fixture', type: 'virtual', speed: 0, virtual: true, operstate: 'down' },
    ],
    battery: async (): ReturnType<NonNullable<HardwareSource['battery']>> => ({ hasBattery: true, model: 'Battery Fixture', percent: 0, cycleCount: 0,
      isCharging: false, acConnected: true, designedCapacity: 50000, maxCapacity: 45000, currentCapacity: 0, capacityUnit: 'mWh', voltage: 15.4,
      additionalBatteries: [{ hasBattery: true, model: 'Additional Fixture', percent: 50, capacityUnit: 'mWh' }] }),
    audio: async (): ReturnType<NonNullable<HardwareSource['audio']>> => [
      { name: 'Output Fixture', manufacturer: 'Audio Vendor', driver: 'Driver-1', default: false, out: true, in: false, status: 'OK' },
      { name: 'Unknown Fixture', default: null, driver: null, in: null, out: null },
    ],
    ...overrides,
  };
}

function findGroup(snapshot: HardwareSnapshot, id: string): HardwareGroup {
  const found = snapshot.groups.find((item: HardwareGroup): boolean => item.id === id);
  if (!found) throw new Error(`Fixture group missing: ${id}`);
  return found;
}

function values(snapshot: HardwareSnapshot, id: string): InfoRow[] {
  const item = findGroup(snapshot, id);
  return [...item.rows, ...(item.sections ?? []).flatMap((device): InfoRow[] => device.rows)];
}

function value(snapshot: HardwareSnapshot, id: string, label: string): string | undefined {
  return values(snapshot, id).find((item: InfoRow): boolean => item.label === label)?.value;
}

describe('详细规格与多设备分组', (): void => {
  it('硬件页仅展示实体显卡，排除远控和虚拟显示适配器', async (): Promise<void> => {
    const hardware = await createHardwareService(fixture({ graphics: async (): ReturnType<HardwareSource['graphics']> => ({ controllers: [
      { model: 'GameViewer Virtual Display Adapter' }, { model: 'OrayIddDriver Device' }, { model: 'Todesk Virtual Display Adapter' },
      { model: 'Intel(R) Iris(R) Xe Graphics' }, { model: 'NVIDIA GeForce RTX 4060 Laptop GPU' },
    ], displays: [] }) })).getHardware();
    const gpu = findGroup(hardware, 'gpu');
    expect(gpu.sections?.map((item): string => item.title)).toEqual(['显卡 1 · Intel(R) Iris(R) Xe Graphics', '显卡 2 · NVIDIA GeForce RTX 4060 Laptop GPU']);
    expect(gpu.summary).toContain('Intel(R) Iris(R) Xe Graphics');
  });

  it('输出 11 类、实际 CPU 字段和准确单位，不把基础特征视为完整指令集', async (): Promise<void> => {
    const hardware = await createHardwareService(fixture()).getHardware();
    expect(hardware.groups.map((item: HardwareGroup): string => item.id)).toEqual(['cpu', 'gpu', 'memory', 'storage', 'motherboard', 'system', 'display', 'volumes', 'network', 'battery', 'audio']);
    expect(value(hardware, 'cpu', '最低频率（系统报告）')).toBe('0.8 GHz');
    expect(value(hardware, 'cpu', 'L1 数据缓存')).toBe('64 KB');
    expect(value(hardware, 'cpu', 'L1 指令缓存')).toBe('32 KB');
    expect(value(hardware, 'cpu', 'L2 缓存')).toBe('2 MB');
    expect(value(hardware, 'cpu', 'L3 缓存')).toBe('16 MB');
    expect(value(hardware, 'cpu', 'Stepping')).toBe('0');
    expect(value(hardware, 'cpu', '特征标志')).toBe('sse sse2');
    expect(value(hardware, 'cpu', '范围说明')).toContain('未列出不代表不支持');
    expect(value(hardware, 'system', '系统位数')).toBe('64 位');
    expect(value(hardware, 'motherboard', 'UEFI 启动')).toBe('是');
    expect(hardware.warnings).toHaveLength(0);
  });

  it('逐条内存展示料号、电压，区分已安装模块合计与操作系统总容量', async (): Promise<void> => {
    const hardware = await createHardwareService(fixture()).getHardware();
    const memory = findGroup(hardware, 'memory');
    expect(memory.sections).toHaveLength(2);
    expect(memory.sections?.map((item): string => item.title)).toEqual(['内存 1 · BANK 0', '内存 2 · BANK 1']);
    expect(value(hardware, 'memory', '已安装容量（已识别模块合计）')).toBe('32 GB');
    expect(value(hardware, 'memory', '系统总容量（操作系统）')).toMatch(/\d/);
    expect(value(hardware, 'memory', '配置速率（系统报告）')).toBe('4800 MHz');
    expect(value(hardware, 'memory', '配置电压')).toBe('1.1 V');
    expect(values(hardware, 'memory').filter((item: InfoRow): boolean => item.label === '料号').map((item: InfoRow): string => item.value)).toEqual(['PART-A', 'PART-B']);
    expect(memory.rows.some((item: InfoRow): boolean => item.label === '料号')).toBe(false);
  });

  it('GPU、磁盘与显示器各按设备分组，不推断显存类型或 SMART 健康度', async (): Promise<void> => {
    const hardware = await createHardwareService(fixture()).getHardware();
    for (const id of ['gpu', 'storage', 'display']) expect(findGroup(hardware, id).sections).toHaveLength(2);
    expect(value(hardware, 'gpu', '显存（系统报告）')).toBe('8 GB');
    expect(value(hardware, 'gpu', '总显存（驱动报告）')).toBe('12 GB');
    expect(value(hardware, 'gpu', '动态分配显存')).toBe('否');
    expect(value(hardware, 'gpu', '显存类型')).toBeUndefined();
    expect(value(hardware, 'storage', '固件版本')).toBe('FW-1');
    expect(value(hardware, 'storage', '每扇区字节数')).toBe('512 B');
    expect(value(hardware, 'storage', 'S.M.A.R.T. 状态（原始报告）')).toBe('unknown');
    expect(value(hardware, 'storage', '健康度')).toBeUndefined();
    expect(value(hardware, 'display', '物理尺寸（EDID）')).toBe('340 × 190 mm');
    expect(value(hardware, 'display', '逻辑桌面 X 坐标')).toBe('0 px');
    expect(values(hardware, 'display').some((item: InfoRow): boolean => item.value === '-2560 px')).toBe(true);
  });

  it('卷、网卡、电池、音频保留有意义的零值与 false，缺失布尔值仍显示未提供', async (): Promise<void> => {
    const hardware = await createHardwareService(fixture()).getHardware();
    for (const id of ['volumes', 'network', 'battery', 'audio']) expect(findGroup(hardware, id).sections).toHaveLength(2);
    expect(value(hardware, 'volumes', '已用容量')).toBe('0 B');
    expect(value(hardware, 'volumes', '已用比例')).toBe('0%');
    expect(values(hardware, 'volumes').some((item: InfoRow): boolean => item.label === '可用容量' && item.value === '0 B')).toBe(true);
    expect(value(hardware, 'battery', '电量')).toBe('0%');
    expect(value(hardware, 'battery', '循环次数')).toBe('0 次');
    expect(value(hardware, 'battery', '当前容量（估算）')).toBe('0 mWh');
    expect(value(hardware, 'battery', '设计容量')).toBe('50000 mWh');
    expect(value(hardware, 'battery', '充电状态')).toBe('未充电');
    expect(value(hardware, 'audio', '默认设备')).toBe('否');
    expect(findGroup(hardware, 'audio').sections?.[1]?.rows.find((item: InfoRow): boolean => item.label === '默认设备')?.value).toBe('未提供');
  });

  it('无电池是有效检测结果；可选采集源缺失不创建故障或零设备结论', async (): Promise<void> => {
    const hardware = await createHardwareService(fixture({ battery: async () => ({ hasBattery: false }), fsSize: undefined, networkInterfaces: undefined, audio: undefined })).getHardware();
    expect(findGroup(hardware, 'battery').summary).toBe('未检测到电池');
    expect(findGroup(hardware, 'battery').error).toBeUndefined();
    for (const id of ['volumes', 'network', 'audio']) {
      expect(findGroup(hardware, id).summary).toBe('未提供');
      expect(findGroup(hardware, id).error).toBeUndefined();
    }
    expect(hardware.warnings).toHaveLength(0);
  });

  it('设备查询失败明确报告失败，不伪装成已识别零设备', async (): Promise<void> => {
    const hardware = await createHardwareService(fixture({ graphics: async () => { throw new Error('fixture'); }, fsSize: async () => { throw new Error('fixture'); } })).getHardware();
    for (const id of ['gpu', 'display', 'volumes']) {
      expect(findGroup(hardware, id).summary).toBe('未提供');
      expect(findGroup(hardware, id).error).toBeTruthy();
    }
    expect(hardware.warnings).toHaveLength(3);
  });

  it('CPU 已附带特征标志时不重复启动可选查询', async (): Promise<void> => {
    const readFlags = vi.fn(async (): Promise<string> => 'unnecessary');
    const hardware = await createHardwareService(fixture({ cpu: async () => ({ brand: 'CPU', flags: 'provided' }), cpuFlags: readFlags })).getHardware();
    expect(value(hardware, 'cpu', '特征标志')).toBe('provided');
    expect(readFlags).not.toHaveBeenCalled();
  });
});

describe('提供器默认值与报告白名单', (): void => {
  it('Windows 未真正查询的混合核心数、循环次数和模糊默认布尔值归为未知', (): void => {
    expect(normalizeCpuProvider({ brand: 'Truncated', performanceCores: 24, efficiencyCores: 0, virtualization: false }, true, 'Full Native CPU')).toMatchObject({ brand: 'Full Native CPU', performanceCores: null, efficiencyCores: null, virtualization: null });
    expect(normalizeBatteryProvider({ cycleCount: 0, percent: 0 }, true)).toMatchObject({ cycleCount: null, percent: 0 });
    expect(normalizeBatteryProvider({ cycleCount: 0 }, false).cycleCount).toBe(0);
    expect(normalizeMemoryProvider([{ ecc: false }, { ecc: true }], true).map((item) => item.ecc)).toEqual([null, true]);
    const graphics = normalizeGraphicsProvider({ controllers: [{ vramDynamic: false }], displays: [{ builtin: false, connection: '' }, { builtin: true, connection: 'Internal' }] }, true);
    expect(graphics.controllers[0]?.vramDynamic).toBeNull();
    expect(graphics.displays[0]?.builtin).toBeNull();
    expect(graphics.displays[1]?.builtin).toBe(true);
  });

  it('采集源携带的序列号、MAC 和 IP 不进入快照或导出报告内容', async (): Promise<void> => {
    const board = { model: 'Fixture Board', serial: 'SECRET-BOARD-SERIAL' };
    const memory = [{ bank: 'BANK 0', size: 1024, serialNum: 'SECRET-MEMORY-SERIAL' }];
    const disks = [{ name: 'Fixture Disk', serialNum: 'SECRET-DISK-SERIAL' }];
    const graphics = { controllers: [{ model: 'Fixture GPU', serial: 'SECRET-GPU-SERIAL' }], displays: [{ model: 'Fixture Display', serial: 'SECRET-DISPLAY-SERIAL' }] };
    const network = [{ iface: 'Ethernet', mac: 'SECRET-MAC-ADDRESS', ip4: 'SECRET-IP4-ADDRESS', ip6: 'SECRET-IP6-ADDRESS' }];
    const computer = { model: 'Fixture PC', serial: 'SECRET-PC-SERIAL', uuid: 'SECRET-UUID' };
    const hardware = await createHardwareService(fixture({ baseboard: async () => board, memLayout: async () => memory,
      diskLayout: async () => disks, graphics: async () => graphics, networkInterfaces: async () => network, system: async () => computer,
      battery: async () => ({ hasBattery: true, serial: 'SECRET-BATTERY-SERIAL' }), bios: async () => ({ serial: 'SECRET-BIOS-SERIAL' }),
    })).getHardware();
    expect(JSON.stringify(hardware)).not.toContain('SECRET-');
    expect(JSON.stringify({ hardware })).not.toMatch(/serialNum|"serial"|"mac"|"ip4"|"ip6"|"uuid"/);
    expect(value(hardware, 'network', '接口名称')).toBe('Ethernet');
  });
});
