import { useCallback, useEffect, useRef, useState } from 'react';
import type { MediaKind } from '../../../shared/contracts';
import { mediaErrorMessage, stopStream } from './mediaUtils';

export interface MediaCapture {
  stream: MediaStream | null;
  devices: MediaDeviceInfo[];
  selected: string;
  busy: boolean;
  error: string;
  select: (id: string) => void;
  refresh: () => Promise<void>;
  start: () => Promise<void>;
  stop: () => void;
}

export function useMediaCapture(kind: MediaKind): MediaCapture {
  const [stream, setStream] = useState<MediaStream | null>(null);
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const [selected, select] = useState<string>('');
  const [busy, setBusy] = useState<boolean>(false);
  const [error, setError] = useState<string>('');
  const mounted = useRef<boolean>(false);
  const current = useRef<MediaStream | null>(null);
  const generation = useRef<number>(0);
  const inFlight = useRef<boolean>(false);

  const release = useCallback((): void => {
    const task = window.toolbox?.releaseMediaAccess(kind);
    if (task) void task.catch((reason: unknown): void => { if (mounted.current) setError(`停止访问时出错：${mediaErrorMessage(reason)}`); });
  }, [kind]);

  const refresh = useCallback(async (): Promise<void> => {
    try {
      if (!navigator.mediaDevices) throw new Error('当前环境不支持媒体设备访问。');
      const all = await navigator.mediaDevices.enumerateDevices();
      if (mounted.current) setDevices(all.filter((device: MediaDeviceInfo): boolean => device.kind === (kind === 'camera' ? 'videoinput' : 'audioinput')));
    } catch (reason: unknown) { if (mounted.current) setError(mediaErrorMessage(reason)); }
  }, [kind]);

  const stop = useCallback((): void => {
    generation.current += 1;
    stopStream(current.current);
    current.current = null;
    release();
    if (mounted.current) setStream(null);
  }, [release]);

  const start = useCallback(async (): Promise<void> => {
    if (inFlight.current || current.current) return;
    inFlight.current = true;
    const token = ++generation.current;
    setBusy(true);
    setError('');
    try {
      if (!window.toolbox) throw new Error('桌面服务尚未就绪，请重新打开程序。');
      const permitted = await window.toolbox.requestMediaAccess(kind);
      if (!mounted.current || token !== generation.current) { release(); return; }
      if (!permitted) throw new DOMException('访问被拒绝', 'NotAllowedError');
      const device: MediaTrackConstraints = selected ? { deviceId: { exact: selected } } : {};
      const acquired = await navigator.mediaDevices.getUserMedia(kind === 'camera' ? { video: { ...device, width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false } : { audio: { ...device, echoCancellation: false, noiseSuppression: false, autoGainControl: false }, video: false });
      if (!mounted.current || token !== generation.current) { stopStream(acquired); release(); return; }
      current.current = acquired;
      setStream(acquired);
      const track = acquired.getTracks()[0];
      track?.addEventListener('ended', (): void => {
        if (current.current === acquired) { stop(); if (mounted.current) setError('设备连接已中断，请检查连接后重新开始。'); }
      }, { once: true });
      await refresh();
    } catch (reason: unknown) {
      release();
      if (mounted.current && token === generation.current) setError(mediaErrorMessage(reason));
    } finally {
      inFlight.current = false;
      if (mounted.current) setBusy(false);
    }
  }, [kind, selected, refresh, release, stop]);

  useEffect((): (() => void) => {
    mounted.current = true;
    void refresh();
    navigator.mediaDevices?.addEventListener('devicechange', refresh);
    return (): void => { mounted.current = false; stop(); navigator.mediaDevices?.removeEventListener('devicechange', refresh); };
  }, [refresh, stop]);

  return { stream, devices, selected, busy, error, select, refresh, start, stop };
}
