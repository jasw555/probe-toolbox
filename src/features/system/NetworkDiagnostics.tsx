import { useEffect, useRef, useState } from 'react';
import type { ReactElement } from 'react';
import { Globe2, Network, Play, Router } from 'lucide-react';
import type { NetworkDiagnosis, NetworkSnapshot } from '../../../shared/contracts';
import { errorMessage, formatTime } from '../../utils/format';
import { recordCheck } from '../../utils/checks';
import { EmptyState, Notices, SnapshotToolbar, StatusBadge } from './SystemShared';
import { checkDetails, networkStatus } from './systemView';
import { useSnapshot } from './useSnapshot';
import styles from './System.module.css';

async function loadNetwork(): Promise<NetworkSnapshot> {
  if (!window.toolbox) throw new Error('请在桌面程序中使用网络诊断');
  return window.toolbox.getNetwork();
}

export function NetworkDiagnostics(): ReactElement {
  const snapshot = useSnapshot(loadNetwork);
  const [target, setTarget] = useState('example.com');
  const [diagnosis, setDiagnosis] = useState<NetworkDiagnosis | null>(null);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState('');
  const alive = useRef(true);
  const inFlight = useRef(false);
  useEffect((): (() => void) => { alive.current = true; return (): void => { alive.current = false; }; }, []);

  async function diagnose(): Promise<void> {
    if (inFlight.current) return;
    inFlight.current = true;
    setRunning(true);
    setError('');
    try {
      if (!window.toolbox) throw new Error('桌面接口不可用');
      const result = await window.toolbox.diagnoseNetwork(target.trim());
      if (!alive.current) return;
      setDiagnosis(result);
      const status = networkStatus(result);
      await recordCheck({ id: 'network-diagnosis', module: 'network', title: '网络连通性诊断', status, source: 'automatic', summary: `${result.target}：${result.steps.filter((step): boolean => step.status === 'passed').length}/${result.steps.length} 步通过`, details: checkDetails(result.steps.flatMap((step): string[] => [`${step.title}：${step.summary}`, ...step.details]).concat(result.warnings)) });
    } catch (cause: unknown) { if (alive.current) setError(errorMessage(cause)); }
    finally { inFlight.current = false; if (alive.current) setRunning(false); }
  }

  return <div className={styles.page} data-testid="network-page">
    <SnapshotToolbar busy={snapshot.busy} capturedAt={snapshot.value?.capturedAt} refresh={snapshot.refresh} />
    <Notices error={snapshot.error} warnings={snapshot.value?.warnings} />
    <div className={styles.grid} data-testid="network-adapters">{snapshot.value?.adapters.map((adapter, index): ReactElement => <section className={styles.panel} key={`${adapter.name}-${index}`}><div className={styles.adapterTitle}><div><h3><Network size={17} />{adapter.name}</h3><small>{adapter.kind || '网络适配器'}{adapter.virtual === true ? ' · 虚拟适配器' : ''}</small></div><span className={styles.badge}>{adapter.state || '状态未知'}</span></div><dl className={styles.detailsList}><dt>IPv4 地址</dt><dd>{adapter.ipv4 || '—'}</dd><dt>子网掩码</dt><dd>{adapter.subnet || '—'}</dd><dt>默认网关</dt><dd>{adapter.gateway || '—'}</dd><dt>DNS 服务器</dt><dd>{adapter.dns.length ? adapter.dns.join('、') : '—'}</dd><dt>链路速率</dt><dd>{adapter.speedMbps !== null && adapter.speedMbps > 0 ? `${adapter.speedMbps} Mbps` : '—'}</dd></dl></section>)}</div>
    {!snapshot.busy && !snapshot.value?.adapters.length ? <section className={styles.panel}><EmptyState>未读取到网络适配器，请结合本次采集说明检查。</EmptyState></section> : null}
    <section className={styles.panel}><h3><Router size={17} />逐步诊断网络</h3><p className={styles.description}>检查网卡、默认网关、DNS 解析与目标连通性。点击后会向网关及指定目标发送少量诊断请求。</p><label className={styles.fieldLabel} htmlFor="network-target">目标域名或 IP 地址（不含协议、路径和端口）</label><form className={styles.form} onSubmit={(event): void => { event.preventDefault(); void diagnose(); }}><input id="network-target" data-testid="network-target" className={styles.input} value={target} onChange={(event): void => setTarget(event.target.value)} placeholder="例如 example.com 或 192.168.1.1" maxLength={253} autoComplete="off" spellCheck={false} disabled={running} /><button className={styles.primary} data-testid="network-run" type="submit" disabled={running || !target.trim()}><Play size={14} />{running ? '正在诊断…' : '开始诊断'}</button></form><div style={{ marginTop: error ? 15 : 0 }}><Notices error={error} warnings={diagnosis?.warnings} /></div>
      {diagnosis ? <div className={styles.steps} data-testid="network-results"><div className={styles.sectionTitle}><span className={styles.count}><Globe2 size={12} /> {diagnosis.target} · {formatTime(diagnosis.capturedAt)}</span><StatusBadge status={networkStatus(diagnosis)} /></div>{diagnosis.steps.map((step, index): ReactElement => <div className={styles.step} key={step.id}><span className={styles.stepNumber}>{index + 1}</span><div><div className={styles.stepTop}><h4>{step.title}</h4><StatusBadge status={step.status} /></div><p>{step.summary}</p>{step.latencyMs !== undefined || step.lossPercent !== undefined ? <p>响应时间：{step.latencyMs !== null && step.latencyMs !== undefined ? `${step.latencyMs.toFixed(1)} ms` : '—'} · 丢包率：{step.lossPercent !== null && step.lossPercent !== undefined ? `${step.lossPercent.toFixed(0)}%` : '—'}</p> : null}{step.details.length ? <details className={styles.raw}><summary>查看原始依据</summary><pre>{step.details.join('\n')}</pre></details> : null}</div></div>)}</div> : <p className={styles.hint} style={{ marginTop: 18 }}>尚未运行网络诊断。适配器信息读取不会自动发起外网测试。</p>}
    </section><p className={styles.hint}>部分路由器、服务器和防火墙会屏蔽 ICMP。目标无响应只能作为线索，不能单凭 Ping 结果判断断网；DNS 解析成功也不代表网页或应用服务一定可用。页面显示本机网络地址，分享报告前请检查内容。</p>
  </div>;
}
