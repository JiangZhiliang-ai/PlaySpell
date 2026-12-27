import { mkdir, mkdtemp, readFile, readdir, rm, symlink, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TrialShare } from './trialShare.js';
import { verifyTrialSite, type TrialFile } from './publishedTrial.js';

const index = '<!doctype html><title>Game</title><script type="module" src="/assets/game.js"></script>';
const script = 'document.body.append("Play")';
const api = 'https://here.now/api/v1/publish';
const storage = 'https://bucket.r2.cloudflarestorage.com/';
const site = 'https://sample-game.here.now/';
const project = { id: 'example', name: 'Keep <playing>', engine: 'web' as const };

function hosting() {
  const uploaded = new Map<string, { body: Blob; mime: string }>();
  const options = {
    uploadStatus: 200, finalizeStatus: 200, destination: storage, extraPath: '', mimeOverride: '',
    expiresAt: new Date(Date.now() + 86_400_000).toISOString(),
  };
  const request = vi.fn(async (input: string | URL, init: RequestInit) => {
    const url = String(input);
    expect(init.redirect).toBe('error');
    if (url === api) {
      const { files } = JSON.parse(String(init.body)) as { files: TrialFile[] };
      const uploads = files.map(file => ({
        path: options.extraPath || file.path, method: 'PUT', url: options.destination + file.path,
        headers: { 'Content-Type': file.contentType },
      }));
      return Response.json({ slug: 'sample-game', claimToken: 'owner-only', upload: { uploads, versionId: '123' } });
    }
    if (url.startsWith(storage)) {
      expect(init.method).toBe('PUT');
      const path = url.slice(storage.length);
      const mime = new Headers(init.headers).get('content-type')!;
      const contents = await (init.body as Blob).arrayBuffer();
      uploaded.set(path, { body: new Blob([contents]), mime });
      return new Response(null, { status: options.uploadStatus });
    }
    if (url === api + '/sample-game/finalize') {
      expect(JSON.parse(String(init.body))).toEqual({ versionId: '123' });
      return Response.json({
        success: true, currentVersionId: '123', siteUrl: site, slug: 'sample-game',
        publishStatus: { expiresAt: options.expiresAt, state: 'live' },
      }, { status: options.finalizeStatus });
    }
    expect(init.credentials).toBe('omit');
    const path = url.slice(site.length) || 'index.html';
    const file = uploaded.get(path);
    if (!file || !url.startsWith(site)) return new Response(null, { status: 404 });
    return new Response(init.method === 'HEAD' ? null : file.body, {
      headers: { 'Content-Type': options.mimeOverride && path.endsWith('.js') ? options.mimeOverride : file.mime },
    });
  });
  vi.stubGlobal('fetch', request);
  const creates = () => request.mock.calls.filter(([url]) => url === api).length;
  return { request, uploaded, options, creates };
}

