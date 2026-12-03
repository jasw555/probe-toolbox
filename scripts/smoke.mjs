import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { hostname, totalmem } from 'node:os';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { _electron, expect } from '@playwright/test';
import electronExecutable from 'electron';

const projectRoot = fileURLToPath(new URL('..', import.meta.url));
const outputDirectory = resolve(projectRoot, process.env.TOOLBOX_TEST_OUTPUT ?? 'test-results');
const executablePath = process.env.TOOLBOX_EXECUTABLE
  ? resolve(process.env.TOOLBOX_EXECUTABLE)
  : electronExecutable;
const environment = { ...process.env };
delete environment.ELECTRON_RUN_AS_NODE;
delete environment.TOOLBOX_DEV;
delete environment.TOOLBOX_DEV_URL;

await mkdir(outputDirectory, { recursive: true });
const verify = expect.configure({ timeout: 15_000 });
const rendererErrors = [];
const completed = [];
const hardwareCategoryIds = ['cpu', 'gpu', 'memory', 'storage', 'motherboard', 'system', 'display', 'volumes', 'network', 'battery', 'audio'];
let application;
let page;

/** 导航后检查真实桌面窗口中的页面标题。 */
async function navigate(id, title) {
  await page.getByTestId(`nav-${id}`).click();
  await verify(page.getByRole('heading', { level: 1 })).toContainText(title);
}

/** 留下可人工复核的界面截图。 */
async function screenshot(name) {
  await page.screenshot({ path: resolve(outputDirectory, `${name}.png`), fullPage: true });
}

/** 选中硬件分类，并确认详情来自当前分类。 */
async function selectHardwareCategory(id, title) {
  await page.getByTestId(`hardware-category-${id}`).click();
  await verify(page.getByTestId('hardware-detail')).toContainText(title);
}

/** 规格项允许系统未提供；当前测试机器的 CPU 核心与磁盘必须可读。 */
function checkHardwareDetails(hardware) {
  assert.deepEqual(hardware.groups.map((group) => group.id).sort(), [...hardwareCategoryIds].sort());
  const cpu = hardware.groups.find((group) => group.id === 'cpu');
  assert.ok(cpu);
  for (const label of ['物理核心', '逻辑处理器']) {
    const item = cpu.rows.find((row) => row.label === label);
    assert.ok(item && Number.parseInt(item.value, 10) > 0, `CPU ${label}必须来自本机真实读数`);
  }
  const cacheRows = cpu.sections?.flatMap((section) => section.rows) ?? [];
  for (const label of ['L1数据缓存', 'L1指令缓存', 'L2缓存', 'L3缓存']) {
    assert.ok(cacheRows.some((row) => row.label.replace(/\s/g, '') === label), `应展示 ${label} 规格项`);
  }
  for (const group of hardware.groups) {
    const rows = [...group.rows, ...(group.sections?.flatMap((section) => section.rows) ?? [])];
    assert.ok(rows.every((row) => !/序列号|(?:^|\s)MAC(?:\s|地址|$)|(?:^|\s)IP[v46]?(?:\s|地址|$)|物理地址/i.test(row.label)), '规格与导出不应包含设备序列号、MAC 或 IP');
  }
  const displays = hardware.groups.find((group) => group.id === 'display');
  const displayRows = displays?.sections?.flatMap((section) => section.rows) ?? [];
  assert.ok(displayRows.some((row) => row.label === '面板原生分辨率（EDID）'), '显示器应区分面板原生分辨率');
  assert.ok(displayRows.some((row) => row.label === '当前桌面分辨率（逻辑）'), '显示器应展示当前逻辑桌面分辨率');
  assert.ok(displayRows.some((row) => row.label === '系统显示缩放'), '显示器应展示系统缩放比例');
  assert.ok(displayRows.some((row) => row.label === '物理尺寸（EDID）'), '显示器物理尺寸应标明来源与单位');
  assert.ok(hardware.assessment && hardware.assessment.scoreItems.length > 0, '硬件快照应包含配置评分分项');
}

