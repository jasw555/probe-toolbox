import { useCallback, useEffect, useRef, useState } from 'react';
import { mediaErrorMessage } from './mediaUtils';

export interface MicrophoneRecording { recording: boolean; audioUrl: string; error: string; start: () => void; stop: () => void }

export function useMicrophoneRecording(stream: MediaStream | null): MicrophoneRecording {
  const [recording, setRecording] = useState<boolean>(false);
  const [audioUrl, setAudioUrl] = useState<string>('');
  const [error, setError] = useState<string>('');
  const recorder = useRef<MediaRecorder | null>(null);
  const timer = useRef<number | null>(null);
  const url = useRef<string>('');
  const mounted = useRef<boolean>(false);

  const stop = useCallback((): void => {
    if (timer.current !== null) window.clearTimeout(timer.current);
    timer.current = null;
    const current = recorder.current;
    if (current && current.state !== 'inactive') current.stop();
  }, []);

  useEffect((): (() => void) => {
    mounted.current = true;
    return (): void => { mounted.current = false; stop(); if (url.current) URL.revokeObjectURL(url.current); url.current = ''; };
  }, [stop]);
  useEffect((): (() => void) => { if (!stream) stop(); return stop; }, [stream, stop]);

  const start = useCallback((): void => {
    if (!stream || recorder.current) return;
    setError('');
    if (url.current) URL.revokeObjectURL(url.current);
    url.current = ''; setAudioUrl('');
    try {
      if (typeof MediaRecorder === 'undefined') throw new Error('当前环境不支持录音，可继续观察输入电平。');
      const type = ['audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus'].find((item: string): boolean => MediaRecorder.isTypeSupported(item));
      const active = new MediaRecorder(stream, type ? { mimeType: type } : undefined);
      recorder.current = active;
      const chunks: Blob[] = [];
      let size = 0;
      active.ondataavailable = (event: BlobEvent): void => {
        size += event.data.size;
        if (size > 5 * 1024 * 1024) { if (mounted.current) setError('录音超过大小限制，请缩短后重试。'); stop(); return; }
        if (event.data.size) chunks.push(event.data);
      };
      active.onerror = (): void => { if (mounted.current) setError('录音失败，请确认设备仍可用。'); stop(); };
      active.onstop = (): void => {
        if (timer.current !== null) window.clearTimeout(timer.current);
        timer.current = null;
        if (recorder.current === active) recorder.current = null;
        if (!mounted.current) return;
        setRecording(false);
        if (size > 5 * 1024 * 1024) return;
        if (!chunks.length) { setError('没有生成可回放的音频，请重新录制。'); return; }
        if (url.current) URL.revokeObjectURL(url.current);
        url.current = URL.createObjectURL(new Blob(chunks, { type: active.mimeType || 'audio/webm' }));
        setAudioUrl(url.current);
      };
      active.start(250); setRecording(true);
      timer.current = window.setTimeout(stop, 5000);
    } catch (reason: unknown) {
      recorder.current = null;
      if (timer.current !== null) window.clearTimeout(timer.current);
      timer.current = null; setRecording(false);
      setError(mediaErrorMessage(reason));
    }
  }, [stream, stop]);
  return { recording, audioUrl, error, start, stop };
}
