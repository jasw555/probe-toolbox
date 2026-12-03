import { createHash } from 'node:crypto';
import { constants } from 'node:fs';
import { copyFile, lstat, mkdir, readFile, realpath, rename, rm, stat, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { releaseTag } from '../shared/releaseTag.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
async function assertDirectory(directory) {
  const value = await lstat(directory);
  const actual = await realpath(directory);
  const equal = process.platform === 'win32' ? actual.toLowerCase() === directory.toLowerCase() : actual === directory;
  if (value.isSymbolicLink() || !value.isDirectory() || !equal) throw new Error('发布目录必须是项目内的真实目录，禁止通过链接读写外部文件');
}

async function assertFile(file, optional = false) {
  try {
    const value = await lstat(file);
    if (value.isSymbolicLink() || !value.isFile()) throw new Error('发布文件不能是链接或目录');
  } catch (error) { if (!optional || error.code !== 'ENOENT') throw error; }
}

const { version } = JSON.parse(await readFile(resolve(root, 'package.json'), 'utf8'));
if (typeof version !== 'string' || !/^\d+\.\d+\.\d+$/.test(version)) throw new Error('发布版本号无效');
const name = `Probe-${releaseTag(version)}-portable.exe`;
const source = resolve(root, '.build/release', `Probe-${version}-portable.exe`);
await assertDirectory(resolve(root, '.build'));
await assertDirectory(resolve(root, '.build/release'));
await assertFile(source);
if ((await stat(source)).size < 10_000_000) throw new Error('免安装包体积异常，停止交付');
await mkdir(resolve(root, 'release'), { recursive: true });
await assertDirectory(resolve(root, 'release'));
const destination = resolve(root, 'release', name);
await assertFile(destination, true);
await assertFile(`${destination}.sha256`, true);
const temporary = `${destination}.stage-${process.pid}-${Date.now()}.tmp`;
let sha256;
try {
  await copyFile(source, temporary, constants.COPYFILE_EXCL);
  sha256 = createHash('sha256').update(await readFile(temporary)).digest('hex');
  await writeFile(`${temporary}.sha256`, `${sha256}  ${name}\n`, { encoding: 'utf8', flag: 'wx' });
  // 原子替换文件，避免覆盖写入时跟随链接，也避免交付半个 EXE。
  await rename(temporary, destination);
  await rename(`${temporary}.sha256`, `${destination}.sha256`);
} finally {
  await Promise.all([rm(temporary, { force: true }), rm(`${temporary}.sha256`, { force: true })]);
}
console.log(`已生成 ${destination}；旧版本将在新版验证通过后清理。`);
