import { describe, expect, it } from 'vitest';
import { CheckStore, isCheckInput } from '../electron/checks';
import { escapeHtml, renderHtmlReport, type ReportData } from '../electron/report';
import type { CheckInput } from '../shared/contracts';

const input: CheckInput = { id: 'screen-observation', module: 'screen', title: '屏幕观察', status: 'manual', summary: '已显示图案', details: ['需要用户观察实体屏幕'], source: 'automatic' };

describe('统一检测结果', (): void => {
  it('验证枚举、长度和危险属性，而不信任渲染进程参数', (): void => {
    expect(isCheckInput(input)).toBe(true);
    for (const invalid of [null, {}, { ...input, status: 'constructor' }, { ...input, module: 'repair' }, { ...input, id: '../report' }, { ...input, details: [2] }, { ...input, summary: 'x'.repeat(2001) }]) expect(isCheckInput(invalid)).toBe(false);
  });
  it('同项更新不累积，读写都复制数据，清空建立新会话', (): void => {
    const store = new CheckStore();
    store.record(input);
    input.details.push('已记录');
    expect(store.read().results[0]?.details).toHaveLength(1);
    store.record({ ...input, status: 'passed', source: 'manual' });
    const snapshot = store.read();
    expect(snapshot.results).toHaveLength(1);
    snapshot.results[0]?.details.push('外部修改');
    expect(store.read().results[0]?.details).not.toContain('外部修改');
    expect(store.clear().results).toHaveLength(0);
  });
});

describe('离线 HTML 报告', (): void => {
  it('完整转义文本并保留未检测与人工反馈，禁止脚本和外部资源', (): void => {
    const store = new CheckStore();
    store.record({ ...input, title: '<img src=x onerror=alert(1)>', details: ['<script>bad()</script>'] });
    const data: ReportData = { generatedAt: new Date().toISOString(), app: { version: '1.0.0', platform: 'win32', portable: true }, session: store.read(), hardware: { capturedAt: '', hostname: '测试&主机', osLabel: 'Windows', cpuLabel: '', gpuLabel: '', totalMemory: 0, warnings: [], groups: [{ id: 'cpu', title: '处理器', summary: '测试值', rows: [{ label: '型号', value: 'A < B' }] }] }, live: { capturedAt: '', cpuLoad: null, memoryUsed: 0, memoryTotal: 0, uptime: 0, sensors: [{ id: 'cpu', label: 'CPU', celsius: null, kind: 'cpu', source: '系统' }], warnings: [] } };
    const html = renderHtmlReport(data);
    expect(html).toContain('&lt;img src=x onerror=alert(1)&gt;');
    expect(html).not.toContain('<script>');
    expect(html).toContain("default-src 'none'");
    expect(html).toContain(' · v1.0</p>');
    expect(html).toContain('未检测');
    expect(html).toContain('待人工确认');
    expect(html).toContain('无可用读数');
    expect(html).toContain('A &lt; B');
    expect(escapeHtml('\'"<&>')).toBe('&#39;&quot;&lt;&amp;&gt;');
  });
});
