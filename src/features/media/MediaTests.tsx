import { useEffect, useState, type ReactElement } from 'react';
import { CircleHelp, Headphones } from 'lucide-react';
import { CameraTest } from './CameraTest';
import { MicrophoneTest } from './MicrophoneTest';
import { SpeakerTest } from './SpeakerTest';
import styles from './Media.module.css';

export interface MediaTestsProps { windowVisible: boolean }

export function MediaTests({ windowVisible }: MediaTestsProps): ReactElement {
  const [visible, setVisible] = useState<boolean>(!document.hidden);
  const [stoppedInBackground, setStoppedInBackground] = useState<boolean>(false);
  useEffect((): (() => void) => {
    function onVisibilityChange(): void {
      // 复用子组件的卸载清理，覆盖采集、录音、回放和晚到的授权请求。
      setVisible(!document.hidden);
      if (document.hidden) setStoppedInBackground(true);
    }
    document.addEventListener('visibilitychange', onVisibilityChange);
    return (): void => document.removeEventListener('visibilitychange', onVisibilityChange);
  }, []);
  useEffect((): void => { if (!windowVisible) setStoppedInBackground(true); }, [windowVisible]);
  return <section className={styles.module} aria-label="音视频设备检测" data-testid="media-tests">
    <div className={styles.intro}><Headphones size={16} /><p>按需开启扬声器、麦克风与摄像头；完成实际听感和画面检查后，确认结果会纳入本次检测报告。</p></div>
    {stoppedInBackground && <div className={styles.notice} role="status" data-testid="media-background-stopped"><CircleHelp size={17} /><p>窗口隐藏时，音视频检测、录音与回放已停止。重新显示窗口不会自动开启设备，需要检测时请再次点击开始。</p></div>}
    {windowVisible && visible && <><SpeakerTest /><div className={styles.inputGrid}><MicrophoneTest /><CameraTest /></div></>}
    <div className={styles.notice}><CircleHelp size={17} /><p>麦克风和摄像头在点击开始后才会申请访问，媒体内容仅在本机处理。停止检测、切换页面或隐藏窗口后会释放设备。系统隐私设置、设备占用和虚拟设备都可能影响检测；连接成功后仍需你确认实际声音与画面。</p></div>
  </section>;
}
