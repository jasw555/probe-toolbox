import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactElement } from 'react';
import { Check, ChevronDown } from 'lucide-react';
import styles from './Media.module.css';

export interface DeviceSelectProps { label: string; devices: MediaDeviceInfo[]; value: string; disabled: boolean; onChange: (value: string) => void; testId: string }
interface OverflowTextProps { children: string }

function OverflowText({ children }: OverflowTextProps): ReactElement {
  const viewport = useRef<HTMLSpanElement>(null);
  const content = useRef<HTMLSpanElement>(null);
  useEffect((): (() => void) => {
    const measure = (): void => {
      if (!viewport.current || !content.current) return;
      const overflow = Math.max(0, content.current.scrollWidth - viewport.current.clientWidth);
      viewport.current.style.setProperty('--overflow', `${overflow}px`);
      viewport.current.dataset.overflow = overflow > 1 ? 'true' : 'false';
    };
    const observer = new ResizeObserver(measure);
    if (viewport.current) observer.observe(viewport.current);
    measure();
    return (): void => observer.disconnect();
  }, [children]);
  return <span className={styles.overflowText} ref={viewport}><span ref={content}>{children}</span></span>;
}

export function DeviceSelect({ label, devices, value, disabled, onChange, testId }: DeviceSelectProps): ReactElement {
  const [open, setOpen] = useState<boolean>(false);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const id = useId();
  const options = [{ id: '', label: '跟随系统默认设备' }, ...devices.filter((device: MediaDeviceInfo): boolean => Boolean(device.deviceId) && device.deviceId !== 'default' && device.deviceId !== 'communications').map((device: MediaDeviceInfo, index: number): { id: string; label: string } => ({ id: device.deviceId, label: device.label || `设备 ${index + 1}（授权后显示名称）` }))];
  const selected = options.find((option: { id: string; label: string }): boolean => option.id === value)?.label ?? '所选设备已断开，请重新选择';

  useEffect((): (() => void) => {
    const dismiss = (event: PointerEvent): void => { if (event.target instanceof Node && !root.current?.contains(event.target)) setOpen(false); };
    document.addEventListener('pointerdown', dismiss);
    return (): void => document.removeEventListener('pointerdown', dismiss);
  }, []);

  function close(): void { setOpen(false); trigger.current?.focus(); }
  function focusOption(index: number): void {
    const elements = root.current?.querySelectorAll<HTMLButtonElement>('[role="option"]');
    if (elements?.length) elements[(index + elements.length) % elements.length]?.focus();
  }
  function onTriggerKey(event: KeyboardEvent<HTMLButtonElement>): void {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault(); setOpen(true);
      window.setTimeout((): void => focusOption(event.key === 'ArrowUp' ? options.length - 1 : Math.max(0, options.findIndex((option: { id: string }): boolean => option.id === value))), 0);
    } else if (event.key === 'Escape') close();
  }
  function onOptionKey(event: KeyboardEvent<HTMLButtonElement>, index: number): void {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') { event.preventDefault(); focusOption(index + (event.key === 'ArrowDown' ? 1 : -1)); }
    else if (event.key === 'Home' || event.key === 'End') { event.preventDefault(); focusOption(event.key === 'Home' ? 0 : options.length - 1); }
    else if (event.key === 'Escape') { event.preventDefault(); close(); }
    else if (event.key === 'Tab') setOpen(false);
  }
  return <div className={styles.selectField} ref={root} onBlur={(event): void => { if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false); }}>
    <span id={`${id}-label`}>{label}</span>
    <button type="button" ref={trigger} className={styles.selectTrigger} aria-haspopup="listbox" aria-expanded={open && !disabled} aria-controls={`${id}-options`} aria-label={`${label}：${selected}`} disabled={disabled} onClick={(): void => setOpen(!open)} onKeyDown={onTriggerKey} data-testid={testId}><OverflowText>{selected}</OverflowText><ChevronDown size={15} /></button>
    {open && !disabled && <div role="listbox" id={`${id}-options`} aria-labelledby={`${id}-label`} className={styles.selectOptions}>{options.map((option: { id: string; label: string }, index: number): ReactElement => <button key={option.id} type="button" role="option" aria-selected={value === option.id} className={value === option.id ? styles.selectedOption : ''} title={option.label} onKeyDown={(event: KeyboardEvent<HTMLButtonElement>): void => onOptionKey(event, index)} onClick={(): void => { onChange(option.id); close(); }}><OverflowText>{option.label}</OverflowText>{value === option.id && <Check size={14} />}</button>)}</div>}
  </div>;
}
