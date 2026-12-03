import { describe, expect, it } from 'vitest';
import { trayMenuPosition, validateTrayAction } from '../electron/trayMenu';

describe('托盘菜单操作边界', (): void => {
  it('只接受四个固定动作，拒绝设置对象、命令与其他窗口操作', (): void => {
    for (const action of ['open', 'settings', 'widget', 'quit']) expect(validateTrayAction(action)).toBe(action);
    for (const value of [undefined, null, 1, true, [], {}, { action: 'quit' }, 'minimize', 'open-system-tool', 'exit', 'open;calc', '__proto__']) {
      expect(() => validateTrayAction(value)).toThrow('托盘操作无效');
    }
  });
});

describe('托盘菜单在各任务栏方向与显示器工作区内可见', (): void => {
  it('底部任务栏向上展开，顶部任务栏向下展开', (): void => {
    expect(trayMenuPosition({ x: 1850, y: 1050, width: 24, height: 24 }, { x: 0, y: 0, width: 1920, height: 1040 }, 216, 176)).toEqual({ x: 1658, y: 858 });
    expect(trayMenuPosition({ x: 1870, y: 8, width: 24, height: 24 }, { x: 0, y: 40, width: 1920, height: 1040 }, 216, 176)).toEqual({ x: 1678, y: 46 });
  });
  it('左右任务栏都向可用工作区展开', (): void => {
    expect(trayMenuPosition({ x: 8, y: 1000, width: 24, height: 24 }, { x: 40, y: 0, width: 1880, height: 1080 }, 216, 176)).toEqual({ x: 46, y: 904 });
    expect(trayMenuPosition({ x: 1880, y: 900, width: 24, height: 24 }, { x: 0, y: 0, width: 1880, height: 1080 }, 216, 176)).toEqual({ x: 1658, y: 900 });
  });
  it('支持负坐标副屏、隐藏图标弹层及很小工作区', (): void => {
    expect(trayMenuPosition({ x: -180, y: 1050, width: 24, height: 24 }, { x: -1920, y: 0, width: 1920, height: 1040 }, 216, 176)).toEqual({ x: -372, y: 858 });
    const area = { x: 0, y: 0, width: 1080, height: 700 };
    for (const anchor of [{ x: 12, y: 10, width: 24, height: 24 }, { x: 1050, y: 650, width: 24, height: 24 }, { x: 500, y: 400, width: 24, height: 24 }]) {
      const result = trayMenuPosition(anchor, area, 216, 176);
      expect(result.x).toBeGreaterThanOrEqual(area.x);
      expect(result.y).toBeGreaterThanOrEqual(area.y);
      expect(result.x + 216).toBeLessThanOrEqual(area.width);
      expect(result.y + 176).toBeLessThanOrEqual(area.height);
    }
    expect(trayMenuPosition({ x: 10, y: 10, width: 24, height: 24 }, { x: 0, y: 0, width: 100, height: 100 }, 216, 176)).toEqual({ x: 0, y: 0 });
  });
});
