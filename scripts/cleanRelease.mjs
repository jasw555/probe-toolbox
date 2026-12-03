import { createHash } from 'node:crypto';
import { lstat, mkdir, readFile, readdir, realpath, rename, rm, writeFile } from 'node:fs/promises';
import { basename, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { releaseTag } from '../shared/releaseTag.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const release = resolve(root, 'release');
if ((await lstat(release)).isSymbolicLink() || (await realpath(release)).toLowerCase() !== release.toLowerCase()) throw new Error('release必须为项目内的真实目录，禁止通过链接清理外部目录');
const argument = process.argv.indexOf('--verified');
if (argument < 0 || !process.argv[argument + 1]) throw new Error('必须提供 --verified <新版发布验证JSON>，未验证不清理旧版本');
const evidencePath = resolve(root, process.argv[argument + 1]);
const evidence = JSON.parse(await readFile(evidencePath, 'utf8'));
const { version } = JSON.parse(await readFile(resolve(root, 'package.json'), 'utf8'));
if (typeof version !== 'string' || !/^\d+\.\d+\.\d+$/.test(version)) throw new Error('当前版本号无效');
const currentName = `Probe-${releaseTag(version)}-portable.exe`;
const currentPath = resolve(release, currentName);
const sha256 = createHash('sha256').update(await readFile(currentPath)).digest('hex');
if (evidence.passed !== true || resolve(root, evidence.artifact?.path ?? '') !== currentPath || evidence.artifact?.sha256 !== sha256) throw new Error('验证记录与当前免安装包不匹配，禁止清理');
const completed = [];
const retained = [];
const blocked = new Set();
const entries = await readdir(release, { withFileTypes: true });
entries.sort((left, right) => left.name.localeCompare(right.name));
for (const entry of entries) {
  const target = resolve(release, entry.name);
  if (relative(release, target).startsWith(`..${sep}`) || relative(release, target) === '..') throw new Error('清理目标超出release');
  if (entry.name === currentName || entry.name === `${currentName}.sha256` || entry.name === 'data') { retained.push(entry.name); continue; }
  const previousRelease = /^(?:Probe|Qingzhou-Toolbox)-v?(\d+\.\d+(?:\.\d+)?)-portable\.exe(?:\.sha256)?$/.exec(entry.name);
  if (entry.isFile() && previousRelease) {
    const currentParts = version.split('.').map(Number);
    const previousParts = previousRelease[1].split('.').map(Number);
    const difference = currentParts.map((part, index) => (previousParts[index] ?? 0) - part).find((part) => part !== 0) ?? 0;
    const executableName = entry.name.replace(/\.sha256$/, '');
    if (difference >= 0 || blocked.has(executableName)) { retained.push(entry.name); continue; }
    try {
      const bytes = await readFile(target);
      await rm(target);
      completed.push({ name: entry.name, action: 'deleted-obsolete-release', bytes: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex') });
    } catch (error) {
      if (error.code !== 'EPERM' && error.code !== 'EBUSY' && error.code !== 'EACCES') throw error;
      blocked.add(executableName);
      retained.push(entry.name);
      completed.push({ name: entry.name, action: 'retained-in-use-or-locked', reason: error.code });
    }
  } else if (entry.isFile() && /^(?:builder-debug|builder-effective-config)\.ya?ml$/.test(entry.name)) {
    await rm(target);
    completed.push({ name: entry.name, action: 'deleted-reproducible-build-metadata' });
  } else if (entry.isDirectory() && entry.name === 'win-unpacked') {
    const buildRoot = resolve(root, '.build');
    await mkdir(buildRoot, { recursive: true });
    if ((await lstat(buildRoot)).isSymbolicLink() || (await realpath(buildRoot)).toLowerCase() !== buildRoot.toLowerCase()) throw new Error('构建目录不能是外部链接');
    const destination = resolve(buildRoot, 'legacy-release-unpacked');
    // 历史展开包仅移动到构建区；不递归删除，避免误删使用中的文件。
    try {
      await rename(target, destination);
      completed.push({ name: entry.name, action: 'moved-build-output', destination: relative(root, destination) });
    } catch (error) {
      if (!['EPERM', 'EBUSY', 'EACCES', 'EEXIST', 'ENOTEMPTY'].includes(error.code)) throw error;
      retained.push(entry.name);
      completed.push({ name: entry.name, action: 'retained-build-output', reason: error.code });
    }
  } else retained.push(entry.name);
}
const result = { passed: true, capturedAt: new Date().toISOString(), verifiedArtifact: currentName, sha256, evidence: relative(root, evidencePath), completed, retained };
await writeFile(resolve(root, 'test-results/release-cleanup.json'), `${JSON.stringify(result, null, 2)}\n`, 'utf8');
console.log(`release整理完成：处理 ${completed.length} 项，保留 ${retained.join('、')}。证据 ${basename(evidencePath)}。`);
