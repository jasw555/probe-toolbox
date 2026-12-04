import { useEffect, useState } from 'react';
import type { ReactElement } from 'react';
import { ArrowUpRight, Cpu, MemoryStick, Pin, Settings, X } from 'lucide-react';
import type { AppSettings, LiveSnapshot } from '../../../shared/contracts';
import { useTheme } from '../../hooks/useTheme';
import { errorMessage, formatBytes, formatTime } from '../../utils/format';
import styles from './DesktopWidget.module.css';

function percentage(value: number | null): string { return value === null ? '—' : `${value.toFixed(0)}%`; }

export function DesktopWidget(): ReactElement {
  useTheme();
  const [live, setLive] = useState<LiveSnapshot | null>(null);
  const [settings, setSettings] = useState<AppSettings | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect((): (() => void) => {
    let disposed = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const api = window.probeWidget;
    const unsubscribe = api?.onSettingsChanged((value: AppSettings): void => { if (!disposed) setSettings(value); });
    void api?.getSettings().then((value: AppSettings): void => { if (!disposed) setSettings(value); }).catch((reason: unknown): void => { if (!disposed) setError(errorMessage(reason)); });
    async function collect(): Promise<void> {
      try {
        if (!api) throw new Error('请通过 Probe 开启桌面悬浮窗');
        const snapshot = await api.getLive();
        if (!disposed) { setLive(snapshot); setError(null); }
      } catch (reason: unknown) { if (!disposed) { setLive(null); setError(errorMessage(reason)); } }
      finally { if (!disposed) timer = setTimeout((): void => { void collect(); }, 3000); }
    }
    void collect();
    return (): void => { disposed = true; if (timer) clearTimeout(timer); unsubscribe?.(); };
  }, []);

  async function action(operation: () => Promise<unknown>): Promise<void> {
    if (busy) return;
    setBusy(true);
    try { await operation(); } catch (reason: unknown) { setError(errorMessage(reason)); }
    finally { setBusy(false); }
  }

  const api = window.probeWidget;
  const memory = live && live.memoryTotal > 0 ? Math.min(100, Math.max(0, live.memoryUsed / live.memoryTotal * 100)) : null;
  const temperatures = (['cpu', 'gpu', 'disk'] as const).map((kind) => ({ kind, sensor: live?.sensors.find((sensor): boolean => sensor.kind === kind && sensor.celsius !== null) }));
  return <section className={styles.widget} data-testid="desktop-widget" aria-label="Probe 实时监控悬浮窗" onDoubleClick={(event): void => {
    if (event.target instanceof Element && !event.target.closest('button') && api) void action(() => api.showMain());
  }}>
    <header className={styles.header}><strong>Probe<span>实时</span></strong><div className={styles.actions}>
      <button title={settings?.widgetAlwaysOnTop ? '取消置顶' : '置顶悬浮窗'} aria-label="置顶悬浮窗" aria-pressed={settings?.widgetAlwaysOnTop ?? false} disabled={busy || !settings} onClick={(): void => { if (api && settings) void action(() => api.updateSettings({ widgetAlwaysOnTop: !settings.widgetAlwaysOnTop })); }}><Pin size={13} /></button>
      <button title="软件设置" aria-label="打开软件设置" disabled={busy} onClick={(): void => { if (api) void action(() => api.showMain('settings')); }}><Settings size={13} /></button>
      <button title="显示主界面" aria-label="显示主界面" disabled={busy} onClick={(): void => { if (api) void action(() => api.showMain()); }}><ArrowUpRight size={14} /></button>
      <button title="关闭悬浮窗（可在设置中重新开启）" aria-label="关闭悬浮窗" disabled={busy} onClick={(): void => { if (api) void action(() => api.hide()); }}><X size={14} /></button>
    </div></header>
    <div className={styles.metrics}>
      <div><span className={styles.metricLabel}><Cpu size={12} />CPU</span><strong data-testid="widget-cpu">{percentage(live?.cpuLoad ?? null)}</strong><span className={styles.track}><i style={{ transform: `scaleX(${(live?.cpuLoad ?? 0) / 100})` }} /></span></div>
      <div title={live ? `${formatBytes(live.memoryUsed)} / ${formatBytes(live.memoryTotal)}` : '等待采集'}><span className={styles.metricLabel}><MemoryStick size={12} />内存</span><strong data-testid="widget-memory">{percentage(memory)}</strong><span className={styles.track}><i style={{ transform: `scaleX(${(memory ?? 0) / 100})` }} /></span></div>
    </div>
    <div className={styles.temperatures}>{temperatures.map(({ kind, sensor }): ReactElement => <span key={kind} title={sensor ? `${sensor.label} · ${sensor.source}` : '当前采集接口没有提供有效温度；可打开温度监测查看原因'}>{kind === 'cpu' ? 'CPU' : kind === 'gpu' ? 'GPU' : 'SSD'}<b>{sensor?.celsius !== undefined && sensor.celsius !== null ? `${sensor.celsius.toFixed(0)}°` : '—'}</b></span>)}</div>
    <footer className={styles.footer} title={error ?? '拖动顶部移动；双击显示主界面。温度仅显示真实有效读数。'} role={error ? 'status' : undefined}><i className={error ? styles.error : undefined} />{error ? '采集暂不可用，正在重试' : live ? <>更新于 <time dateTime={live.capturedAt}>{formatTime(live.capturedAt)}</time></> : '正在读取本机数据…'}</footer>
  </section>;
}
