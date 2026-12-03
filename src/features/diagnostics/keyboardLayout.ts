export interface KeyboardKey {
  code: string;
  label: string;
  width?: number;
}

function key(code: string, label: string, width?: number): KeyboardKey {
  return width === undefined ? { code, label } : { code, label, width };
}

export const functionKeys: KeyboardKey[] = [
  key('Escape', 'Esc'),
  ...Array.from({ length: 12 }, (_: unknown, index: number): KeyboardKey => key(`F${index + 1}`, `F${index + 1}`)),
];

export const systemKeys: KeyboardKey[] = [key('PrintScreen', 'PrtSc'), key('ScrollLock', 'ScrLk'), key('Pause', 'Pause')];

export const mainKeyboardRows: KeyboardKey[][] = [
  [key('Backquote', '` ~'), ...'1234567890'.split('').map((label: string): KeyboardKey => key(`Digit${label}`, label)), key('Minus', '− _'), key('Equal', '= +'), key('Backspace', 'Backspace', 2)],
  [key('Tab', 'Tab', 1.5), ...'QWERTYUIOP'.split('').map((label: string): KeyboardKey => key(`Key${label}`, label)), key('BracketLeft', '[ {'), key('BracketRight', '] }'), key('Backslash', '\\ |', 1.5)],
  [key('CapsLock', 'Caps Lock', 1.75), ...'ASDFGHJKL'.split('').map((label: string): KeyboardKey => key(`Key${label}`, label)), key('Semicolon', '; :'), key('Quote', "' \""), key('Enter', 'Enter', 2.25)],
  [key('ShiftLeft', 'Shift', 2.25), ...'ZXCVBNM'.split('').map((label: string): KeyboardKey => key(`Key${label}`, label)), key('Comma', ', <'), key('Period', '. >'), key('Slash', '/ ?'), key('ShiftRight', 'Shift', 2.75)],
  [key('ControlLeft', 'Ctrl', 1.25), key('MetaLeft', 'Win', 1.25), key('AltLeft', 'Alt', 1.25), key('Space', 'Space', 6.25), key('AltRight', 'Alt', 1.25), key('MetaRight', 'Win', 1.25), key('ContextMenu', 'Menu', 1.25), key('ControlRight', 'Ctrl', 1.25)],
];

export const navigationKeys: KeyboardKey[] = [
  key('Insert', 'Ins'), key('Home', 'Home'), key('PageUp', 'PgUp'),
  key('Delete', 'Del'), key('End', 'End'), key('PageDown', 'PgDn'),
  key('ArrowUp', '↑'), key('ArrowLeft', '←'), key('ArrowDown', '↓'), key('ArrowRight', '→'),
];

export const numpadKeys: KeyboardKey[] = [
  key('NumLock', 'Num'), key('NumpadDivide', '/'), key('NumpadMultiply', '×'), key('NumpadSubtract', '−'),
  key('Numpad7', '7'), key('Numpad8', '8'), key('Numpad9', '9'), key('NumpadAdd', '+'),
  key('Numpad4', '4'), key('Numpad5', '5'), key('Numpad6', '6'),
  key('Numpad1', '1'), key('Numpad2', '2'), key('Numpad3', '3'), key('NumpadEnter', 'Enter'),
  key('Numpad0', '0'), key('NumpadDecimal', '.'),
];

export const allKeyboardKeys: KeyboardKey[] = [...functionKeys, ...systemKeys, ...mainKeyboardRows.flat(), ...navigationKeys, ...numpadKeys];
const layoutCodes: ReadonlySet<string> = new Set(allKeyboardKeys.map((item: KeyboardKey): string => item.code));

export interface KeyboardState {
  held: ReadonlySet<string>;
  tested: ReadonlySet<string>;
  presses: number;
}

export function createKeyboardState(): KeyboardState {
  return { held: new Set<string>(), tested: new Set<string>(), presses: 0 };
}

export function pressKey(state: KeyboardState, code: string, repeat: boolean): KeyboardState {
  if (!layoutCodes.has(code) || repeat || state.held.has(code)) return state;
  return { held: new Set([...state.held, code]), tested: new Set([...state.tested, code]), presses: state.presses + 1 };
}

export function releaseKey(state: KeyboardState, code: string): KeyboardState {
  if (!state.held.has(code)) return state;
  const held = new Set(state.held);
  held.delete(code);
  return { ...state, held };
}

export function releaseAllKeys(state: KeyboardState): KeyboardState {
  return state.held.size === 0 ? state : { ...state, held: new Set<string>() };
}

export function isLayoutCode(code: string): boolean {
  return layoutCodes.has(code);
}
