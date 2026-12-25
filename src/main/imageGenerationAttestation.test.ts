import { createHash } from 'node:crypto';
import { copyFile, mkdtemp, mkdir, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { tmpdir } from 'node:os';
import { afterEach, describe, expect, it } from 'vitest';
import { PNG } from 'pngjs';
import { AssetPlanStore } from './assetPlanStore.js';
import { AssetStore } from './assetStore.js';
import { ImageGenerationAttestationStore } from './imageGenerationAttestation.js';

const roots: string[] = [];
const IMAGE = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, 1, 2, 3, 4]);
const AUDIO = Buffer.from([73, 68, 51, 4, 0, 0, 0, 0, 0, 4, 1, 2, 3, 4]);

afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

describe('ImageGenerationAttestationStore', () => {
  it('rejects a forged public provider when the host has not attested the image', async () => {
    const fixture = await makeFixture();
    const store = new ImageGenerationAttestationStore(fixture.ledger);
    await store.init();
    await writeFile(join(fixture.root, 'src/main.js'), `const hero = '/assets/images/hero.png';\n`);

    await expect(store.verify({
      projectId: 'project-1',
      root: fixture.root,
      assets: [{ ...fixture.asset, provider: 'codex-imagegen' }],
    })).resolves.toEqual({ ok: false, reason: 'missing-attestation' });
  });

  it('persists a host attestation and requires a byte-matched production reference', async () => {
    const fixture = await makeFixture();
    const first = new ImageGenerationAttestationStore(fixture.ledger);
    await first.init();
    await first.record({
      projectId: 'project-1',
      relativePath: fixture.asset.relativePath,
      sha256: fixture.asset.sha256,
    });
    await writeFile(
      join(fixture.root, 'src/main.js'),
      `const hero = new Image(); hero.src = '/assets/images/hero.png';\n`,
    );

    const reloaded = new ImageGenerationAttestationStore(fixture.ledger);
    await reloaded.init();
    await expect(reloaded.verify({
      projectId: 'project-1',
      root: fixture.root,
      assets: [fixture.asset],
    })).resolves.toMatchObject({
      ok: true,
      asset: { relativePath: 'public/assets/images/hero.png', sha256: fixture.asset.sha256 },
      referencedBy: 'src/main.js',
    });

    const ledger = JSON.parse(await readFile(fixture.ledger, 'utf8')) as {
      attestations: Array<Record<string, unknown>>;
    };
    expect(ledger.attestations).toMatchObject([{
      projectId: 'project-1',
      relativePath: 'public/assets/images/hero.png',
      sha256: fixture.asset.sha256,
    }]);
  });

  it('re-attests a renamed copy hidden by manifest deduplication and reconciles its plan', async () => {
    const { root, ledger } = await makeFixture();
    const projectId = 'project-1';
    const sourcePath = join(dirname(ledger), 'exec-123.png');
    const assetStore = new AssetStore();
    const store = new ImageGenerationAttestationStore(ledger);
    const plans = new AssetPlanStore(join(dirname(ledger), 'plans.json'));
    await plans.init();
    await plans.upsert({ projectId, id: 'gem', name: 'Gem', kind: 'image', prompt: 'Cyan gem' });
    await writeFile(sourcePath, Buffer.concat([IMAGE, Buffer.from([5])]));
    const original = await assetStore.ingestGeneratedImage({ projectId, root, sourcePath });
    const provider = 'api:openai-image:trusted';
    await store.record({ projectId, relativePath: original.relativePath, sha256: original.sha256, provider });
    await plans.generated(projectId, 'gem', original, 'configured-api');
    const relativePath = 'public/assets/images/gem.png';
    await copyFile(join(root, original.relativePath), join(root, relativePath));
    await writeFile(join(root, 'src/main.js'), 'gem.src = "/assets/images/gem.png";');
    const assets = await assetStore.list(projectId, root);
    expect(assets.some((asset) => asset.relativePath === relativePath)).toBe(false);
    const result = { ok: true, asset: { relativePath, sha256: original.sha256, provider }, referencedBy: 'src/main.js' };
    await expect(store.verify({ projectId, root, assets })).resolves.toEqual(result);
    await expect(plans.reconcile(projectId, root, assets)).resolves.toMatchObject([
      { status: 'ready', relativePath, referencedBy: 'src/main.js' },
    ]);
    await rm(join(root, original.relativePath));
    const renamed = await assetStore.list(projectId, root);
    await expect(new ImageGenerationAttestationStore(ledger).verify({
      projectId, root, assets: renamed,
    })).resolves.toEqual(result);
    await expect(plans.reconcile(projectId, root, renamed)).resolves.toMatchObject([{ status: 'ready', relativePath }]);
    expect(JSON.parse(await readFile(ledger, 'utf8')).attestations).toMatchObject([
      { relativePath: original.relativePath }, { projectId, relativePath, provider, sha256: original.sha256 },
    ]);
  });

  it('rejects an actual resized PNG even when the manifest claims the original hash', async () => {
    const { root, ledger, asset } = await makeFixture();
    const projectId = 'project-1';
    const store = new ImageGenerationAttestationStore(ledger);
    const solidPng = (size: number) => PNG.sync.write({
      width: size, height: size, data: Buffer.alloc(size * size * 4, 255),
    });
    const original = solidPng(16);
    const scaled = solidPng(8);
    const sha256 = createHash('sha256').update(original).digest('hex');
    await store.record({ projectId, relativePath: asset.relativePath, sha256 });
    await writeFile(join(root, asset.relativePath), scaled);
    await writeFile(join(root, 'src/main.js'), 'hero.src = "/assets/images/hero.png";');
    await expect(store.verify({
      projectId, root, assets: [{ ...asset, sha256, size: original.length }],
    })).resolves.toEqual({ ok: false, reason: 'asset-mismatch' });
    expect(JSON.parse(await readFile(ledger, 'utf8')).attestations).toHaveLength(1);
  });

  it('uses only the referenced second image, even under a new build path', async () => {
    const { root, ledger, asset } = await makeFixture();
    const projectId = 'project-1';
    const store = new ImageGenerationAttestationStore(ledger);
    await store.record({ projectId, relativePath: asset.relativePath, sha256: asset.sha256 });
    const bytes = Buffer.concat([IMAGE, Buffer.from([42])]);
    const sha256 = createHash('sha256').update(bytes).digest('hex');
    const relativePath = 'dist/textures/energy-123.png';
    await store.record({ projectId, relativePath: 'public/assets/images/exec-2.png', sha256 });
    await mkdir(join(root, 'dist/textures'), { recursive: true });
    await writeFile(join(root, relativePath), bytes);
    await writeFile(join(root, 'dist/index.js'), '// /assets/images/hero.png\nicon.src="/textures/energy-123.png?v=1";');
    await expect(store.verify({ projectId, root, assets: [asset] })).resolves.toMatchObject({
      ok: true, asset: { relativePath, sha256 }, referencedBy: 'dist/index.js',
    });
    await writeFile(join(root, relativePath), Buffer.concat([IMAGE, Buffer.from([43])]));
    await expect(store.verify({ projectId, root, assets: [asset] })).resolves.toEqual({
      ok: false, reason: 'missing-production-reference', candidatePaths: [asset.relativePath],
    });
  });

  it('recovers a moved image by hash alone from managed outputs, never from an unrelated file', async () => {
    const { root, ledger, asset } = await makeFixture();
    const projectId = 'project-1';
    const generatedImagesRoot = join(dirname(ledger), 'generated_images');
    const store = new ImageGenerationAttestationStore(ledger);
    await mkdir(join(generatedImagesRoot, 'thread'), { recursive: true });
    const managed = join(generatedImagesRoot, 'thread/exec-123.png');
    await writeFile(managed, Buffer.from(IMAGE).reverse());
    await writeFile(join(root, 'src/main.js'), 'hero.src = "/assets/images/hero.png";');
    const input = { projectId, root, generatedImagesRoot, assets: [asset] };
    await expect(store.verify(input)).resolves.toEqual({ ok: false, reason: 'missing-attestation' });
    await writeFile(managed, IMAGE);
    await expect(store.verify(input)).resolves.toMatchObject({
      ok: true, asset: { relativePath: asset.relativePath, provider: 'codex-imagegen' },
    });
    await expect(store.bootstrapFromManagedOutputs(input)).resolves.toBe(0);
  });

  it('checks the entire filename including spaces and parentheses, never its trusted prefix', async () => {
    const { root, ledger, asset } = await makeFixture();
    const projectId = 'project-1';
    const store = new ImageGenerationAttestationStore(ledger);
    await store.record({ projectId, relativePath: asset.relativePath, sha256: asset.sha256 });
    const relativePath = 'public/assets/images/hero.png (small).png';
    await writeFile(join(root, relativePath), Buffer.concat([IMAGE, Buffer.from([1])]));
    await writeFile(join(root, 'src/main.js'), 'hero.src = "/assets/images/hero.png (small).png";');
    const verify = () => store.verify({ projectId, root, assets: [asset] });
    await expect(verify()).resolves.toMatchObject({ ok: false, reason: 'missing-production-reference' });
    await writeFile(join(root, relativePath), IMAGE);
    await expect(verify()).resolves.toMatchObject({ ok: true, asset: { relativePath } });
    await writeFile(join(root, 'src/main.js'), 'hero.src = "/assets/images/hero.png%20(small).png";');
    await expect(verify()).resolves.toMatchObject({ ok: true, asset: { relativePath } });
  });

  it('does not trust another project, a path prefix, or a symlink to identical bytes', async () => {
    const { root, ledger, asset } = await makeFixture();
    const projectId = 'project-1';
    const store = new ImageGenerationAttestationStore(ledger);
    await store.record({ projectId, relativePath: asset.relativePath, sha256: asset.sha256 });
    await writeFile(join(root, 'src/main.js'), 'hero.src = "/assets/images/hero.png";');
    await expect(store.verify({ projectId: 'other', root, assets: [asset] })).resolves.toEqual({
      ok: false, reason: 'missing-attestation',
    });
    await symlink(join(root, asset.relativePath), join(root, 'public/assets/images/link.png'));
    await writeFile(join(root, 'src/main.js'), 'a.src="/assets/images/hero.png.bak"; b.src="/assets/images/link.png";');
    await expect(store.verify({ projectId, root, assets: [asset] })).resolves.toEqual({
      ok: false, reason: 'missing-production-reference', candidatePaths: [asset.relativePath],
    });
  });

  it('accepts an externally generated image only after Main records its provider attestation', async () => {
    const fixture = await makeFixture();
    const store = new ImageGenerationAttestationStore(fixture.ledger);
    await store.init();
    await store.record({
      projectId: 'project-1',
      relativePath: fixture.asset.relativePath,
      sha256: fixture.asset.sha256,
      provider: 'api:openai-image:provider-1',
    });
    await writeFile(join(fixture.root, 'src/main.js'), `hero.src = '/assets/images/hero.png';\n`);

    await expect(store.verify({
      projectId: 'project-1',
      root: fixture.root,
      assets: [fixture.asset],
    })).resolves.toMatchObject({
      ok: true,
      asset: { provider: 'api:openai-image:provider-1' },
      referencedBy: 'src/main.js',
    });
  });

  it('rejects comment-only paths while preserving real JS, CSS, and HTML references', async () => {
    const fixture = await makeFixture();
    const store = new ImageGenerationAttestationStore(fixture.ledger);
    await store.init();
    await store.record({
      projectId: 'project-1',
      relativePath: fixture.asset.relativePath,
      sha256: fixture.asset.sha256,
      provider: 'api:openai-image:provider-1',
    });
    await writeFile(join(fixture.root, 'src/main.js'), [
      '// unused: /assets/images/hero.png',
      '/* unused: public/assets/images/hero.png */',
    ].join('\n'));
    await writeFile(join(fixture.root, 'src/style.css'), '/* background: url("/assets/images/hero.png"); */\n');
    await writeFile(join(fixture.root, 'index.html'), '<!-- <img src="/assets/images/hero.png"> -->\n');

    const verify = () => store.verify({
      projectId: 'project-1',
      root: fixture.root,
      assets: [fixture.asset],
    });
    await expect(verify()).resolves.toEqual({
      ok: false,
      reason: 'missing-production-reference',
      candidatePaths: ['public/assets/images/hero.png'],
    });

    await writeFile(join(fixture.root, 'src/main.js'), 'const hero = "/assets/images/hero.png";\n');
    await expect(verify()).resolves.toMatchObject({ ok: true, referencedBy: 'src/main.js' });

    await writeFile(join(fixture.root, 'src/main.js'), '// no reference\n');
    await writeFile(join(fixture.root, 'src/style.css'), '.hero { background: url("/assets/images/hero.png"); }\n');
    await expect(verify()).resolves.toMatchObject({ ok: true, referencedBy: 'src/style.css' });

    await writeFile(join(fixture.root, 'src/style.css'), '/* no reference */\n');
    await writeFile(join(fixture.root, 'index.html'), '<img src="/assets/images/hero.png" alt="hero">\n');
    await expect(verify()).resolves.toMatchObject({ ok: true, referencedBy: 'index.html' });
  });

  it('recognizes real Godot resource references while rejecting comment-only GDScript paths', async () => {
    const fixture = await makeFixture();
    const store = new ImageGenerationAttestationStore(fixture.ledger);
    await store.init();
    await store.record({
      projectId: 'project-1',
      relativePath: fixture.asset.relativePath,
      sha256: fixture.asset.sha256,
    });
    await mkdir(join(fixture.root, 'scripts'), { recursive: true });
    await mkdir(join(fixture.root, 'scenes'), { recursive: true });

    const verify = () => store.verify({
      projectId: 'project-1',
      root: fixture.root,
      assets: [fixture.asset],
    });
    await writeFile(join(fixture.root, 'scripts/main.gd'), [
      '# unused: res://public/assets/images/hero.png',
      'var label := "# res://public/assets/images/not-a-comment.png"',
    ].join('\n'));
    await expect(verify()).resolves.toEqual({
      ok: false,
      reason: 'missing-production-reference',
      candidatePaths: ['public/assets/images/hero.png'],
    });

    await writeFile(
      join(fixture.root, 'scripts/main.gd'),
      'const HERO: Texture2D = preload("res://public/assets/images/hero.png")\n',
    );
    await expect(verify()).resolves.toMatchObject({ ok: true, referencedBy: 'scripts/main.gd' });

    await writeFile(join(fixture.root, 'scripts/main.gd'), '# no production reference\n');
    await writeFile(
      join(fixture.root, 'scenes/main.tscn'),
      '[ext_resource type="Texture2D" path="res://public/assets/images/hero.png" id="1"]\n',
    );
    await expect(verify()).resolves.toMatchObject({ ok: true, referencedBy: 'scenes/main.tscn' });
  });

  it('fails closed when the attested file changes or is mentioned only by the public manifest', async () => {
    const fixture = await makeFixture();
    const store = new ImageGenerationAttestationStore(fixture.ledger);
    await store.init();
    await store.record({
      projectId: 'project-1',
      relativePath: fixture.asset.relativePath,
      sha256: fixture.asset.sha256,
    });
    await writeFile(
      join(fixture.root, 'public/assets/asset-pack.json'),
      JSON.stringify({ provider: 'codex-imagegen', relativePath: fixture.asset.relativePath }),
    );
    await mkdir(join(fixture.root, 'dist/assets'), { recursive: true });
    await writeFile(
      join(fixture.root, 'dist/assets/asset-pack.json'),
      JSON.stringify({ provider: 'codex-imagegen', relativePath: fixture.asset.relativePath }),
    );

    await expect(store.verify({
      projectId: 'project-1',
      root: fixture.root,
      assets: [fixture.asset],
    })).resolves.toEqual({
      ok: false,
      reason: 'missing-production-reference',
      candidatePaths: ['public/assets/images/hero.png'],
    });

    await writeFile(join(fixture.root, 'public/assets/images/hero.png'), Buffer.concat([IMAGE, Buffer.from([9])]));
    await writeFile(join(fixture.root, 'src/main.js'), `const hero = '/assets/images/hero.png';\n`);
    await expect(store.verify({
      projectId: 'project-1',
      root: fixture.root,
      assets: [fixture.asset],
    })).resolves.toEqual({ ok: false, reason: 'asset-mismatch' });
  });

  it('securely bootstraps pre-ledger assets from a same-name, byte-identical managed ImageGen output', async () => {
    const fixture = await makeFixture();
    const generatedRoot = await mkdtemp(join(tmpdir(), 'playspell-generated-images-'));
    roots.push(generatedRoot);
    await mkdir(join(generatedRoot, 'thread-1'), { recursive: true });
    await writeFile(join(generatedRoot, 'thread-1/hero.png'), IMAGE);
    await mkdir(join(fixture.root, 'dist'), { recursive: true });
    await writeFile(join(fixture.root, 'dist/index.js'), `fetch('assets/images/hero.png');\n`);
    const store = new ImageGenerationAttestationStore(fixture.ledger);
    await store.init();

    await expect(store.bootstrapFromManagedOutputs({
      projectId: 'project-1',
      root: fixture.root,
      generatedImagesRoot: generatedRoot,
      assets: [fixture.asset],
    })).resolves.toBe(1);
    await expect(store.verify({
      projectId: 'project-1',
      root: fixture.root,
      assets: [fixture.asset],
    })).resolves.toMatchObject({ ok: true, referencedBy: 'dist/index.js' });
  });

  it('does not follow symlinks while looking for migration proof', async () => {
    const fixture = await makeFixture();
    const generatedRoot = await mkdtemp(join(tmpdir(), 'playspell-generated-images-'));
    const outside = await mkdtemp(join(tmpdir(), 'playspell-generated-outside-'));
    roots.push(generatedRoot, outside);
    await writeFile(join(outside, 'hero.png'), IMAGE);
    await symlink(outside, join(generatedRoot, 'thread-1'));
    const store = new ImageGenerationAttestationStore(fixture.ledger);
    await store.init();

    await expect(store.bootstrapFromManagedOutputs({
      projectId: 'project-1',
      root: fixture.root,
      generatedImagesRoot: generatedRoot,
      assets: [fixture.asset],
    })).resolves.toBe(0);
    await expect(store.verify({
      projectId: 'project-1',
      root: fixture.root,
      assets: [fixture.asset],
    })).resolves.toEqual({ ok: false, reason: 'missing-attestation' });
  });

  it('accepts byte-matched, production-referenced audio attested by the MiniMax API', async () => {
    const fixture = await makeAudioFixture();
    const store = new ImageGenerationAttestationStore(fixture.ledger);
    await store.init();
    await store.record({
      projectId: 'project-1',
      relativePath: fixture.asset.relativePath,
      sha256: fixture.asset.sha256,
      provider: 'api:minimax-audio:provider-1',
    });
    await writeFile(
      join(fixture.root, 'src/main.js'),
      `const impact = new Audio('/assets/audio/impact.mp3');\n`,
    );

    await expect(store.verifyAudio({
      projectId: 'project-1',
      root: fixture.root,
      assets: [fixture.asset],
    })).resolves.toMatchObject({
      ok: true,
      asset: {
        relativePath: 'public/assets/audio/impact.mp3',
        sha256: fixture.asset.sha256,
        provider: 'api:minimax-audio:provider-1',
      },
      referencedBy: 'src/main.js',
    });
  });

  it('does not accept a forged public MiniMax audio manifest as host proof', async () => {
    const fixture = await makeAudioFixture();
    const store = new ImageGenerationAttestationStore(fixture.ledger);
    await store.init();
    await writeFile(
      join(fixture.root, 'public/assets/asset-pack.json'),
      JSON.stringify({
        assets: [{ ...fixture.asset, provider: 'api:minimax-audio:forged-provider' }],
      }),
    );
    await writeFile(
      join(fixture.root, 'src/main.js'),
      `const impact = new Audio('/assets/audio/impact.mp3');\n`,
    );

    await expect(store.verifyAudio({
      projectId: 'project-1',
      root: fixture.root,
      assets: [fixture.asset],
    })).resolves.toEqual({ ok: false, reason: 'missing-attestation' });
  });

  it('rejects privately attested audio from a non-MiniMax provider', async () => {
    const fixture = await makeAudioFixture();
    const store = new ImageGenerationAttestationStore(fixture.ledger);
    await store.init();
    await store.record({
      projectId: 'project-1',
      relativePath: fixture.asset.relativePath,
      sha256: fixture.asset.sha256,
      provider: 'api:minimax-audio-evil:provider-1',
    });
    await writeFile(
      join(fixture.root, 'src/main.js'),
      `const impact = new Audio('/assets/audio/impact.mp3');\n`,
    );

    await expect(store.verifyAudio({
      projectId: 'project-1',
      root: fixture.root,
      assets: [fixture.asset],
    })).resolves.toEqual({ ok: false, reason: 'missing-attestation' });
  });
});

