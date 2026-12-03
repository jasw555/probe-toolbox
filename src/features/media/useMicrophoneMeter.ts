import { useEffect, useState } from 'react';
import { calculateRms, mediaErrorMessage } from './mediaUtils';

export interface MicrophoneMeter { rms: number; peak: number; error: string }

export function useMicrophoneMeter(stream: MediaStream | null): MicrophoneMeter {
  const [rms, setRms] = useState<number>(0);
  const [peak, setPeak] = useState<number>(0);
  const [error, setError] = useState<string>('');
  useEffect((): (() => void) | undefined => {
    if (!stream) { setRms(0); return undefined; }
    let cancelled = false;
    let animation = 0;
    let previousUpdate = 0;
    let observedPeak = 0;
    let context: AudioContext | null = null;
    let source: MediaStreamAudioSourceNode;
    let analyser: AnalyserNode;
    try {
      context = new AudioContext();
      source = context.createMediaStreamSource(stream);
      analyser = context.createAnalyser();
      analyser.fftSize = 2048;
      source.connect(analyser);
    } catch (reason: unknown) {
      if (context && context.state !== 'closed') void context.close().catch((): void => { /* 初始化失败后仍需关闭音频上下文。 */ });
      setError(`电平分析启动失败：${mediaErrorMessage(reason)}`);
      return undefined;
    }
    const audio = context;
    const samples = new Float32Array(analyser.fftSize);
    setError(''); setPeak(0);
    function measure(time: number): void {
      if (cancelled) return;
      analyser.getFloatTimeDomainData(samples);
      const value = calculateRms(samples);
      observedPeak = Math.max(observedPeak, value);
      if (time - previousUpdate >= 100) { previousUpdate = time; setRms(value); setPeak(observedPeak); }
      animation = requestAnimationFrame(measure);
    }
    void audio.resume().then((): void => { if (!cancelled) animation = requestAnimationFrame(measure); }).catch((reason: unknown): void => { if (!cancelled) setError(`电平分析启动失败：${mediaErrorMessage(reason)}`); });
    return (): void => {
      cancelled = true;
      cancelAnimationFrame(animation);
      source.disconnect(); analyser.disconnect();
      if (audio.state !== 'closed') void audio.close().catch((): void => { /* 已离开页面，不再修改界面。 */ });
    };
  }, [stream]);
  return { rms, peak, error };
}
