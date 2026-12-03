import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import si from 'systeminformation';
import type { NetworkAdapter, NetworkDiagnosis, NetworkSnapshot, NetworkStep } from '../../shared/contracts';
import { BoundedCollector } from '../collector';
import { numericValue, queryWindows, records, runCommand, systemExecutable } from './runtime';

const configurationScript = `@(Get-CimInstance Win32_NetworkAdapterConfiguration -Filter 'IPEnabled=True' | ForEach-Object {
  [pscustomobject]@{ Name=$_.Description; Address=@($_.IPAddress); Gateway=@($_.DefaultIPGateway); Dns=@($_.DNSServerSearchOrder) }
}) | ConvertTo-Json -Depth 4 -Compress`;

export function validateNetworkTarget(value: unknown): string {
  if (typeof value !== 'string' || value.length > 253 || value !== value.trim() || !value) throw new Error('请输入主机名或 IP 地址');
  if (isIP(value)) return value;
  if (!/^(?=.{1,253}$)[a-z\d](?:[a-z\d-]{0,61}[a-z\d])?(?:\.[a-z\d](?:[a-z\d-]{0,61}[a-z\d])?)*\.?$/i.test(value)) throw new Error('目标仅支持主机名或 IP，不接受网址、端口和命令参数');
  return value.toLowerCase();
}

function stringArray(value: unknown): string[] {
  return (Array.isArray(value) ? value : []).filter((item: unknown): item is string => typeof item === 'string' && Boolean(item));
}

export function applyNetworkConfiguration(adapters: NetworkAdapter[], value: unknown): NetworkAdapter[] {
  const configurations = records(value);
  return adapters.map((adapter: NetworkAdapter): NetworkAdapter => {
    const config = configurations.find((item: Record<string, unknown>): boolean => item.Name === adapter.name || stringArray(item.Address).includes(adapter.ipv4));
    return { ...adapter, gateway: config ? stringArray(config.Gateway)[0] || '' : '', dns: config ? stringArray(config.Dns) : [] };
  });
}

const networkCollector = new BoundedCollector<NetworkSnapshot>(async (): Promise<NetworkSnapshot> => {
  const warnings: string[] = [];
  const interfaces = await si.networkInterfaces();
  const adapters: NetworkAdapter[] = (Array.isArray(interfaces) ? interfaces : [interfaces]).filter((item): boolean => !item.internal).map((item): NetworkAdapter => ({
    name: item.ifaceName || item.iface, kind: item.type || '未知', state: item.operstate || 'unknown', ipv4: item.ip4 || '', subnet: item.ip4subnet || '',
    gateway: '', dns: [], speedMbps: numericValue(item.speed), virtual: typeof item.virtual === 'boolean' ? item.virtual : null,
  }));
  let configured = adapters;
  if (process.platform === 'win32') {
    try { configured = applyNetworkConfiguration(adapters, await queryWindows(configurationScript)); }
    catch { warnings.push('网关与 DNS 配置读取失败或超时，其他网卡信息仍可查看。'); }
  }
  return { capturedAt: new Date().toISOString(), adapters: configured, warnings };
}, { timeoutMs: 14_000, cacheMs: 3_000 });

export async function getNetwork(): Promise<NetworkSnapshot> {
  const result = await networkCollector.read();
  return result.value || { capturedAt: new Date().toISOString(), adapters: [], warnings: [result.error || '无法读取网卡信息'] };
}

export interface PingResult { received: number; latencyMs: number | null; lossPercent: number; lines: string[] }

/** TTL 和 ms 为 Windows ping 的固定协议字段，避免依赖中英文统计标题。 */
export function parsePingOutput(output: string): PingResult {
  const lines = output.split(/\r?\n/).map((line: string): string => line.trim()).filter(Boolean).slice(0, 20);
  const replies = lines.filter((line: string): boolean => /ttl\s*=/i.test(line) || (!/ttl/i.test(line) && /[:：]\s*[^:\r\n]*[=<]\s*\d+\s*ms\b/i.test(line)));
  const latencies = replies.map((line: string): number | null => {
    const match = line.match(/([=<])\s*(\d+)\s*ms\b/i);
    return match && match[1] === '=' ? Number(match[2]) : null;
  }).filter((value: number | null): value is number => value !== null);
  const received = Math.min(3, replies.length);
  return { received, latencyMs: latencies.length === received && received > 0 ? Math.round(latencies.reduce((sum: number, value: number): number => sum + value, 0) / latencies.length * 10) / 10 : null,
    lossPercent: Math.round((3 - received) / 3 * 100), lines };
}

async function ping(target: string): Promise<PingResult> {
  const output = await runCommand(systemExecutable('PING.EXE'), ['-n', '3', '-w', '1000', validateNetworkTarget(target)], 7_000, await pingEncoding());
  return parsePingOutput(output.stdout);
}

let nativeEncoding: Promise<string> | undefined;

