import { useEffect, useRef, useState, type CSSProperties, type ReactElement } from 'react';
import { ArrowLeft, ArrowRight, CircleHelp, Expand, Monitor, X } from 'lucide-react';
import styles from './Diagnostics.module.css';
import { ResultFeedback } from '../../components/ResultFeedback';

interface ScreenPattern { id: string; label: string; description: string; style: CSSProperties }
const screenPatterns: readonly ScreenPattern[] = [
  { id: 'white', label: '纯白', description: '检查暗点、黑点与亮度均匀性', style: { background: '#ffffff' } },
  { id: 'black', label: '纯黑', description: '在较暗环境中观察亮点与漏光', style: { background: '#000000' } },
  { id: 'red', label: '红色', description: '观察红色子像素及色彩均匀性', style: { background: '#ff0000' } },
  { id: 'green', label: '绿色', description: '观察绿色子像素及色彩均匀性', style: { background: '#00ff00' } },
  { id: 'blue', label: '蓝色', description: '观察蓝色子像素及色彩均匀性', style: { background: '#0000ff' } },
  { id: 'gray', label: '中灰', description: '观察灰色背景上的脏屏与色偏', style: { background: '#808080' } },
  { id: 'gradient', label: '彩色渐变', description: '观察颜色过渡是否平滑、有无明显断层', style: { background: 'linear-gradient(90deg, #f00 0%, #ff0 17%, #0f0 33%, #0ff 50%, #00f 67%, #f0f 83%, #f00 100%)' } },
  { id: 'grayscale', label: '灰阶', description: '观察从黑到白的 16 级亮度区分', style: { background: `linear-gradient(90deg, ${Array.from({ length: 16 }, (_: unknown, index: number): string => { const value = index * 17; return `rgb(${value},${value},${value}) ${index / 16 * 100}% ${(index + 1) / 16 * 100}%`; }).join(', ')})` } },
  { id: 'grid', label: '网格', description: '观察线条是否清晰、直线有无变形', style: { backgroundColor: '#fff', backgroundImage: 'linear-gradient(#161a21 1px, transparent 1px), linear-gradient(90deg, #161a21 1px, transparent 1px)', backgroundSize: '40px 40px' } },
];

function errorMessage(error: unknown): string { return error instanceof Error ? error.message : '请重试或使用 Esc 退出'; }

