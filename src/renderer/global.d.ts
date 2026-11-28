import type { DesktopOperations } from '../shared/application.js';
import type { WindowOperations } from '../shared/window-chrome.js';

declare global {
  interface Window { swcc: DesktopOperations; swccWindow: WindowOperations }
}
