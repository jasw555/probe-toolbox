import { useEffect, useRef, useState, type ReactElement } from 'react';
import { Camera, Check, Play, RefreshCw, Square, X } from 'lucide-react';
import { DeviceSelect } from './DeviceSelect';
import { mediaErrorMessage } from './mediaUtils';
import { useCheckWriter } from './useCheckWriter';
import { useMediaCapture } from './useMediaCapture';
import styles from './Media.module.css';

export function CameraTest(): ReactElement {
  const capture = useMediaCapture('camera');
  const { save, saveError } = useCheckWriter();
  const [previewError, setPreviewError] = useState<string>('');
  const [observed, setObserved] = useState<string>('');
  const [feedback, setFeedback] = useState<string>('');
  const [ready, setReady] = useState<boolean>(false);
  const video = useRef<HTMLVideoElement>(null);

  useEffect((): void => { if (capture.busy) { setObserved(''); setFeedback(''); } }, [capture.busy]);

  useEffect((): (() => void) => {
    let cancelled = false;
    const element = video.current;
    setReady(false);
    if (capture.stream) setPreviewError('');
    if (element) {
      element.srcObject = capture.stream;
      if (capture.stream) void element.play().catch((reason: unknown): void => {
        if (!cancelled) { setPreviewError(`预览启动失败：${mediaErrorMessage(reason)}`); capture.stop(); }
      });
    }
    return (): void => { cancelled = true; if (element) { element.pause(); element.srcObject = null; } };
  }, [capture.stream, capture.stop]);

  useEffect((): void => {
    if (capture.error || previewError) save({ id: 'camera-preview', module: 'camera', title: '摄像头预览检测', status: 'unavailable', source: 'automatic', summary: '本次摄像头检测未能完成', details: [capture.error || previewError] });
  }, [capture.error, previewError, save]);

  function receivedFrame(): void {
    if (!capture.stream || !video.current?.videoWidth) return;
    const track = capture.stream.getVideoTracks()[0];
    const settings = track?.getSettings();
    const details = `${track?.label || '系统默认摄像头'} · ${video.current.videoWidth} × ${video.current.videoHeight}${settings?.frameRate ? ` · ${Math.round(settings.frameRate * 10) / 10} fps（设备报告）` : ''}`;
    setObserved(details); setReady(true); setFeedback('');
    save({ id: 'camera-preview', module: 'camera', title: '摄像头预览检测', status: 'manual', source: 'automatic', summary: '已接收到摄像头画面，等待画质确认', details: [details, '图像仅在本机预览，不拍照、不保存。'] });
  }
  function confirm(normal: boolean): void {
    const summary = normal ? '用户确认摄像头画面正常' : '用户反馈摄像头存在黑屏、花屏或画质异常';
    setFeedback(summary);
    save({ id: 'camera-preview', module: 'camera', title: '摄像头预览检测', status: normal ? 'passed' : 'failed', source: 'manual', summary, details: [observed, '结果来自用户对预览画面的确认。'] });
  }

  return <section className={styles.card} aria-label="摄像头检测">
    <div className={styles.cardHeader}><span className={styles.icon}><Camera size={19} /></span><div><h3>摄像头画面</h3><p>查看实时预览，检查画面和设备连接。</p></div></div>
    <DeviceSelect label="视频设备" devices={capture.devices} value={capture.selected} onChange={capture.select} disabled={Boolean(capture.stream) || capture.busy} testId="camera-device" />
    <div className={styles.deviceActions}><button type="button" className={styles.primaryButton} onClick={(): void => { void capture.start(); }} disabled={Boolean(capture.stream) || capture.busy} data-testid="camera-start"><Play size={14} />{capture.busy ? '等待授权与设备响应' : '开始摄像头检测'}</button><button type="button" className={styles.secondaryButton} onClick={capture.stop} disabled={!capture.stream && !capture.busy} data-testid="camera-stop"><Square size={14} />{capture.busy ? '取消本次请求' : '停止预览'}</button><button type="button" className={styles.iconButton} aria-label="刷新摄像头列表" title="刷新设备列表" disabled={capture.busy} onClick={(): void => { void capture.refresh(); }}><RefreshCw size={14} /></button></div>
    <div className={styles.cameraPreview} data-testid="camera-preview"><video ref={video} autoPlay muted playsInline onLoadedData={receivedFrame} aria-label="摄像头实时画面" data-testid="camera-video" />{!ready && <div className={styles.previewHint}><Camera size={36} /><span>{capture.stream ? '等待第一帧画面…' : capture.busy ? '正在等待设备授权…' : '摄像头未开启'}</span></div>}</div>
    <p className={styles.deviceDescription} data-testid="camera-status">{capture.stream && ready ? observed : '仅本机预览，停止或切换页面后会释放摄像头。设备列表可能包含虚拟摄像头。'}</p>
    <div className={styles.feedbackRow}><span>{feedback || '画面成功显示后，请人工检查色彩、清晰度和流畅度。'}</span><button type="button" className={styles.confirmButton} disabled={!observed} onClick={(): void => confirm(true)} data-testid="camera-pass"><Check size={14} />画面正常</button><button type="button" className={styles.secondaryButton} disabled={!observed} onClick={(): void => confirm(false)} data-testid="camera-fail"><X size={14} />存在异常</button></div>
    {(capture.error || previewError || saveError) && <p className={styles.error} role="alert">{capture.error || previewError || saveError}</p>}
  </section>;
}