export function ScreenTest(): ReactElement {
  const [patternIndex, setPatternIndex] = useState<number>(0);
  const [active, setActive] = useState<boolean>(false);
  const [busy, setBusy] = useState<boolean>(false);
  const [controlsVisible, setControlsVisible] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [viewed, setViewed] = useState<boolean>(false);
  const ownsFullscreen = useRef<boolean>(false);
  const mounted = useRef<boolean>(true);
  const pattern = screenPatterns[patternIndex] ?? screenPatterns[0];

  function switchPattern(direction: number): void {
    setPatternIndex((previous: number): number => (previous + direction + screenPatterns.length) % screenPatterns.length);
  }

  async function enterFullscreen(): Promise<void> {
    setError(null);
    setBusy(true);
    setControlsVisible(true);
    try {
      if (window.toolbox) await window.toolbox.setFullscreen(true);
      else if (document.documentElement.requestFullscreen) await document.documentElement.requestFullscreen();
      else throw new Error('当前环境不支持全屏，请在桌面程序中使用');
      ownsFullscreen.current = true;
      setViewed(true);
      if (mounted.current) setActive(true);
      else if (window.toolbox) await window.toolbox.setFullscreen(false);
      else if (document.fullscreenElement) await document.exitFullscreen();
    } catch (reason: unknown) {
      if (mounted.current) setError(`进入全屏失败：${errorMessage(reason)}`);
    } finally {
      if (mounted.current) setBusy(false);
    }
  }

  async function exitFullscreen(): Promise<void> {
    setBusy(true);
    setError(null);
    try {
      if (window.toolbox) await window.toolbox.setFullscreen(false);
      else if (document.fullscreenElement) await document.exitFullscreen();
      ownsFullscreen.current = false;
      if (mounted.current) setActive(false);
    } catch (reason: unknown) {
      if (mounted.current) setError(`退出全屏失败：${errorMessage(reason)}。可再次点击退出。`);
    } finally {
      if (mounted.current) setBusy(false);
    }
  }

  useEffect((): (() => void) => {
    mounted.current = true;
    return (): void => {
      mounted.current = false;
      if (!ownsFullscreen.current) return;
      if (window.toolbox) void window.toolbox.setFullscreen(false).catch((): void => undefined);
      else if (document.fullscreenElement) void document.exitFullscreen().catch((): void => undefined);
    };
  }, []);

  useEffect((): (() => void) | undefined => {
    if (!active) return undefined;
    function onKeyDown(event: KeyboardEvent): void {
      if (event.key === 'Escape') { event.preventDefault(); void exitFullscreen(); }
      else if (event.key === 'ArrowRight') { event.preventDefault(); switchPattern(1); }
      else if (event.key === 'ArrowLeft') { event.preventDefault(); switchPattern(-1); }
    }
    function onFullscreenChange(): void {
      if (!window.toolbox && !document.fullscreenElement) {
        ownsFullscreen.current = false;
        setActive(false);
      }
    }
    window.addEventListener('keydown', onKeyDown);
    document.addEventListener('fullscreenchange', onFullscreenChange);
    return (): void => {
      window.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('fullscreenchange', onFullscreenChange);
    };
  }, [active]);

  if (!pattern) return <section className={styles.module}>未找到屏幕检测图案。</section>;

  return <section className={styles.module} aria-label="屏幕检测">
      <div className={styles.introRow}><div><div className={styles.eyebrow}><Monitor size={15} /> 屏幕检测</div><h2>让屏幕的每个细节，都显现</h2><p>使用纯色与测试图案，人工观察坏点、亮点、色彩过渡和显示均匀性。</p></div><button type="button" className={styles.primaryButton} onClick={(): void => { void enterFullscreen(); }} disabled={busy}><Expand size={15} />{busy ? '正在切换…' : '进入全屏检测'}</button></div>
    {error && !active && <div className={styles.error} role="alert">{error}</div>}
    <div className={styles.panel}><div className={styles.panelHeader}><h3>选择检测图案</h3><span className={styles.subtle}>{patternIndex + 1} / {screenPatterns.length}</span></div><div className={styles.patterns}>{screenPatterns.map((item: ScreenPattern, index: number): ReactElement => <button type="button" key={item.id} className={`${styles.patternButton} ${patternIndex === index ? styles.patternSelected : ''}`} onClick={(): void => setPatternIndex(index)} aria-pressed={patternIndex === index}><span className={styles.patternSwatch} style={item.style} /><span>{item.label}</span></button>)}</div></div>
    <div className={`${styles.panel} ${styles.previewPanel}`}><div className={styles.panelHeader}><h3>图案预览</h3><span className={styles.badge}>{pattern.label}</span></div><div className={styles.screenPreview} style={pattern.style} aria-label={`${pattern.label}图案预览`} /><div className={styles.panelFooter}><span>{pattern.description}</span><span>全屏后使用 ← → 切换，Esc 退出</span></div></div>
    <div className={styles.screenTips}><div><span>01</span><div><strong>先清洁屏幕</strong><p>擦去灰尘和污渍，避免把表面脏点误认为坏点。</p></div></div><div><span>02</span><div><strong>按需调整环境</strong><p>亮点和漏光可在较暗环境下观察，保持正常使用亮度。</p></div></div><div><span>03</span><div><strong>逐个图案查看</strong><p>靠近观察不同区域，使用原生分辨率以便检查像素。</p></div></div></div>
    <ResultFeedback id="screen-observation" module="screen" title="屏幕图案观察" observed={viewed} summary="已进入全屏显示测试图案，等待用户记录实体屏幕的观察结果。" details={['提供纯色、灰阶、渐变和网格；程序不能从截图判断实体坏点或漏光。']} />
    <div className={styles.notice}><CircleHelp size={17} /><p>检测图案不会自动判断屏幕是否合格，也不能修复坏点。截图无法反映实体面板的坏点和漏光；本工具不使用自动闪烁图案。</p></div>
    {active && <div className={styles.fullscreenOverlay} style={pattern.style} role="dialog" aria-modal="true" aria-label={`全屏屏幕检测：${pattern.label}`} onMouseMove={(): void => { if (!controlsVisible) setControlsVisible(true); }}>
      <button type="button" className={styles.fullscreenSurface} onClick={(): void => switchPattern(1)} aria-label="切换到下一个检测图案" />
      {(controlsVisible || error) && <div className={styles.fullscreenToolbar}><div><Monitor size={17} /><strong>{pattern.label}</strong><span>{patternIndex + 1} / {screenPatterns.length}</span></div><div><button type="button" onClick={(): void => switchPattern(-1)} aria-label="上一个图案"><ArrowLeft size={17} /></button><button type="button" onClick={(): void => switchPattern(1)} aria-label="下一个图案"><ArrowRight size={17} /></button><span className={styles.fullscreenHint}>点击切换 · Esc 退出</span><button type="button" onClick={(): void => setControlsVisible(false)} title="隐藏后移动鼠标恢复，仍可按 Esc 退出">隐藏面板</button><button type="button" onClick={(): void => { void exitFullscreen(); }} disabled={busy}><X size={17} />{busy ? '正在退出…' : '退出全屏'}</button></div>{error && <p className={styles.fullscreenError} role="alert">{error}</p>}</div>}
    </div>}
  </section>;
}