/** 使用真实料号搜索，检查设备分组、键盘折叠与空结果恢复。 */
async function testHardwareDetails(hardware) {
  for (const id of hardwareCategoryIds) await verify(page.getByTestId(`hardware-category-${id}`)).toBeVisible();
  await verify(page.getByTestId('open-hardware-assessment')).toBeVisible();
  await page.getByTestId('open-hardware-assessment').click();
  const assessmentDialog = page.getByTestId('hardware-assessment-dialog');
  await verify(assessmentDialog).toBeVisible();
  await verify(assessmentDialog).toContainText('配置评分');
  await verify(assessmentDialog).not.toContainText('参考总价');
  await verify(assessmentDialog).not.toContainText('估价');
  await screenshot('hardware-assessment');
  await page.keyboard.press('Escape');
  await verify(page.getByTestId('hardware-assessment-dialog')).toHaveCount(0);
  for (const [id, title] of [['cpu', '处理器'], ['gpu', '显卡'], ['memory', '内存'], ['storage', '存储设备'], ['volumes', '分区']]) {
    await selectHardwareCategory(id, title);
    if (['gpu', 'memory', 'storage'].includes(id)) {
      await verify.poll(() => page.getByTestId('hardware-device-section').count()).toBeGreaterThan(0);
    }
    await screenshot(`hardware-${id}`);
    if (id === 'cpu') {
      const cacheSection = page.getByTestId('hardware-device-section').filter({ hasText: '处理器缓存' });
      await cacheSection.evaluate((element) => { element.scrollIntoView({ block: 'start', behavior: 'instant' }); });
      await screenshot('hardware-cpu-cache');
    }
  }
  await selectHardwareCategory('memory', '内存');
  const firstDevice = page.getByTestId('hardware-device-section').first();
  const summary = firstDevice.locator('summary');
  await verify(firstDevice).toHaveJSProperty('open', true);
  await summary.focus();
  await page.keyboard.press('Enter');
  await verify(firstDevice).toHaveJSProperty('open', false);
  await page.keyboard.press('Enter');
  await verify(firstDevice).toHaveJSProperty('open', true);
  const memory = hardware.groups.find((group) => group.id === 'memory');
  const partNumber = memory.sections?.flatMap((section) => section.rows).find((row) => row.label === '料号' && row.value && row.value !== '未提供')?.value;
  const search = page.getByRole('textbox', { name: '筛选硬件信息', exact: true });
  if (partNumber) {
    await search.fill(partNumber);
    await verify(page.getByTestId('hardware-detail')).toContainText(partNumber);
  }
  await search.fill('__toolbox_no_matching_hardware_9047__');
  await verify(page.getByText(/没有找到匹配的硬件信息/).first()).toBeVisible();
  await page.getByRole('button', { name: '清空筛选', exact: true }).first().click();
  await verify(search).toHaveValue('');
  for (const id of hardwareCategoryIds) await verify(page.getByTestId(`hardware-category-${id}`)).toBeVisible();
  await selectHardwareCategory('storage', '存储设备');
  completed.push('11 类详细硬件、设备分组、真实内存料号搜索、空结果恢复及键盘折叠');
  return { memoryPartSearch: partNumber ? 'passed' : 'system-unavailable', sectionCounts: hardware.groups.map((group) => ({ id: group.id, count: group.sections?.length ?? 0 })) };
}

/** 数据必须来自当前机器，缺失的传感器只能返回 null。 */
function checkSnapshots(info, hardware, live, version) {
  assert.equal(info.platform, 'win32');
  assert.equal(info.version, version);
  assert.ok(info.dataPath.length > 0, '应用应返回实际数据目录');
  assert.equal(hardware.hostname, hostname(), '硬件主机名应匹配当前机器');
  assert.ok(Number.isFinite(Date.parse(hardware.capturedAt)));
  assert.deepEqual(hardware.groups.map((group) => group.id).sort(), [...hardwareCategoryIds].sort(), '应包含 11 类硬件信息');
  assert.ok(hardware.totalMemory > 0);
  assert.ok(Math.abs(hardware.totalMemory - totalmem()) / totalmem() < 0.02);
  assert.ok(hardware.cpuLabel.length > 0 && hardware.osLabel.length > 0);
  assert.ok(Number.isFinite(Date.parse(live.capturedAt)));
  assert.ok(live.memoryTotal > 0 && live.memoryUsed >= 0);
  assert.ok(live.memoryUsed <= live.memoryTotal);
  assert.ok(live.cpuLoad === null || (live.cpuLoad >= 0 && live.cpuLoad <= 100));
  assert.ok(live.uptime >= 0);
  assert.ok(Array.isArray(live.sensors));
  for (const sensor of live.sensors) {
    assert.ok(['cpu', 'gpu', 'disk'].includes(sensor.kind));
    assert.ok(sensor.source.length > 0);
    assert.ok(sensor.celsius === null || (Number.isFinite(sensor.celsius) && sensor.celsius > 0));
  }
}

