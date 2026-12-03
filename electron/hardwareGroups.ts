import os from 'node:os';
import type { HardwareGroup, HardwareSection } from '../shared/contracts';
import type { CollectionResult } from './collector';
import type { AudioData, BatteryData, BiosData, BoardData, CpuData, DiskData, GraphicsController, GraphicsData, GraphicsDisplay, MemoryData, NetworkData, OsData, SystemData, VolumeData } from './hardwareTypes';
import { booleanText, byteText, countText, dimensions, group, megabyteText, numberText, row, section, signedNumber, temperatureText, text, unavailable } from './hardwareFormat';
import { isVirtualGraphicsController } from './windowsTemperature';
import { mergeWindowsDisplayData, type WindowsDisplayData } from './windowsDisplay';

export function cpuGroup(result: CollectionResult<CpuData>, flags: CollectionResult<string | undefined>, label: string): HardwareGroup {
  const chip = result.value;
  const features = text(chip?.flags || flags.value);
  return group('cpu', '处理器', label, [row('型号', label), row('厂商', chip?.manufacturer),
    row('物理核心', numberText(chip?.physicalCores)), row('逻辑处理器', numberText(chip?.cores ?? os.cpus().length)),
    row('报告频率', numberText(chip?.speed, ' GHz')), row('最高频率（系统报告）', numberText(chip?.speedMax, ' GHz')),
  ], result.error || flags.error, [
    section('cpu-specs', '处理器规格', [row('最低频率（系统报告）', numberText(chip?.speedMin, ' GHz')),
      row('插槽', chip?.socket), row('处理器数量', numberText(chip?.processors)), row('厂商标识', chip?.vendor),
      row('Family', chip?.family), row('Model', chip?.model), row('Stepping', chip?.stepping), row('Revision', chip?.revision),
      row('虚拟化支持', booleanText(chip?.virtualization, '支持', '不支持')),
      row('性能核心（如已报告）', numberText(chip?.performanceCores, '', true)), row('能效核心（如已报告）', numberText(chip?.efficiencyCores, '', true)),
    ]),
    section('cpu-cache', '处理器缓存', [row('L1 数据缓存', byteText(chip?.cache?.l1d)), row('L1 指令缓存', byteText(chip?.cache?.l1i)),
      row('L2 缓存', byteText(chip?.cache?.l2)), row('L3 缓存', byteText(chip?.cache?.l3)),
    ]),
    section('cpu-features', '系统报告的基础特征', [row('特征标志', features), row('范围说明', 'Windows 仅报告部分基础特征，未列出不代表不支持完整指令集。')]),
  ]);
}

function gpuSection(card: GraphicsController, index: number): HardwareSection {
  return section(`gpu-${index}`, `显卡 ${index + 1} · ${text(card.model)}`, [row('厂商', card.vendor),
    row('显存（系统报告）', megabyteText(card.vram)), row('动态分配显存', booleanText(card.vramDynamic)),
    row('总显存（驱动报告）', megabyteText(card.memoryTotal)), row('驱动版本', card.driverVersion), row('总线类型', card.bus),
    row('总线地址', card.busAddress || card.pciBus), row('厂商 ID', card.vendorId), row('设备 ID', card.deviceId),
    row('子厂商', card.subVendor), row('子设备 ID', card.subDeviceId),
    row('核心数量（如已报告）', numberText(card.cores)), row('核心频率（采集时）', numberText(card.clockCore, ' MHz')),
    row('显存频率（采集时）', numberText(card.clockMemory, ' MHz')), row('功率上限', numberText(card.powerLimit, ' W')),
    row('GPU 温度（采集时）', temperatureText(card.temperatureGpu)),
  ]);
}

function displaySection(display: GraphicsDisplay, index: number): HardwareSection {
  return section(`display-${index}`, `显示器 ${index + 1} · ${text(display.model)}`, [row('厂商', display.vendor),
    row('面板原生分辨率（EDID）', dimensions(display.nativeResolutionX, display.nativeResolutionY, 'px')),
    row('当前输出分辨率（物理）', dimensions(display.currentOutputResolutionX, display.currentOutputResolutionY, 'px')),
    row('当前桌面分辨率（逻辑）', dimensions(display.currentResX, display.currentResY, 'px')),
    row('系统显示缩放', numberText(display.scalingPercent, '%', true)),
    row('物理尺寸（EDID）', dimensions(display.physicalSizeXmm, display.physicalSizeYmm, 'mm')), row('当前刷新率', numberText(display.currentRefreshRate, ' Hz')),
    row('色深', numberText(display.pixelDepth, ' bit')), row('连接方式', display.connection), row('主显示器', booleanText(display.main)),
    row('内置屏标志（系统报告）', booleanText(display.builtin)), row('生产年份', numberText(display.productionYear)),
    row('逻辑桌面 X 坐标', signedNumber(display.positionX, ' px')), row('逻辑桌面 Y 坐标', signedNumber(display.positionY, ' px')),
  ]);
}

export function physicalGraphicsControllers(controllers: readonly GraphicsController[]): GraphicsController[] {
  return controllers.filter((card: GraphicsController): boolean => !isVirtualGraphicsController(`${card.model ?? ''} ${card.vendor ?? ''}`));
}

