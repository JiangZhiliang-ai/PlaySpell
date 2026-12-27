import { randomUUID } from 'node:crypto';
import { constants, createWriteStream } from 'node:fs';
import { lstat, mkdir, mkdtemp, open, readdir, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { extname, join } from 'node:path';
import { pipeline } from 'node:stream/promises';
import type { GameAssetManifest, ProjectRecord } from '../shared/contracts.js';
import { findProductionAssetReference } from './imageGenerationAttestation.js';
import { contentType } from './previewServer.js';
import { atomicWriteJson } from './projectStore.js';
import {
  isTrialOrigin, publishTrialSite, verifyTrialSite, type PublishedTrial, type TrialFile,
} from './publishedTrial.js';
import { renderTrialPage, TRIAL_PAGE_PATH } from './trialPage.js';
import { extractHtmlReferences, verifyWebProductionBuild } from './webProductionBuild.js';

type TrialProject = Pick<ProjectRecord, 'id' | 'name' | 'root' | 'engine'>;

interface TrialReceipt extends PublishedTrial {
  key: string;
  version: string;
}

const STATIC_EXTENSIONS = new Set([
  '.htm', '.html', '.css', '.js', '.mjs', '.json', '.webmanifest', '.xml', '.csv', '.txt',
  '.avif', '.bmp', '.gif', '.ico', '.jpeg', '.jpg', '.png', '.svg', '.webp', '.ktx2', '.hdr',
  '.woff', '.woff2', '.ttf', '.otf', '.eot', '.fnt',
  '.aac', '.flac', '.m4a', '.mp3', '.ogg', '.opus', '.wav', '.mp4', '.ogv', '.webm',
  '.glb', '.gltf', '.bin', '.fbx', '.obj', '.mtl', '.glsl', '.vert', '.frag', '.wgsl',
  '.wasm', '.pck', '.data', '.atlas', '.tmx', '.tsj', '.tmj', '.br', '.gz',
]);
const PRIVATE_FILES = new Set([
  'node_modules', '__macosx', '_routes.json', '_worker.js', 'functions', 'wrangler.json',
  'vercel.json', 'firebase.json', 'package.json', 'package-lock.json', 'tsconfig.json',
  'credentials.json', 'secrets.json', 'service-account.json', 'projects.json',
]);

export class TrialShare {
  constructor(private readonly receiptDirectory: string) {}

  async publish(project: TrialProject, signal: AbortSignal): Promise<PublishedTrial> {
    const receiptPath = this.#receiptPath(project.id);
    const scratch = await mkdtemp(join(tmpdir(), 'playspell-share-'));
    try {
      const { directory, files, version, resources } = await prepareTrial(project, scratch, signal);
      let receipt = await readReceipt(receiptPath, version);
      if (!receipt) {
        const key = randomUUID();
        const page = renderTrialPage(project.name, key);
        await writeFile(join(directory, TRIAL_PAGE_PATH), page, { flag: 'wx' });
        files.push({ path: TRIAL_PAGE_PATH, size: Buffer.byteLength(page), contentType: contentType(TRIAL_PAGE_PATH) });
        const site = await publishTrialSite(directory, files, project.engine === 'godot', signal);
        receipt = { ...site, key, version };
        // A failed visitor check can be retried without uploading this version a second time.
        await atomicWriteJson(receiptPath, receipt);
      }
      const publicUrl = await verifyTrialSite(receipt.publicUrl, receipt.key, resources, signal);
      return { publicUrl, expiresAt: receipt.expiresAt };
    } catch (error) {
      if (signal.aborted) throw new Error('分享超时，请检查网络后重试。');
      throw error;
    } finally {
      await rm(scratch, { recursive: true, force: true });
    }
  }

  async remove(projectId: string): Promise<void> {
    await rm(this.#receiptPath(projectId), { force: true });
  }

  #receiptPath(projectId: string): string {
    if (!/^[a-zA-Z0-9_-]{1,128}$/u.test(projectId)) throw new Error('无效的项目 ID');
    return join(this.receiptDirectory, `${projectId}.json`);
  }
}

async function readReceipt(path: string, version: string): Promise<TrialReceipt | null> {
  try {
    const receipt = JSON.parse(await readFile(path, 'utf8')) as TrialReceipt;
    if (receipt?.version === version && isTrialOrigin(receipt.publicUrl)
      && typeof receipt.key === 'string' && Date.parse(receipt.expiresAt) > Date.now() + 5 * 60_000) {
      return receipt;
    }
  } catch (error) {
    if (!(error instanceof SyntaxError) && (error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
  }
  return null;
}

async function prepareTrial(project: TrialProject, scratch: string, signal: AbortSignal) {
  let build = await realpath(project.root);
  for (const part of project.engine === 'godot' ? ['build', 'web'] : ['dist']) {
    build = join(build, part);
    const info = await lstat(build).catch(() => null);
    if (!info?.isDirectory()) throw new Error('找不到可分享的浏览器版本，请先完成游戏制作。');
  }
  const directory = join(scratch, 'dist');
  const snapshot: TrialFile[] = [];
  await copyBuild(build, directory, '', snapshot, signal);
  const files = await preparePublicAssets(scratch, directory, snapshot, signal);

  // Validate the exact playable version. Project icons and later edits outside
  // the build do not affect the files served by the library's Play button.
  const verified = await verifyWebProductionBuild(scratch, { signal });
  if (!verified.ok || !verified.buildIdentity) throw new Error(`无法分享这版游戏。${verified.detail}`);
  const version = JSON.stringify([project.name, project.engine, verified.buildIdentity]);
  const index = await readFile(join(directory, 'index.html'), { encoding: 'utf8', signal });
  const base = new URL('https://playspell.invalid/');
  const resources = new Set(['/']);
  for (const reference of extractHtmlReferences(index)) {
    const url = new URL(reference, base);
    if (url.origin === base.origin && url.pathname !== '/index.html') resources.add(url.pathname);
  }
  if (project.engine === 'godot') {
    for (const extension of ['.wasm', '.pck']) {
      const exports = files.filter(file => file.path.endsWith(extension));
      if (!exports.length) throw new Error('Godot 的 Web 构建不完整，请重新导出。');
      for (const file of exports) resources.add('/' + file.path.split('/').map(encodeURIComponent).join('/'));
    }
  }
  return { directory, files, version, resources: [...resources] };
}

// Vite copies public/ wholesale, including reference images that the game never uses.
// Only remove paths from our own snapshot inventory, never paths supplied by the manifest.
async function preparePublicAssets(root: string, directory: string, files: TrialFile[], signal: AbortSignal) {
  const pack = files.find(file => file.path.toLowerCase() === 'assets/asset-pack.json');
  if (!pack) return files;
  if (pack.size > 4 * 1024 * 1024) throw new Error('游戏素材清单过大，请重新生成素材清单。');
  const path = join(directory, pack.path);
  const manifest = JSON.parse(await readFile(path, { encoding: 'utf8', signal })) as GameAssetManifest;
  const excluded = new Set<string>();
  const assets = [];
  for (const asset of manifest.assets) {
    signal.throwIfAborted();
    const { id, name, kind, source, relativePath, mimeType, size, sha256, metadata } = asset;
    if (source === 'imported' && !await findProductionAssetReference(root, relativePath)) {
      excluded.add(relativePath.replace(/^public\//u, '').normalize('NFC'));
      continue;
    }
    const { role, subjectId, columns, rows, subjects } = metadata ?? {};
    assets.push({ id, name, kind, source, relativePath, mimeType, size, sha256,
      metadata: { role, subjectId, columns, rows, subjects } });
  }
  const json = JSON.stringify({ version: manifest.version, assets });
  await writeFile(path, json, { signal });
  pack.size = Buffer.byteLength(json);
  const retained: TrialFile[] = [];
  for (const file of files) {
    if (excluded.has(file.path.normalize('NFC'))) await rm(join(directory, file.path));
    else retained.push(file);
  }
  return retained;
}

async function copyBuild(
  source: string, destination: string, prefix: string, files: TrialFile[], signal: AbortSignal,
): Promise<void> {
  if (await realpath(source) !== source) throw new Error('浏览器构建中的目录不能使用软链接。');
  await mkdir(destination);
  for (const entry of await readdir(source, { withFileTypes: true })) {
    signal.throwIfAborted();
    const name = entry.name.toLowerCase();
    if (name.startsWith('.') || PRIVATE_FILES.has(name)) continue;
    if (!prefix && (name === TRIAL_PAGE_PATH || name === 'trial')) {
      throw new Error(`浏览器构建已占用 ${entry.name}，请改用其他文件名后重新构建。`);
    }
    const src = join(source, entry.name);
    const dst = join(destination, entry.name);
    const path = prefix + entry.name;
    if (entry.isDirectory()) {
      await copyBuild(src, dst, path + '/', files, signal);
      continue;
    }
    if (!entry.isFile()) throw new Error('浏览器构建包含软链接或特殊文件，请重新构建。');
    if (!STATIC_EXTENSIONS.has(extname(name))) continue;
    if (files.length >= 2499) throw new Error('游戏文件超过 2499 个，无法生成试玩链接。');
    const handle = await open(src, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
    try {
      const before = await handle.stat();
      if (!before.isFile() || before.nlink !== 1 || await realpath(src) !== src) {
        throw new Error('浏览器构建包含链接或特殊文件，请重新构建。');
      }
      if (!before.size) continue;
      if (before.size > 250_000_000) throw new Error('单个游戏文件超过 250 MB，无法生成试玩链接。');
      await pipeline(handle.createReadStream({ autoClose: false }), createWriteStream(dst, { flags: 'wx' }), { signal });
      const after = await handle.stat();
      if (before.size !== after.size || before.mtimeMs !== after.mtimeMs) {
        throw new Error('游戏构建正在更新，请稍后重新分享。');
      }
      files.push({ path, size: (await lstat(dst)).size, contentType: contentType(path) });
    } finally {
      await handle.close();
    }
  }
}
