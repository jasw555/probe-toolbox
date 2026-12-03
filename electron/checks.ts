import type { CheckInput, CheckResult, CheckSession, HardwareSnapshot, LiveSnapshot } from '../shared/contracts';
import { checkModules, checkStatusLabels } from '../shared/checks';

function isText(value: unknown, maximum: number): value is string {
  return typeof value === 'string' && value.trim().length > 0 && value.length <= maximum;
}

export function isCheckInput(value: unknown): value is CheckInput {
  if (!value || typeof value !== 'object') return false;
  return 'id' in value && isText(value.id, 80) && /^[a-z][a-z0-9-]*$/.test(value.id)
    && 'module' in value && checkModules.some((module): boolean => module.id === value.module)
    && 'title' in value && isText(value.title, 160)
    && 'status' in value && typeof value.status === 'string' && Object.hasOwn(checkStatusLabels, value.status)
    && 'summary' in value && isText(value.summary, 2000)
    && 'details' in value && Array.isArray(value.details) && value.details.length <= 40
    && value.details.every((detail: unknown): boolean => isText(detail, 4000))
    && 'source' in value && (value.source === 'automatic' || value.source === 'manual');
}

export class CheckStore {
  private startedAt: string = new Date().toISOString();
  private updatedAt: string = this.startedAt;
  private readonly records: Map<string, CheckResult> = new Map<string, CheckResult>();

  public read(): CheckSession {
    return { startedAt: this.startedAt, updatedAt: this.updatedAt, results: [...this.records.values()].map((result: CheckResult): CheckResult => ({ ...result, details: [...result.details] })) };
  }

  public record(input: unknown): CheckResult {
    if (!isCheckInput(input)) throw new Error('检测结果参数无效');
    if (!this.records.has(input.id) && this.records.size >= 120) throw new Error('本次检测记录已达上限，请先清空结果');
    const result: CheckResult = { ...input, details: [...input.details], observedAt: new Date().toISOString() };
    this.records.set(input.id, result);
    this.updatedAt = result.observedAt;
    return { ...result, details: [...result.details] };
  }

  public clear(): CheckSession {
    this.records.clear();
    this.startedAt = new Date().toISOString();
    this.updatedAt = this.startedAt;
    return this.read();
  }

  public hardware(snapshot: HardwareSnapshot): void {
    this.record({ id: 'hardware-snapshot', module: 'hardware', title: '硬件信息采集', status: snapshot.warnings.length ? 'warning' : 'passed',
      summary: `已采集 ${snapshot.groups.length} 类硬件信息；仅表示信息读取情况。`,
      details: snapshot.warnings.length ? snapshot.warnings : [snapshot.cpuLabel, snapshot.osLabel], source: 'automatic' });
  }

  public temperature(snapshot: LiveSnapshot): void {
    const readable = snapshot.sensors.filter((sensor): boolean => sensor.celsius !== null);
    const missing = snapshot.sensors.length - readable.length;
    this.record({ id: 'temperature-snapshot', module: 'temperature', title: '温度传感器读取',
      status: !readable.length ? 'unavailable' : missing ? 'warning' : 'passed',
      summary: `可读取 ${readable.length} 项，未提供读数 ${missing} 项；未进行负载或散热合格判定。`,
      details: snapshot.sensors.map((sensor): string => `${sensor.label}：${sensor.celsius === null ? '无可用读数' : `${sensor.celsius} °C`}（${sensor.source}）`).slice(0, 40), source: 'automatic' });
  }
}
