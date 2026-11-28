import type { Result } from './application.js';

export interface WindowState {
  platform: NodeJS.Platform;
  maximized: boolean;
  fullScreen: boolean;
  focused: boolean;
}

export interface WindowOperations {
  readonly platform: NodeJS.Platform;
  getState(): Promise<Result<WindowState>>;
  minimize(): Promise<Result<null>>;
  toggleMaximize(): Promise<Result<WindowState>>;
  close(): Promise<Result<null>>;
  onStateChanged(handler: (state: WindowState) => void): () => void;
}