export function graphicsGroups(result: CollectionResult<GraphicsData>, windowsDisplays: readonly WindowsDisplayData[] = []): [HardwareGroup, HardwareGroup] {
  const cards = physicalGraphicsControllers(result.value?.controllers ?? []);
  const displays = mergeWindowsDisplayData(result.value?.displays ?? [], [...windowsDisplays]);
  return [
    group('gpu', '显卡', cards.map((card: GraphicsController): string => text(card.model)).join(' / ') || unavailable,
      [row('设备数量', countText(cards, '张', result.error))], result.error, cards.map(gpuSection)),
    group('display', '显示器', countText(displays, '台', result.error),
      [row('设备数量', countText(displays, '台', result.error))], result.error, displays.map(displaySection)),
  ];
}

export function memoryGroup(result: CollectionResult<MemoryData[]>): HardwareGroup {
  const modules = result.value ?? [];
  const installed = modules.reduce((total: number, memory: MemoryData): number => total + (typeof memory.size === 'number' && memory.size > 0 ? memory.size : 0), 0);
  return group('memory', '内存', byteText(os.totalmem()), [row('已安装容量（已识别模块合计）', byteText(installed)), row('系统总容量（操作系统）', byteText(os.totalmem())),
    row('已识别内存条', countText(modules, '条', result.error)),
  ], result.error, modules.map((memory: MemoryData, index: number): HardwareSection => section(`memory-${index}`,
    `内存 ${index + 1} · ${memory.bank || '插槽未提供'}`, [row('容量', byteText(memory.size)), row('内存类型', memory.type),
      row('内存形态', memory.formFactor), row('配置速率（系统报告）', numberText(memory.clockSpeed, ' MHz')),
      row('厂商', memory.manufacturer), row('料号', memory.partNum), row('ECC（系统报告）', booleanText(memory.ecc)),
      row('配置电压', numberText(memory.voltageConfigured, ' V')), row('最低电压', numberText(memory.voltageMin, ' V')),
      row('最高电压', numberText(memory.voltageMax, ' V')),
    ], `${byteText(memory.size)} · ${text(memory.type)}`)));
}

export function storageGroup(result: CollectionResult<DiskData[]>): HardwareGroup {
  const disks = result.value ?? [];
  return group('storage', '存储设备', countText(disks, '块', result.error),
    [row('物理磁盘数量', countText(disks, '块', result.error))], result.error,
    disks.map((disk: DiskData, index: number): HardwareSection => section(`disk-${index}`, `硬盘 ${index + 1} · ${text(disk.name)}`,
      [row('厂商', disk.vendor), row('容量', byteText(disk.size)), row('类型', disk.type), row('接口', disk.interfaceType),
        row('固件版本', disk.firmwareRevision), row('每扇区字节数', numberText(disk.bytesPerSector, ' B')),
        row('总扇区数', numberText(disk.totalSectors)), row('总柱面数', numberText(disk.totalCylinders)),
        row('总磁头数', numberText(disk.totalHeads)), row('每磁道扇区数', numberText(disk.sectorsPerTrack)),
        row('S.M.A.R.T. 状态（原始报告）', disk.smartStatus), row('温度（采集时）', temperatureText(disk.temperature)),
      ], `${text(disk.type)} · ${byteText(disk.size)}`)));
}

export function motherboardGroup(boardResult: CollectionResult<BoardData>, biosResult: CollectionResult<BiosData>, operating?: OsData): HardwareGroup {
  const board = boardResult.value;
  const bios = biosResult.value;
  return group('motherboard', '主板与固件', text(board?.model), [row('主板厂商', board?.manufacturer), row('主板型号', board?.model),
    row('主板版本', board?.version), row('最大内存容量', byteText(board?.memMax)), row('内存插槽数', numberText(board?.memSlots)),
  ], boardResult.error || biosResult.error, [section('bios', 'BIOS / UEFI', [row('BIOS 厂商', bios?.vendor), row('BIOS 版本', bios?.version),
    row('BIOS 日期', bios?.releaseDate), row('固件 Revision', bios?.revision), row('UEFI 启动', booleanText(operating?.uefi)),
  ])]);
}

function architectureBits(architecture: string): string {
  if (['x64', 'arm64', 'ppc64', 's390x', 'riscv64', 'mips64el'].includes(architecture)) return '64 位';
  if (['ia32', 'arm', 'mips', 'mipsel', 'ppc', 's390'].includes(architecture)) return '32 位';
  return unavailable;
}

function normalizedServicePack(value: unknown): string {
  return value === '0' || value === '0.0' ? unavailable : text(value);
}

