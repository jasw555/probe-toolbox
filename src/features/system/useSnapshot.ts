import { useEffect, useRef, useState } from 'react';
import { errorMessage } from '../../utils/format';

export interface SnapshotState<T> { value: T | null; error: string; busy: boolean; refresh: () => void }

/** 每次采集结束后再计时；刷新、暂停和严格模式复挂载共享正在进行的请求。 */
export function useSnapshot<T>(loader: () => Promise<T>, interval: number | null = null, onLoaded?: (value: T) => Promise<void>): SnapshotState<T> {
  const [value, setValue] = useState<T | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(true);
  const [revision, setRevision] = useState(0);
  const pending = useRef<{ loader: () => Promise<T>; task: Promise<T> } | null>(null);
  useEffect((): (() => void) => {
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    async function run(): Promise<void> {
      setBusy(true);
      setError('');
      try {
        if (pending.current && pending.current.loader !== loader) {
          try { await pending.current.task; } catch { /* 新的查询条件在旧请求结束后再执行。 */ }
          if (cancelled) return;
        }
        if (!pending.current || pending.current.loader !== loader) pending.current = { loader, task: loader() };
        const task = pending.current.task;
        let next: T;
        try { next = await task; } finally { if (pending.current?.task === task) pending.current = null; }
        if (cancelled) return;
        setValue(next);
        if (onLoaded) {
          try { await onLoaded(next); } catch (cause: unknown) { if (!cancelled) setError(`已完成采集，但统一结果保存失败：${errorMessage(cause)}`); }
        }
      } catch (cause: unknown) {
        if (!cancelled) setError(errorMessage(cause));
      } finally {
        if (!cancelled) {
          setBusy(false);
          if (interval !== null) timer = setTimeout((): void => { void run(); }, interval);
        }
      }
    }
    void run();
    return (): void => { cancelled = true; if (timer) clearTimeout(timer); };
  }, [loader, interval, onLoaded, revision]);
  return { value, error, busy, refresh: (): void => setRevision((current): number => current + 1) };
}
