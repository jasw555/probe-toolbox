import path from 'node:path';

export const productionUrl = 'app://toolbox/index.html';
export const developmentUrl = 'http://127.0.0.1:5173';

export function isTrustedPage(address: string, development: boolean): boolean {
  try {
    const url = new URL(address);
    if (development) return url.origin === developmentUrl && url.username === '' && url.password === '';
    return url.protocol === 'app:' && url.hostname === 'toolbox' && url.port === ''
      && url.pathname === '/index.html' && url.username === '' && url.password === '';
  } catch { return false; }
}

export function resolveAssetPath(address: string, root: string): string | null {
  try {
    const url = new URL(address);
    if (url.protocol !== 'app:' || url.hostname !== 'toolbox' || url.port || url.username || url.password) return null;
    const decodedPath = decodeURIComponent(url.pathname);
    if (decodedPath.includes('\\') || decodedPath.includes('\0') || decodedPath.split('/').some((part: string): boolean => part === '..' || part.includes(':'))) return null;
    const absoluteRoot = path.resolve(root);
    const target = path.resolve(absoluteRoot, `.${decodedPath === '/' ? '/index.html' : decodedPath}`);
    const relative = path.relative(absoluteRoot, target);
    return relative.startsWith('..') || path.isAbsolute(relative) ? null : target;
  } catch { return null; }
}
