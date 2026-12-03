import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { access, mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import electronExecutable from 'electron';

const projectRoot = fileURLToPath(new URL('..', import.meta.url));
const outputDirectory = resolve(projectRoot, process.env.TOOLBOX_TEST_OUTPUT ?? 'test-results/batch-report');
const reportPath = resolve(projectRoot, process.env.TOOLBOX_REPORT_PATH ?? 'test-results/export-report.html');
const entryPath = resolve(outputDirectory, 'report-test-entry.cjs');
const resultPath = resolve(outputDirectory, 'report-result.json');
await access(reportPath);
await mkdir(outputDirectory, { recursive: true });

// 独立测试入口只创建隐藏窗口，不加载主程序，不访问生产会话或媒体设备。
const entrySource = String.raw`'use strict';
const assert = require('node:assert/strict');
const { writeFile } = require('node:fs/promises');
const { resolve } = require('node:path');
const { pathToFileURL } = require('node:url');
const { app, BrowserWindow, Menu } = require('electron');
const reportPath = process.argv[2];
const outputDirectory = process.argv[3];
const resultPath = resolve(outputDirectory, 'report-result.json');
const requests = [];
const blockedRequests = [];
const layouts = [];
let window;
let completed = false;
app.setPath('userData', resolve(outputDirectory, 'runtime-data'));
const guard = setTimeout(() => { if (window && !window.isDestroyed()) window.destroy(); app.exit(2); }, 25000);
app.on('window-all-closed', () => { if (completed) app.quit(); });
async function inspect() {
  return window.webContents.executeJavaScript('(' + (() => {
    const grid = document.querySelector('.grid');
    return {
      title: document.title,
      h1: document.querySelector('h1')?.textContent,
      headings: [...document.querySelectorAll('h2')].map((node) => node.textContent),
      hasAssessment: [...document.querySelectorAll('h3')].some((node) => node.textContent === '电脑配置总分'),
      csp: document.querySelector('meta[http-equiv="Content-Security-Policy"]')?.content,
      scripts: document.querySelectorAll('script').length,
      externalElements: document.querySelectorAll('script[src],link[href],iframe,object,embed,img[src^="http"],audio,video').length,
      pending: document.querySelectorAll('.pending').length,
      hardware: document.querySelectorAll('.hardware').length,
      hardwareRows: document.querySelectorAll('.hardware tr').length,
      width: innerWidth,
      scrollWidth: document.documentElement.scrollWidth,
      columns: grid ? getComputedStyle(grid).gridTemplateColumns.split(' ').length : 0,
      overflow: [...document.querySelectorAll('body *')].filter((node) => node.getBoundingClientRect().right > innerWidth + 1).slice(0, 10).map((node) => ({ tag: node.tagName, text: node.textContent?.slice(0, 80) })),
    };
  }).toString() + ')()', true);
}
async function settle() {
  await window.webContents.executeJavaScript('new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))');
}
async function screenshot(name) {
  const captured = await window.webContents.capturePage(undefined, { stayHidden: true });
  assert.equal(captured.isEmpty(), false, '隐藏窗口应产生真实截图');
  await writeFile(resolve(outputDirectory, name), captured.toPNG());
  assert.equal(window.isVisible(), false, '测试窗口必须保持隐藏');
}
void app.whenReady().then(async () => {
  Menu.setApplicationMenu(null);
  window = new BrowserWindow({ show: false, width: 1080, height: 900, useContentSize: true, webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, webSecurity: true, backgroundThrottling: false } });
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  window.webContents.session.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
  const allowedUrl = pathToFileURL(reportPath).toString();
  window.webContents.session.webRequest.onBeforeRequest((details, callback) => {
    requests.push(details.url);
    const external = details.url !== allowedUrl && !details.url.startsWith('data:');
    if (external) blockedRequests.push(details.url);
    callback({ cancel: external });
  });
  await window.loadFile(reportPath);
  await settle();
  const normal = await inspect();
  assert.equal(normal.h1, 'Probe电脑检测报告');
  const headings = ['统一检测结果', '当前温度读数', '详细硬件信息'];
  if (normal.hasAssessment) headings.splice(1, 0, '配置评分');
  assert.deepEqual(normal.headings, headings);
  assert.match(normal.csp, /default-src 'none'/);
  assert.match(normal.csp, /style-src 'unsafe-inline'/);
  assert.match(normal.csp, /base-uri 'none'/);
  assert.match(normal.csp, /form-action 'none'/);
  assert.equal(normal.scripts, 0);
  assert.equal(normal.externalElements, 0);
  assert.equal(normal.hardware, 11);
  assert.ok(normal.hardwareRows > 100);
  assert.ok(normal.pending > 0, '应明确标记尚未检测的模块');
  assert.equal(normal.width, 1080);
  assert.equal(normal.columns, 2);
  assert.ok(normal.scrollWidth <= normal.width);
  assert.deepEqual(normal.overflow, []);
  layouts.push(normal);
  await screenshot('report-top.png');
  await window.webContents.executeJavaScript('(' + (() => { const heading = [...document.querySelectorAll('h2')].find((node) => node.textContent === '详细硬件信息'); window.scrollTo({ top: heading.offsetTop - 24, behavior: 'instant' }); }).toString() + ')()');
  await settle();
  await screenshot('report-hardware.png');
  for (const width of [680, 360]) {
    window.setContentSize(width, 900);
    await window.webContents.executeJavaScript('window.scrollTo({top:0,behavior:"instant"})');
    await settle();
    const narrow = await inspect();
    assert.equal(narrow.width, width);
    assert.equal(narrow.columns, 1);
    assert.ok(narrow.scrollWidth <= narrow.width, '窄屏不应横向溢出');
    assert.deepEqual(narrow.overflow, []);
    layouts.push(narrow);
    if (width === 680) await screenshot('report-narrow.png');
  }
  const cspProbe = await window.webContents.executeJavaScript('(' + (async () => {
    const violations = [];
    const listen = (event) => violations.push(event.effectiveDirective);
    document.addEventListener('securitypolicyviolation', listen);
    const probe = document.createElement('script');
    probe.textContent = 'window.__reportCspProbe = true';
    document.body.append(probe);
    await new Promise((resolve) => setTimeout(resolve, 100));
    probe.remove(); document.removeEventListener('securitypolicyviolation', listen);
    return { executed: window.__reportCspProbe === true, violations };
  }).toString() + ')()');
  assert.equal(cspProbe.executed, false, 'CSP 应拒绝注入的内联脚本');
  assert.ok(cspProbe.violations.some((directive) => directive.startsWith('script-src')));
  assert.equal(blockedRequests.length, 0, '报告本身不应尝试加载外部资源');
  assert.ok(requests.every((url) => url === allowedUrl || url.startsWith('data:')));
  completed = true;
  clearTimeout(guard);
  await writeFile(resultPath, JSON.stringify({ passed: true, reportPath, hidden: !window.isVisible(), layouts, requests, blockedRequests, cspProbe }, null, 2) + '\n', 'utf8');
  window.destroy();
}).catch(async (error) => {
  completed = true; clearTimeout(guard);
  await writeFile(resultPath, JSON.stringify({ passed: false, error: error.stack || String(error), layouts, requests, blockedRequests }, null, 2) + '\n', 'utf8');
  if (window && !window.isDestroyed()) window.destroy();
  app.exit(1);
});
`;
await writeFile(entryPath, entrySource, 'utf8');
const environment = { ...process.env };
delete environment.ELECTRON_RUN_AS_NODE;
delete environment.TOOLBOX_DEV;
delete environment.TOOLBOX_DEV_URL;
const child = spawn(electronExecutable, [entryPath, reportPath, outputDirectory], { cwd: projectRoot, env: environment, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
let output = '';
child.stdout.on('data', (chunk) => { output = (output + chunk.toString()).slice(-12000); });
child.stderr.on('data', (chunk) => { output = (output + chunk.toString()).slice(-12000); });
const code = await new Promise((resolveExit, reject) => { child.once('error', reject); child.once('exit', resolveExit); });
await writeFile(resolve(outputDirectory, 'electron-output.log'), output, 'utf8');
assert.equal(code, 0, `隐藏报告检查未通过，详见 ${resultPath}`);
const result = JSON.parse(await readFile(resultPath, 'utf8'));
assert.equal(result.passed, true);
console.log(JSON.stringify({ passed: result.passed, hidden: result.hidden, widths: result.layouts.map((layout) => layout.width), hardwareGroups: result.layouts[0].hardware, hardwareRows: result.layouts[0].hardwareRows, pendingModules: result.layouts[0].pending, externalRequests: result.blockedRequests.length, inlineScriptBlocked: !result.cspProbe.executed, outputDirectory }, null, 2));
