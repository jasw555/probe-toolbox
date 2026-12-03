import { useCallback, useEffect, useRef, useState } from 'react';
import type { AppInfo, HardwareSnapshot, LiveSnapshot } from '../../shared/contracts';
import { errorMessage } from '../utils/format';

export interface HistoryPoint { at: string; cpu: number | null; gpu: number | null }
export interface ComputerState {
  hardware: HardwareSnapshot | null;
  live: LiveSnapshot | null;
  appInfo: AppInfo | null;
  history: HistoryPoint[];
  loading: boolean;
  refreshing: boolean;
  monitoring: boolean;
  hardwareError: string | null;
  liveError: string | null;
  refresh: () => Promise<void>;
  setMonitoring: (enabled: boolean) => void;
}

export function useComputer(): ComputerState {
  const [hardware, setHardware] = useState<HardwareSnapshot | null>(null);
  const [live, setLive] = useState<LiveSnapshot | null>(null);
  const [appInfo, setAppInfo] = useState<AppInfo | null>(null);
  const [history, setHistory] = useState<HistoryPoint[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [monitoring, setMonitoring] = useState(true);
  const [hardwareError, setHardwareError] = useState<string | null>(null);
  const [liveError, setLiveError] = useState<string | null>(null);
  const mounted = useRef(false);
  const refreshingRef = useRef(false);
  const recoveryAttempted = useRef(false);

  const refresh = useCallback(async (): Promise<void> => {
    if (refreshingRef.current) return;
    refreshingRef.current = true;
    setRefreshing(true);
    try {
      if (!window.toolbox) throw new Error('请使用桌面程序运行，浏览器预览无法读取本机硬件。');
      const snapshot = await window.toolbox.getHardware(true);
      if (mounted.current) { setHardware(snapshot); setHardwareError(null); }
    } catch (error: unknown) {
      if (mounted.current) setHardwareError(errorMessage(error));
    } finally {
      refreshingRef.current = false;
      if (mounted.current) { setLoading(false); setRefreshing(false); }
    }
  }, []);

  useEffect((): (() => void) => {
    mounted.current = true;
    void refresh();
    void window.toolbox?.getAppInfo().then((info: AppInfo): void => {
      if (mounted.current) setAppInfo(info);
    }).catch((): void => {});
    return (): void => { mounted.current = false; };
  }, [refresh]);

  useEffect((): (() => void) | undefined => {
    if (!hardware?.warnings.length || recoveryAttempted.current) return;
    const timer = setTimeout((): void => {
      recoveryAttempted.current = true;
      void refresh();
    }, 10_000);
    return (): void => clearTimeout(timer);
  }, [hardware, refresh]);

  useEffect((): (() => void) => {
    let disposed = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    async function collect(): Promise<void> {
      if (!monitoring || !window.toolbox || disposed) return;
      try {
        const snapshot = await window.toolbox.getLive();
        if (disposed) return;
        setLive(snapshot);
        setLiveError(null);
        const sensorValue = (kind: 'cpu' | 'gpu'): number | null => snapshot.sensors.find((sensor): boolean => sensor.kind === kind && sensor.celsius !== null)?.celsius ?? null;
        setHistory((points): HistoryPoint[] => [...points.slice(-59), { at: snapshot.capturedAt, cpu: sensorValue('cpu'), gpu: sensorValue('gpu') }]);
      } catch (error: unknown) {
        if (!disposed) setLiveError(errorMessage(error));
      } finally {
        if (!disposed) timer = setTimeout((): void => { void collect(); }, 3000);
      }
    }
    void collect();
    return (): void => { disposed = true; if (timer) clearTimeout(timer); };
  }, [monitoring]);

  return { hardware, live, appInfo, history, loading, refreshing, monitoring, hardwareError, liveError, refresh, setMonitoring };
}
