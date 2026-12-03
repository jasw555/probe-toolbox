import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { isTrustedPage, resolveAssetPath } from '../electron/security';

describe('应用来源验证', (): void => {
  it('仅信任当前运行模式固定的应用页面', (): void => {
    expect(isTrustedPage('app://toolbox/index.html', false)).toBe(true);
    expect(isTrustedPage('app://toolbox/index.html#hardware', false)).toBe(true);
    expect(isTrustedPage('app://toolbox/other.html', false)).toBe(false);
    expect(isTrustedPage('app://evil/index.html', false)).toBe(false);
    expect(isTrustedPage('file:///D:/index.html', false)).toBe(false);
    expect(isTrustedPage('http://127.0.0.1:5173/', true)).toBe(true);
    expect(isTrustedPage('http://localhost:5173/', true)).toBe(false);
    expect(isTrustedPage('http://127.0.0.1:51730/', true)).toBe(false);
    expect(isTrustedPage('http://127.0.0.1:5173/', false)).toBe(false);
  });

  it('资源仅解析到 dist 内并阻止编码路径逃逸', (): void => {
    const root = path.resolve('fixture-dist');
    expect(resolveAssetPath('app://toolbox/index.html', root)).toBe(path.join(root, 'index.html'));
    expect(resolveAssetPath('app://toolbox/assets/app.js', root)).toBe(path.join(root, 'assets', 'app.js'));
    expect(resolveAssetPath('app://evil/index.html', root)).toBeNull();
    expect(resolveAssetPath('app://toolbox/%2e%2e%2fsecret', root)).toBeNull();
    expect(resolveAssetPath('app://toolbox/%5c..%5csecret', root)).toBeNull();
    expect(resolveAssetPath('app://toolbox/C%3a/secret', root)).toBeNull();
    expect(resolveAssetPath('app://toolbox/%00', root)).toBeNull();
    expect(resolveAssetPath('app://toolbox/%invalid', root)).toBeNull();
  });
});
