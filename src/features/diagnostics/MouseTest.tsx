import { useCallback, useEffect, useRef, useState, type MouseEvent as ReactMouseEvent, type ReactElement } from 'react';
import { CircleHelp, Mouse, RotateCcw, ScanLine } from 'lucide-react';
import styles from './Diagnostics.module.css';
import { ResultFeedback } from '../../components/ResultFeedback';

interface MouseStatistics { buttons: number[]; wheelUp: number; wheelDown: number }
interface TrailPoint { x: number; y: number }
const buttonLabels: readonly string[] = ['左键', '中键', '右键', '侧键 · 后退', '侧键 · 前进'];

function initialStatistics(): MouseStatistics {
  return { buttons: [0, 0, 0, 0, 0], wheelUp: 0, wheelDown: 0 };
}

export function MouseTest(): ReactElement {
  const [statistics, setStatistics] = useState<MouseStatistics>(initialStatistics);
  const [held, setHeld] = useState<ReadonlySet<number>>(new Set<number>());
  const [hovered, setHovered] = useState<boolean>(false);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const areaRef = useRef<HTMLDivElement>(null);
  const pointsRef = useRef<TrailPoint[]>([]);
  const animationRef = useRef<number | null>(null);

  const drawTrail = useCallback((): void => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const context = canvas.getContext('2d');
    if (!context) return;
    const ratio = window.devicePixelRatio || 1;
    context.clearRect(0, 0, canvas.width / ratio, canvas.height / ratio);
    const points = pointsRef.current;
    const trailColor = getComputedStyle(canvas).getPropertyValue('--accent').trim();
    context.strokeStyle = trailColor;
    for (let index = 1; index < points.length; index += 1) {
      const previous = points[index - 1];
      const point = points[index];
      if (!previous || !point) continue;
      context.beginPath();
      context.moveTo(previous.x, previous.y);
      context.lineTo(point.x, point.y);
      context.globalAlpha = index / points.length * 0.65;
      context.lineWidth = 2;
      context.lineCap = 'round';
      context.stroke();
    }
    context.globalAlpha = 1;
    const latest = points.at(-1);
    if (latest) {
      context.beginPath();
      context.arc(latest.x, latest.y, 5, 0, Math.PI * 2);
      context.fillStyle = trailColor;
      context.fill();
    }
  }, []);

  useEffect((): (() => void) | undefined => {
    const area = areaRef.current;
    const canvas = canvasRef.current;
    if (!area || !canvas) return undefined;
    function resize(): void {
      if (!area || !canvas) return;
      const ratio = window.devicePixelRatio || 1;
      canvas.width = Math.round(area.clientWidth * ratio);
      canvas.height = Math.round(area.clientHeight * ratio);
      canvas.getContext('2d')?.setTransform(ratio, 0, 0, ratio, 0, 0);
      pointsRef.current = [];
      drawTrail();
    }
    function onWheel(event: WheelEvent): void {
      event.preventDefault();
      if (event.deltaY === 0) return;
      setStatistics((previous: MouseStatistics): MouseStatistics => ({ ...previous, wheelUp: previous.wheelUp + (event.deltaY < 0 ? 1 : 0), wheelDown: previous.wheelDown + (event.deltaY > 0 ? 1 : 0) }));
    }
    function onMouseUp(event: MouseEvent): void {
      setHeld((previous: ReadonlySet<number>): ReadonlySet<number> => {
        if (!previous.has(event.button)) return previous;
        const next = new Set(previous);
        next.delete(event.button);
        return next;
      });
    }
    function onBlur(): void { setHeld(new Set<number>()); }
    const observer = new ResizeObserver(resize);
    const themeObserver = new MutationObserver(drawTrail);
    themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    observer.observe(area);
    resize();
    area.addEventListener('wheel', onWheel, { passive: false });
    window.addEventListener('mouseup', onMouseUp);
    window.addEventListener('blur', onBlur);
    return (): void => {
      observer.disconnect();
      themeObserver.disconnect();
      area.removeEventListener('wheel', onWheel);
      window.removeEventListener('mouseup', onMouseUp);
      window.removeEventListener('blur', onBlur);
      if (animationRef.current !== null) window.cancelAnimationFrame(animationRef.current);
    };
  }, [drawTrail]);

  function onMouseDown(event: ReactMouseEvent<HTMLDivElement>): void {
    event.preventDefault();
    const button = event.button;
    if (button < 0 || button > 4) return;
    setHeld((previous: ReadonlySet<number>): ReadonlySet<number> => new Set([...previous, button]));
    setStatistics((previous: MouseStatistics): MouseStatistics => ({ ...previous, buttons: previous.buttons.map((count: number, index: number): number => count + (index === button ? 1 : 0)) }));
  }

  function onMouseMove(event: ReactMouseEvent<HTMLDivElement>): void {
    const bounds = event.currentTarget.getBoundingClientRect();
    pointsRef.current.push({ x: event.clientX - bounds.left, y: event.clientY - bounds.top });
    if (pointsRef.current.length > 120) pointsRef.current.splice(0, pointsRef.current.length - 120);
    if (animationRef.current === null) {
      animationRef.current = window.requestAnimationFrame((): void => {
        animationRef.current = null;
        drawTrail();
      });
    }
  }

  function reset(): void {
    setStatistics(initialStatistics());
    setHeld(new Set<number>());
    pointsRef.current = [];
    drawTrail();
  }

  function preventDefault(event: ReactMouseEvent<HTMLDivElement>): void { event.preventDefault(); }
  function buttonClass(button: number): string { return held.has(button) ? styles.mousePartActive : ''; }
  const totalClicks = statistics.buttons.reduce((total: number, count: number): number => total + count, 0);

    return <section className={styles.module} aria-label="鼠标检测">
      <div className={styles.introRow}><div><div className={styles.eyebrow}><Mouse size={15} /> 鼠标检测</div><h2>点击、滚动、移动，一起检查</h2><p>将鼠标移入测试区域，观察按钮响应与移动轨迹。区域外保持正常操作。</p></div><button type="button" className={styles.secondaryButton} onClick={reset}><RotateCcw size={15} />重置记录</button></div>
    <div className={styles.mouseLayout}>
      <div className={`${styles.panel} ${styles.mouseDiagramPanel}`}><div className={styles.panelHeader}><h3>按键响应</h3><span className={styles.badge} data-testid="mouse-click-count">{totalClicks} 次点击</span></div>
        <div className={styles.mouseDiagram} aria-label="鼠标按键状态示意图"><svg viewBox="0 0 200 270" role="img" aria-label="鼠标示意图，按下时对应按键显示绿色"><path className={styles.mouseBody} d="M35 105 C35 48 58 20 100 20 C142 20 165 48 165 105 L165 172 C165 224 141 250 100 250 C59 250 35 224 35 172 Z" /><path className={buttonClass(0)} d="M42 108 L42 99 C42 51 63 27 96 27 L96 108 Z" /><path className={buttonClass(2)} d="M104 27 C137 27 158 51 158 99 L158 108 L104 108 Z" /><rect className={`${styles.mouseWheel} ${buttonClass(1)}`} x="92" y="54" width="16" height="35" rx="8" /><rect className={`${styles.mouseSide} ${buttonClass(4)}`} x="23" y="107" width="9" height="30" rx="4" /><rect className={`${styles.mouseSide} ${buttonClass(3)}`} x="23" y="145" width="9" height="30" rx="4" /><line x1="43" x2="157" y1="115" y2="115" /><text x="67" y="85">L</text><text x="133" y="85">R</text><path className={styles.mouseMark} d="M91 190 L100 180 L109 190 M100 181 L100 207" /></svg></div>
        <div className={styles.mouseLegend}><i className={held.size ? styles.liveDot : styles.idleDot} />{held.size ? `按住：${[...held].map((button: number): string => buttonLabels[button] ?? '其他').join('、')}` : '等待按键响应'}</div>
      </div>
        <div className={`${styles.panel} ${styles.mouseAreaPanel}`}><div className={styles.panelHeader}><h3>交互测试区域</h3><span className={styles.subtle}><i className={hovered ? styles.liveDot : styles.idleDot} />{hovered ? '正在接收输入' : '移入鼠标开始'}</span></div>
          <div className={styles.mouseArea} ref={areaRef} data-testid="mouse-pad" onMouseDown={onMouseDown} onMouseUp={preventDefault} onMouseMove={onMouseMove} onMouseEnter={(): void => setHovered(true)} onMouseLeave={(): void => { setHovered(false); pointsRef.current = []; drawTrail(); }} onContextMenu={preventDefault} onAuxClick={preventDefault} aria-label="在此区域点击鼠标按钮、滚动滚轮并移动鼠标"><canvas ref={canvasRef} className={styles.trailCanvas} /><div className={styles.mouseAreaHint}><ScanLine size={30} strokeWidth={1.3} /><strong>在这里测试你的鼠标</strong><span>点击任意按键 · 双向滚动 · 自由移动</span></div><div className={styles.areaCorner}>输入测试区</div></div>
      </div>
    </div>
    <div className={styles.mouseCounters}>{buttonLabels.map((label: string, button: number): ReactElement => <div key={label} className={`${styles.stat} ${held.has(button) ? styles.activeStat : ''}`}><span>{label}</span><strong>{statistics.buttons[button]}<small> 次</small></strong></div>)}</div>
    <div className={styles.scrollStats}><div><span className={styles.scrollArrow}>↑</span><div><span>滚轮向上</span><strong data-testid="mouse-wheel-up-count">{statistics.wheelUp}<small> 次事件</small></strong></div></div><div><span className={styles.scrollArrow}>↓</span><div><span>滚轮向下</span><strong data-testid="mouse-wheel-count">{statistics.wheelDown}<small> 次事件</small></strong></div></div><p>滚轮记录应用接收到的滚动事件数，不等同于物理滚轮的格数。</p></div>
    <ResultFeedback id="mouse-input" module="mouse" title="鼠标输入检测" observed={statistics.buttons.some((count: number): boolean => count > 0) || statistics.wheelUp + statistics.wheelDown > 0} summary={`收到 ${statistics.buttons.reduce((sum: number, count: number): number => sum + count, 0)} 次按下，${statistics.wheelUp + statistics.wheelDown} 次滚轮事件。`} details={[...buttonLabels.map((label: string, index: number): string => `${label}：${statistics.buttons[index] ?? 0} 次`), `向上滚动 ${statistics.wheelUp} 次，向下滚动 ${statistics.wheelDown} 次；轨迹需人工观察。`]} />
    <div className={styles.notice}><CircleHelp size={17} /><p>点击次数按每次按下记录，双击会记录两次。轨迹用于观察连续性，无法测量硬件回报率；侧键需由驱动上报标准鼠标按钮事件，已映射成快捷键的侧键可能无法识别。</p></div>
  </section>;
}
