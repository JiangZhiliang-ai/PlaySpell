import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { BRAND } from '../shared/brand.js';

describe('desktop brand', () => {
  it('keeps packaging metadata synchronized with the shared brand', () => {
    const manifest = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8'));
    expect(manifest).toMatchObject({
      name: 'playspell',
      version: BRAND.version,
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

it('points first-time users to the current installer and both setup options', () => {
  const tag = 'v' + BRAND.version;
  const download = 'https://github.com/JiangZhiliang-ai/PlaySpell/releases/download/' + tag
    + '/PlaySpell-' + BRAND.version + '-arm64.dmg';
  for (const path of ['README.md', 'README.en.md', 'docs/QUICKSTART.md', 'docs/FAQ.md', 'docs/RELEASE.md', 'docs/CHANGELOG.md']) {
    const page = readFileSync(new URL('../../' + path, import.meta.url), 'utf8');
    const latest = path === 'docs/CHANGELOG.md' ? page.split(/^## v/mu)[1] : page;
    const installers = latest.match(/https:\/\/[^\s)]+\.dmg\b/gu);
    expect([...new Set(installers)], path).toEqual([download]);
    expect(latest, path).toContain('ChatGPT');
    expect(latest, path).toMatch(/API Key/iu);
    if (path !== 'README.en.md') {
      expect(latest, path).toContain('实验性');
      expect(latest, path).toContain('未实测');
      expect(latest, path).toContain('图像 API');
    }
  }
});
