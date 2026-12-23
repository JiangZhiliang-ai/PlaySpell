import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { exampleManifest, deliveryPreflight } from './deliveryPreflight.js';
import { PreviewServer } from './previewServer.js';
import { buildExperiencePlaytestContract } from './gameHarness.js';
import { parseGameplayPlaytestManifest, readGameplayPlaytestManifest } from './gameplayExperienceEvaluator.js';

it('offers the provisional preview only for a valid Web production build and manifest', async () => {
  const root = await mkdtemp(join(tmpdir(), 'playspell-early-'));
  const preview = new PreviewServer();
  let announced = 0;
  const ready = () => { announced++; };
  try {
    await mkdir(join(root, '.playspell'));
    await writeFile(join(root, 'index.html'), 'source');
    const path = join(root, '.playspell/playtest.json');
    await writeFile(path, JSON.stringify(exampleManifest()));
    expect(await deliveryPreflight(root, 'web', ready)).toBeNull();
    expect(announced).toBe(0);
    const source = preview.start('early', root, { directory: 'dist', sourceFallback: true });
    const production = preview.start('early', root, { directory: 'dist', sourceFallback: false });
    await expect(production).rejects.toThrow();
    expect(await (await fetch(await source)).text()).toBe('source');
    await mkdir(join(root, 'dist'));
    await writeFile(join(root, 'dist/index.html'), '<main>built</main>');
    await writeFile(path, '{}');
    expect(await deliveryPreflight(root, 'web', ready)).toMatchObject({ kind: 'configure' });
    expect(announced).toBe(0);
    await writeFile(path, JSON.stringify(exampleManifest()));
    expect(await deliveryPreflight(root, 'web', ready)).toBeNull();
    expect(announced).toBe(1);
    const options = { directory: 'dist', sourceFallback: false, sourceAssetOverlay: false };
    const url = await preview.start('early', root, options);
    expect(await (await fetch(url)).text()).toBe('<main>built</main>');
    expect(await preview.start('early', root, options)).toBe(url);
  } finally {
    await preview.stopAll();
    await rm(root, { recursive: true, force: true });
  }
});

it('includes an executable example and only supplements missing comparisons in memory', async () => {
  const root = await mkdtemp(join(tmpdir(), 'playspell-config-'));
  try {
    const manifest = exampleManifest();
    expect(buildExperiencePlaytestContract()).toContain(JSON.stringify(manifest));
    expect(parseGameplayPlaytestManifest(manifest).journey).toHaveLength(7);
    await mkdir(join(root,'dist'));
    await mkdir(join(root,'.playspell'));
    await writeFile(join(root,'dist/index.html'),'<main>game</main>');
    const path = join(root,'.playspell/playtest.json');
    manifest.journey[1].observe = [];
    manifest.journey[2].observe = [{kind:'screen-change',description:'prior',baselineStepId:'ready'}];
    const raw = JSON.stringify(manifest);
    await writeFile(path, raw);
    const normalized = await readGameplayPlaytestManifest(root);
    expect(normalized.journey[1].observe[0].baselineStepId).toBe('ready');
    expect(normalized.journey[2].observe.map(o=>o.baselineStepId)).toEqual(['ready','begin']);
    expect(await readFile(path,'utf8')).toBe(raw);
    expect(await deliveryPreflight(root,'web')).toBeNull();
    await writeFile(path,raw.replace('"id":"ready"', '"id":"launch"'));
    expect(await deliveryPreflight(root,'web')).toMatchObject({kind:'configure',detail:expect.stringContaining('step-0')});
    await writeFile(path,raw.replace('"kind":"canvas-not-blank"', '"kind":"element-visible","value":"button:hover"'));
    expect(await deliveryPreflight(root,'web')).toMatchObject({kind:'configure',detail:expect.stringContaining('#start')});
  } finally {
    await rm(root,{recursive:true,force:true});
  }
});
