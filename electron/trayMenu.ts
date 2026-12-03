import type { TrayAction } from '../shared/contracts';
import { clampWidgetPosition, type WidgetPosition, type WorkArea } from './settings';

export function validateTrayAction(value: unknown): TrayAction {
  if (value !== 'open' && value !== 'settings' && value !== 'widget' && value !== 'quit') throw new Error('托盘操作无效');
  return value;
}

export function trayMenuPosition(anchor: WorkArea, area: WorkArea, width: number, height: number): WidgetPosition {
  const gap = 6;
  let x = anchor.x + anchor.width - width;
  let y = anchor.y - height - gap;
  if (anchor.y + anchor.height <= area.y) y = area.y + gap;
  else if (anchor.y >= area.y + area.height) y = area.y + area.height - height - gap;
  else if (anchor.x + anchor.width <= area.x) { x = area.x + gap; y = anchor.y; }
  else if (anchor.x >= area.x + area.width) { x = area.x + area.width - width - gap; y = anchor.y; }
  return clampWidgetPosition({ x, y }, area, width, height);
}
