import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { access, copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { createServer } from 'node:net';
import { basename, dirname, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, expect } from '@playwright/test';
import { releaseTag } from '../shared/releaseTag.mjs';

const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const outputDirectory = resolve(projectRoot, process.env.TOOLBOX_TEST_OUTPUT ?? 'test-results/portable');
const { version } = JSON.parse(await readFile(resolve(projectRoot, 'package.json'), 'utf8'));
const source = process.env.TOOLBOX_EXECUTABLE ? resolve(process.env.TOOLBOX_EXECUTABLE) : resolve(projectRoot, 'release', `Probe-${releaseTag(version)}-portable.exe`);
await mkdir(outputDirectory, { recursive: true });
// 让真正的便携启动器写入全新的同目录 data，避免测试改动使用者的设置。
const directory = await mkdtemp(resolve(outputDirectory, 'portable-'));
const executable = resolve(directory, basename(source));
await copyFile(source, executable);
const checksum = async (file) => createHash('sha256').update(await readFile(file)).digest('hex');
const sha256 = await checksum(executable);
assert.equal(sha256, await checksum(source));
const listener = createServer();
listener.listen(0, '127.0.0.1');
await once(listener, 'listening');
const address = listener.address();
if (!address || typeof address === 'string') throw new Error('无法分配本地测试端口');
const port = address.port;
await new Promise((resolveClosed) => listener.close(resolveClosed));
const environment = { ...process.env };
delete environment.ELECTRON_RUN_AS_NODE;
delete environment.TOOLBOX_DEV;
const launcher = spawn(executable, [`--remote-debugging-port=${port}`, '--remote-debugging-address=127.0.0.1'], { cwd: dirname(executable), env: environment, windowsHide: true, stdio: 'ignore' });
let launcherExited = false;
const exitPromise = once(launcher, 'exit').then(([code]) => { launcherExited = true; return code; });
let browser;
let page;
let initialThemePreference;
const themeChecks = [];
try {
  const started = Date.now();
  while (true) {
    if (launcherExited) throw new Error('便携启动器在连接前已退出');
    try {
      const response = await fetch(`http://127.0.0.1:${port}/json/version`, { signal: AbortSignal.timeout(1000) });
      if (response.ok) break;
    } catch { /* 等待启动器完成临时解压。 */ }
    if (Date.now() - started > 90_000) throw new Error('便携程序启动超过 90 秒');
    await new Promise((resolveDelay) => setTimeout(resolveDelay, 500));
  }
  browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`);
  await expect.poll(() => browser.contexts()[0].pages().some((candidate) => candidate.url().startsWith('app://toolbox')), { timeout: 60_000 }).toBe(true);
  page = browser.contexts()[0].pages().find((candidate) => candidate.url().startsWith('app://toolbox'));
  if (!page) throw new Error('找不到便携程序窗口');
  await expect(page.getByTestId('app-ready')).toBeVisible();
  const data = await page.evaluate(async () => ({ info: await window.toolbox.getAppInfo(), hardware: await window.toolbox.getHardware(), live: await window.toolbox.getLive() }));
  assert.equal(data.info.portable, true);
  assert.equal(resolve(data.info.dataPath), resolve(dirname(executable), 'data'));
  assert.equal(data.info.platform, 'win32');
  assert.equal(data.info.version, version);
  assert.equal(await page.title(), 'Probe');
  await expect(page.locator('aside strong').first()).toHaveText('Probe');
  initialThemePreference = await page.evaluate(() => localStorage.getItem('probe.theme'));
  await expect(page.locator('main h2').first()).toHaveText(data.hardware.hostname, { timeout: 60_000 });
  await expect.poll(() => page.locator('aside img').first().evaluate((image) => image.complete && image.naturalWidth > 0)).toBe(true);
  for (const theme of ['light', 'dark']) {
    await page.getByTestId(`theme-${theme}`).click();
    await expect.poll(() => page.evaluate(() => document.documentElement.dataset.theme)).toBe(theme);
    await expect(page.getByTestId(`theme-${theme}`)).toHaveAttribute('aria-pressed', 'true');
    await page.screenshot({ path: resolve(outputDirectory, `overview-${theme}.png`) });
    themeChecks.push(`${theme}:rendered`);
  }
  await page.reload();
  await expect(page.getByTestId('theme-dark')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('main h2').first()).toHaveText(data.hardware.hostname, { timeout: 60_000 });
  themeChecks.push('dark:portable-reload-persisted');
  assert.equal(data.hardware.groups.length, 11);
  assert.ok(data.hardware.groups.some((group) => (group.sections?.length ?? 0) > 0), '详细版应包含按设备分组的真实参数');
  const cpu = data.hardware.groups.find((group) => group.id === 'cpu');
  const virtualization = cpu?.sections?.flatMap((section) => section.rows).find((row) => row.label === '虚拟化支持');
  assert.equal(virtualization?.value, '未提供', 'Windows HypervisorPresent 不能当作 CPU 虚拟化硬件能力');
  await access(data.info.dataPath);
  await page.screenshot({ path: resolve(outputDirectory, 'overview.png') });
  await page.getByTestId('nav-temperature').click();
  await expect(page.getByRole('heading', { level: 1 })).toContainText('温度监测');
  await page.screenshot({ path: resolve(outputDirectory, 'temperature.png') });
  await page.getByTestId('nav-hardware').click();
  await page.locator('main').evaluate((main) => main.scrollTo({ top: main.scrollHeight, behavior: 'instant' }));
  await page.getByTestId('hardware-category-memory').click();
  await expect(page.getByTestId('hardware-detail')).toContainText('内存');
  await expect.poll(() => page.locator('main').evaluate((main) => main.scrollTop)).toBe(0);
  await expect(page.getByTestId('hardware-device-section').first()).toBeVisible();
  await page.screenshot({ path: resolve(outputDirectory, 'hardware-memory.png') });
  await page.getByTestId('nav-overview').click();
  await page.locator('main').evaluate((main) => main.scrollTo({ top: main.scrollHeight, behavior: 'instant' }));
  await page.screenshot({ path: resolve(outputDirectory, 'overview-tools.png') });
  const checks = await page.evaluate(async () => {
    const tools = await window.toolbox.listSystemTools();
    const devices = await window.toolbox.getDevices();
    const network = await window.toolbox.getNetwork();
    const resources = await window.toolbox.getResources();
    return { tools, devices, network, resources };
  });
  assert.equal(checks.tools.length, 13);
  assert.ok(checks.tools.some((tool) => tool.id === 'controlPanel'));
  assert.ok(checks.devices.devices.length > 0 && checks.network.adapters.length > 0);
  assert.ok(checks.resources.memoryTotal > 0 && checks.resources.processes.length > 0);
  for (const [id, title] of [['media', '音视频检测'], ['network', '网络诊断'], ['devices', 'USB 与外接设备'], ['resources', '资源占用'], ['events', '系统错误'], ['tools', '常用系统工具'], ['results', '检测结果']]) {
    await page.getByTestId(`nav-${id}`).click();
    await expect(page.getByRole('heading', { level: 1 })).toContainText(title);
    if (['network', 'devices', 'resources', 'events', 'tools'].includes(id)) await expect(page.getByTestId(`${id}-page`).getByRole('button', { name: '刷新', exact: true })).toBeEnabled({ timeout: 35_000 });
  }
  await expect(page.getByTestId('export-html')).toBeVisible();
  await expect.poll(async () => (await page.evaluate(() => window.toolbox.getChecks())).results.length).toBeGreaterThan(1);
  await page.screenshot({ path: resolve(outputDirectory, 'results.png') });
  data.batchChecks = { toolCount: checks.tools.length, deviceCount: checks.devices.devices.length, networkAdapterCount: checks.network.adapters.length, processCount: checks.resources.processes.length, warnings: [...checks.devices.warnings, ...checks.network.warnings, ...checks.resources.warnings], session: await page.evaluate(() => window.toolbox.getChecks()) };
  await page.getByTestId('nav-settings').click();
  await expect(page.getByTestId('settings-page')).toBeVisible();
  await expect(page.getByRole('heading', { name: `关于 Probe ${releaseTag(version)}`, exact: true })).toBeVisible();
  await page.evaluate(async () => {
    globalThis.probePortableVisibility = [];
    window.toolbox.onWindowVisibility((visible) => globalThis.probePortableVisibility.push(visible));
    await window.toolbox.updateSettings({ closeAction: 'tray', widgetEnabled: true });
  });
  const context = browser.contexts()[0];
  await expect.poll(() => context.pages().filter((candidate) => candidate.url().includes('?widget=1')).length).toBe(1);
  const widget = context.pages().find((candidate) => candidate.url().includes('?widget=1'));
  await expect(widget.getByTestId('widget-memory')).toHaveText(/\d+%/, { timeout: 30_000 });
  assert.equal(await widget.evaluate(() => typeof window.toolbox), 'undefined');
  await widget.screenshot({ path: resolve(outputDirectory, 'widget.png') });
  await page.evaluate(() => window.toolbox.windowAction('close'));
  await expect.poll(() => page.evaluate(() => globalThis.probePortableVisibility.includes(false))).toBe(true);
  await widget.getByRole('button', { name: '打开软件设置', exact: true }).click();
  await expect.poll(() => page.evaluate(() => globalThis.probePortableVisibility.at(-1))).toBe(true);
  await expect(page.getByTestId('settings-page')).toBeVisible();
  await page.screenshot({ path: resolve(outputDirectory, 'settings.png') });
  data.desktopChecks = { liveWidget: true, widgetNarrowApi: true, trayCloseAndWidgetRestore: true, settings: await page.evaluate(() => window.toolbox.getSettings()) };
  await page.evaluate(() => window.toolbox.updateSettings({ closeAction: 'exit', widgetEnabled: false }));
  if (initialThemePreference !== undefined) await page.evaluate((preference) => { if (preference === null) localStorage.removeItem('probe.theme'); else localStorage.setItem('probe.theme', preference); }, initialThemePreference);
  await page.evaluate(() => window.toolbox.windowAction('close')).catch(() => {});
  let exitTimer;
  let exitCode;
  try {
    exitCode = await Promise.race([exitPromise, new Promise((_, reject) => { exitTimer = setTimeout(() => reject(new Error('便携启动器没有正常退出')), 20_000); })]);
  } finally { clearTimeout(exitTimer); }
  assert.equal(exitCode, 0);
  const artifact = { path: relative(projectRoot, source), sha256 };
  await writeFile(resolve(outputDirectory, 'portable-result.json'), JSON.stringify({ passed: true, testedAt: new Date().toISOString(), executable, artifact, themeChecks, launcherExitCode: exitCode, ...data }, null, 2), 'utf8');
  console.log('便携 EXE 实测通过：硬件/诊断、主题、设置、实时悬浮窗、托盘关闭/恢复、同目录数据与正常退出');
} catch (error) {
  if (page && !page.isClosed()) await page.screenshot({ path: resolve(outputDirectory, 'failure.png') }).catch(() => {});
  process.exitCode = 1;
  console.error(error);
} finally {
  if (page && !page.isClosed() && initialThemePreference !== undefined) await page.evaluate((preference) => { if (preference === null) localStorage.removeItem('probe.theme'); else localStorage.setItem('probe.theme', preference); }, initialThemePreference).catch(() => {});
  if (page && !page.isClosed()) await page.evaluate(() => window.toolbox?.windowAction('close')).catch(() => {});
  if (browser) await browser.close().catch(() => {});
  if (!launcherExited) launcher.kill();
  await rm(executable, { force: true, maxRetries: 3, retryDelay: 500 });
}

// 确保结果文件是可复核的完整 UTF-8 JSON。
if (!process.exitCode) JSON.parse(await readFile(resolve(outputDirectory, 'portable-result.json'), 'utf8'));
