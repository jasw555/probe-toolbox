import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { mkdir, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import si from 'systeminformation';

const root = resolve(import.meta.dirname, '..');
const output = resolve(root, process.env.TOOLBOX_TEST_OUTPUT ?? 'test-results/temperature');
await mkdir(output, { recursive: true });
const modulePath = resolve(output, 'temperature-service.cjs');
await build({
  stdin: { contents: "export { createHardwareService } from './electron/hardware'; export { readWindowsTemperature } from './electron/windowsTemperature'; export { queryWindows } from './electron/diagnostics/runtime';", resolveDir: root },
  outfile: modulePath, bundle: true, platform: 'node', format: 'cjs', target: 'node22', external: ['systeminformation'],
});
const { createHardwareService, readWindowsTemperature, queryWindows } = createRequire(import.meta.url)(modulePath);
const [cpu, graphics, disks, windows, administrator] = await Promise.all([
  si.cpuTemperature(), si.graphics(), si.diskLayout(), readWindowsTemperature(),
  queryWindows("$identity=[Security.Principal.WindowsIdentity]::GetCurrent(); $principal=[Security.Principal.WindowsPrincipal]::new($identity); $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator) | ConvertTo-Json -Compress"),
]);
const service = createHardwareService();
let revised = await service.getLive();
// 首轮有超时降级时继续等待原任务结束，再验证下一轮，不叠加未完成的系统任务。
if (revised.warnings.some((message) => message.includes('超时'))) {
  await new Promise((settle) => setTimeout(settle, 4500));
  revised = await service.getLive();
}
assert.ok(revised.memoryTotal > 0);
assert.ok(revised.sensors.every((sensor) => sensor.celsius === null || (sensor.celsius > 0 && sensor.celsius <= 200)));
assert.ok(!revised.sensors.some((sensor) => /Virtual Display Adapter|OrayIddDriver/i.test(sensor.label)));
const summary = {
  passed: true, capturedAt: new Date().toISOString(), administrator,
  baseline: { cpu, graphics: graphics.controllers.map((card) => ({ model: card.model, vendor: card.vendor, temperature: card.temperatureGpu ?? null })),
    disks: disks.map((disk) => ({ name: disk.name, interfaceType: disk.interfaceType, temperature: disk.temperature })) },
  windowsInterfaces: { cpuSensors: windows.cpuSensors, cpuReason: windows.cpuReason, disks: windows.disks.map(({ serial: _serial, ...disk }) => disk), diskReason: windows.diskReason },
  revised: { cpuLoad: revised.cpuLoad, sensors: revised.sensors, warnings: revised.warnings },
  limitations: ['本脚本不提权、不加载驱动，不改 Windows 设置。', '无读数只表示当前查询、权限或提供器未返回温度，不证明笔记本硬件不支持。'],
  references: ['https://learn.microsoft.com/en-us/powershell/module/storage/get-storagereliabilitycounter?view=windowsserver2025-ps'],
};
await writeFile(resolve(output, 'summary.json'), `${JSON.stringify(summary, null, 2)}\n`, 'utf8');
console.log(JSON.stringify(summary, null, 2));
