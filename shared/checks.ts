import type { CheckModule, CheckStatus } from './contracts';

export const checkModules: ReadonlyArray<{ id: CheckModule; title: string }> = [
  { id: 'hardware', title: '硬件信息' }, { id: 'temperature', title: '温度监测' },
  { id: 'keyboard', title: '键盘检测' }, { id: 'mouse', title: '鼠标检测' },
  { id: 'screen', title: '屏幕检测' }, { id: 'speaker', title: '扬声器' },
  { id: 'microphone', title: '麦克风' }, { id: 'camera', title: '摄像头' },
  { id: 'network', title: '网络诊断' }, { id: 'devices', title: 'USB 与外接设备' },
  { id: 'resources', title: '资源占用' }, { id: 'events', title: '系统错误与异常设备' },
];

export const checkStatusLabels: Record<CheckStatus, string> = {
  passed: '检测通过', warning: '需关注', failed: '发现异常', manual: '待人工确认', unavailable: '无法检测',
};
