import { afterEach, describe, expect, it, vi } from 'vitest';
import { BoundedCollector } from '../electron/collector';
import { createHardwareService, normalizeTemperature, type HardwareSource } from '../electron/hardware';

function sourceFixture(overrides: Partial<HardwareSource> = {}): HardwareSource {
  return {
    cpu: async () => ({ brand: 'Fixture CPU', cores: 8, physicalCores: 4 }),
    graphics: async () => ({ controllers: [{ model: 'Fixture GPU', temperatureGpu: 47 }], displays: [] }),
    memLayout: async () => [], diskLayout: async () => [{ name: 'Fixture SSD', temperature: 35 }],
    baseboard: async () => ({ model: 'Fixture Board' }), system: async () => ({ model: 'Fixture PC' }),
    osInfo: async () => ({ distro: 'Fixture OS', release: '1.0' }), bios: async () => ({}),
    cpuTemperature: async () => ({ main: 52.456, cores: [] }), currentLoad: async () => ({ currentLoad: 23.4 }),
    ...overrides,
  };
}

afterEach((): void => { vi.useRealTimers(); });

describe('温度归一化', (): void => {
  it.each([
    [-1, null], [0, null], [NaN, null], [Infinity, null], [-Infinity, null],
    ['52', null], [undefined, null], [null, null], [201, null], [52.456, 52.5], [200, 200],
  ])('将 %s 归一化为 %s', (input: unknown, expected: number | null): void => {
    expect(normalizeTemperature(input)).toBe(expected);
  });
});

describe('系统采集超时与缓存', (): void => {
  it('同一底层任务允许实时请求先超时，而静态请求继续等待真实结果', async (): Promise<void> => {
    vi.useFakeTimers();
    let settle: (value: number) => void = (): void => {};
    const read = vi.fn((): Promise<number> => new Promise((resolve): void => { settle = resolve; }));
    const collector = new BoundedCollector(read, { timeoutMs: 20, cacheMs: 100 });
    const live = collector.read(false, 20);
    const hardware = collector.read(false, 100);
    expect(collector.read(false, 20)).toBe(live);
    expect(collector.read(false, 100)).toBe(hardware);
    let hardwareFinished = false;
    void hardware.then((): void => { hardwareFinished = true; });
    await vi.advanceTimersByTimeAsync(21);
    expect(await live).toEqual({ error: '读取超时，当前数据不可用' });
    expect(hardwareFinished).toBe(false);
    settle(42);
    await vi.advanceTimersByTimeAsync(0);
    expect(await hardware).toEqual({ value: 42 });
    expect(read).toHaveBeenCalledTimes(1);
  });

  it('超时后不重复启动尚未结束的底层任务，结束后允许继续采集', async (): Promise<void> => {
    vi.useFakeTimers();
    let settle: (value: number) => void = (): void => {};
    const read = vi.fn((): Promise<number> => new Promise((resolve): void => { settle = resolve; }));
    const collector = new BoundedCollector(read, { timeoutMs: 20, cacheMs: 100 });
    const first = collector.read();
    expect(collector.read()).toBe(first);
    await vi.advanceTimersByTimeAsync(21);
    expect(await first).toEqual({ error: '读取超时，当前数据不可用' });
    for (let index = 0; index < 50; index += 1) await collector.read(true);
    expect(read).toHaveBeenCalledTimes(1);
    settle(42);
    await vi.advanceTimersByTimeAsync(0);
    expect(await collector.read()).toEqual({ value: 42 });
    const refreshed = collector.read(true);
    await vi.advanceTimersByTimeAsync(0);
    expect(read).toHaveBeenCalledTimes(2);
    settle(43);
    expect(await refreshed).toEqual({ value: 43 });
  });

  it('捕获同步和异步读取失败，使其他设备仍可采集', async (): Promise<void> => {
    const synchronous = new BoundedCollector((): Promise<number> => { throw new Error('fixture'); }, { timeoutMs: 20, cacheMs: 100 });
    const asynchronous = new BoundedCollector((): Promise<number> => Promise.reject(new Error('fixture')), { timeoutMs: 20, cacheMs: 100 });
    expect(await synchronous.read()).toEqual({ error: '系统未能返回此项信息' });
    expect(await asynchronous.read()).toEqual({ error: '系统未能返回此项信息' });
  });
});

