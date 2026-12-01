import { createRoot } from 'react-dom/client';
import { App } from '../../src/renderer/App.js';
import { ActionFeedbackProvider } from '../../src/renderer/action-feedback.js';
import { DesktopWindow } from '../../src/renderer/desktop-window.js';
import { rendererOperations } from './operations.js';
import '../../src/renderer/styles.css';

window.swcc = rendererOperations();
window.swccWindow = {
  platform: window.rendererPlatform,
  getState: async () => ({ ok: true, value: {
    platform: window.rendererPlatform, maximized: false, fullScreen: false, focused: false,
  } }),
  onStateChanged: () => () => {},
  minimize: async () => { throw new Error('Native window behavior belongs in desktop tests.'); },
  toggleMaximize: async () => { throw new Error('Native window behavior belongs in desktop tests.'); },
  close: async () => { throw new Error('Native window behavior belongs in desktop tests.'); },
};
createRoot(document.getElementById('root')!).render(
  <ActionFeedbackProvider><DesktopWindow operations={window.swccWindow}>
    <App operations={window.swcc} />
  </DesktopWindow></ActionFeedbackProvider>,
);
