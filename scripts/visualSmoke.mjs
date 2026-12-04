import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { _electron, expect } from '@playwright/test';
import electronExecutable from 'electron';

const projectRoot = fileURLToPath(new URL('..', import.meta.url));
const outputDirectory = resolve(projectRoot, process.env.TOOLBOX_TEST_OUTPUT ?? 'test-results/visual-ui');
const executablePath = process.env.TOOLBOX_EXECUTABLE ? resolve(process.env.TOOLBOX_EXECUTABLE) : electronExecutable;
const environment = { ...process.env };
delete environment.ELECTRON_RUN_AS_NODE;
delete environment.TOOLBOX_DEV;
delete environment.TOOLBOX_DEV_URL;
const verify = expect.configure({ timeout: 15_000 });
const pages = [['overview', '电脑概览'], ['hardware', '硬件信息'], ['temperature', '温度监测'], ['keyboard', '键盘检测'], ['mouse', '鼠标检测'], ['screen', '屏幕检测'], ['media', '音视频检测'], ['network', '网络诊断'], ['devices', 'USB 与外接设备'], ['resources', '资源占用'], ['events', '系统错误'], ['tools', '常用系统工具'], ['results', '检测结果'], ['settings', '软件设置']];
const screenshotPages = new Set(['overview', 'hardware', 'media', 'results', 'tools', 'settings']);
const rendererErrors = [];
const completed = [];
const themeChecks = [];
let application;
let page;
let initialPreference;
let failure = null;
await mkdir(outputDirectory, { recursive: true });

/** 通过真实界面切换主题，确认样式、持久化值与按钮状态。 */
async function selectTheme(preference, resolved = preference) {
  await page.getByTestId(`theme-${preference}`).click();
  await verify(page.getByTestId(`theme-${preference}`)).toHaveAttribute('aria-pressed', 'true');
  await verify.poll(() => page.evaluate(() => document.documentElement.dataset.theme)).toBe(resolved);
  await verify.poll(() => page.evaluate(() => localStorage.getItem('probe.theme'))).toBe(preference);
}

/** 检查主区域和页内主要容器；键盘画布允许在自己的滚动容器内横滚。 */
async function layoutState() {
  return page.evaluate(() => {
    const main = document.querySelector('main');
    if (!main) throw new Error('页面未提供 main 区域');
    const viewport = window.innerWidth;
    const offenders = [];
    const containers = [main, ...main.querySelectorAll(':scope > div, :scope > div > div, :scope > div > section, section, article, table, [data-testid="hardware-detail"]')];
    for (const element of new Set(containers)) {
      const box = element.getBoundingClientRect();
      if (box.width === 0 || box.height === 0 || element.closest('[class*="keyboardScroll"]')) continue;
      if (box.left < -1 || box.right > viewport + 1 || element.scrollWidth > element.clientWidth + 2) {
        offenders.push({ tag: element.tagName, class: element.className, testId: element.getAttribute('data-testid'), left: box.left, right: box.right, width: element.clientWidth, scrollWidth: element.scrollWidth });
      }
    }
    const rootStyle = getComputedStyle(document.documentElement);
    return { viewport: { width: viewport, height: window.innerHeight }, theme: document.documentElement.dataset.theme, preference: localStorage.getItem('probe.theme'), text: rootStyle.getPropertyValue('--text').trim(), surface: rootStyle.getPropertyValue('--surface').trim(), documentWidth: document.documentElement.scrollWidth, mainWidth: main.clientWidth, mainScrollWidth: main.scrollWidth, offenders };
  });
}

/** 截图保留实际渲染，不写入检测结果，也不请求音视频授权。 */
async function screenshot(name) {
  await page.screenshot({ path: resolve(outputDirectory, `${name}.png`), fullPage: true });
}

