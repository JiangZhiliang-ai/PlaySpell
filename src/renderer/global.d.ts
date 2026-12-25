import type { PlaySpellApi } from '../shared/contracts';

declare global {
  interface Window {
    playspell: PlaySpellApi;
  }
}

export {};