async function makeFixture(): Promise<{
  root: string;
  ledger: string;
  asset: {
    kind: 'image';
    relativePath: string;
    sha256: string;
    size: number;
  };
}> {
  const root = await mkdtemp(join(tmpdir(), 'playspell-attestation-project-'));
  const userData = await mkdtemp(join(tmpdir(), 'playspell-attestation-user-data-'));
  roots.push(root, userData);
  await mkdir(join(root, 'public/assets/images'), { recursive: true });
  await mkdir(join(root, 'src'), { recursive: true });
  await writeFile(join(root, 'public/assets/images/hero.png'), IMAGE);
  return {
    root,
    ledger: join(userData, 'image-generation-attestations.json'),
    asset: {
      kind: 'image',
      relativePath: 'public/assets/images/hero.png',
      sha256: createHash('sha256').update(IMAGE).digest('hex'),
      size: IMAGE.length,
    },
  };
}

async function makeAudioFixture(): Promise<{
  root: string;
  ledger: string;
  asset: {
    kind: 'audio';
    relativePath: string;
    sha256: string;
    size: number;
  };
}> {
  const root = await mkdtemp(join(tmpdir(), 'playspell-audio-attestation-project-'));
  const userData = await mkdtemp(join(tmpdir(), 'playspell-audio-attestation-user-data-'));
  roots.push(root, userData);
  await mkdir(join(root, 'public/assets/audio'), { recursive: true });
  await mkdir(join(root, 'src'), { recursive: true });
  await writeFile(join(root, 'public/assets/audio/impact.mp3'), AUDIO);
  return {
    root,
    ledger: join(userData, 'image-generation-attestations.json'),
    asset: {
      kind: 'audio',
      relativePath: 'public/assets/audio/impact.mp3',
      sha256: createHash('sha256').update(AUDIO).digest('hex'),
      size: AUDIO.length,
    },
  };
}
