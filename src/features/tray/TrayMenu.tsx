import { useEffect, useRef, useState, type KeyboardEvent, type ReactElement } from 'react';
import { ArrowUpRight, Check, LogOut, PanelTop, Settings } from 'lucide-react';
import type { TrayAction, TrayMenuState } from '../../../shared/contracts';
import { useTheme } from '../../hooks/useTheme';
import styles from './TrayMenu.module.css';

const items: Array<{ action: TrayAction; label: string; icon: typeof Settings; separator?: boolean }> = [
  { action: 'open', label: '打开 Probe', icon: ArrowUpRight },
  { action: 'settings', label: '软件设置', icon: Settings },
  { action: 'widget', label: '桌面悬浮窗', icon: PanelTop, separator: true },
  { action: 'quit', label: '退出 Probe', icon: LogOut, separator: true },
];

export function TrayMenu(): ReactElement {
  useTheme();
  const [state, setState] = useState<TrayMenuState>({ widgetEnabled: false });
  const [focused, setFocused] = useState(0);
  const [busy, setBusy] = useState(false);
  const buttons = useRef<Array<HTMLButtonElement | null>>([]);

  function focus(index: number): void { setFocused(index); buttons.current[index]?.focus(); }

  useEffect((): (() => void) => {
    let disposed = false;
    const api = window.probeTray;
    const unsubscribe = api?.onShow((next: TrayMenuState): void => {
      if (!disposed) { setState(next); setBusy(false); focus(0); }
    });
    void api?.getState().then((next: TrayMenuState): void => {
      if (!disposed) { setState(next); focus(0); }
    }).catch((): void => {});
    return (): void => { disposed = true; unsubscribe?.(); };
  }, []);

  function keyDown(event: KeyboardEvent<HTMLElement>): void {
    if (event.key === 'Escape') { event.preventDefault(); void window.probeTray?.dismiss(); return; }
    let next: number;
    if (event.key === 'ArrowDown' || event.key === 'Tab' && !event.shiftKey) next = (focused + 1) % items.length;
    else if (event.key === 'ArrowUp' || event.key === 'Tab' && event.shiftKey) next = (focused + items.length - 1) % items.length;
    else if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = items.length - 1;
    else return;
    event.preventDefault(); focus(next);
  }

  async function activate(action: TrayAction): Promise<void> {
    if (busy || !window.probeTray) return;
    setBusy(true);
    try { await window.probeTray.action(action); } catch { /* 原生层显示操作失败原因，菜单下次打开时重新读取状态。 */ }
    finally { setBusy(false); }
  }

  return <section className={styles.menu} role="menu" aria-label="Probe 托盘菜单" data-testid="tray-menu" onKeyDown={keyDown}>
    {items.map(({ action, label, icon: Icon, separator }, index): ReactElement => <div key={action}>
      {separator && <div className={styles.separator} role="separator" />}
      <button type="button" role={action === 'widget' ? 'menuitemcheckbox' : 'menuitem'} aria-checked={action === 'widget' ? state.widgetEnabled : undefined}
        data-testid={`tray-${action}`} ref={(element): void => { buttons.current[index] = element; }} tabIndex={focused === index ? 0 : -1}
        className={`${styles.item} ${action === 'quit' ? styles.quit : ''}`} disabled={busy} onFocus={(): void => setFocused(index)} onClick={(): void => { void activate(action); }}>
        <Icon size={14} strokeWidth={1.6} /><span>{label}</span>{action === 'widget' && state.widgetEnabled && <Check className={styles.check} size={13} />}
      </button>
    </div>)}
  </section>;
}
