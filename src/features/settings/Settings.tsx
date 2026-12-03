import { useEffect, useRef, useState, type ReactElement } from 'react';
import { Check, CircleAlert, Monitor, Moon, PanelTop, RefreshCw, Settings2, Sun } from 'lucide-react';
import type { AppInfo, AppSettings, SettingsPatch } from '../../../shared/contracts';
import { releaseTag } from '../../../shared/releaseTag.mjs';
import type { ThemeState, ThemePreference } from '../../hooks/useTheme';
import { BrandMark } from '../../components/BrandMark';
import { errorMessage } from '../../utils/format';
import styles from './Settings.module.css';

export interface SettingsProps { theme: ThemeState; appInfo: AppInfo | null }

const themes: Array<{ value: ThemePreference; title: string; description: string; icon: typeof Sun }> = [
  { value: 'light', title: '浅色', description: '暖白底色，绿色点缀', icon: Sun },
  { value: 'dark', title: '深色', description: '黑灰底色，柔和对比', icon: Moon },
  { value: 'system', title: '跟随系统', description: '随 Windows 外观切换', icon: Monitor },
];

export function Settings({ theme, appInfo }: SettingsProps): ReactElement {
  const [settings, setSettings] = useState<AppSettings | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);
  const alive = useRef(false);
  const inFlight = useRef(false);
  const revision = useRef(0);

  async function load(): Promise<void> {
    setLoading(true);
    setError('');
    const initialRevision = revision.current;
    try {
      if (!window.toolbox) throw new Error('软件设置需要在 Probe 桌面程序中使用。');
      const result = await window.toolbox.getSettings();
      if (alive.current && revision.current === initialRevision) setSettings(result);
    } catch (cause: unknown) { if (alive.current) setError(errorMessage(cause)); }
    finally { if (alive.current) setLoading(false); }
  }

  useEffect((): (() => void) => {
    alive.current = true;
    const unsubscribe = window.toolbox?.onSettingsChanged((next: AppSettings): void => {
      revision.current += 1;
      if (alive.current) setSettings(next);
    });
    void load();
    return (): void => { alive.current = false; unsubscribe?.(); };
  }, []);

  async function update(patch: SettingsPatch): Promise<void> {
    if (inFlight.current || !settings) return;
    inFlight.current = true;
    setSaving(true);
    setSaved(false);
    setError('');
    try {
      if (!window.toolbox) throw new Error('桌面接口不可用，请重新打开 Probe。');
      const result = await window.toolbox.updateSettings(patch);
      if (alive.current) { setSettings(result); setSaved(true); }
    } catch (cause: unknown) { if (alive.current) setError(`设置未保存：${errorMessage(cause)}`); }
    finally { inFlight.current = false; if (alive.current) setSaving(false); }
  }

  return <div className={styles.page} data-testid="settings-page">
    <section className={styles.section} aria-labelledby="appearance-heading">
      <header className={styles.sectionHeader}><span className={styles.sectionIcon}><Sun size={18} /></span><div><h2 id="appearance-heading">外观</h2><p>选择适合当前环境的主题，切换后立即生效。</p></div></header>
      <div className={styles.themeChoices} role="radiogroup" aria-label="设置外观主题">{themes.map(({ value, title, description, icon: Icon }): ReactElement =>
        <label key={value} className={`${styles.themeChoice} ${theme.preference === value ? styles.selected : ''}`}><input type="radio" name="settings-theme" value={value} checked={theme.preference === value} onChange={(): void => theme.setPreference(value)} data-testid={`settings-theme-${value}`} /><Icon size={21} /><strong>{title}</strong><span>{description}</span>{theme.preference === value && <Check className={styles.choiceCheck} size={14} />}</label>)}</div>
    </section>

    {error && <div className={styles.error} role="alert"><CircleAlert size={16} /><span>{error}</span>{!settings && <button type="button" onClick={(): void => { void load(); }} disabled={loading}><RefreshCw size={13} />重新读取</button>}</div>}
    {loading && !settings && <p className={styles.loading} role="status">正在读取软件设置…</p>}
    {settings && <>
      <section className={styles.section} aria-labelledby="window-heading">
        <header className={styles.sectionHeader}><span className={styles.sectionIcon}><Settings2 size={18} /></span><div><h2 id="window-heading">窗口与托盘</h2><p>托盘位于 Windows 任务栏右下角，部分图标会收纳在上拉箭头中。</p></div></header>
        <fieldset className={styles.settingRow} disabled={saving}><legend>点击关闭按钮时</legend><p>选择关闭窗口后，Probe 是否继续在后台运行。</p><div className={styles.options}>
          <label><input type="radio" name="close-action" checked={settings.closeAction === 'minimize'} onChange={(): void => { void update({ closeAction: 'minimize' }); }} data-testid="setting-close-minimize" /><span><strong>最小化到任务栏</strong><small>保留任务栏入口，不结束监测</small></span></label>
          <label><input type="radio" name="close-action" checked={settings.closeAction === 'exit'} onChange={(): void => { void update({ closeAction: 'exit' }); }} data-testid="setting-close-exit" /><span><strong>退出程序</strong><small>结束监测并关闭悬浮窗</small></span></label>
          <label><input type="radio" name="close-action" checked={settings.closeAction === 'tray'} onChange={(): void => { void update({ closeAction: 'tray' }); }} data-testid="setting-close-tray" /><span><strong>收起到系统托盘</strong><small>隐藏窗口，继续后台监测</small></span></label>
        </div></fieldset>
        <fieldset className={styles.settingRow} disabled={saving}><legend>点击最小化按钮时</legend><p>最小化不会退出程序。</p><div className={styles.options}>
          <label><input type="radio" name="minimize-action" checked={settings.minimizeAction === 'taskbar'} onChange={(): void => { void update({ minimizeAction: 'taskbar' }); }} data-testid="setting-minimize-taskbar" /><span><strong>最小化到任务栏</strong><small>保留任务栏窗口入口</small></span></label>
          <label><input type="radio" name="minimize-action" checked={settings.minimizeAction === 'tray'} onChange={(): void => { void update({ minimizeAction: 'tray' }); }} data-testid="setting-minimize-tray" /><span><strong>收起到系统托盘</strong><small>隐藏主窗口，减少任务栏占用</small></span></label>
        </div></fieldset>
        <div className={styles.tip}><CircleAlert size={15} /><p>收起到托盘后，监测仍会占用少量系统资源。要完全退出，请右键托盘中的 Probe 图标，选择「退出 Probe」。</p></div>
      </section>
      <section className={styles.section} aria-labelledby="widget-heading">
        <header className={styles.sectionHeader}><span className={styles.sectionIcon}><PanelTop size={18} /></span><div><h2 id="widget-heading">桌面悬浮监控</h2><p>在桌面实时查看 CPU、内存占用和可读取的硬件温度。</p></div></header>
        <div className={styles.toggleRow}><div><h3>显示悬浮窗</h3><p>可拖动调整位置，双击悬浮窗返回 Probe。</p></div><label className={styles.toggle}><input type="checkbox" checked={settings.widgetEnabled} disabled={saving} onChange={(event): void => { void update({ widgetEnabled: event.target.checked }); }} aria-label="显示桌面悬浮窗" data-testid="setting-widget-enabled" /><span aria-hidden="true" /></label></div>
        <div className={styles.toggleRow}><div><h3>悬浮窗始终置顶</h3><p>让悬浮窗显示在其他普通窗口上方。</p></div><label className={styles.toggle}><input type="checkbox" checked={settings.widgetAlwaysOnTop} disabled={saving} onChange={(event): void => { void update({ widgetAlwaysOnTop: event.target.checked }); }} aria-label="悬浮窗始终置顶" data-testid="setting-widget-top" /><span aria-hidden="true" /></label></div>
        <p className={styles.footnote}>温度以实际传感器读数为准；系统接口不可用时显示「—」，不会估算温度。</p>
      </section>
      <div className={styles.saveState} role="status">{saving ? <><RefreshCw size={14} className={styles.spinning} />正在保存…</> : saved ? <><Check size={14} />设置已保存，下次启动继续使用</> : <><Check size={14} />设置自动保存</>}</div>
    </>}
    <section className={styles.section} aria-labelledby="about-heading" data-testid="settings-about">
      <header className={styles.aboutHeader}><BrandMark size={44} /><div><h2 id="about-heading">关于 Probe {appInfo && <span>{releaseTag(appInfo.version)}</span>}</h2><p>Probe your hardware, code your system.<br />深入底层，看见真实。</p></div></header>
      <dl className={styles.aboutDetails}><div><dt>适用平台</dt><dd>Windows 10 / 11 · 64 位</dd></div><div><dt>工作方式</dt><dd>本机采集，网络诊断按需联网</dd></div><div><dt>运行模式</dt><dd>{appInfo ? appInfo.portable ? '便携模式' : '本地模式' : '正在读取…'}</dd></div><div><dt>数据目录</dt><dd>{appInfo?.dataPath ?? '正在读取…'}</dd></div></dl>
      <div className={styles.releaseNotes}><h3>版本功能</h3><ul>
        <li>查看<strong>硬件规格与配置评分</strong>，读取系统提供的 CPU、GPU 和磁盘温度。</li>
        <li>检查键鼠、屏幕、音视频和系统状态，将<strong>检测报告</strong>导出为 HTML 或 JSON。</li>
        <li>通过托盘管理程序，在<strong>桌面悬浮窗</strong>中查看 CPU、内存占用和温度。</li>
      </ul></div>
      <p className={styles.footnote}>检测结果取决于设备、驱动与系统权限。键鼠检测仅在你主动开始时记录应用内输入；屏幕和实体音视频质量需人工确认。</p>
    </section>
  </div>;
}