function pingEncoding(): Promise<string> {
  // Windows 原生命令使用 OEM 代码页；PowerShell 的 UTF-8 输出设置不会改变 ping 的输出编码。
  nativeEncoding ??= queryWindows('[System.Globalization.CultureInfo]::CurrentCulture.TextInfo.OEMCodePage | ConvertTo-Json -Compress', 5_000).then((value: unknown): string => {
    const encodings: Record<string, string> = { '936': 'gbk', '950': 'big5', '932': 'shift_jis', '949': 'euc-kr', '866': 'ibm866', '874': 'windows-874', '65001': 'utf-8' };
    return encodings[String(value)] || 'windows-1252';
  }).catch((): string => 'utf-8');
  return nativeEncoding;
}

async function pingStep(id: 'gateway' | 'target', title: string, target: string): Promise<NetworkStep> {
  const result = await ping(target);
  return { id, title, target, status: result.received === 3 ? 'passed' : 'warning',
    summary: result.received ? `收到 ${result.received}/3 个 ICMP 回复，丢包 ${result.lossPercent}%` : '未收到 ICMP 回复；目标或防火墙可能禁用此协议，不能据此判断网络中断',
    details: result.lines.length ? result.lines : ['ping 未返回可读结果，可能因系统限制或超时。'], latencyMs: result.latencyMs, lossPercent: result.lossPercent };
}

const dnsCollectors = new Map<string, BoundedCollector<string[]>>();
const pendingDnsTargets = new Set<string>();
const pendingDiagnosisTargets = new Set<string>();

async function dnsStep(target: string): Promise<NetworkStep> {
  if (isIP(target)) return { id: 'dns', title: '域名解析', status: 'manual', summary: '当前目标是 IP 地址，本次无需解析域名', details: ['输入域名后可检查当前系统 DNS 解析。'] };
  let collector = dnsCollectors.get(target);
  if (!collector) {
    collector = new BoundedCollector(async (): Promise<string[]> => {
      pendingDnsTargets.add(target);
      try { return (await lookup(target, { all: true })).map((item): string => item.address); }
      finally { pendingDnsTargets.delete(target); }
    }, { timeoutMs: 5_000, cacheMs: 3_000 });
    dnsCollectors.set(target, collector);
  }
  const result = await collector.read();
  return result.value?.length ? { id: 'dns', title: '域名解析', target, status: 'passed', summary: `系统解析返回 ${result.value.length} 个地址`, details: result.value } :
    { id: 'dns', title: '域名解析', target, status: 'warning', summary: '域名解析失败或超时，请核对目标与 DNS 配置', details: [result.error || '系统解析未返回地址'] };
}

const diagnoses = new Map<string, BoundedCollector<NetworkDiagnosis>>();

export async function diagnoseNetwork(input: string): Promise<NetworkDiagnosis> {
  const target = validateNetworkTarget(input);
  if (process.platform !== 'win32') throw new Error('网络诊断当前支持 Windows');
  let collector = diagnoses.get(target);
  if (!collector) {
    // 目标数量有上限，正在进行的查询不驱逐，避免通过频繁切换目标积压查询。
    if (diagnoses.size >= 8) {
      const oldest = [...diagnoses.keys()].find((key: string): boolean => !pendingDiagnosisTargets.has(key) && !pendingDnsTargets.has(key));
      if (!oldest) throw new Error('正在诊断的目标过多，请稍后重试');
      diagnoses.delete(oldest);
      dnsCollectors.delete(oldest);
    }
    collector = new BoundedCollector(async (): Promise<NetworkDiagnosis> => {
      pendingDiagnosisTargets.add(target);
      try {
      const network = await getNetwork();
      const active = network.adapters.filter((item: NetworkAdapter): boolean => item.state === 'up' && Boolean(item.ipv4));
      const gatewayAdapter = active.find((item: NetworkAdapter): boolean => Boolean(item.gateway));
      const gateway = gatewayAdapter?.gateway;
      const adapterStep: NetworkStep = { id: 'adapter', title: '网卡与本机地址', status: active.length ? 'passed' : network.warnings.length ? 'unavailable' : 'warning',
        summary: active.length ? `发现 ${active.length} 个已连接且具有 IPv4 地址的网卡` : '未发现具有 IPv4 地址的已连接网卡',
        details: active.map((item: NetworkAdapter): string => `${item.name} · ${item.ipv4} · 网关 ${item.gateway || '未提供'}`) };
      const [gatewayStep, resolution, destination] = await Promise.all([
        gateway ? pingStep('gateway', '已连接网卡的网关', gateway).then((step: NetworkStep): NetworkStep => ({ ...step, details: [`选取网卡：${gatewayAdapter?.name || '未知'}。使用该网卡配置的网关；本次未比较多网卡或 VPN 的系统路由优先级。`, ...step.details] })) : Promise.resolve<NetworkStep>({ id: 'gateway', title: '已连接网卡的网关', status: 'unavailable', summary: '未读取到已连接网卡的网关', details: ['仅本地或 IPv6 连接也可能没有 IPv4 网关。'] }),
        dnsStep(target), pingStep('target', '目标连通性', target),
      ]);
      return { capturedAt: new Date().toISOString(), target, steps: [adapterStep, gatewayStep, resolution, destination], warnings: network.warnings };
      } finally { pendingDiagnosisTargets.delete(target); }
    }, { timeoutMs: 23_000, cacheMs: 3_000 });
    diagnoses.set(target, collector);
  }
  const result = await collector.read();
  return result.value || { capturedAt: new Date().toISOString(), target, steps: [], warnings: [result.error || '诊断未完成'] };
}
