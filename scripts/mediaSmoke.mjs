import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { _electron, expect } from '@playwright/test';
import electronExecutable from 'electron';

const projectRoot = fileURLToPath(new URL('..', import.meta.url));
const executablePath = process.env.TOOLBOX_EXECUTABLE ? resolve(process.env.TOOLBOX_EXECUTABLE) : electronExecutable;
const outputDirectory = resolve(projectRoot, process.env.TOOLBOX_TEST_OUTPUT ?? 'test-results/batch-media');
const environment = { ...process.env };
delete environment.ELECTRON_RUN_AS_NODE;
delete environment.TOOLBOX_DEV;
delete environment.TOOLBOX_DEV_URL;
const verify = expect.configure({ timeout: 15_000 });
const completed = [];
const rendererErrors = [];
const browserMessages = [];
const electronMessages = [];
let application;
let page;

/** 使用确定性的本地测试信号，避免 Chromium 内置假设备的间歇提示音影响测量。 */
async function createFixtures() {
  const directory = resolve(outputDirectory, 'fixtures');
  await mkdir(directory, { recursive: true });
  const sampleRate = 44_100;
  const count = sampleRate * 2;
  const wav = Buffer.alloc(44 + count * 2);
  wav.write('RIFF', 0); wav.writeUInt32LE(wav.length - 8, 4); wav.write('WAVEfmt ', 8); wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22); wav.writeUInt32LE(sampleRate, 24); wav.writeUInt32LE(sampleRate * 2, 28);
  wav.writeUInt16LE(2, 32); wav.writeUInt16LE(16, 34); wav.write('data', 36); wav.writeUInt32LE(count * 2, 40);
  for (let index = 0; index < count; index += 1) wav.writeInt16LE(Math.round(Math.sin(index / sampleRate * Math.PI * 880) * 0.15 * 32767), 44 + index * 2);
  const audio = resolve(directory, 'test-tone.wav');
  await writeFile(audio, wav);
  const width = 640; const height = 360;
  const videoParts = [Buffer.from(`YUV4MPEG2 W${width} H${height} F10:1 Ip A1:1 C420jpeg\n`)];
  for (let frame = 0; frame < 20; frame += 1) {
    const pixels = Buffer.alloc(width * height * 3 / 2, 128);
    for (let y = 0; y < height; y += 1) for (let x = 0; x < width; x += 1) pixels[y * width + x] = y > 130 && y < 230 && x > frame * 24 && x < frame * 24 + 100 ? 235 : 32 + Math.floor(x / 80) * 24;
    videoParts.push(Buffer.from('FRAME\n'), pixels);
  }
  const video = resolve(directory, 'test-motion.y4m');
  await writeFile(video, Buffer.concat(videoParts));
  return { audio, video };
}

/** 直接调用浏览器采集接口，验证没有授权时确实无法读取媒体。 */
async function rawCapture(kind) {
  return page.evaluate(async (requested) => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia(requested === 'camera' ? { video: true, audio: false } : { audio: true, video: false });
      stream.getTracks().forEach((track) => track.stop());
      return 'unexpectedly-allowed';
    } catch (error) { return error instanceof Error ? error.name : 'unknown-error'; }
  }, kind);
}

async function setDialogMode(mode) {
  await application.evaluate((_electron, value) => { globalThis.__toolboxMediaDialog.mode = value; }, mode);
}

async function observeTracks(kind) {
  return page.evaluate((requested) => globalThis.__toolboxMediaTest.streams.filter((stream) => stream.getTracks().some((track) => track.kind === requested)).flatMap((stream) => stream.getTracks().map((track) => ({ kind: track.kind, state: track.readyState }))), kind);
}

