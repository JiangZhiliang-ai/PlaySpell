import { nativeImage, type NativeImage } from 'electron';
import { constants } from 'node:fs';
import { open, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import type { ProjectIconData, ProjectRecord } from '../shared/contracts.js';
import { readProjectIconBytes, spriteCrop } from './projectIcon.js';
import { resolveProjectPath } from './projectStore.js';

export function squareIcon(image: NativeImage): NativeImage {
  const { width, height } = image.getSize();
  const side = Math.min(width, height);
  return image.crop({
    x: Math.floor((width - side) / 2), y: Math.floor((height - side) / 2),
    width: side, height: side,
  }).resize({ width: 128, height: 128, quality: 'best' });
}

function assetIcon(image: NativeImage): NativeImage {
  const size = image.getSize();
  const scale = Math.min(1, 160 / Math.max(size.width, size.height));
  const preview = image.resize({ width: Math.max(1, Math.round(size.width * scale)),
    height: Math.max(1, Math.round(size.height * scale)) });
  const { width, height } = preview.getSize();
  const crop = spriteCrop(preview.toBitmap(), width, height);
  if (!crop) return squareIcon(image);
  const side = Math.min(size.width, size.height, Math.round(crop.width / scale));
  return squareIcon(image.crop({
    x: Math.min(size.width - side, Math.round(crop.x / scale)),
    y: Math.min(size.height - side, Math.round(crop.y / scale)),
    width: side, height: side,
  }));
}

// Only host-selected locations are eligible. Never pass project-supplied bytes
// or a renderer-supplied path through to the UI.
async function readImage(rootPath: string, file: string): Promise<NativeImage | null> {
  try {
    const {root, target} = await resolveProjectPath(rootPath, file);
    if (target !== join(root, file)) return null;
    const handle = await open(target, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | constants.O_NONBLOCK);
    try {
      const info = await handle.stat();
      if (!info.isFile() || info.size < 24 || info.size > 12 * 1024 ** 2) return null;
      const bytes = Buffer.alloc(info.size);
      const {bytesRead} = await handle.read(bytes, 0, info.size, 0);
      if (bytesRead !== info.size) return null;
      if (/\.png$/i.test(file) && (bytes.readUInt32BE(0) !== 0x89504e47 ||
          bytes.readUInt32BE(16) > 8192 || bytes.readUInt32BE(20) > 8192)) return null;
      const image = nativeImage.createFromBuffer(bytes);
      return image.isEmpty() ? null : image;
    } finally {
      await handle.close();
    }
  } catch {
    return null;
  }
}

async function entries(path: string, directory: string) {
  try {
    const {root, target} = await resolveProjectPath(path, directory);
    if (target === join(root, directory)) return await readdir(target, {withFileTypes: true});
  } catch { /* No history or assets yet. */ }
  return [];
}

async function screenshot(root: string, run: string): Promise<NativeImage | null> {
  for (const name of ['primary', 'start']) {
    const image = await readImage(root, `artifacts/playtest/${run}/screenshots/${name}.png`);
    if (image) return image;
  }
  return null;
}

export async function readCover(project: ProjectRecord): Promise<string | null> {
  const image = await screenshot(project.root, 'latest');
  if (!image) return null;
  const { width, height } = image.getSize();
  return image.resize(width >= height ? { width: 480 } : { height: 480 }).toDataURL();
}

export async function readProjectThumbnail(project: ProjectRecord): Promise<ProjectIconData | null> {
  const { root, updatedAt } = project;
  if (project.icon?.source === 'ai') {
    const bytes = await readProjectIconBytes(project);
    const image = bytes && nativeImage.createFromBuffer(bytes);
    if (image && !image.isEmpty()) {
      return { source: 'ai', updatedAt: project.icon.updatedAt, dataUrl: squareIcon(image).toDataURL() };
    }
  }
  let shot = await screenshot(root, 'latest');
  if (!shot) {
    // Starting another run moves the previous playable build's evidence to history.
    const history = (await entries(root, 'artifacts/playtest/history'))
      .filter(entry => entry.isDirectory()).map(entry => entry.name).sort().reverse();
    for (const run of history.slice(0, 5)) {
      shot = await screenshot(root, 'history/' + run);
      if (shot) break;
    }
  }
  if (shot) return { source: 'cover', updatedAt, dataUrl: squareIcon(shot).toDataURL() };

  const directory = 'public/assets/images';
  const images = (await entries(root, directory))
    .filter(entry => entry.isFile() && /\.(png|jpe?g|webp)$/i.test(entry.name))
    .map(entry => entry.name);
  const rank = (name: string) => /cover|hero|keyart|封面|主角/i.test(name) ? 0 : 1;
  images.sort((a, b) => rank(a) - rank(b) || a.localeCompare(b));
  for (const name of images.slice(0, 8)) {
    const image = await readImage(root, directory + '/' + name);
    if (image) return { source: 'asset', updatedAt, dataUrl: assetIcon(image).toDataURL() };
  }
  return null;
}