try {
  application = await _electron.launch({
    executablePath,
    args: [...(process.env.TOOLBOX_EXECUTABLE ? [] : ['.']), `--user-data-dir=${resolve(outputDirectory, 'data')}`],
    cwd: projectRoot,
    env: environment,
    timeout: 60_000,
  });
  page = await application.firstWindow({ timeout: 60_000 });
  page.setDefaultTimeout(60_000);
  page.on('pageerror', (error) => rendererErrors.push(error.message));
  // Playwright 默认模拟页面始终聚焦；关闭后才能检查真正的窗口失焦。
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setFocusEmulationEnabled', { enabled: false });
  await verify(page.getByTestId('app-ready')).toBeVisible();
  await verify(page).toHaveTitle('Probe');
  await verify(page.locator('aside strong').first()).toHaveText('Probe');
  await page.waitForFunction(() => typeof window.toolbox?.getHardware === 'function');
  assert.equal(new URL(page.url()).protocol, 'app:');
  assert.equal(new URL(page.url()).hostname, 'toolbox');

  const snapshots = await page.evaluate(async () => {
    const api = window.toolbox;
    const [info, hardware, live] = await Promise.all([api.getAppInfo(), api.getHardware(), api.getLive()]);
    return { info, hardware, live };
  });
  const version = await application.evaluate(({ app }) => app.getVersion());
  checkSnapshots(snapshots.info, snapshots.hardware, snapshots.live, version);
  const initiallyCollectedAt = Date.now();
  await writeFile(resolve(outputDirectory, 'initial-snapshot.json'), JSON.stringify(snapshots, null, 2), 'utf8');
  completed.push('隔离 bridge 返回当前机器真实硬件与实时数据');

  const security = await page.evaluate(async () => {
    const rejected = async (run) => {
      try { await run(); return false; } catch { return true; }
    };
    return {
      nodeUnavailable: typeof window.require === 'undefined' && typeof window.process === 'undefined',
      exports: Object.keys(window.toolbox).sort(),
      invalidHardwareRejected: await rejected(() => window.toolbox.getHardware('invalid')),
      invalidWindowActionRejected: await rejected(() => window.toolbox.windowAction('invalid')),
      invalidFullscreenRejected: await rejected(() => window.toolbox.setFullscreen('invalid')),
      invalidResultRejected: await rejected(() => window.toolbox.recordCheck({ id: 'invalid', module: 'repair', status: 'passed' })),
      invalidFormatRejected: await rejected(() => window.toolbox.exportReport('exe')),
    };
  });
  assert.equal(security.nodeUnavailable, true, '渲染进程不应直接访问 Node.js');
  assert.deepEqual(security.exports, ['exportReport', 'getAppInfo', 'getHardware', 'getLive', 'setFullscreen', 'windowAction', 'getChecks', 'recordCheck', 'clearChecks', 'requestMediaAccess', 'releaseMediaAccess', 'getNetwork', 'diagnoseNetwork', 'getDevices', 'getResources', 'getSystemDiagnostics', 'listSystemTools', 'openSystemTool', 'getSettings', 'updateSettings', 'onSettingsChanged', 'onNavigate', 'onWindowVisibility', 'quit'].sort());
  assert.equal(security.invalidHardwareRejected, true);
  assert.equal(security.invalidWindowActionRejected, true);
  assert.equal(security.invalidFullscreenRejected, true);
  assert.equal(security.invalidResultRejected, true);
  assert.equal(security.invalidFormatRejected, true);
  const originSecurity = await application.evaluate(async ({ app, BrowserWindow }) => {
    const preferences = BrowserWindow.getAllWindows()[0].webContents.getLastWebPreferences();
    const candidate = new BrowserWindow({
      show: false,
      webPreferences: { preload: `${app.getAppPath()}/out-electron/preload.cjs`, sandbox: true, contextIsolation: true, nodeIntegration: false },
    });
    try {
      await candidate.loadURL('app://toolbox/index.html');
      const rejected = await candidate.webContents.executeJavaScript(
        "typeof window.toolbox?.getAppInfo === 'function' && window.toolbox.getAppInfo().then(() => false, () => true)",
      );
      return { rejected, sandbox: preferences.sandbox, isolated: preferences.contextIsolation, nodeIntegration: preferences.nodeIntegration };
    } finally { candidate.destroy(); }
  });
  assert.equal(originSecurity.rejected, true, '不可信窗口应被 IPC 来源检查拒绝');
  assert.equal(originSecurity.sandbox, true);
  assert.equal(originSecurity.isolated, true);
  assert.equal(originSecurity.nodeIntegration, false);
  completed.push('Node.js 隔离、业务 API 白名单、非法 IPC 参数及不可信窗口拒绝');

  await navigate('overview', '电脑概览');
  await screenshot('overview');
  const reportPath = resolve(outputDirectory, 'export-report.html');
  await application.evaluate(({ dialog }, filePath) => {
    const original = dialog.showSaveDialog;
    globalThis.__toolboxSmokeRestoreDialog = () => { dialog.showSaveDialog = original; };
    dialog.showSaveDialog = async () => ({ canceled: false, filePath });
  }, reportPath);
  try {
    await page.getByRole('button', { name: '导出报告', exact: true }).click();
    await verify(page.getByRole('status')).toContainText('报告已保存', { timeout: 60_000 });
    const html = await readFile(reportPath, 'utf8');
    assert.ok(html.startsWith('<!doctype html>'));
    assert.ok(html.includes('统一检测结果') && html.includes('详细硬件信息') && html.includes('未检测'));
    assert.ok(html.includes('<h2>配置评分</h2>') && html.includes('电脑配置总分'), '当前硬件评分快照应写入导出报告');
    assert.ok(!html.includes('<script'));
    await application.evaluate(({ dialog }, filePath) => { dialog.showSaveDialog = async () => ({ canceled: false, filePath }); }, resolve(outputDirectory, 'export-report.json'));
    await page.evaluate(() => window.toolbox.exportReport('json'));
    const report = JSON.parse(await readFile(resolve(outputDirectory, 'export-report.json'), 'utf8'));
    assert.ok(Number.isFinite(Date.parse(report.generatedAt)));
    checkSnapshots({ ...report.app, dataPath: snapshots.info.dataPath }, report.hardware, report.live, version);
    assert.ok(report.session.results.some((result) => result.module === 'hardware'));
  } finally {
    await application.evaluate(() => {
      globalThis.__toolboxSmokeRestoreDialog();
      delete globalThis.__toolboxSmokeRestoreDialog;
    });
  }
  const closeNotice = page.getByRole('button', { name: '关闭提示', exact: true });
  if (await closeNotice.isVisible()) await closeNotice.click();
  completed.push('离线 HTML 报告、未检测标记、真实 JSON 与统一结果（仅替换测试保存对话框）');
  await navigate('hardware', '硬件信息');
  const detailedChecks = await testHardwareDetails(snapshots.hardware);
  await navigate('temperature', '温度监测');
  await screenshot('temperature');
  completed.push('概览、硬件和温度页面正常展示');

  await navigate('keyboard', '键盘检测');
  await cdp.send('Emulation.setFocusEmulationEnabled', { enabled: false });
  await application.evaluate(({ BrowserWindow }) => {
    const window = BrowserWindow.getAllWindows()[0];
    window.show();
    window.focus();
    window.webContents.focus();
  });
  await verify.poll(() => application.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].isFocused())).toBe(true);
  await verify.poll(() => page.evaluate(() => document.hasFocus())).toBe(true);
  await page.getByRole('button', { name: '开始检测', exact: true }).click();
  await page.keyboard.down('a');
  await verify(page.getByLabel('KeyA，按住', { exact: true })).toBeVisible();
  await page.keyboard.up('a');
  await verify(page.getByLabel('KeyA，已检测', { exact: true })).toBeVisible();
  await verify(page.getByTestId('keyboard-presses')).toHaveText(/^1\s*次$/);
  await page.getByRole('button', { name: '停止检测', exact: true }).click();
  await page.keyboard.press('c');
  await verify(page.getByTestId('keyboard-presses')).toHaveText(/^1\s*次$/);
  await page.getByRole('button', { name: '开始检测', exact: true }).click();
  await page.keyboard.down('b');
  await verify(page.getByLabel('KeyB，按住', { exact: true })).toBeVisible();
  const focusedBefore = await application.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].isFocused());
  // 给 Windows 一个明确的焦点接收者，比没有目标的 blur() 更可靠。
  const focusTargetId = await application.evaluate(async ({ BrowserWindow }) => {
    const target = new BrowserWindow({ width: 280, height: 140, title: '输入失焦检查', show: true,
      webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false } });
    await target.loadURL('data:text/html,<title>输入失焦检查</title>');
    target.focus();
    target.webContents.focus();
    return target.id;
  });
  try {
    await cdp.send('Emulation.setFocusEmulationEnabled', { enabled: false });
    await verify.poll(() => page.evaluate(() => document.hasFocus())).toBe(false);
    await writeFile(resolve(outputDirectory, 'focus-transition.json'), JSON.stringify({
      focusedBefore, documentFocusedAfter: await page.evaluate(() => document.hasFocus()),
      focusedWindowId: await application.evaluate(({ BrowserWindow }) => BrowserWindow.getFocusedWindow()?.id ?? null),
      expectedFocusTargetId: focusTargetId,
    }, null, 2), 'utf8');
    await verify(page.getByRole('button', { name: '停止检测', exact: true })).toBeVisible();
    await verify(page.getByTestId('keyboard-held-count')).toHaveText(/^0\s*个$/);
    await page.keyboard.up('b');
  } finally {
    await application.evaluate(({ BrowserWindow }, id) => {
      BrowserWindow.fromId(id)?.destroy();
      const window = BrowserWindow.getAllWindows()[0];
      window.focus();
      window.webContents.focus();
    }, focusTargetId);
  }
  await screenshot('keyboard');
  completed.push('键盘真实输入、高亮、计数、停止、失焦释放与继续检测设置');

  await navigate('mouse', '鼠标检测');
  const mousePad = page.getByTestId('mouse-pad');
  await mousePad.click({ button: 'left' });
  await mousePad.click({ button: 'right' });
  await mousePad.click({ button: 'middle' });
  await verify(page.getByTestId('mouse-click-count')).toHaveText(/^3\s*次点击$/);
  await mousePad.hover();
  await page.mouse.wheel(0, 180);
  await verify(page.getByTestId('mouse-wheel-count')).toHaveText(/[1-9]/);
  await screenshot('mouse');
  completed.push('鼠标左中右键与滚轮真实输入计数');
  const feedback = page.getByTestId('mouse-feedback');
  await feedback.getByRole('textbox').fill('自动化回归记录：仅验证结果保存链路，非实体鼠标完整合格结论。');
  await feedback.getByRole('button', { name: '确认正常', exact: true }).click();
  await navigate('results', '检测结果');
  await verify(page.getByTestId('result-mouse')).toContainText('人工记录');
  await page.waitForTimeout(650);
  const mouseResult = await page.evaluate(async () => (await window.toolbox.getChecks()).results.find((result) => result.id === 'mouse-input'));
  assert.equal(mouseResult.status, 'passed');
  assert.equal(mouseResult.source, 'manual');
  assert.ok(mouseResult.details.some((detail) => detail.includes('自动化回归记录')));
  await screenshot('results');
  completed.push('人工反馈跨页面保留，自动观测的延迟任务不会覆盖确认结果');

  await navigate('screen', '屏幕检测');
  await screenshot('screen');
  await page.getByRole('button', { name: '进入全屏检测', exact: true }).click();
  const mainWindow = await application.browserWindow(page);
  await verify.poll(() => mainWindow.evaluate((window) => window.isFullScreen())).toBe(true);
  await verify(page.getByRole('dialog', { name: '全屏屏幕检测：纯白', exact: true })).toBeVisible();
  await page.keyboard.press('ArrowRight');
  await verify(page.getByRole('dialog', { name: '全屏屏幕检测：纯黑', exact: true })).toBeVisible();
  await screenshot('screen-fullscreen');
  await page.keyboard.press('Escape');
  await verify.poll(() => mainWindow.evaluate((window) => window.isFullScreen())).toBe(false);
  await verify(page.getByRole('heading', { level: 1 })).toContainText('屏幕检测');
  await verify(page.getByRole('dialog')).toHaveCount(0);
  completed.push('屏幕全屏进入、键盘切换图案和 Esc 安全退出');

  // 在首次采集 30 秒后复查，记录后台慢查询完成后的硬件完整性。
  await page.waitForTimeout(Math.max(0, 30_000 - (Date.now() - initiallyCollectedAt)));
  const refreshed = await page.evaluate(async () => {
    const [hardware, live] = await Promise.all([window.toolbox.getHardware(true), window.toolbox.getLive()]);
    return { hardware, live };
  });
  await writeFile(resolve(outputDirectory, 'refreshed-snapshot.json'), JSON.stringify(refreshed, null, 2), 'utf8');
  checkSnapshots(snapshots.info, refreshed.hardware, refreshed.live, version);
  checkHardwareDetails(refreshed.hardware);
  const graphicsGroup = refreshed.hardware.groups.find((group) => group.id === 'gpu');
  const storageGroup = refreshed.hardware.groups.find((group) => group.id === 'storage');
  assert.ok(graphicsGroup && !graphicsGroup.error, '刷新后应完整读取显卡信息');
  assert.ok(storageGroup && !storageGroup.error, '刷新后应完整读取存储设备信息');
  const gpuModels = (graphicsGroup.sections ?? []).map((section) => section.title.replace(/^显卡 \d+ · /, ''));
  const diskModels = (storageGroup.sections ?? []).map((section) => section.title.replace(/^硬盘 \d+ · /, ''));
  assert.ok(gpuModels.length > 0 && gpuModels.every((model) => model !== '未提供'));
  assert.ok(diskModels.length > 0 && diskModels.every((model) => model !== '未提供'));
  completed.push('首次采集 30 秒后的硬件刷新、显卡型号、磁盘与实时数据复查');

  await mainWindow.evaluate((window) => window.setSize(1080, 700));
  await verify.poll(() => page.evaluate(() => window.innerWidth)).toBeLessThanOrEqual(1080);
  for (const [id, title] of [['overview', '电脑概览'], ['hardware', '硬件信息'], ['temperature', '温度监测'], ['keyboard', '键盘检测'], ['mouse', '鼠标检测'], ['screen', '屏幕检测'], ['media', '音视频检测'], ['network', '网络诊断'], ['devices', 'USB 与外接设备'], ['resources', '资源占用'], ['events', '系统错误'], ['tools', '常用系统工具'], ['results', '检测结果']]) {
    await navigate(id, title);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true, `${title}在最小窗口不应产生全局横向溢出`);
  }
  await navigate('keyboard', '键盘检测');
  await screenshot('keyboard-small');
  await mainWindow.evaluate((window) => window.setSize(1440, 940));
  await verify.poll(() => page.evaluate(() => window.innerWidth)).toBeGreaterThan(1200);
  await navigate('overview', '电脑概览');
  await page.getByRole('main').evaluate((element) => { element.scrollTo({ top: element.scrollHeight, behavior: 'instant' }); });
  await screenshot('overview-tools');
  completed.push('1080×700 十三页无全局横向溢出，恢复窗口后查看首页工具卡');

  assert.deepEqual(rendererErrors, [], '界面不应出现未捕获异常');
  await writeFile(resolve(outputDirectory, 'smoke-result.json'), JSON.stringify({
    passed: true,
    capturedAt: new Date().toISOString(),
    executable: process.env.TOOLBOX_EXECUTABLE ?? '本地 Electron',
    completed,
    hardwareGroups: snapshots.hardware.groups.map((group) => group.title),
    detailedChecks,
    gpuModels,
    diskModels,
    sensors: snapshots.live.sensors.map(({ label, kind, celsius, source }) => ({ label, kind, celsius, source })),
    refreshedSensors: refreshed.live.sensors.map(({ label, kind, celsius, source }) => ({ label, kind, celsius, source })),
    initialWarnings: [...snapshots.hardware.warnings, ...snapshots.live.warnings],
    refreshedWarnings: [...refreshed.hardware.warnings, ...refreshed.live.warnings],
  }, null, 2), 'utf8');
  console.log(`Electron 冒烟测试通过：${completed.length} 项检查，截图位于 ${outputDirectory}`);
} catch (error) {
  if (page && !page.isClosed()) await screenshot('failure').catch(() => {});
  console.error('Electron 冒烟测试失败：', error);
  process.exitCode = 1;
} finally {
  if (application) await application.close();
}
