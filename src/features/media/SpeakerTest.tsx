import { useEffect, useRef, useState, type ReactElement } from 'react';
import { Check, Square, Volume2, X } from 'lucide-react';
import { mediaErrorMessage } from './mediaUtils';
import { useCheckWriter } from './useCheckWriter';
import styles from './Media.module.css';

type Channel = 'left' | 'both' | 'right';
const channelLabels: Record<Channel, string> = { left: '左声道', both: '双声道', right: '右声道' };

export function SpeakerTest(): ReactElement {
  const [active, setActive] = useState<Channel | null>(null);
  const [played, setPlayed] = useState<Channel[]>([]);
  const [error, setError] = useState<string>('');
  const [feedback, setFeedback] = useState<string>('');
  const context = useRef<AudioContext | null>(null);
  const token = useRef<number>(0);
  const mounted = useRef<boolean>(true);
  const { save, saveError } = useCheckWriter();

  function stop(): void {
    token.current += 1;
    const previous = context.current;
    context.current = null;
    if (previous && previous.state !== 'closed') void previous.close().catch((reason: unknown): void => { if (mounted.current) setError(mediaErrorMessage(reason)); });
    if (mounted.current) setActive(null);
  }

  useEffect((): (() => void) => { mounted.current = true; return (): void => { mounted.current = false; stop(); }; }, []);

  async function play(channel: Channel): Promise<void> {
    stop();
    const currentToken = token.current;
    setError(''); setFeedback('');
    try {
      const audio = new AudioContext();
      context.current = audio;
      await audio.resume();
      if (!mounted.current || currentToken !== token.current) { if (audio.state !== 'closed') await audio.close(); return; }
      const oscillator = audio.createOscillator();
      const gain = audio.createGain();
      // 两个输出通道使用独立连接，避免立体声声像器在中间位置降低各声道电平。
      const merger = audio.createChannelMerger(2);
      oscillator.type = 'sine'; oscillator.frequency.value = 440;
      const start = audio.currentTime + 0.03;
      gain.gain.setValueAtTime(0, audio.currentTime);
      gain.gain.linearRampToValueAtTime(0.06, start + 0.1);
      gain.gain.setValueAtTime(0.06, start + 1.7);
      gain.gain.linearRampToValueAtTime(0, start + 1.9);
      oscillator.connect(gain);
      if (channel !== 'right') gain.connect(merger, 0, 0);
      if (channel !== 'left') gain.connect(merger, 0, 1);
      merger.connect(audio.destination);
      oscillator.start(start); oscillator.stop(start + 2);
      setActive(channel);
      const observed = [...new Set<Channel>([...played, channel])];
      setPlayed(observed);
      save({ id: 'speaker-output', module: 'speaker', title: '扬声器声道检测', status: 'manual', source: 'automatic', summary: '已发起测试音播放，等待听感确认', details: [`已播放：${observed.map((item: Channel): string => channelLabels[item]).join('、')}`, '输出设备：Windows 默认播放设备；播放请求成功不能证明扬声器实际发声。'] });
      oscillator.onended = (): void => { if (currentToken === token.current) stop(); };
    } catch (reason: unknown) {
      if (!mounted.current || currentToken !== token.current) return;
      stop();
      const message = mediaErrorMessage(reason);
      setError(message);
      save({ id: 'speaker-output', module: 'speaker', title: '扬声器声道检测', status: 'unavailable', source: 'automatic', summary: '测试音无法启动', details: [message] });
    }
  }

  function confirm(normal: boolean): void {
    stop();
    const summary = normal ? '用户确认左右声道听感正常' : '用户反馈存在无声、串声或杂音';
    setFeedback(summary);
    save({ id: 'speaker-output', module: 'speaker', title: '扬声器声道检测', status: normal ? 'passed' : 'failed', source: 'manual', summary, details: [`已播放：${played.map((item: Channel): string => channelLabels[item]).join('、')}`, '结果来自用户听感确认；音量和默认输出设备由 Windows 控制。'] });
  }

  return <section className={styles.card} aria-label="扬声器检测">
    <div className={styles.cardHeader}><span className={styles.icon}><Volume2 size={19} /></span><div><h3>扬声器与声道</h3><p>先调低系统音量，再分别听左右声道。</p></div><span className={styles.badge}>人工听感确认</span></div>
    <div className={styles.speakerLayout}><div><div className={styles.channelButtons}>{(['left', 'both', 'right'] as const).map((channel: Channel): ReactElement => <button type="button" key={channel} className={active === channel ? styles.channelActive : ''} onClick={(): void => { void play(channel); }} data-testid={`speaker-${channel}`}><Volume2 size={18} /><strong>{channelLabels[channel]}</strong><small>{active === channel ? '正在播放 · 2 秒' : played.includes(channel) ? '已播放，可重听' : '点击播放测试音'}</small></button>)}</div><p className={styles.note}>跟随 Windows 默认输出设备。切换耳机或扬声器后，可重新播放；双声道测试不能替代逐个声道确认。</p></div><div className={styles.speakerSummary}><span className={styles.status} data-testid="speaker-status">{active ? `正在播放${channelLabels[active]}` : '测试音已停止'}</span><button type="button" className={styles.secondaryButton} onClick={stop} disabled={!active}><Square size={14} />停止播放</button></div></div>
    <div className={styles.feedbackRow}><span>{feedback || '分别播放左、右声道后，记录你的听感。'}</span><button type="button" className={styles.confirmButton} disabled={!played.includes('left') || !played.includes('right')} onClick={(): void => confirm(true)} data-testid="speaker-pass"><Check size={14} />听感正常</button><button type="button" className={styles.secondaryButton} disabled={!played.length} onClick={(): void => confirm(false)} data-testid="speaker-fail"><X size={14} />存在异常</button></div>
    {(error || saveError) && <p role="alert" className={styles.error}>{error || saveError}</p>}
  </section>;
}
