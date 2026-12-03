import type { AppInfo, CheckSession, HardwareSnapshot, LiveSnapshot } from '../shared/contracts';
import { checkModules, checkStatusLabels } from '../shared/checks';
import { releaseTag } from '../shared/releaseTag.mjs';

export interface ReportData { generatedAt: string; app: Pick<AppInfo, 'version' | 'platform' | 'portable'>; session: CheckSession; hardware: HardwareSnapshot; live: LiveSnapshot }

export function escapeHtml(value: string | number): string {
  return String(value).replace(/[&<>"']/g, (character: string): string => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character] ?? character);
}

function time(value: string): string {
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? '未知时间' : parsed.toLocaleString('zh-CN', { hour12: false });
}

export function renderHtmlReport(data: ReportData): string {
  const e = escapeHtml;
  const resultRows = checkModules.map((module): string => {
    const results = data.session.results.filter((result): boolean => result.module === module.id);
    return results.length ? results.map((result): string => `<article class="result ${e(result.status)}"><div class="row"><h3>${e(result.title)}</h3><span class="badge">${e(checkStatusLabels[result.status])}</span></div><p>${e(result.summary)}</p><ul>${result.details.map((detail: string): string => `<li>${e(detail)}</li>`).join('')}</ul><small>${e(module.title)} · ${result.source === 'manual' ? '人工记录' : '自动采集'} · ${e(time(result.observedAt))}</small></article>`).join('')
      : `<article class="result pending"><div class="row"><h3>${e(module.title)}</h3><span class="badge">未检测</span></div><p>本次会话尚未记录此项结果。</p></article>`;
  }).join('');
  const hardware = data.hardware.groups.map((group): string => `<section class="hardware"><h3>${e(group.title)}</h3><p>${e(group.summary)}</p>${group.error ? `<p class="warning">${e(group.error)}</p>` : ''}${rows(group.rows)}${(group.sections ?? []).map((section): string => `<h4>${e(section.title)}</h4>${section.summary ? `<p>${e(section.summary)}</p>` : ''}${rows(section.rows)}`).join('')}</section>`).join('');
  const assessment = renderAssessment(data.hardware.assessment);
  const recorded = new Set(data.session.results.map((result): string => result.module)).size;
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:; base-uri 'none'; form-action 'none'"><title>Probe电脑检测报告</title><style>
  :root{--text:#232c2a;--secondary:#52615c;--muted:#6d7772;--line:#dadeda;--accent:#176e5b;--accent-soft:#eaf1ed;--surface:#fffefb;--surface-muted:#f3f4ef;--canvas:#f5f5f0;--warning:#94651e;--warning-soft:#f7f1e6;--danger:#a84639;--danger-soft:#f8ece8;--font-display:Georgia,Cambria,'Noto Serif SC','Source Han Serif SC',SimSun,serif;--font-ui:'Segoe UI','Microsoft YaHei UI','Microsoft YaHei',sans-serif;--font-data:Consolas,'Cascadia Mono','Segoe UI','Microsoft YaHei UI',sans-serif}
  *{box-sizing:border-box}body{margin:0;background:var(--canvas);color:var(--text);font:14px/1.8 var(--font-ui);font-variant-numeric:tabular-nums}main{max-width:1100px;margin:auto;padding:48px 32px}header{border-bottom:2px solid var(--accent);padding-bottom:28px}h1{font:400 32px/1.4 var(--font-display);letter-spacing:-.6px;margin:0}h2{font:400 26px/1.5 var(--font-display);letter-spacing:-.3px;margin:36px 0 18px}h3{font-size:15px;font-weight:600;line-height:1.6;margin:0}h4{font-size:13px;font-weight:600;margin:24px 0 10px}p{margin:9px 0;color:var(--secondary);font-size:13px}small{color:var(--muted);font-size:12px;line-height:1.8}.meta,.note{padding:18px 20px;border:1px solid var(--line);background:var(--surface-muted);border-radius:8px;margin-top:20px;font-size:13px}.meta{font-family:var(--font-data)}.note{color:var(--secondary);border-left:3px solid var(--accent);background:var(--accent-soft)}.grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:16px}.result,.hardware{background:var(--surface);border:1px solid var(--line);border-radius:10px;padding:22px;break-inside:avoid;overflow-wrap:anywhere}.hardware{margin-bottom:16px}.row{display:flex;justify-content:space-between;gap:12px;align-items:center}.badge{font-size:12px;white-space:nowrap;background:var(--accent-soft);color:var(--accent);padding:4px 9px;border-radius:4px;line-height:1.6}.warning .badge,.manual .badge{color:var(--warning);background:var(--warning-soft)}.failed .badge{color:var(--danger);background:var(--danger-soft)}.pending .badge,.unavailable .badge{background:var(--surface-muted);color:var(--muted)}ul{padding-left:19px;margin:14px 0;font-size:13px;color:var(--secondary)}li{margin:5px 0}table{width:100%;border-collapse:collapse;table-layout:fixed;font-size:13px;background:var(--surface)}td{padding:11px 14px;border-bottom:1px solid var(--line);vertical-align:top;overflow-wrap:anywhere}td:first-child{width:32%;color:var(--secondary)}td:last-child{font-family:var(--font-data);color:var(--text)}tr:last-child td{border-bottom-color:transparent}footer{font-size:12px;color:var(--muted);border-top:1px solid var(--line);padding-top:22px;margin-top:32px}@media(max-width:700px){.grid{grid-template-columns:1fr}main{padding:24px 16px}.row{align-items:flex-start}}@media print{body{background:white}main{max-width:none;padding:0}.result,.hardware{box-shadow:none}.grid{display:block}.result{margin-bottom:12px}h2{break-after:avoid}header{break-after:avoid}}
  </style></head><body><main><header><h1>Probe电脑检测报告</h1><p>Probe your hardware, code your system. 深入底层，看见真实。</p><p>生成时间：${e(time(data.generatedAt))} · ${e(releaseTag(data.app.version))}</p><div class="meta">电脑：${e(data.hardware.hostname)}<br>系统：${e(data.hardware.osLabel)}<br>本次检测开始：${e(time(data.session.startedAt))} · 已记录 ${recorded} / ${checkModules.length} 类检测</div></header><div class="note">本报告记录当前电脑的采集结果和人工反馈，未检测项目单独标记。信息读取成功不等于硬件已通过完整验机；系统事件仅作为排障线索。报告可能包含本机名称、网络地址、设备标识或日志内容，分享前请检查。</div><h2>统一检测结果</h2><div class="grid">${resultRows}</div>${assessment}<h2>当前温度读数</h2><p>采集时间：${e(time(data.live.capturedAt))}。无读数表示系统或驱动未提供。</p>${rows(data.live.sensors.map((sensor): {label:string;value:string} => ({label:sensor.label,value:sensor.celsius === null ? '无可用读数' : `${sensor.celsius} °C · ${sensor.source}`})))}<h2>详细硬件信息</h2><p>采集时间：${e(time(data.hardware.capturedAt))}</p>${hardware}<footer>Probe · 本地生成，无外部脚本或资源。再次打开程序会开始新的检测会话，请保留报告用于对比。</footer></main></body></html>`;
}

function renderAssessment(assessment: ReportData['hardware']['assessment']): string {
  if (!assessment) return '';
  const scoreRows = assessment.scoreItems.map((item): { label: string; value: string } => ({ label: `${item.label} · ${item.detail}`, value: item.score === null ? '未评级' : `${item.score} 分 · ${item.grade} · ${item.level}` }));
  return `<h2>配置评分</h2><article class="result"><div class="row"><h3>电脑配置总分</h3><span class="badge">${assessment.totalScore === null ? '未评级' : `${assessment.totalScore} 分 · ${assessment.totalGrade} · ${assessment.totalLevel}`}</span></div>${rows(scoreRows)}</article><div class="note">${escapeHtml(assessment.note)}</div>`;
}

function rows(values: ReadonlyArray<{ label: string; value: string }>): string {
  return `<table><tbody>${values.map((row): string => `<tr><td>${escapeHtml(row.label)}</td><td>${escapeHtml(row.value)}</td></tr>`).join('')}</tbody></table>`;
}
