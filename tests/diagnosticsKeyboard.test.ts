import { describe, expect, it } from 'vitest';
import { allKeyboardKeys, createKeyboardState, pressKey, releaseAllKeys, releaseKey } from '../src/features/diagnostics/keyboardLayout';

describe('键盘检测状态', (): void => {
  it('标准布局包含 104 个唯一的物理按键', (): void => {
    expect(allKeyboardKeys).toHaveLength(104);
    expect(new Set(allKeyboardKeys.map((item): string => item.code)).size).toBe(104);
  });

  it('长按的重复事件与重复 keydown 不会增加计数', (): void => {
    const first = pressKey(createKeyboardState(), 'KeyA', false);
    expect(pressKey(first, 'KeyA', true)).toBe(first);
    expect(pressKey(first, 'KeyA', false)).toBe(first);
    expect(first.presses).toBe(1);
    expect([...first.tested]).toEqual(['KeyA']);
  });

  it('释放后再次按下增加次数但不重复增加覆盖数', (): void => {
    const first = pressKey(createKeyboardState(), 'KeyA', false);
    const released = releaseKey(first, 'KeyA');
    const second = pressKey(released, 'KeyA', false);
    expect(second.presses).toBe(2);
    expect(second.tested.size).toBe(1);
    expect(second.held.size).toBe(1);
    expect(first.held.size).toBe(1);
    expect(released.held.size).toBe(0);
  });

  it('未知按键不进入按住、次数或覆盖记录', (): void => {
    const initial = createKeyboardState();
    expect(pressKey(initial, 'Fn', false)).toBe(initial);
    expect(pressKey(initial, '', false)).toBe(initial);
  });

  it('失焦或停止检测清空组合键按住状态并保留历史', (): void => {
    const chord = pressKey(pressKey(createKeyboardState(), 'ShiftLeft', false), 'KeyA', false);
    const blurred = releaseAllKeys(chord);
    expect(blurred.held.size).toBe(0);
    expect(blurred.tested.size).toBe(2);
    expect(blurred.presses).toBe(2);
    expect(chord.held.size).toBe(2);
    expect(releaseAllKeys(blurred)).toBe(blurred);
  });

  it('释放单个组合键不影响其他按键，未知释放保持状态', (): void => {
    const chord = pressKey(pressKey(createKeyboardState(), 'ControlLeft', false), 'KeyA', false);
    const released = releaseKey(chord, 'KeyA');
    expect([...released.held]).toEqual(['ControlLeft']);
    expect(releaseKey(released, 'Unknown')).toBe(released);
  });
});
