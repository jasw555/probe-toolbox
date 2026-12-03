import { useCallback, useEffect, useRef, useState } from 'react';
import type { CheckInput } from '../../../shared/contracts';
import { recordCheck } from '../../utils/checks';

export interface CheckWriter { saveError: string; save: (input: CheckInput) => void }

export function useCheckWriter(): CheckWriter {
  const [saveError, setSaveError] = useState<string>('');
  const mounted = useRef<boolean>(true);
  useEffect((): (() => void) => { mounted.current = true; return (): void => { mounted.current = false; }; }, []);
  const save = useCallback((input: CheckInput): void => {
    if (mounted.current) setSaveError('');
    const bounded: CheckInput = { ...input, details: input.details.slice(0, 40).map((detail: string): string => detail.length > 4000 ? `${detail.slice(0, 3980)}…（内容已截短）` : detail) };
    void recordCheck(bounded).catch((error: unknown): void => { if (mounted.current) setSaveError(`检测结果保存失败：${error instanceof Error ? error.message : '请重试'}`); });
  }, []);
  return { saveError, save };
}
