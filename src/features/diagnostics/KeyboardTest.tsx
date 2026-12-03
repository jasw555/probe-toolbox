import { useEffect, useState, type ReactElement } from 'react';
import { Check, CircleHelp, Keyboard, Pause, Play, RotateCcw } from 'lucide-react';
import { allKeyboardKeys, createKeyboardState, functionKeys, isLayoutCode, mainKeyboardRows, navigationKeys, numpadKeys, pressKey, releaseAllKeys, releaseKey, systemKeys, type KeyboardKey, type KeyboardState } from './keyboardLayout';
import styles from './Diagnostics.module.css';
import { ResultFeedback } from '../../components/ResultFeedback';

interface KeyRecord { key: string; code: string }

export function KeyboardTest(): ReactElement {
  const [active, setActive] = useState<boolean>(false);
  const [state, setState] = useState<KeyboardState>(createKeyboardState);
  const [recent, setRecent] = useState<KeyRecord[]>([]);
  const [lastKey, setLastKey] = useState<KeyRecord | null>(null);
  const [continueAfterBlur, setContinueAfterBlur] = useState<boolean>(true);

  useEffect((): (() => void) | undefined => {
    if (!active) return undefined;
    function onKeyDown(event: KeyboardEvent): void {
      // 只在主动检测时截获按键，系统保留的快捷键仍由 Windows 处理。
      event.preventDefault();
      event.stopPropagation();
      const record: KeyRecord = { key: event.key === ' ' ? 'Space' : event.key, code: event.code || '未提供 code' };
      if (!event.repeat) {
        setLastKey(record);
        setRecent((items: KeyRecord[]): KeyRecord[] => [record, ...items].slice(0, 8));
      }
      setState((previous: KeyboardState): KeyboardState => pressKey(previous, event.code, event.repeat));
    }
    function onKeyUp(event: KeyboardEvent): void {
      event.preventDefault();
      event.stopPropagation();
      setState((previous: KeyboardState): KeyboardState => releaseKey(previous, event.code));
    }
    function onBlur(): void {
      setState((previous: KeyboardState): KeyboardState => releaseAllKeys(previous));
      if (!continueAfterBlur) setActive(false);
    }
    function onVisibilityChange(): void {
      if (document.hidden) onBlur();
    }
    window.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('keyup', onKeyUp, true);
    window.addEventListener('blur', onBlur);
    document.addEventListener('visibilitychange', onVisibilityChange);
    return (): void => {
      window.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('keyup', onKeyUp, true);
      window.removeEventListener('blur', onBlur);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [active, continueAfterBlur]);

  function toggleActive(): void {
    setState((previous: KeyboardState): KeyboardState => releaseAllKeys(previous));
    setActive((previous: boolean): boolean => !previous);
  }

  function reset(): void {
    setState(createKeyboardState());
    setRecent([]);
    setLastKey(null);
  }

  function renderKey(item: KeyboardKey): ReactElement {
    const held = state.held.has(item.code);
    const tested = state.tested.has(item.code);
    const className = [styles.key, tested ? styles.keyTested : '', held ? styles.keyHeld : '', styles[item.code] ?? ''].filter(Boolean).join(' ');
    return <div key={item.code} className={className} style={{ flexGrow: item.width ?? 1 }} title={`${item.code} · ${held ? '按住' : tested ? '已检测' : '未检测'}`} aria-label={`${item.code}，${held ? '按住' : tested ? '已检测' : '未检测'}`}>{item.label}</div>;
  }

  return <section className={styles.module} aria-label="键盘检测">
    <div className={styles.introRow}>
      <div><div className={styles.eyebrow}><Keyboard size={15} /> 键盘检测</div><h2>每一次按下，都清晰可见</h2><p>开始后逐个按下按键，查看响应与组合键。切换窗口时会释放按住状态，但不会清空已记录按键。</p></div>
      <div className={styles.actions}><label className={styles.keyboardOption}><input type="checkbox" data-testid="keyboard-keep-active" checked={continueAfterBlur} onChange={(event): void => setContinueAfterBlur(event.target.checked)} /><span>切换窗口后继续检测</span></label><button type="button" className={styles.secondaryButton} onClick={reset}><RotateCcw size={15} />重置</button><button type="button" className={styles.primaryButton} onClick={toggleActive}>{active ? <Pause size={15} /> : <Play size={15} />}{active ? '停止检测' : '开始检测'}</button></div>
    </div>
    <div className={styles.keyboardStats}>
      <div className={styles.stat}><span>已检测按键</span><strong>{state.tested.size}<small> / {allKeyboardKeys.length}</small></strong></div>
      <div className={styles.stat}><span>有效按下次数</span><strong data-testid="keyboard-presses">{state.presses}<small> 次</small></strong></div>
      <div className={styles.stat}><span>当前按住</span><strong data-testid="keyboard-held-count">{state.held.size}<small> 个</small></strong></div>
      <div className={styles.stat}><span>检测状态</span><strong className={styles.statusText}><i className={active ? styles.liveDot : styles.idleDot} />{active ? '正在监听' : '等待开始'}</strong></div>
    </div>
    <div className={styles.panel}>
      <div className={styles.panelHeader}><h3>标准 104 键布局</h3><div className={styles.legend}><span><i />未检测</span><span><i className={styles.testedDot} />已检测</span><span><i className={styles.pressedDot} />按住</span></div></div>
      <div className={styles.keyboardScroll}>
        <div className={styles.keyboard}>
          <div className={styles.mainKeyboard}><div className={styles.functionRow}>{functionKeys.map(renderKey)}</div>{mainKeyboardRows.map((row: KeyboardKey[], index: number): ReactElement => <div className={styles.keyRow} key={index}>{row.map(renderKey)}</div>)}</div>
          <div className={styles.navigationKeyboard}><div className={styles.systemRow}>{systemKeys.map(renderKey)}</div><div className={styles.navigationGrid}>{navigationKeys.map(renderKey)}</div></div>
          <div className={styles.numpadKeyboard}><div className={styles.numpadLabel}>数字键区</div><div className={styles.numpadGrid}>{numpadKeys.map(renderKey)}</div></div>
        </div>
      </div>
      <div className={styles.progressTrack}><div style={{ width: `${state.tested.size / allKeyboardKeys.length * 100}%` }} /></div>
      <div className={styles.panelFooter}><span><Check size={14} />已覆盖 {Math.round(state.tested.size / allKeyboardKeys.length * 100)}% 的布局按键</span><span>长按自动重复不会累计次数</span></div>
    </div>
    <div className={styles.keyboardBottom}>
      <div className={styles.panel}><div className={styles.panelHeader}><h3>当前按键信息</h3><span className={styles.subtle}>浏览器接收到的原始值</span></div><div className={styles.keyInfo}><div><span>按键</span><strong>{lastKey?.key ?? '—'}</strong></div><div><span>代码</span><strong>{lastKey?.code ?? '—'}</strong></div></div>{lastKey && !isLayoutCode(lastKey.code) && <p className={styles.inlineNote}>该按键不在标准布局中，已记录事件，不计入覆盖数量。</p>}</div>
      <div className={styles.panel}><div className={styles.panelHeader}><h3>最近按键</h3><span className={styles.subtle}>最多保留 8 次</span></div><div className={styles.recentKeys}>{recent.length ? recent.map((item: KeyRecord, index: number): ReactElement => <span key={`${index}-${item.code}`} title={item.code}>{item.key}</span>) : <p className={styles.emptyText}>开始检测后，按键记录会显示在这里。</p>}</div></div>
    </div>
    <ResultFeedback id="keyboard-input" module="keyboard" title="键盘输入检测" observed={state.presses > 0} summary={`收到 ${state.presses} 次有效按下，覆盖 ${state.tested.size} / ${allKeyboardKeys.length} 个布局按键。`} details={[`已收到按键：${[...state.tested].join('、')}`, '仅记录当前已操作范围，未操作的按键未验证。']} />
    <div className={styles.notice}><CircleHelp size={17} /><p>此工具验证系统收到的按键事件。Fn、部分 PrtSc / Pause 及 Windows 保留快捷键由系统接管，可能无法上报；切换窗口后可继续检测。Num Lock 状态可能影响数字区的上报行为。</p></div>
  </section>;
}