try {
  application = await _electron.launch({ executablePath, args: [...(process.env.TOOLBOX_EXECUTABLE ? [] : ['.']), `--user-data-dir=${resolve(outputDirectory, 'data')}`], cwd: projectRoot, env: environment, timeout: 60_000 });
  page = await application.firstWindow({ timeout: 60_000 });
  page.setDefaultTimeout(60_000);
  page.on('pageerror', (error) => rendererErrors.push({ kind: 'pageerror', message: error.message }));
  page.on('console', (message) => { if (message.type() === 'error') rendererErrors.push({ kind: 'console', message: message.text() }); });
  await verify(page.getByTestId('app-ready')).toBeVisible();
  await verify(page).toHaveTitle('Probe');
  initialPreference = await page.evaluate(() => localStorage.getItem('probe.theme'));

  // 两种显式主题均需在真实页面重载后保持。
  for (const theme of ['light', 'dark']) {
    await selectTheme(theme);
    await page.reload();
    await verify(page.getByTestId('app-ready')).toBeVisible();
    await verify(page.getByTestId(`theme-${theme}`)).toHaveAttribute('aria-pressed', 'true');
    await verify.poll(() => page.evaluate(() => document.documentElement.dataset.theme)).toBe(theme);
    assert.equal(await page.evaluate(() => localStorage.getItem('probe.theme')), theme);
    themeChecks.push(`${theme}:reload-persisted`);
  }
  // 模拟系统配色只影响媒体查询，不替换程序主题实现。
  await page.emulateMedia({ colorScheme: 'light' });
  await selectTheme('system', 'light');
  for (const theme of ['dark', 'light']) {
    await page.emulateMedia({ colorScheme: theme });
    await verify.poll(() => page.evaluate(() => document.documentElement.dataset.theme)).toBe(theme);
    assert.equal(await page.evaluate(() => localStorage.getItem('probe.theme')), 'system');
    themeChecks.push(`system:${theme}`);
  }

  // 指针停在画布内，用键盘切换主题，确认已绘制轨迹也立即换色。
  await page.getByTestId('nav-mouse').click();
  for (const theme of ['light', 'dark']) {
    await page.getByTestId(`theme-${theme}`).focus();
    const pad = await page.getByTestId('mouse-pad').boundingBox();
    assert.ok(pad);
    await page.mouse.move(pad.x + 80, pad.y + 80);
    await page.mouse.move(pad.x + 120, pad.y + 100, { steps: 4 });
    await page.keyboard.press('Enter');
    await verify.poll(() => page.evaluate(() => {
      const canvas = document.querySelector('[data-testid="mouse-pad"] canvas');
      if (!(canvas instanceof HTMLCanvasElement)) return false;
      const context = canvas.getContext('2d');
      if (!context) return false;
      const pixel = context.getImageData(Math.round(120 * devicePixelRatio), Math.round(100 * devicePixelRatio), 1, 1).data;
      const color = getComputedStyle(canvas).getPropertyValue('--accent').trim();
      const expected = [1, 3, 5].map((index) => Number.parseInt(color.slice(index, index + 2), 16));
      return pixel[3] > 240 && expected.every((channel, index) => channel === pixel[index]);
    })).toBe(true);
    themeChecks.push(`${theme}:mouse-canvas`);
  }

  const mainWindow = await application.browserWindow(page);
  const palette = {};
  for (const size of [{ width: 1440, height: 940 }, { width: 1080, height: 700 }]) {
    await mainWindow.evaluate((window, dimensions) => { if (window.isMaximized()) window.unmaximize(); window.setSize(dimensions.width, dimensions.height); }, size);
    // Windows 高 DPI 下窗口尺寸换算可能舍入 1px，按实际视口继续检查布局。
    await verify.poll(() => page.evaluate((width) => Math.abs(window.innerWidth - width), size.width)).toBeLessThanOrEqual(2);
    await verify.poll(() => page.evaluate((height) => Math.abs(window.innerHeight - height), size.height)).toBeLessThanOrEqual(2);
    // 最小窗口也要一次显示所有功能入口，防止「维护与报告」再次被挤到首屏之外。
    const navigation = page.getByRole('navigation', { name: '主要导航' });
    await verify.poll(() => navigation.evaluate((element) => element.scrollHeight - element.clientHeight)).toBeLessThanOrEqual(1);
    for (const theme of ['light', 'dark']) {
      await selectTheme(theme);
      for (const [id, title] of pages) {
        await page.getByTestId(`nav-${id}`).click();
        await verify(page.getByRole('heading', { level: 1 })).toContainText(title);
        if (id === 'keyboard' && size.width === 1080) {
          const keyboard = page.getByTestId('keyboard-layout');
          await verify.poll(() => keyboard.evaluate((element) => element.scrollWidth - element.clientWidth)).toBeLessThanOrEqual(1);
        }
        if (id === 'overview') {
          await verify(page.getByRole('button', { name: '重新采集硬件信息', exact: true })).toBeEnabled({ timeout: 60_000 });
          await verify(page.locator('main')).not.toContainText('正在读取电脑信息');
        }
        if (id === 'hardware') await verify(page.getByTestId('hardware-detail')).toBeVisible({ timeout: 60_000 });
        if (['network', 'devices', 'resources', 'events', 'tools'].includes(id)) {
          const section = page.getByTestId(`${id}-page`);
          await verify(section.getByRole('button', { name: '刷新', exact: true })).toBeEnabled({ timeout: 60_000 });
          await verify(section).toContainText(id === 'tools' ? '已就绪' : '最后采集', { timeout: 60_000 });
        }
        await page.getByRole('main').evaluate((element) => element.scrollTo({ top: 0, left: 0, behavior: 'instant' }));
        await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
        const state = await layoutState();
        completed.push({ page: id, title, size, ...state });
        assert.equal(state.theme, theme);
        assert.ok(state.documentWidth <= state.viewport.width + 1, `${theme}/${size.width}/${id} 全局横溢`);
        assert.deepEqual(state.offenders, [], `${theme}/${size.width}/${id} 主区域或主要容器横溢`);
        palette[theme] = { text: state.text, surface: state.surface };
        if ((size.width === 1440 && screenshotPages.has(id)) || (size.width === 1080 && ['hardware', 'keyboard'].includes(id))) await screenshot(`${theme}-${size.width}-${id}`);
      }
    }
  }
  assert.notEqual(palette.light.text, palette.dark.text, '明暗主题必须实际改变正文颜色');
  assert.notEqual(palette.light.surface, palette.dark.surface, '明暗主题必须实际改变卡片底色');
  assert.deepEqual(rendererErrors, [], '渲染进程不应出现未捕获错误或控制台错误');
} catch (error) {
  failure = error instanceof Error ? { message: error.message, stack: error.stack } : { message: String(error) };
  if (page && !page.isClosed()) await screenshot('failure').catch(() => {});
  console.error('Probe 视觉回归失败：', error);
} finally {
  if (page && !page.isClosed() && initialPreference !== undefined) {
    await page.emulateMedia({ colorScheme: null }).catch(() => {});
    await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))).catch(() => {});
    await page.evaluate((preference) => { if (preference === null) localStorage.removeItem('probe.theme'); else localStorage.setItem('probe.theme', preference); }, initialPreference).catch(() => {});
  }
  if (application) await application.close().catch((error) => { failure ??= { message: `关闭测试程序失败：${String(error)}` }; });
  await writeFile(resolve(outputDirectory, 'visual-result.json'), JSON.stringify({ passed: failure === null, capturedAt: new Date().toISOString(), executable: process.env.TOOLBOX_EXECUTABLE ?? '本地 Electron', themeChecks, completed, rendererErrors, failure }, null, 2), 'utf8');
}
if (failure) process.exitCode = 1;
else console.log(`Probe 视觉回归通过：${completed.length} 个页面/主题/尺寸组合，证据位于 ${outputDirectory}`);