try {
  await mkdir(outputDirectory, { recursive: true });
  const fixtures = await createFixtures();
  application = await _electron.launch({ executablePath, args: [...(process.env.TOOLBOX_EXECUTABLE ? [] : ['.']), `--user-data-dir=${resolve(outputDirectory, 'data')}`, '--use-fake-device-for-media-stream', `--use-file-for-fake-audio-capture=${fixtures.audio}`, `--use-file-for-fake-video-capture=${fixtures.video}`], cwd: projectRoot, env: environment, timeout: 60_000 });
  page = await application.firstWindow();
  page.setDefaultTimeout(15_000);
  page.on('pageerror', (error) => rendererErrors.push(error.message));
  page.on('console', (message) => { if (message.type() === 'error' || message.type() === 'warning') browserMessages.push({ type: message.type(), text: message.text() }); });
  application.process().stderr?.on('data', (value) => electronMessages.push(value.toString()));
  await page.context().tracing.start({ screenshots: true, snapshots: true });
  await verify(page.getByTestId('nav-media')).toBeVisible();
  assert.equal(await rawCapture('microphone'), 'NotAllowedError');
  assert.equal(await rawCapture('camera'), 'NotAllowedError');
  completed.push('未授权时，真实 Electron 权限处理器拒绝麦克风和摄像头');

  // 仅测试进程替换确认框响应；不启用 fake-ui 权限绕过，不改生产权限配置。
  await application.evaluate(({ dialog }) => {
    const state = { mode: 'allow', requests: [], resolve: null, original: dialog.showMessageBox };
    globalThis.__toolboxMediaDialog = state;
    dialog.showMessageBox = (_owner, options) => {
      state.requests.push(options.title);
      if (state.mode === 'defer') return new Promise((resolveDialog) => { state.resolve = resolveDialog; });
      return Promise.resolve({ response: state.mode === 'cancel' ? 1 : 0, checkboxChecked: false });
    };
  });
  await page.evaluate(() => {
    const state = { streams: [], contexts: [], recorders: [], blobs: [], createdUrls: [], revokedUrls: [], trackEvents: [], nativeVisibilityEvents: [] };
    globalThis.__toolboxMediaTest = state;
    window.toolbox.onWindowVisibility((visible) => state.nativeVisibilityEvents.push({ visible, documentHidden: document.hidden, at: new Date().toISOString() }));
    const getUserMedia = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
    navigator.mediaDevices.getUserMedia = async (constraints) => {
      const stream = await getUserMedia(constraints); state.streams.push(stream);
      stream.getTracks().forEach((track) => {
        state.trackEvents.push({ event: 'acquired', at: new Date().toISOString(), kind: track.kind, state: track.readyState, settings: track.getSettings() });
        ['ended', 'mute', 'unmute'].forEach((event) => track.addEventListener(event, () => state.trackEvents.push({ event, at: new Date().toISOString(), kind: track.kind, state: track.readyState, settings: track.getSettings() })));
      });
      return stream;
    };
    const AudioContextOriginal = window.AudioContext;
    window.AudioContext = class extends AudioContextOriginal { constructor(...args) { super(...args); state.contexts.push(this); } };
    const MediaRecorderOriginal = window.MediaRecorder;
    window.MediaRecorder = class extends MediaRecorderOriginal { constructor(...args) { super(...args); state.recorders.push(this); } };
    const createUrl = URL.createObjectURL.bind(URL);
    URL.createObjectURL = (blob) => { state.blobs.push({ size: blob.size, type: blob.type }); const url = createUrl(blob); state.createdUrls.push(url); return url; };
    const revokeUrl = URL.revokeObjectURL.bind(URL);
    URL.revokeObjectURL = (url) => { state.revokedUrls.push(url); revokeUrl(url); };
  });
  await page.getByTestId('nav-media').click();
  await verify(page.getByTestId('media-tests')).toBeVisible();
  assert.equal(await application.evaluate(() => globalThis.__toolboxMediaDialog.requests.length), 0, '进入页面不应申请权限');
  assert.equal(await page.evaluate(() => globalThis.__toolboxMediaTest.contexts.length), 0, '进入页面不应创建发声上下文');
  completed.push('页面加载不发声、不申请麦克风或摄像头权限');

  await setDialogMode('cancel');
  await page.getByTestId('camera-start').click();
  await verify(page.getByRole('alert').filter({ hasText: '访问被拒绝' })).toBeVisible();
  assert.deepEqual(await observeTracks('video'), []);
  completed.push('取消摄像头授权后显示拒绝原因且不采集视频');

  await setDialogMode('allow');
  await page.getByTestId('microphone-start').click();
  await verify(page.getByTestId('microphone-status')).toHaveText('正在接收音频');
  await verify.poll(async () => Number(await page.getByTestId('microphone-meter').getAttribute('aria-valuenow'))).toBeGreaterThan(0);
  assert.equal(await rawCapture('camera'), 'NotAllowedError', '麦克风授权不得同时允许摄像头');
  const otherWindowCapture = await application.evaluate(async ({ BrowserWindow }) => {
    const other = new BrowserWindow({ show: false, webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false } });
    try {
      await other.loadURL('app://toolbox/index.html');
      return await other.webContents.executeJavaScript("navigator.mediaDevices.getUserMedia({audio:true,video:false}).then(stream => { stream.getTracks().forEach(track => track.stop()); return 'unexpectedly-allowed'; }, error => error.name)");
    } finally { other.destroy(); }
  });
  assert.equal(otherWindowCapture, 'NotAllowedError', '同源但非主窗口也不得复用主窗口的麦克风授权');
  completed.push('麦克风与摄像头授权彼此隔离，同源的其他窗口也无法读取主窗口获准的媒体');
  await page.getByTestId('microphone-record').click();
  await verify(page.getByTestId('microphone-record')).toContainText('结束录制');
  await page.waitForTimeout(1200);
  await page.getByTestId('microphone-record').click();
  await verify(page.getByTestId('microphone-playback')).toBeAttached();
  await page.getByTestId('microphone-playback').evaluate((audio) => { audio.volume = 0; });
  await page.getByTestId('microphone-play-recording').click();
  await verify.poll(() => page.getByTestId('microphone-playback').evaluate((audio) => audio.readyState)).toBeGreaterThanOrEqual(2);
  await verify.poll(() => page.getByTestId('microphone-playback').evaluate((audio) => audio.currentTime)).toBeGreaterThan(0);
  await page.getByTestId('microphone-stop-playback').click();
  const blob = await page.evaluate(() => globalThis.__toolboxMediaTest.blobs.at(-1));
  assert.ok(blob.size > 0 && blob.size <= 5 * 1024 * 1024);
  assert.match(blob.type, /^audio\//);
  const microphoneResult = await page.evaluate(async () => (await window.toolbox.getChecks()).results.find((result) => result.id === 'microphone-input'));
  assert.equal(microphoneResult.status, 'manual', '采集/录制成功不能自动证明音质正常');
  await page.getByTestId('microphone-stop').click();
  await verify.poll(async () => (await observeTracks('audio')).every((track) => track.state === 'ended')).toBe(true);
  assert.equal(await rawCapture('microphone'), 'NotAllowedError', '停止输入后必须撤销本次权限');
  await page.getByTestId('microphone-play-recording').click();
  await verify(page.getByTestId('microphone-stop-playback')).toBeEnabled();
  await page.getByTestId('microphone-playback').evaluate((audio) => audio.pause());
  await verify.poll(() => page.getByTestId('microphone-playback').evaluate((audio) => audio.readyState)).toBe(0);
  await verify(page.getByTestId('microphone-play-recording')).toBeEnabled();
  await page.getByTestId('microphone-play-recording').click();
  await verify(page.getByTestId('microphone-stop-playback')).toBeEnabled();
  await verify(page.getByTestId('microphone-stop-playback')).toBeDisabled();
  await verify.poll(() => page.getByTestId('microphone-playback').evaluate((audio) => audio.readyState)).toBe(0);
  completed.push('假麦克风真实采集、电平测量、短录音编码与静音回放，停止后轨道结束并撤权');
  completed.push('停止输入后仍可重复回放，暂停或自然结束会重置并释放回放解码管线');

  await page.getByTestId('camera-start').click();
  await verify.poll(() => page.getByTestId('camera-video').evaluate((video) => video.videoWidth)).toBeGreaterThan(0);
  const cameraResult = await page.evaluate(async () => (await window.toolbox.getChecks()).results.find((result) => result.id === 'camera-preview'));
  assert.equal(cameraResult.status, 'manual', '摄像头收到首帧不能自动判定画质正常');
  await page.getByTestId('camera-pass').click();
  await verify.poll(() => page.evaluate(async () => (await window.toolbox.getChecks()).results.find((result) => result.id === 'camera-preview')?.status)).toBe('passed');
  const simulatedFeedback = await page.evaluate(async () => (await window.toolbox.getChecks()).results.find((result) => result.id === 'camera-preview'));
  assert.equal(simulatedFeedback.source, 'manual');
  completed.push('仅本测试会话模拟点击画面正常，校验人工反馈状态；不代表实体摄像头画质通过');
  await page.getByTestId('camera-stop').click();
  await verify.poll(async () => (await observeTracks('video')).every((track) => track.state === 'ended')).toBe(true);
  assert.equal(await rawCapture('camera'), 'NotAllowedError');
  completed.push('假摄像头收到真实视频帧，停止预览后轨道结束并撤权');

  await page.getByTestId('speaker-left').click();
  await verify(page.getByTestId('speaker-status')).toContainText('左声道');
  await verify(page.getByTestId('speaker-pass')).toBeDisabled();
  await page.getByTestId('speaker-right').click();
  await verify(page.getByTestId('speaker-pass')).toBeEnabled();
  await verify(page.getByTestId('speaker-status')).toHaveText('测试音已停止');
  const speakerResult = await page.evaluate(async () => (await window.toolbox.getChecks()).results.find((result) => result.id === 'speaker-output'));
  assert.equal(speakerResult.status, 'manual');
  completed.push('左右声道请求与自动停止，未人工确认时结果保持待确认');

  await setDialogMode('defer');
  await page.getByTestId('camera-start').click();
  await verify.poll(() => application.evaluate(() => typeof globalThis.__toolboxMediaDialog.resolve)).toBe('function');
  await page.getByTestId('camera-stop').click();
  await application.evaluate(() => { const state = globalThis.__toolboxMediaDialog; state.resolve({ response: 0, checkboxChecked: false }); state.resolve = null; });
  await verify(page.getByTestId('camera-start')).toBeEnabled();
  assert.equal(await rawCapture('camera'), 'NotAllowedError', '取消后的晚到授权不可继续使用');
  completed.push('等待授权时取消，晚到允许结果不能恢复采集权限');

  await setDialogMode('allow');
  await page.getByTestId('microphone-start').click();
  await verify(page.getByTestId('microphone-status')).toHaveText('正在接收音频');
  await page.getByTestId('camera-start').click();
  await verify.poll(() => page.getByTestId('camera-video').evaluate((video) => video.videoWidth)).toBeGreaterThan(0);
  await page.getByTestId('camera-preview').scrollIntoViewIfNeeded();
  await page.screenshot({ path: resolve(outputDirectory, 'media-preview.png'), fullPage: true });
  await page.getByTestId('microphone-record').click();
  await verify(page.getByTestId('microphone-record')).toContainText('结束录制');
  await page.getByTestId('speaker-left').click();
  await verify(page.getByTestId('speaker-status')).toContainText('左声道');
  const mainWindowId = await application.evaluate(({ BrowserWindow }, url) => BrowserWindow.getAllWindows().find((window) => window.webContents.getURL() === url)?.id, page.url());
  assert.ok(mainWindowId, '应定位被测主窗口');
  await application.evaluate(({ BrowserWindow }, id) => BrowserWindow.fromId(id)?.hide(), mainWindowId);
  await verify.poll(() => application.evaluate(({ BrowserWindow }, id) => BrowserWindow.fromId(id)?.isVisible(), mainWindowId)).toBe(false);
  await verify.poll(() => page.evaluate(() => globalThis.__toolboxMediaTest.nativeVisibilityEvents.at(-1)?.visible)).toBe(false);
  await verify.poll(() => page.evaluate(() => globalThis.__toolboxMediaTest.streams.every((stream) => stream.getTracks().every((track) => track.readyState === 'ended')))).toBe(true);
  await verify.poll(() => page.evaluate(() => globalThis.__toolboxMediaTest.contexts.every((context) => context.state === 'closed'))).toBe(true);
  await verify.poll(() => page.evaluate(() => globalThis.__toolboxMediaTest.recorders.every((recorder) => recorder.state === 'inactive'))).toBe(true);
  await verify.poll(() => page.evaluate(() => globalThis.__toolboxMediaTest.createdUrls.every((url) => globalThis.__toolboxMediaTest.revokedUrls.includes(url)))).toBe(true);
  const mediaCountsAfterHide = await page.evaluate(() => ({ streams: globalThis.__toolboxMediaTest.streams.length, contexts: globalThis.__toolboxMediaTest.contexts.length }));
  await application.evaluate(({ BrowserWindow }, id) => { const window = BrowserWindow.fromId(id); window?.show(); window?.focus(); }, mainWindowId);
  await verify.poll(() => page.evaluate(() => globalThis.__toolboxMediaTest.nativeVisibilityEvents.at(-1)?.visible)).toBe(true);
  await verify(page.getByTestId('media-background-stopped')).toBeVisible();
  await verify(page.getByTestId('microphone-start')).toBeEnabled();
  await verify(page.getByTestId('camera-start')).toBeEnabled();
  await verify(page.getByTestId('speaker-status')).toHaveText('测试音已停止');
  assert.deepEqual(await page.evaluate(() => ({ streams: globalThis.__toolboxMediaTest.streams.length, contexts: globalThis.__toolboxMediaTest.contexts.length })), mediaCountsAfterHide, '窗口恢复不得自动重启音视频');
  assert.equal(await rawCapture('microphone'), 'NotAllowedError');
  assert.equal(await rawCapture('camera'), 'NotAllowedError');
  await page.screenshot({ path: resolve(outputDirectory, 'media-after-window-restore.png'), fullPage: true });
  completed.push('真实隐藏/恢复主窗口后，采集轨道、录音器、音频上下文、录音 URL 全部释放并撤权，恢复不会自动重启');

  await page.getByTestId('microphone-start').click();
  await verify(page.getByTestId('microphone-status')).toHaveText('正在接收音频');
  await page.getByTestId('camera-start').click();
  await verify.poll(() => page.getByTestId('camera-video').evaluate((video) => video.videoWidth)).toBeGreaterThan(0);
  await page.getByTestId('nav-overview').click();
  await verify.poll(() => page.evaluate(() => globalThis.__toolboxMediaTest.streams.every((stream) => stream.getTracks().every((track) => track.readyState === 'ended')))).toBe(true);
  await verify.poll(() => page.evaluate(() => globalThis.__toolboxMediaTest.contexts.every((context) => context.state === 'closed'))).toBe(true);
  assert.equal(await page.evaluate(() => globalThis.__toolboxMediaTest.createdUrls.every((url) => globalThis.__toolboxMediaTest.revokedUrls.includes(url))), true, '离开页面后应释放录音 URL');
  assert.equal(await rawCapture('microphone'), 'NotAllowedError');
  assert.equal(await rawCapture('camera'), 'NotAllowedError');
  completed.push('同时运行音视频后切页，所有媒体轨道、音频上下文、录音 URL 均已释放');

  assert.deepEqual(rendererErrors, []);
  const permissions = await application.evaluate(() => globalThis.__toolboxMediaDialog.requests);
  const trackEvents = await page.evaluate(() => globalThis.__toolboxMediaTest.trackEvents);
  const nativeVisibilityEvents = await page.evaluate(() => globalThis.__toolboxMediaTest.nativeVisibilityEvents);
  await writeFile(resolve(outputDirectory, 'media-smoke-result.json'), JSON.stringify({ passed: true, capturedAt: new Date().toISOString(), fixture: '仅测试使用本地生成的 WAV 正弦信号和 Y4M 灰阶运动条，通过 Chromium 假媒体文件输入；未验证实体扬声器听感、实体麦克风音质或实体摄像头画质', fixtures, completed, permissionDialogs: permissions, recording: blob, rendererErrors, browserMessages, electronMessages, trackEvents, nativeVisibilityEvents }, null, 2), 'utf8');
  console.log(`音视频端到端通过：${completed.length} 项，证据位于 ${outputDirectory}`);
} catch (error) {
  if (page && !page.isClosed()) await page.screenshot({ path: resolve(outputDirectory, 'failure.png'), fullPage: true }).catch(() => {});
  const trackEvents = page && !page.isClosed() ? await page.evaluate(() => globalThis.__toolboxMediaTest?.trackEvents ?? []).catch(() => []) : [];
  await writeFile(resolve(outputDirectory, 'failure-detail.json'), JSON.stringify({ capturedAt: new Date().toISOString(), error: String(error), completed, rendererErrors, browserMessages, electronMessages, trackEvents }, null, 2), 'utf8');
  console.error('音视频端到端失败：', error);
  process.exitCode = 1;
} finally {
  if (application) {
    if (page && !page.isClosed()) await page.context().tracing.stop({ path: resolve(outputDirectory, 'trace.zip') }).catch(() => {});
    await application.evaluate(({ dialog }) => { if (globalThis.__toolboxMediaDialog) dialog.showMessageBox = globalThis.__toolboxMediaDialog.original; }).catch(() => {});
    await application.close();
  }
}
