import assert from 'node:assert/strict';
import { access, mkdir, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { _electron, expect } from '@playwright/test';
import electronExecutable from 'electron';

const root = fileURLToPath(new URL('..', import.meta.url));
const output = resolve(root, process.env.TOOLBOX_TEST_OUTPUT || 'test-results/batch-system');
const executablePath = process.env.TOOLBOX_EXECUTABLE ? resolve(process.env.TOOLBOX_EXECUTABLE) : electronExecutable;
const environment = { ...process.env };
delete environment.ELECTRON_RUN_AS_NODE;
delete environment.TOOLBOX_DEV;
delete environment.TOOLBOX_DEV_URL;
const verify = expect.configure({ timeout: 35_000 });
const completed = [];
const errors = [];
const evidence = {};
let app;
let page;

await mkdir(output, { recursive: true });

async function navigate(id, title) {
  await page.getByTestId(`nav-${id}`).click();
  await verify(page.getByRole('heading', { level: 1 })).toContainText(title);
  await verify(page.getByTestId(`${id}-page`)).toBeVisible();
}

async function ready(id) {
  await verify(page.getByTestId(`${id}-page`).getByRole('button', { name: '刷新', exact: true })).toBeEnabled();
  await verify(page.getByTestId(`${id}-page`)).toContainText(id === 'tools' ? '已就绪' : '最后采集');
  await verify(page.getByTestId(`${id}-page`).getByRole('alert')).toHaveCount(0);
}

async function screenshot(name) {
  await page.locator('main').evaluate((element) => { element.scrollTo({ top: 0, behavior: 'instant' }); });
  await page.screenshot({ path: resolve(output, `${name}.png`), fullPage: true });
}

/** 检查实际可见内容容器和表格，避免 body 本身未溢出却有卡片被主区域裁掉。 */
async function checkVisibleLayout(id) {
  const result = await page.getByTestId(`${id}-page`).evaluate((rootElement) => {
    const main = rootElement.closest('main');
    const viewport = main.getBoundingClientRect();
    const rootRect = rootElement.getBoundingClientRect();
    const outside = [];
    for (const element of rootElement.querySelectorAll('section, article, table, input, button, pre')) {
      const rect = element.getBoundingClientRect();
      const style = getComputedStyle(element);
      if (!rect.width || !rect.height || style.visibility === 'hidden' || rect.bottom <= viewport.top || rect.top >= viewport.bottom) continue;
      if (rect.left < viewport.left - 2 || rect.right > viewport.right + 2 || rect.width > rootRect.width + 2) outside.push({ tag: element.tagName, text: element.textContent.slice(0, 70), left: rect.left, right: rect.right, width: rect.width });
    }
    return { width: innerWidth, mainWidth: main.clientWidth, mainScrollWidth: main.scrollWidth, rootWidth: rootRect.width, rootScrollWidth: rootElement.scrollWidth, outside };
  });
  assert.ok(result.mainScrollWidth <= result.mainWidth + 2, `${id} 主内容区域出现横向溢出：${JSON.stringify(result)}`);
  assert.ok(result.rootScrollWidth <= result.rootWidth + 2, `${id} 功能容器出现横向溢出：${JSON.stringify(result)}`);
  assert.deepEqual(result.outside, [], `${id} 可见卡片、控件或表格超出内容区域`);
  return result;
}

try {
  app = await _electron.launch({ executablePath, args: [...(process.env.TOOLBOX_EXECUTABLE ? [] : ['.']), `--user-data-dir=${resolve(output, 'data')}`], cwd: root, env: environment, timeout: 60_000 });
  page = await app.firstWindow({ timeout: 60_000 });
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('dialog', async (dialog) => { errors.push(`意外弹窗：${dialog.message()}`); await dialog.dismiss(); });
  await page.waitForURL('app://toolbox/index.html');
  await verify(page.getByRole('heading', { level: 1 })).toContainText('电脑概览');
  await page.evaluate(() => window.toolbox.getHardware());
  completed.push('真实生产协议与硬件初始化完成');

  const invalid = await page.evaluate(async () => {
    const cases = [
      () => window.toolbox.diagnoseNetwork('127.0.0.1 & calc.exe'),
      () => window.toolbox.diagnoseNetwork('https://example.com'),
      () => window.toolbox.getSystemDiagnostics(999),
      () => window.toolbox.getSystemDiagnostics('24'),
      () => window.toolbox.openSystemTool('cmd'),
      () => window.toolbox.openSystemTool('__proto__'),
    ];
    return Promise.all(cases.map(async (call) => { try { await call(); return false; } catch { return true; } }));
  });
  assert.ok(invalid.every(Boolean), '非法网络目标、查询范围和工具标识必须在主进程拒绝');
  completed.push('6 类非法 IPC 参数在主进程被拒绝');

  await navigate('network', '网络诊断');
  await ready('network');
  const network = await page.evaluate(() => window.toolbox.getNetwork());
  assert.ok(network.adapters.length > 0, '当前测试电脑应有真实网卡');
  evidence.network = { count: network.adapters.length, warnings: network.warnings };
  await verify(page.getByTestId('network-adapters')).toContainText(network.adapters[0].name);
  await page.getByTestId('network-target').fill('127.0.0.1');
  await page.getByTestId('network-run').click();
  await verify(page.getByTestId('network-results')).toBeVisible();
  await verify(page.getByTestId('network-run')).toBeEnabled();
  await verify(page.getByTestId('network-results')).toContainText('收到 3/3 个 ICMP 回复');
  const diagnosis = await page.evaluate(() => window.toolbox.diagnoseNetwork('127.0.0.1'));
  assert.equal(diagnosis.steps.find((step) => step.id === 'target')?.status, 'passed');
  assert.equal(diagnosis.steps.find((step) => step.id === 'dns')?.status, 'manual');
  assert.ok(diagnosis.steps.every((step) => step.details.every((line) => !line.includes('\uFFFD'))), '原始 Windows ping 中文输出应正确解码');
  evidence.diagnosis = diagnosis.steps.map((step) => ({ id: step.id, status: step.status, lossPercent: step.lossPercent }));
  await screenshot('network');
  completed.push('真实网卡与网关、127.0.0.1 连通性、IP 目标跳过 DNS、中文原始结果');

  await navigate('devices', 'USB 与外接设备');
  await ready('devices');
  const devices = await page.evaluate(() => window.toolbox.getDevices());
  assert.ok(devices.devices.length > 0, '当前测试电脑应能枚举设备');
  const first = devices.devices[0];
  await page.getByTestId('devices-search').fill(first.name);
  await verify(page.getByTestId('devices-table')).toContainText(first.name);
  await page.getByTestId('devices-search').fill('__no_matching_device_9821__');
  await verify(page.getByTestId('devices-count')).toContainText(`0 / ${devices.devices.length}`);
  await page.getByTestId('devices-search').clear();
  const category = first.category;
  if (category) {
    await page.getByTestId('devices-page').getByRole('button', { name: category, exact: true }).click();
    const expected = devices.devices.filter((device) => device.category === category).length;
    await verify(page.getByTestId('devices-count')).toContainText(`${expected} / ${devices.devices.length}`);
    await page.getByTestId('devices-page').getByRole('button', { name: '全部', exact: true }).click();
  }
  await page.getByTestId('devices-monitor').click();
  await verify(page.getByTestId('devices-monitor')).toHaveAttribute('aria-pressed', 'true');
  await ready('devices');
  await page.getByTestId('devices-monitor').click();
  await verify(page.getByTestId('devices-monitor')).toHaveAttribute('aria-pressed', 'false');
  await ready('devices');
  await page.waitForTimeout(2500);
  await page.getByTestId('devices-page').getByRole('button', { name: '刷新', exact: true }).click();
  await ready('devices');
  evidence.devices = { count: devices.devices.length, warnings: devices.warnings, physicalHotplug: '未实际插拔，增减对比逻辑由单元测试验证' };
  await screenshot('devices');
  completed.push('真实 USB/外设枚举、名称搜索、空结果、类别筛选、手动刷新和插拔监测开关');

  await navigate('resources', '资源占用');
  await ready('resources');
  await verify(page.getByTestId('process-table')).toBeVisible();
  await page.getByTestId('resources-monitor').click();
  await verify(page.getByTestId('resources-monitor')).toHaveAttribute('aria-pressed', 'false');
  await ready('resources');
  const resources = await page.evaluate(() => window.toolbox.getResources());
  assert.ok(resources.processes.length > 0 && resources.processes.length <= 40);
  assert.ok(await page.getByTestId('process-table').locator('tbody tr').count() <= 20);
  assert.ok(resources.memoryTotal > 0 && resources.memoryUsed > 0);
  assert.ok(resources.cpuPercent === null || resources.cpuPercent >= 0 && resources.cpuPercent <= 100);
  assert.ok(resources.processes.every((process) => process.cpuPercent === null || process.cpuPercent >= 0 && process.cpuPercent <= 100));
  await page.getByTestId('resources-page').getByRole('button', { name: '按内存', exact: true }).click();
  await verify(page.getByTestId('resources-page').getByRole('button', { name: '按内存', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await page.getByTestId('resources-monitor').click();
  await verify(page.getByTestId('resources-monitor')).toHaveAttribute('aria-pressed', 'true');
  await ready('resources');
  evidence.resources = { processCount: resources.processes.length, cpu: resources.cpuPercent, memoryTotal: resources.memoryTotal, warnings: resources.warnings };
  await screenshot('resources');
  completed.push('真实 CPU/内存、进程前 20 项、CPU 归一化与排序、暂停及继续监测');

  await navigate('events', '系统错误');
  await ready('events');
  const recent = await page.evaluate(() => window.toolbox.getSystemDiagnostics(24));
  await verify(page.getByTestId('system-event-count')).toContainText(`本次返回 ${recent.events.length} 条`);
  await page.getByTestId('events-7d').click();
  await ready('events');
  await verify(page.getByTestId('events-7d')).toHaveAttribute('aria-pressed', 'true');
  const weekly = await page.evaluate(() => window.toolbox.getSystemDiagnostics(168));
  await verify(page.getByTestId('system-event-count')).toContainText(`本次返回 ${weekly.events.length} 条`);
  evidence.events = { recent: recent.events.length, weekly: weekly.events.length, problemDevices: weekly.problemDevices.length, warnings: weekly.warnings };
  await screenshot('events');
  completed.push('真实 Windows 系统/应用错误事件与异常设备、24 小时及 7 天范围切换');

  await navigate('tools', '常用系统工具');
  await ready('tools');
  const tools = await page.evaluate(() => window.toolbox.listSystemTools());
  assert.equal(tools.length, 13);
  assert.ok(tools.some((tool) => tool.id === 'controlPanel'));
  for (const tool of tools) await verify(page.getByTestId(`tool-${tool.id}`)).toBeAttached();
  const systemDirectory = join(process.env.SystemRoot || 'C:\\Windows', 'System32');
  const control = join(systemDirectory, 'control.exe');
  const explorer = resolve(systemDirectory, '..', 'explorer.exe');
  const expectedToolPaths = {
    controlPanel: [control], taskManager: [join(systemDirectory, 'Taskmgr.exe')],
    deviceManager: [join(systemDirectory, 'mmc.exe'), join(systemDirectory, 'devmgmt.msc')],
    diskManagement: [join(systemDirectory, 'mmc.exe'), join(systemDirectory, 'diskmgmt.msc')],
    eventViewer: [join(systemDirectory, 'mmc.exe'), join(systemDirectory, 'eventvwr.msc')],
    systemInformation: [join(systemDirectory, 'msinfo32.exe')], resourceMonitor: [join(systemDirectory, 'resmon.exe')],
    networkConnections: [control, join(systemDirectory, 'ncpa.cpl')], soundSettings: [control, join(systemDirectory, 'mmsys.cpl')],
    displaySettings: [explorer], windowsUpdate: [explorer], programsAndFeatures: [control, join(systemDirectory, 'appwiz.cpl')], powerOptions: [control, join(systemDirectory, 'powercfg.cpl')],
  };
  for (const tool of tools) {
    assert.ok(expectedToolPaths[tool.id], `${tool.id} 应映射到已知固定系统工具`);
    for (const file of expectedToolPaths[tool.id]) await access(file);
  }
  evidence.tools = { count: tools.length, existingSystemPaths: expectedToolPaths, launch: '已核对全部13入口的系统EXE/MSC/CPL文件存在；未启动系统工具，避免复用并关闭用户已有的控制面板窗口；固定命令白名单及参数由单元测试验证' };
  await screenshot('tools');
  completed.push('13 项系统工具入口、控制面板及固定白名单，未改动系统设置');

  const checks = await page.evaluate(() => window.toolbox.getChecks());
  for (const module of ['network', 'devices', 'resources', 'events']) assert.ok(checks.results.some((result) => result.module === module), `${module} 结果应汇入统一检测记录`);
  evidence.checks = checks.results.map((result) => ({ module: result.module, status: result.status, source: result.source }));
  completed.push('网络、设备、资源和系统错误均汇入统一检测记录');

  const reportFile = resolve(output, 'integrated-report.html');
  await app.evaluate(({ dialog }, filePath) => {
    const original = dialog.showSaveDialog;
    globalThis.__systemSmokeRestoreDialog = () => { dialog.showSaveDialog = original; };
    dialog.showSaveDialog = async () => ({ canceled: false, filePath });
  }, reportFile);
  try {
    const exported = await page.evaluate(() => window.toolbox.exportReport('html'));
    assert.equal(exported.saved, true);
    assert.equal(exported.path, reportFile);
    const html = await readFile(reportFile, 'utf8');
    assert.ok(html.startsWith('<!doctype html>'));
    assert.ok(!/<script\b/i.test(html), '整合报告不得包含脚本元素');
    for (const module of ['network', 'devices', 'resources', 'events']) {
      const result = checks.results.find((item) => item.module === module);
      assert.ok(result && html.includes(result.title), `整合 HTML 必须包含 ${module} 已保存的检测结果`);
      const escaped = result.summary.replace(/[&<>"']/g, (character) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character]);
      assert.ok(html.includes(escaped), `${module} 报告应保留本次真实结果摘要`);
    }
    evidence.report = { path: reportFile, contains: ['network', 'devices', 'resources', 'events'], scripts: 0 };
    completed.push('真实导出整合 HTML，包含4个系统模块本次结果和摘要且无脚本');
  } finally {
    await app.evaluate(() => { globalThis.__systemSmokeRestoreDialog(); delete globalThis.__systemSmokeRestoreDialog; });
  }
  await page.getByTestId('nav-results').click();
  await verify(page.getByRole('heading', { level: 1 })).toContainText('检测结果');
  for (const module of ['network', 'devices', 'resources', 'events']) await verify(page.getByTestId(`result-${module}`)).not.toContainText('未检测');
  await screenshot('results');
  await page.getByTestId('result-network').scrollIntoViewIfNeeded();
  await page.screenshot({ path: resolve(output, 'results-system-modules.png'), fullPage: true });

  await app.evaluate(({ BrowserWindow }) => { BrowserWindow.getAllWindows().find((window) => window.isVisible())?.setSize(1080, 700); });
  await verify.poll(() => page.evaluate(() => innerWidth)).toBeLessThanOrEqual(1080);
  evidence.layout = {};
  for (const [id, title] of [['network', '网络诊断'], ['devices', 'USB 与外接设备'], ['resources', '资源占用'], ['events', '系统错误'], ['tools', '常用系统工具']]) {
    await navigate(id, title);
    await ready(id);
    await page.locator('main').evaluate((element) => { element.scrollTo({ top: 0, behavior: 'instant' }); });
    const top = await checkVisibleLayout(id);
    await page.locator('main').evaluate((element) => { element.scrollTo({ top: element.scrollHeight, behavior: 'instant' }); });
    const bottom = await checkVisibleLayout(id);
    evidence.layout[id] = { top, bottom };
    await screenshot(`minimum-${id}`);
  }
  completed.push('1080×700 各新页面顶部/底部可见容器、表格、输入框无横向越界或裁切');
  assert.deepEqual(errors, [], '页面不得出现运行错误或意外弹窗');
  await writeFile(resolve(output, 'summary.json'), JSON.stringify({ passed: true, completed, evidence, errors }, null, 2));
  console.log(JSON.stringify({ passed: true, checks: completed.length, completed, output }, null, 2));
} catch (error) {
  if (page) await page.screenshot({ path: resolve(output, 'failure.png'), fullPage: true }).catch(() => {});
  await writeFile(resolve(output, 'summary.json'), JSON.stringify({ passed: false, completed, evidence, errors, failure: error instanceof Error ? error.stack : String(error) }, null, 2));
  throw error;
} finally {
  if (app) await app.close();
}
