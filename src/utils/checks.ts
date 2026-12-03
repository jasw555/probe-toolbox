import type { CheckInput } from '../../shared/contracts';

/** 检测结果集中保存在主进程，页面切换后仍属于本次检测记录。 */
export async function recordCheck(input: CheckInput): Promise<void> {
  if (!window.toolbox) return;
  await window.toolbox.recordCheck(input);
  window.dispatchEvent(new Event('toolbox:checks-updated'));
}
