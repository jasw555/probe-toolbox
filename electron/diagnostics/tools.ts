import { spawn } from 'node:child_process';
import type { SystemTool, SystemToolId } from '../../shared/contracts';
import { systemExecutable } from './runtime';

interface ToolCommand { executable: string; args: string[] }
interface ToolDefinition extends SystemTool { command: ToolCommand }

const definitions: ToolDefinition[] = [
  { id: 'controlPanel', title: '控制面板', description: '打开 Windows 传统设置入口', category: 'system', command: { executable: 'control.exe', args: [] } },
  { id: 'taskManager', title: '任务管理器', description: '查看进程、性能与启动项', category: 'system', command: { executable: 'Taskmgr.exe', args: [] } },
  { id: 'deviceManager', title: '设备管理器', description: '查看设备状态与驱动', category: 'device', command: { executable: 'mmc.exe', args: ['devmgmt.msc'] } },
  { id: 'diskManagement', title: '磁盘管理', description: '查看磁盘和分区，部分操作需要管理员权限', category: 'device', command: { executable: 'mmc.exe', args: ['diskmgmt.msc'] } },
  { id: 'eventViewer', title: '事件查看器', description: '查看 Windows 系统与应用日志', category: 'system', command: { executable: 'mmc.exe', args: ['eventvwr.msc'] } },
  { id: 'systemInformation', title: '系统信息', description: '打开 Windows 系统信息详情', category: 'system', command: { executable: 'msinfo32.exe', args: [] } },
  { id: 'resourceMonitor', title: '资源监视器', description: '查看进程、磁盘、网络与内存活动', category: 'system', command: { executable: 'resmon.exe', args: [] } },
  { id: 'networkConnections', title: '网络连接', description: '查看网络适配器与连接属性', category: 'settings', command: { executable: 'control.exe', args: ['ncpa.cpl'] } },
  { id: 'soundSettings', title: '声音设置', description: '打开播放与录音设备设置', category: 'settings', command: { executable: 'control.exe', args: ['mmsys.cpl'] } },
  { id: 'displaySettings', title: '显示设置', description: '打开分辨率与显示器设置', category: 'settings', command: { executable: 'explorer.exe', args: ['ms-settings:display'] } },
  { id: 'windowsUpdate', title: 'Windows 更新', description: '查看 Windows 更新设置', category: 'settings', command: { executable: 'explorer.exe', args: ['ms-settings:windowsupdate'] } },
  { id: 'programsAndFeatures', title: '程序和功能', description: '查看已安装程序与卸载入口', category: 'settings', command: { executable: 'control.exe', args: ['appwiz.cpl'] } },
  { id: 'powerOptions', title: '电源选项', description: '查看 Windows 电源计划', category: 'settings', command: { executable: 'control.exe', args: ['powercfg.cpl'] } },
];

export function listSystemTools(): SystemTool[] {
  return definitions.map((item: ToolDefinition): SystemTool => ({ id: item.id, title: item.title, description: item.description, category: item.category }));
}

export function resolveToolCommand(id: unknown): ToolCommand {
  const item = definitions.find((tool: ToolDefinition): boolean => typeof id === 'string' && tool.id === id);
  if (!item) throw new Error('不支持的系统工具');
  const file = item.command.executable === 'explorer.exe' ? systemExecutable('..\\explorer.exe') : systemExecutable(item.command.executable);
  return { executable: file, args: item.command.args.map((arg: string): string => arg.endsWith('.msc') ? systemExecutable(arg) : arg) };
}

export async function openSystemTool(id: SystemToolId): Promise<{ opened: boolean }> {
  const command = resolveToolCommand(id);
  if (process.platform !== 'win32') return { opened: false };
  return new Promise((resolve): void => {
    const child = spawn(command.executable, command.args, { shell: false, detached: true, stdio: 'ignore', windowsHide: false });
    child.once('error', (): void => { resolve({ opened: false }); });
    child.once('spawn', (): void => { child.unref(); resolve({ opened: true }); });
  });
}
