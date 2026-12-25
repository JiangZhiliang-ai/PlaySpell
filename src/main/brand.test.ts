import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { BRAND } from '../shared/brand.js';

describe('desktop brand', () => {
  it('keeps packaging metadata synchronized with the shared brand', () => {
    const manifest = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8'));
    expect(manifest).toMatchObject({
      name: 'playspell',
      description: BRAND.about.description,
      author: BRAND.maintainer,
      build: {
        appId: BRAND.appId,
        productName: BRAND.productName,
        mac: { icon: 'build/icon.icns' },
        dmg: { title: BRAND.productName + ' ${version}' },
      },
    });
  });

  it('uses the PlaySpell install identity and on-disk data directory', () => {
    expect(BRAND.appId).toBe('ai.playspell.desktop');
    expect(BRAND.dataDirectoryDisplayName).toBe('PlaySpell');
  });
});