describe('硬件信息部分降级', (): void => {
  it('静态显卡与磁盘查询使用更长等待期限，同时实时监测可先返回', async (): Promise<void> => {
    vi.useFakeTimers();
    const graphics = vi.fn((): ReturnType<HardwareSource['graphics']> => new Promise((resolve): void => {
      setTimeout((): void => { resolve({ controllers: [{ model: 'Slow GPU', temperatureGpu: 62 }], displays: [] }); }, 40);
    }));
    const diskLayout = vi.fn((): ReturnType<HardwareSource['diskLayout']> => new Promise((resolve): void => {
      setTimeout((): void => { resolve([{ name: 'Slow SSD' }]); }, 50);
    }));
    const service = createHardwareService(sourceFixture({ graphics, diskLayout }), { staticTimeoutMs: 100, liveTimeoutMs: 20 });
    const hardwareResult = service.getHardware();
    const liveResult = service.getLive();
    await vi.advanceTimersByTimeAsync(21);
    expect((await liveResult).sensors.find((item) => item.kind === 'gpu')?.celsius).toBeNull();
    await vi.advanceTimersByTimeAsync(30);
    const snapshot = await hardwareResult;
    expect(snapshot.gpuLabel).toBe('Slow GPU');
    expect(snapshot.groups.find((item) => item.id === 'storage')?.summary).toBe('1 块已识别');
    expect(snapshot.warnings).toHaveLength(0);
    expect(graphics).toHaveBeenCalledTimes(1);
    expect(diskLayout).toHaveBeenCalledTimes(1);
  });

  it('静态超时快照只缓存五秒，之后自动重采恢复的数据', async (): Promise<void> => {
    vi.useFakeTimers();
    let calls = 0;
    const graphics = vi.fn((): ReturnType<HardwareSource['graphics']> => {
      calls += 1;
      if (calls > 1) return Promise.resolve({ controllers: [{ model: 'Recovered GPU' }], displays: [] });
      return new Promise((resolve): void => {
        setTimeout((): void => { resolve({ controllers: [{ model: 'Recovered GPU' }], displays: [] }); }, 80);
      });
    });
    const service = createHardwareService(sourceFixture({ graphics }), { staticTimeoutMs: 20, liveTimeoutMs: 10 });
    const initial = service.getHardware();
    await vi.advanceTimersByTimeAsync(21);
    const missing = await initial;
    expect(missing.groups.find((item) => item.id === 'gpu')?.error).toBeTruthy();
    await vi.advanceTimersByTimeAsync(100);
    expect(await service.getHardware()).toBe(missing);
    await vi.advanceTimersByTimeAsync(5_000);
    const recovered = await service.getHardware();
    expect(recovered.gpuLabel).toBe('Recovered GPU');
    expect(recovered.warnings).toHaveLength(0);
    expect(graphics).toHaveBeenCalledTimes(2);
  });

  it('CPU 读取失败仍保留显卡、主板和真实操作系统回退信息', async (): Promise<void> => {
    const service = createHardwareService(sourceFixture({ cpu: async () => { throw new Error('fixture'); } }));
    const hardware = await service.getHardware();
    expect(hardware.groups.map((item) => item.id)).toEqual(['cpu', 'gpu', 'memory', 'storage', 'motherboard', 'system', 'display', 'volumes', 'network', 'battery', 'audio']);
    expect(hardware.groups.find((item) => item.id === 'cpu')?.error).toBeTruthy();
    expect(hardware.gpuLabel).toBe('Fixture GPU');
    expect(hardware.groups.find((item) => item.id === 'motherboard')?.summary).toBe('Fixture Board');
    expect(hardware.totalMemory).toBeGreaterThan(0);
    expect(hardware.warnings).toHaveLength(1);
  });

  it('缺失的 CPU、GPU 温度保留 null，合法磁盘温度与其他实时数据继续返回', async (): Promise<void> => {
    const service = createHardwareService(sourceFixture({
      cpuTemperature: async () => ({ main: -1, cores: [0, -1, Infinity] }),
      graphics: async () => ({ controllers: [{ model: 'No sensor', temperatureGpu: -1 }], displays: [] }),
    }));
    const live = await service.getLive();
    expect(live.sensors.find((item) => item.kind === 'cpu')?.celsius).toBeNull();
    expect(live.sensors.find((item) => item.kind === 'gpu')?.celsius).toBeNull();
    expect(live.sensors.find((item) => item.kind === 'disk')?.celsius).toBe(35);
    expect(live.cpuLoad).toBe(23.4);
    expect(live.warnings).toHaveLength(2);
  });

  it('整包温度缺失时展示可用核心，且实时并发请求只发起一轮查询', async (): Promise<void> => {
    const readTemperature = vi.fn(async () => ({ main: -1, cores: [43.14, -1, 46] }));
    const service = createHardwareService(sourceFixture({ cpuTemperature: readTemperature }));
    const first = service.getLive();
    expect(service.getLive()).toBe(first);
    const live = await first;
    expect(live.sensors.find((item) => item.id === 'cpu-package')?.celsius).toBeNull();
    expect(live.sensors.find((item) => item.id === 'cpu-core-0')?.celsius).toBe(43.1);
    expect(live.sensors.find((item) => item.id === 'cpu-core-2')?.celsius).toBe(46);
    expect(live.warnings).toHaveLength(0);
    await service.getLive();
    expect(readTemperature).toHaveBeenCalledTimes(1);
  });

  it('单个传感器卡住时按时返回其他结果，后续轮询不积压传感器任务', async (): Promise<void> => {
    vi.useFakeTimers();
    const neverReturns = vi.fn((): Promise<{ main: number }> => new Promise((): void => {}));
    const service = createHardwareService(sourceFixture({ cpuTemperature: neverReturns }), { liveTimeoutMs: 20 });
    const result = service.getLive();
    await vi.advanceTimersByTimeAsync(21);
    const live = await result;
    expect(live.sensors.find((item) => item.kind === 'cpu')?.celsius).toBeNull();
    expect(live.sensors.find((item) => item.kind === 'gpu')?.celsius).toBe(47);
    await vi.advanceTimersByTimeAsync(2_000);
    await service.getLive();
    expect(neverReturns).toHaveBeenCalledTimes(1);
  });
});
