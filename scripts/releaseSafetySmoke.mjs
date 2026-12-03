import assert from 'node:assert/strict';
import { spawn, execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { copyFile, lstat, mkdir, mkdtemp, readFile, readdir, rm, symlink, writeFile } from 'node:fs/promises';
import os from 'node:os';
import { basename, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const root = fileURLToPath(new URL('../', import.meta.url));
const output = resolve(root, process.env.TOOLBOX_TEST_OUTPUT ?? 'test-results/release-safety');
await mkdir(output, { recursive: true });
const temporary = await mkdtemp(resolve(os.tmpdir(), 'probe-release-check-'));
const results = [];
const current = 'Probe-v1.0-portable.exe';
const intermediate = 'Probe-1.0.0-portable.exe';
const old = 'Probe-v0.9-portable.exe';
const sha = (bytes) => createHash('sha256').update(bytes).digest('hex');
const execute = promisify(execFile);

async function run(file, args = []) {
  try { const value = await execute(process.execPath, [file, ...args], { windowsHide: true, timeout: 25_000 }); return { code: 0, output: value.stdout }; }
  catch (error) { return { code: error.code, output: `${error.stdout ?? ''}${error.stderr ?? error.message}` }; }
}

async function exists(file) { try { await lstat(file); return true; } catch { return false; } }

async function fixture(name) {
  const location = resolve(temporary, name);
  await Promise.all(['scripts', 'shared', 'release/data', '.build', 'test-results'].map((part) => mkdir(resolve(location, part), { recursive: true })));
  await Promise.all(['cleanRelease.mjs', 'stagePortable.mjs'].map((file) => copyFile(resolve(root, 'scripts', file), resolve(location, 'scripts', file))));
  await copyFile(resolve(root, 'shared/releaseTag.mjs'), resolve(location, 'shared/releaseTag.mjs'));
  await writeFile(resolve(location, 'package.json'), JSON.stringify({ version: '1.0.0' }), 'utf8');
  await writeFile(resolve(location, 'release', current), 'fixture-new-release');
  await writeFile(resolve(location, 'release', `${current}.sha256`), 'fixture-current-sha');
  await writeFile(resolve(location, 'release', old), 'fixture-obsolete-release');
  await writeFile(resolve(location, 'release', `${old}.sha256`), 'fixture-obsolete-sha');
  await writeFile(resolve(location, 'release/data/settings.json'), 'USER-DATA');
  return location;
}

async function evidence(location, overrides = {}) {
  const record = { passed: true, artifact: { path: `release/${current}`, sha256: sha(await readFile(resolve(location, 'release', current))) }, ...overrides };
  await writeFile(resolve(location, 'verified.json'), JSON.stringify(record), 'utf8');
}

async function clean(location) { return run(resolve(location, 'scripts/cleanRelease.mjs'), ['--verified', 'verified.json']); }

async function check(name, task) {
  try { const details = await task(); results.push({ name, passed: true, ...details }); }
  catch (error) { results.push({ name, passed: false, error: error.message }); }
}

async function removeFixture() {
  if (dirname(temporary) !== resolve(os.tmpdir()) || !basename(temporary).startsWith('probe-release-check-')) throw new Error('临时清理路径超出授权范围');
  await rm(temporary, { recursive: true, force: true });
}

try {
  await check('缺少验证参数禁止任何删除', async () => {
    const location = await fixture('no-proof');
    const before = await readdir(resolve(location, 'release'));
    assert.notEqual((await run(resolve(location, 'scripts/cleanRelease.mjs'))).code, 0);
    assert.deepEqual(await readdir(resolve(location, 'release')), before);
  });
  for (const [name, proof] of [
    ['未通过证据禁止清理', { passed: false }],
    ['包哈希不匹配禁止清理', { artifact: { path: `release/${current}`, sha256: '0'.repeat(64) } }],
    ['证据指向其他包禁止清理', { artifact: { path: `release/${old}`, sha256: sha('fixture-new-release') } }],
  ]) await check(name, async () => {
    const location = await fixture(`invalid-${results.length}`);
    await evidence(location, proof);
    const before = await readdir(resolve(location, 'release'));
    assert.notEqual((await clean(location)).code, 0);
    assert.deepEqual(await readdir(resolve(location, 'release')), before);
    assert.equal(await readFile(resolve(location, 'release/data/settings.json'), 'utf8'), 'USER-DATA');
  });
  await check('验证通过只删旧包，保留新包、高版本、用户数据与未知文件，展开包移出', async () => {
    const location = await fixture('verified-clean');
    const extras = ['Probe-2.0.0-portable.exe', 'Probe-2.0.0-portable.exe.sha256', 'user-report.html', 'Probe-custom.exe', 'keep.zip'];
    await Promise.all(extras.map((file) => writeFile(resolve(location, 'release', file), `KEEP:${file}`)));
    await writeFile(resolve(location, 'release/builder-debug.yml'), 'generated');
    await mkdir(resolve(location, 'release/win-unpacked'));
    await writeFile(resolve(location, 'release/win-unpacked/Probe.exe'), 'unpacked');
    await evidence(location);
    const value = await clean(location); assert.equal(value.code, 0, value.output);
    assert.equal(await exists(resolve(location, 'release', old)), false);
    assert.equal(await exists(resolve(location, 'release', `${old}.sha256`)), false);
    assert.equal(await exists(resolve(location, 'release/builder-debug.yml')), false);
    assert.equal(await exists(resolve(location, 'release/win-unpacked')), false);
    assert.equal(await exists(resolve(location, '.build/legacy-release-unpacked/Probe.exe')), true);
    for (const file of extras) assert.equal(await readFile(resolve(location, 'release', file), 'utf8'), `KEEP:${file}`);
    assert.equal(await readFile(resolve(location, 'release', current), 'utf8'), 'fixture-new-release');
    assert.equal(await readFile(resolve(location, 'release/data/settings.json'), 'utf8'), 'USER-DATA');
  });
  await check('旧展开包目的目录已存在时不覆盖其内容、不令整理中断', async () => {
    const location = await fixture('existing-destination');
    await mkdir(resolve(location, 'release/win-unpacked'));
    await mkdir(resolve(location, '.build/legacy-release-unpacked'));
    await writeFile(resolve(location, '.build/legacy-release-unpacked/keep.txt'), 'KEEP');
    await evidence(location);
    const value = await clean(location); assert.equal(value.code, 0, value.output);
    assert.equal(await readFile(resolve(location, '.build/legacy-release-unpacked/keep.txt'), 'utf8'), 'KEEP');
  });
  await check('release为junction/symlink时拒绝清理外部目录', async () => {
    const location = await fixture('junction-release');
    const external = resolve(temporary, 'external-release');
    await mkdir(external);
    await writeFile(resolve(external, current), 'fixture-new-release');
    await writeFile(resolve(external, old), 'EXTERNAL-KEEP');
    await rm(resolve(location, 'release'), { recursive: true });
    await symlink(external, resolve(location, 'release'), process.platform === 'win32' ? 'junction' : 'dir');
    await evidence(location);
    assert.notEqual((await clean(location)).code, 0);
    assert.equal(await readFile(resolve(external, old), 'utf8'), 'EXTERNAL-KEEP');
  });
  await check('交付复制仅生成当前包和校验，旧包与数据保留', async () => {
    const location = await fixture('stage');
    await mkdir(resolve(location, '.build/release'));
    const bytes = Buffer.alloc(10_000_001, 0x50);
    await writeFile(resolve(location, '.build/release', intermediate), bytes);
    const value = await run(resolve(location, 'scripts/stagePortable.mjs')); assert.equal(value.code, 0, value.output);
    assert.equal(sha(await readFile(resolve(location, 'release', current))), sha(bytes));
    assert.equal(await readFile(resolve(location, 'release', `${current}.sha256`), 'utf8'), `${sha(bytes)}  ${current}\n`);
    assert.equal(await readFile(resolve(location, 'release', old), 'utf8'), 'fixture-obsolete-release');
    assert.equal(await readFile(resolve(location, 'release/data/settings.json'), 'utf8'), 'USER-DATA');
  });
  await check('交付前体积异常拒绝覆盖已有当前包', async () => {
    const location = await fixture('stage-invalid');
    await mkdir(resolve(location, '.build/release'));
    await writeFile(resolve(location, '.build/release', intermediate), 'short');
    assert.notEqual((await run(resolve(location, 'scripts/stagePortable.mjs'))).code, 0);
    assert.equal(await readFile(resolve(location, 'release', current), 'utf8'), 'fixture-new-release');
  });
  for (const linked of ['release', '.build']) await check(`交付拒绝${linked}目录junction，外部内容不被覆盖`, async () => {
    const location = await fixture(`stage-junction-${linked.replace('.', '')}`);
    const external = resolve(temporary, `external-stage-${linked.replace('.', '')}`);
    await mkdir(external);
    await mkdir(resolve(location, '.build/release'));
    await writeFile(resolve(location, '.build/release', intermediate), Buffer.alloc(10_000_001, 0x50));
    await writeFile(resolve(external, current), 'EXTERNAL-KEEP');
    await rm(resolve(location, linked), { recursive: true });
    await symlink(external, resolve(location, linked), process.platform === 'win32' ? 'junction' : 'dir');
    assert.notEqual((await run(resolve(location, 'scripts/stagePortable.mjs'))).code, 0);
    assert.equal(await readFile(resolve(external, current), 'utf8'), 'EXTERNAL-KEEP');
  });
  for (const file of [current, `${current}.sha256`]) await check(`交付拒绝目标${file}文件链接，不覆盖外部文件`, async () => {
    const location = await fixture(`stage-file-link-${file.endsWith('sha256') ? 'hash' : 'exe'}`);
    await mkdir(resolve(location, '.build/release'));
    await writeFile(resolve(location, '.build/release', intermediate), Buffer.alloc(10_000_001, 0x50));
    const external = resolve(temporary, `external-file-${file}`);
    await writeFile(external, 'EXTERNAL-KEEP');
    await rm(resolve(location, 'release', file));
    try { await symlink(external, resolve(location, 'release', file), 'file'); }
    catch (error) { if (process.platform === 'win32' && error.code === 'EPERM') return { skipped: '当前Windows账户未获创建文件symlink权限，目录junction已实际覆盖验证' }; throw error; }
    assert.notEqual((await run(resolve(location, 'scripts/stagePortable.mjs'))).code, 0);
    assert.equal(await readFile(external, 'utf8'), 'EXTERNAL-KEEP');
  });
  if (process.platform === 'win32') for (const share of ['Read', 'None']) await check(`Windows旧EXE有${share === 'Read' ? '禁止删除' : '独占读写'}锁时保留EXE及hash，其他清理继续`, async () => {
    const location = await fixture(`locked-${share}`);
    await evidence(location);
    const target = resolve(location, 'release', old).replaceAll("'", "''");
    const script = `$s = [IO.FileStream]::new('${target}', [IO.FileMode]::Open, [IO.FileAccess]::Read, [IO.FileShare]::${share}); try { [Console]::WriteLine('LOCK-READY'); [Console]::ReadLine() | Out-Null } finally { $s.Dispose() }`;
    const child = spawn('powershell.exe', ['-NoLogo', '-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64')], { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
    const exited = once(child, 'exit');
    try {
      await new Promise((accept, reject) => {
        const timer = setTimeout(() => reject(new Error('fixture文件锁未能就绪')), 10_000);
        child.once('error', (error) => { clearTimeout(timer); reject(error); });
        child.stdout.on('data', (chunk) => { if (chunk.toString().includes('LOCK-READY')) { clearTimeout(timer); accept(); } });
      });
      const value = await clean(location); assert.equal(value.code, 0, value.output);
      assert.equal(await exists(resolve(location, 'release', old)), true);
      assert.equal(await exists(resolve(location, 'release', `${old}.sha256`)), true);
    } finally { child.stdin.end('\n'); await exited; }
    assert.equal(await readFile(resolve(location, 'release', old), 'utf8'), 'fixture-obsolete-release');
  });
} finally {
  // 仅删除本脚本创建的随机临时根；永远不对真实 release 执行清理。
  await removeFixture();
}
const result = { passed: results.every((item) => item.passed), capturedAt: new Date().toISOString(), scope: '仅复制脚本至临时fixture测试；真实release未修改', results };
await writeFile(resolve(output, 'release-script-check.json'), `${JSON.stringify(result, null, 2)}\n`, 'utf8');
console.log(JSON.stringify(result, null, 2));
if (!result.passed) process.exitCode = 1;
