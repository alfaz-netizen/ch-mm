import type { PrivateShieldApi } from '../preload/shellPreload';

declare global {
  interface Window {
    privateShield: PrivateShieldApi;
  }
}

export {};