export function systemGroup(systemResult: CollectionResult<SystemData>, osResult: CollectionResult<OsData>, osLabel: string): HardwareGroup {
  const operating = osResult.value;
  const computer = systemResult.value;
  return group('system', '系统信息', osLabel, [row('操作系统', osLabel), row('系统架构', operating?.arch || os.arch()),
    row('系统位数', architectureBits(operating?.arch || os.arch())), row('系统版本号', operating?.build),
    row('内核版本', operating?.kernel || os.release()), row('设备名称', operating?.hostname || os.hostname()),
    row('整机厂商', computer?.manufacturer), row('整机型号', computer?.model),
  ], osResult.error || systemResult.error, [section('system-details', '系统与整机规格', [row('整机版本', computer?.version),
    row('产品 SKU', computer?.sku), row('系统代号', operating?.codename), row('补丁版本', normalizedServicePack(operating?.servicepack)),
    row('是否为虚拟机（系统报告）', booleanText(computer?.virtual)), row('虚拟化宿主类型', computer?.virtualHost),
    row('系统 Hypervisor 标志', booleanText(operating?.hypervizor)), row('远程会话', booleanText(operating?.remoteSession)),
    row('字符代码页', operating?.codepage),
  ])]);
}

export function volumesGroup(result: CollectionResult<VolumeData[] | undefined>): HardwareGroup {
  const volumes = result.value ?? [];
  return group('volumes', '分区与卷', countText(volumes, '个', result.error), [row('卷数量', countText(volumes, '个', result.error))], result.error,
    volumes.map((volume: VolumeData, index: number): HardwareSection => section(`volume-${index}`, `卷 ${index + 1} · ${text(volume.mount || volume.fs)}`,
      [row('文件系统', volume.type), row('设备 / 卷', volume.fs), row('挂载位置', volume.mount),
        row('总容量', byteText(volume.size)), row('已用容量', byteText(volume.used, true)), row('可用容量', byteText(volume.available, true)),
        row('已用比例', numberText(volume.use, '%', true)), row('读写状态', booleanText(volume.rw, '可读写', '只读')),
      ])));
}

export function networkGroup(result: CollectionResult<NetworkData[] | undefined>): HardwareGroup {
  const interfaces = result.value ?? [];
  return group('network', '网络适配器', countText(interfaces, '个', result.error), [row('适配器数量', countText(interfaces, '个', result.error))], result.error,
    interfaces.map((network: NetworkData, index: number): HardwareSection => section(`network-${index}`, `网卡 ${index + 1} · ${text(network.ifaceName || network.iface)}`,
      [row('接口名称', network.iface), row('硬件类型', network.type), row('链路速率（非实时网速）', numberText(network.speed, ' Mbit/s')),
        row('虚拟适配器（系统报告）', booleanText(network.virtual)), row('内部接口', booleanText(network.internal)),
        row('默认接口', booleanText(network.default)), row('接口状态（驱动上报）', network.operstate), row('DHCP', booleanText(network.dhcp)),
      ])));
}

function batteryModel(value: unknown): string {
  const model = text(value);
  return /^[A-Z0-9]{16,}$/.test(model) ? unavailable : model;
}

function batterySection(battery: BatteryData, index: number): HardwareSection {
  const unit = battery.capacityUnit?.trim() || '（单位未提供）';
  return section(`battery-${index}`, `电池 ${index + 1} · ${batteryModel(battery.model)}`, [row('厂商', battery.manufacturer), row('化学类型', battery.type),
    row('电量', numberText(battery.percent, '%', true)), row('充电状态', booleanText(battery.isCharging, '充电中', '未充电')),
    row('外接电源', booleanText(battery.acConnected, '已连接', '未连接')), row('设计容量', numberText(battery.designedCapacity, ` ${unit}`)),
    row('满充容量', numberText(battery.maxCapacity, ` ${unit}`)), row('当前容量（估算）', numberText(battery.currentCapacity, ` ${unit}`, true)),
    row('设计电压', numberText(battery.voltage, ' V')), row('循环次数', numberText(battery.cycleCount, ' 次', true)),
    row('预计剩余时间', numberText(battery.timeRemaining, ' 分钟', true)),
  ]);
}

export function batteryGroup(result: CollectionResult<BatteryData | undefined>): HardwareGroup {
  const battery = result.value;
  if (!result.error && battery?.hasBattery === false) return group('battery', '电池与电源', '未检测到电池', [row('检测结果', '未检测到电池')]);
  const batteries = battery?.hasBattery ? [battery, ...(battery.additionalBatteries ?? [])] : [];
  return group('battery', '电池与电源', countText(batteries, '组', result.error), [row('电池数量', countText(batteries, '组', result.error))], result.error, batteries.map(batterySection));
}

export function audioGroup(result: CollectionResult<AudioData[] | undefined>): HardwareGroup {
  const devices = result.value ?? [];
  return group('audio', '音频设备', countText(devices, '个', result.error), [row('设备数量', countText(devices, '个', result.error))], result.error,
    devices.map((audio: AudioData, index: number): HardwareSection => section(`audio-${index}`, `音频 ${index + 1} · ${text(audio.name)}`,
      [row('厂商', audio.manufacturer), row('类型（系统报告）', audio.type), row('驱动', audio.driver), row('Revision', audio.revision),
        row('默认设备', booleanText(audio.default)), row('输入标志', booleanText(audio.in)), row('输出标志', booleanText(audio.out)),
        row('声道', audio.channel), row('状态（系统报告）', audio.status),
      ])));
}