describe('one-click trial sharing', () => {
  let base: string;
  let root: string;
  let share: TrialShare;
  let service: ReturnType<typeof hosting>;
  const publish = () => share.publish({ ...project, root }, AbortSignal.timeout(10_000));

  beforeEach(async () => {
    base = await mkdtemp(join(tmpdir(), 'playspell-trial-test-'));
    root = join(base, 'game');
    share = new TrialShare(join(base, 'receipts'));
    service = hosting();
    await mkdir(join(root, 'dist/assets'), { recursive: true });
    await writeFile(join(root, '.env'), 'PRIVATE_ACCOUNT=secret');
    await writeFile(join(root, 'dist/.env'), 'PRIVATE_OUTPUT=secret');
    await writeFile(join(root, 'dist/assets/game.js.map'), '{}');
    await writeFile(join(root, 'dist/assets/asset-pack.json'), JSON.stringify({
      version: 1, projectId: 'local project', assets: [{ prompt: 'private art direction', relativePath: 'public/assets/game.js' }],
    }));
    await writeFile(join(root, 'dist/_worker.js'), 'server-side code');
    await writeFile(join(root, 'dist/assets/game.js'), script);
    await writeFile(join(root, 'dist/index.html'), index);
    await writeFile(join(root, 'icon.png'), 'later icon');
    const tomorrow = new Date(Date.now() + 86_400_000);
    await utimes(join(root, 'icon.png'), tomorrow, tomorrow);
  });

  afterEach(async () => {
    vi.unstubAllGlobals();
    await rm(base, { recursive: true, force: true });
  });

  it('publishes only the playable build, checks the guest page and keeps the owner credential out of the result', async () => {
    const result = await publish();
    expect(result).toEqual({ publicUrl: site + 'trial.html', expiresAt: service.options.expiresAt });
    expect([...service.uploaded.keys()].sort()).toEqual(['assets/asset-pack.json', 'assets/game.js', 'index.html', 'trial.html']);
    expect(await service.uploaded.get('index.html')!.body.text()).toBe(index);
    const trial = await service.uploaded.get('trial.html')!.body.text();
    expect(trial).toContain('Keep &lt;playing&gt;');
    expect(trial).not.toContain(root);
    const manifest = await service.uploaded.get('assets/asset-pack.json')!.body.text();
    expect(manifest).not.toMatch(/private art direction|local project/u);
    expect(manifest).toContain('public/assets/game.js');
    expect(await readFile(join(root, 'dist/assets/asset-pack.json'), 'utf8')).toContain('private art direction');
    expect(await readFile(join(base, 'receipts/example.json'), 'utf8')).not.toContain('owner-only');
    expect(service.request.mock.calls.some(([url, init]) => String(url) === site + 'assets/game.js' && init.method === 'HEAD')).toBe(true);
  });

  it('keeps used imports and omits unused reference images from both the upload and public manifest', async () => {
    const assets = join(root, 'dist/assets');
    await mkdir(join(assets, 'images'));
    await writeFile(join(assets, 'images/scene.png'), 'game art');
    await writeFile(join(assets, 'images/reference.png'), 'unused private reference');
    await writeFile(join(assets, 'game.js'), 'new Image().src = "/assets/images/scene.png";');
    await writeFile(join(assets, 'asset-pack.json'), JSON.stringify({
      version: 1,
      assets: ['scene', 'reference'].map(name => ({
        name, source: 'imported', relativePath: `public/assets/images/${name}.png`,
        metadata: { role: 'background', notes: 'private notes' },
      })),
    }));
    await publish();
    expect(service.uploaded.has('assets/images/scene.png')).toBe(true);
    expect(service.uploaded.has('assets/images/reference.png')).toBe(false);
    const manifest = await service.uploaded.get('assets/asset-pack.json')!.body.text();
    expect(manifest).toContain('background');
    expect(manifest).not.toMatch(/reference|private notes/u);
    expect(await readFile(join(assets, 'images/reference.png'), 'utf8')).toBe('unused private reference');
    expect(await readFile(join(assets, 'asset-pack.json'), 'utf8')).toContain('reference.png');
  });

  it('reuses a verified live link across restarts but republishes a changed build or expired version', async () => {
    await publish();
    share = new TrialShare(join(base, 'receipts'));
    await publish();
    expect(service.creates()).toBe(1);
    await writeFile(join(root, 'dist/assets/game.js'), 'document.body.append("Updated")');
    await publish();
    expect(service.creates()).toBe(2);
    const path = join(base, 'receipts/example.json');
    const receipt = JSON.parse(await readFile(path, 'utf8'));
    await writeFile(path, JSON.stringify({ ...receipt, expiresAt: new Date(0).toISOString() }));
    await publish();
    expect(service.creates()).toBe(3);
  });

  it('rejects a reserved file, symlink or missing asset before any network access', async () => {
    const page = join(root, 'dist/trial.html');
    await writeFile(page, 'existing page');
    await expect(publish()).rejects.toThrow('已占用 trial.html');
    expect(await readFile(page, 'utf8')).toBe('existing page');
    await rm(page);
    const link = join(root, 'dist/link.js');
    await symlink(join(root, '.env'), link);
    await expect(publish()).rejects.toThrow('软链接');
    await rm(link);
    await rm(join(root, 'dist/assets/game.js'));
    await expect(publish()).rejects.toThrow('不存在的本地构建资源');
    expect(service.request).not.toHaveBeenCalled();
  });

  it('publishes the Godot Web export including its WASM and PCK and rejects partial exports', async () => {
    const output = join(root, 'build/web');
    const godot = () => share.publish({ ...project, root, engine: 'godot' }, AbortSignal.timeout(10_000));
    await mkdir(output, { recursive: true });
    await writeFile(join(root, 'project.godot'), 'source project');
    await writeFile(join(output, 'index.html'), '<script src="index.js"></script>');
    await writeFile(join(output, 'index.js'), script);
    await writeFile(join(output, 'index.wasm'), 'fixture wasm');
    await expect(godot()).rejects.toThrow('Web 构建不完整');
    await writeFile(join(output, 'index.pck'), 'fixture pck');
    await godot();
    expect([...service.uploaded.keys()].sort()).toEqual(['index.html', 'index.js', 'index.pck', 'index.wasm', 'trial.html']);
    expect(service.uploaded.get('index.wasm')!.mime).toBe('application/wasm');
  });

  it('refuses unknown destinations, local path substitutions and visitor redirects outside the provider', async () => {
    service.options.extraPath = '../private.txt';
    await expect(publish()).rejects.toThrow('上传信息无效');
    service.options.extraPath = '';
    service.options.destination = 'https://example.com/';
    await expect(publish()).rejects.toThrow('上传信息无效');
    for (const url of ['https://localhost/', 'https://sample.here.now.example.com/', 'https://user@sample.here.now/']) {
      await expect(verifyTrialSite(url, 'key', [], AbortSignal.timeout(2000))).rejects.toThrow('链接无效');
    }
    expect(service.request).toHaveBeenCalledTimes(2);
  });

  it('does not finalize a partial upload or save a link on an API error', async () => {
    service.options.uploadStatus = 403;
    await expect(publish()).rejects.toThrow('上传失败');
    expect(service.request.mock.calls.some(([url]) => String(url).includes('/finalize'))).toBe(false);
    service.options.uploadStatus = 200;
    service.options.finalizeStatus = 429;
    await expect(publish()).rejects.toThrow('上限');
    expect(await readdir(base)).toEqual(['game']);
    service.options.finalizeStatus = 200;
    await expect(publish()).resolves.toHaveProperty('publicUrl');
  });

  it('withholds the link on failed guest checks and retries the check without publishing again', async () => {
    service.options.mimeOverride = 'text/html';
    await expect(publish()).rejects.toThrow('无法确认链接');
    service.options.mimeOverride = '';
    await expect(publish()).resolves.toHaveProperty('publicUrl');
    expect(service.creates()).toBe(1);
  }, 10_000);
});
