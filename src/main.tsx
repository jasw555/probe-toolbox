import React from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import './styles/global.css';
import { initializeTheme } from './hooks/useTheme';
import { DesktopWidget } from './features/widget/DesktopWidget';
import { TrayMenu } from './features/tray/TrayMenu';

const widget = new URLSearchParams(window.location.search).get('widget') === '1';
const tray = new URLSearchParams(window.location.search).get('tray') === '1';
if (widget || tray) document.documentElement.dataset.surface = tray ? 'tray' : 'widget';
initializeTheme();
const root = document.getElementById('root');
if (!root) throw new Error('无法找到应用挂载节点');
createRoot(root).render(<React.StrictMode>{tray ? <TrayMenu /> : widget ? <DesktopWidget /> : <App />}</React.StrictMode>);
