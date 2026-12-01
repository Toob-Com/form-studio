import type { TtmDesktopApi } from '../../electron/preload';

declare global {
  interface Window {
    ttmApi?: TtmDesktopApi;
  }
}

export {};
