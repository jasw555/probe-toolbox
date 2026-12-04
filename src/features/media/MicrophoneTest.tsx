import { useEffect, useRef, useState, type ReactElement } from 'react';
import { Check, Mic, Play, RefreshCw, Square, X } from 'lucide-react';
import { DeviceSelect } from './DeviceSelect';
import { meterPercent, rmsToDecibels } from './mediaUtils';
import { useCheckWriter } from './useCheckWriter';
import { useMediaCapture } from './useMediaCapture';
import { useMicrophoneMeter } from './useMicrophoneMeter';
import { useMicrophoneRecording } from './useMicrophoneRecording';
import styles from './Media.module.css';

export function MicrophoneTest(): ReactElement {
  const capture = useMediaCapture('microphone');
  const meter = useMicrophoneMeter(capture.stream);
  const recording = useMicrophoneRecording(capture.stream);
  const { save, saveError } = useCheckWriter();
  const [observed, setObserved] = useState<string>('');
  const [feedback, setFeedback] = useState<string>('');
  const [playing, setPlaying] = useState<boolean>(false);
  const [playbackError, setPlaybackError] = useState<string>('');
  const audio = useRef<HTMLAudioElement>(null);
  const decibels = rmsToDecibels(meter.rms);
  const peak = rmsToDecibels(meter.peak);

  useEffect((): void => { if (capture.busy) { setObserved(''); setFeedback(''); } }, [capture.busy]);

  useEffect((): void => {
    if (!capture.stream) return;
    const track = capture.stream.getAudioTracks()[0];
    const settings = track?.getSettings();
    const details = `${track?.label || '系统默认麦克风'} · ${settings?.sampleRate ? `${settings.sampleRate} Hz` : '采样率未上报'} · ${settings?.channelCount ? `${settings.channelCount} 声道` : '声道数未上报'}`;
    setObserved(details); setFeedback('');
    save({ id: 'microphone-input', module: 'microphone', title: '麦克风输入检测', status: 'manual', source: 'automatic', summary: '已成功打开音频输入，等待录音听感确认', details: [details, '录音与回放仅保存在本次页面内存中。'] });
  }, [capture.stream, save]);

  useEffect((): void => {
    if (capture.error) save({ id: 'microphone-input', module: 'microphone', title: '麦克风输入检测', status: 'unavailable', source: 'automatic', summary: '本次麦克风检测未能完成', details: [capture.error] });
  }, [capture.error, save]);

  useEffect((): (() => void) => {
    const element = audio.current;
    return (): void => { if (element) { element.pause(); element.removeAttribute('src'); element.load(); } };
  }, [recording.audioUrl]);

  function resetPlayback(): void {
    // 重置暂停的解码管线，保留音频地址以便停止检测后重新回放。
    if (audio.current) { audio.current.pause(); audio.current.removeAttribute('src'); audio.current.load(); }
    setPlaying(false);
  }
  async function playRecording(): Promise<void> {
    setPlaybackError('');
    try {
      if (!audio.current || !recording.audioUrl) return;
      audio.current.src = recording.audioUrl;
      await audio.current.play();
    }
    catch (reason: unknown) { setPlaybackError(`录音回放失败：${reason instanceof Error ? reason.message : '请重新录制后重试'}`); resetPlayback(); }
  }
  function stop(): void { resetPlayback(); recording.stop(); capture.stop(); }
  function confirm(normal: boolean): void {
    const summary = normal ? recording.audioUrl ? '用户确认麦克风输入与回放正常' : '用户确认麦克风输入正常' : '用户反馈麦克风存在无声、杂音或失真';
    setFeedback(summary);
    save({ id: 'microphone-input', module: 'microphone', title: '麦克风输入检测', status: normal ? 'passed' : 'failed', source: 'manual', summary, details: [observed, `本次观测到的最高 RMS 电平：${peak === null ? '未检测到信号' : `${peak.toFixed(1)} dBFS`}`, recording.audioUrl ? '已生成短录音供用户回放确认。' : '未录制短音频；结果来自用户观察与听感确认。'] });
  }

  return <section className={styles.card} aria-label="麦克风检测">
    <div className={styles.cardHeader}><span className={styles.icon}><Mic size={19} /></span><div><h3>麦克风输入</h3><p>观察声音电平，录一段话再回放确认。</p></div></div>
    <DeviceSelect label="输入设备" devices={capture.devices} value={capture.selected} onChange={capture.select} disabled={Boolean(capture.stream) || capture.busy} testId="microphone-device" />
    <div className={styles.deviceActions}><button type="button" className={styles.primaryButton} onClick={(): void => { resetPlayback(); void capture.start(); }} disabled={Boolean(capture.stream) || capture.busy} data-testid="microphone-start"><Play size={14} />{capture.busy ? '等待授权与设备响应' : '开始麦克风检测'}</button><button type="button" className={styles.secondaryButton} onClick={stop} disabled={!capture.stream && !capture.busy} data-testid="microphone-stop"><Square size={14} />{capture.busy ? '取消本次请求' : '停止检测'}</button><button type="button" className={styles.iconButton} aria-label="刷新麦克风列表" title="刷新设备列表" disabled={capture.busy} onClick={(): void => { void capture.refresh(); }}><RefreshCw size={14} /></button></div>
    <div className={styles.meterBox}><div className={styles.meterHeading}><span data-testid="microphone-status">{capture.stream ? '正在接收音频' : capture.busy ? '正在等待设备' : '麦克风未开启'}</span><strong data-testid="microphone-level">{decibels === null ? '−∞' : decibels.toFixed(1)} <small>dBFS</small></strong></div><div className={styles.meterTrack} role="meter" aria-label="麦克风输入电平" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(meterPercent(meter.rms))} data-testid="microphone-meter"><div style={{ transform: `scaleX(${meterPercent(meter.rms) / 100})` }} /></div><p>{capture.stream ? meter.rms > 0.003 ? '已接收到声音信号，仍需回放确认音质。' : '暂未接收到明显声音，请对着麦克风说话。' : '点击开始后才会申请麦克风访问。'}</p></div>
    <div className={styles.recordingRow}><button type="button" className={styles.secondaryButton} disabled={!capture.stream} onClick={recording.recording ? recording.stop : (): void => { resetPlayback(); recording.start(); }} data-testid="microphone-record"><Mic size={14} />{recording.recording ? '结束录制' : '录制 5 秒'}</button><span>{recording.recording ? '正在录音，5 秒后自动结束…' : '录音只用于本机回放，不保存到磁盘。'}</span></div>
    {recording.audioUrl && <div className={styles.playbackRow}>
      <audio ref={audio} preload="none" hidden data-testid="microphone-playback" aria-label="麦克风短录音回放" onPlay={(): void => setPlaying(true)} onEnded={resetPlayback} onPause={(event): void => { if (event.currentTarget.paused && event.currentTarget.readyState > 0) resetPlayback(); }} />
      <button type="button" className={styles.confirmButton} disabled={playing || recording.recording} onClick={(): void => { void playRecording(); }} data-testid="microphone-play-recording"><Play size={14} />播放录音</button>
      <button type="button" className={styles.secondaryButton} disabled={!playing} onClick={resetPlayback} data-testid="microphone-stop-playback"><Square size={14} />停止回放</button>
      <span>{playing ? '正在回放…' : '可重复播放；停止后释放音频回放资源。'}</span>
    </div>}
    <p className={styles.deviceDescription}>{observed || '授权后将显示设备名称与采样信息。名称可能包含系统虚拟设备，请按实际设备选择。'}</p>
    <div className={styles.feedbackRow}><span>{feedback || '输入电平不能替代音质判断，请回放后确认。'}</span><button type="button" className={styles.confirmButton} disabled={!observed} onClick={(): void => confirm(true)} data-testid="microphone-pass"><Check size={14} />输入正常</button><button type="button" className={styles.secondaryButton} disabled={!observed} onClick={(): void => confirm(false)} data-testid="microphone-fail"><X size={14} />存在异常</button></div>
    {(capture.error || meter.error || recording.error || playbackError || saveError) && <p className={styles.error} role="alert">{capture.error || meter.error || recording.error || playbackError || saveError}</p>}
  </section>;
}
