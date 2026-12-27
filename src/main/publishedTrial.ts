import { openAsBlob } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import type { TrialShareStatus } from '../shared/contracts.js';
import { trialPageMarker, TRIAL_PAGE_PATH } from './trialPage.js';

export type PublishedTrial = Omit<TrialShareStatus, 'copied'>;
export interface TrialFile {
  path: string;
  size: number;
  contentType: string;
}

interface UploadTarget {
  path: string;
  method: string;
  url: string;
  headers: Record<string, string>;
}

interface UploadPlan {
  slug: string;
  upload: { versionId: string; uploads: UploadTarget[] };
}

interface LiveSite {
  success: boolean;
  slug: string;
  currentVersionId: string;
  siteUrl: string;
  publishStatus: { state: string; expiresAt: string };
}

const API = 'https://here.now/api/v1/publish';
const SITE_URL = /^https:\/\/[a-z0-9][a-z0-9-]{0,62}\.here\.now\/$/u;

export function isTrialOrigin(url: string): boolean {
  return SITE_URL.test(url);
}

class PublishingError extends Error {}

async function post<T>(url: string, payload: unknown, signal: AbortSignal): Promise<T> {
  const response = await fetch(url, {
    method: 'POST', redirect: 'error', signal,
    headers: { 'Content-Type': 'application/json', 'X-HereNow-Client': 'playspell/desktop' },
    body: JSON.stringify(payload),
  });
  if (response.status === 429) throw new PublishingError('分享次数已达服务上限，请稍后再试。');
  if (response.status === 413) throw new PublishingError('游戏超过试玩服务的大小限制。');
  if (!response.ok) throw new PublishingError(`试玩服务暂时无法发布（${response.status}），请稍后重试。`);
  return response.json() as Promise<T>;
}

// The manifest comes from our isolated snapshot. A response may only select the
// exact files we offered, once each, and only upload them to the provider's R2.
function validateTargets(files: TrialFile[], targets: UploadTarget[]) {
  const remaining = new Set(files.map(file => file.path));
  for (const target of targets) {
    const url = new URL(target.url);
    if (!remaining.delete(target.path) || target.method !== 'PUT'
      || url.protocol !== 'https:' || url.username || url.password || url.port
      || !url.hostname.endsWith('.r2.cloudflarestorage.com')) {
      throw new PublishingError('试玩服务返回的上传信息无效，请重试。');
    }
  }
  if (remaining.size) throw new PublishingError('试玩服务没有接收完整的游戏文件，请重试。');
}

export async function publishTrialSite(
  directory: string, files: TrialFile[], godot: boolean, signal: AbortSignal,
): Promise<PublishedTrial> {
  try {
    const { slug, upload } = await post<UploadPlan>(API, { files, crossOriginIsolation: godot }, signal);
    const origin = `https://${slug}.here.now/`;
    if (!isTrialOrigin(origin) || !upload?.versionId) throw new PublishingError('试玩服务未分配有效的链接。');
    validateTargets(files, upload.uploads);
    for (let index = 0; index < upload.uploads.length; index += 4) {
      const batch = upload.uploads.slice(index, index + 4);
      const results = await Promise.allSettled(batch.map(async target => {
        const body = await openAsBlob(join(directory, target.path));
        const result = await fetch(target.url, {
          method: 'PUT', redirect: 'error', signal, headers: target.headers, body,
        });
        await result.body?.cancel();
        if (!result.ok) throw new PublishingError(`游戏文件上传失败（${result.status}），请重试。`);
      }));
      const failed = results.find(result => result.status === 'rejected');
      if (failed) throw failed.reason;
    }
    const live = await post<LiveSite>(`${API}/${slug}/finalize`, { versionId: upload.versionId }, signal);
    if (!live.success || live.slug !== slug || live.currentVersionId !== upload.versionId
      || new URL(live.siteUrl).href !== origin || live.publishStatus?.state !== 'live'
      || !(Date.parse(live.publishStatus.expiresAt) > Date.now())) {
      throw new PublishingError('试玩服务尚未确认发布成功，请稍后重试。');
    }
    return { publicUrl: origin, expiresAt: live.publishStatus.expiresAt };
  } catch (error) {
    if (error instanceof PublishingError) throw error;
    if (signal.aborted) throw new Error('分享超时，请检查网络后重试。');
    throw new Error('暂时连不上试玩服务，请检查网络后重试。');
  }
}

export async function verifyTrialSite(
  origin: string, key: string, resources: string[], signal: AbortSignal,
): Promise<string> {
  if (!isTrialOrigin(origin)) throw new Error('试玩链接无效。');
  const trial = new URL(TRIAL_PAGE_PATH, origin).href;
  let pending = [TRIAL_PAGE_PATH, ...resources];
  for (const milliseconds of [0, 800, 2_000]) {
    if (milliseconds) await delay(milliseconds, undefined, { signal });
    const failed: string[] = [];
    for (let start = 0; start < pending.length; start += 6) {
      signal.throwIfAborted();
      const batch = pending.slice(start, start + 6);
      const ready = await Promise.allSettled(batch.map(path => checkResource(origin, path, key, signal)));
      ready.forEach((result, i) => {
        if (result.status === 'rejected' || !result.value) failed.push(batch[i]);
      });
    }
    if (!failed.length) return trial;
    pending = failed;
  }
  throw new Error('游戏已发布，暂时无法确认链接能打开。请稍后重试。');
}

async function checkResource(origin: string, path: string, key: string, signal: AbortSignal) {
  const asset = new URL(path, origin);
  if (asset.origin !== new URL(origin).origin) return false;
  const page = path === TRIAL_PAGE_PATH;
  const result = await fetch(asset, {
    method: page ? 'GET' : 'HEAD', redirect: 'error', credentials: 'omit',
    signal: AbortSignal.any([signal, AbortSignal.timeout(12_000)]),
  });
  const mime = result.headers.get('content-type')?.split(';')[0].trim().toLowerCase();
  if (!result.ok || !mime) {
    await result.body?.cancel();
    return false;
  }
  if (page) return mime === 'text/html' && (await result.text()).includes(trialPageMarker(key));
  if (path === '/' || /\.html?$/iu.test(path)) return mime === 'text/html';
  if (/\.m?js$/iu.test(path)) return /(?:java|ecma)script$/u.test(mime);
  if (/\.css$/iu.test(path)) return mime === 'text/css';
  if (/\.wasm$/iu.test(path)) return mime === 'application/wasm';
  return mime !== 'text/html';
}
