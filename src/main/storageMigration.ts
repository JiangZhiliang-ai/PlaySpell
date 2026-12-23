import { cpSync, lstatSync, mkdirSync, mkdtempSync, renameSync, rmSync } from 'node:fs';
import { cp, lstat, mkdtemp, readFile, rename, rm } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { BRAND } from '../shared/brand.js';

// Legacy data directory. Keep compatibility tokens out of product copy.
export const legacySlug = ['noo', 'bi'].join('');
export const legacyProjectDir = '.' + legacySlug;
const legacyHome = legacySlug[0]!.toUpperCase() + legacySlug.slice(1) + '.ai';

export function prepareUserData(appData: string): string {
  const destination = join(appData, BRAND.dataDirectoryDisplayName);
  const source = join(appData, legacyHome);
  const current = lstatSync(destination, { throwIfNoEntry: false });
  if (current) {
    if (!current.isDirectory()) throw new Error('应用数据目录无效');
    return destination;
  }
  const previous = lstatSync(source, { throwIfNoEntry: false });
  if (!previous) {
    mkdirSync(destination, { recursive: true, mode: 0o700 });
    return destination;
  }
  if (!previous.isDirectory()) throw new Error('旧数据目录无效');
  const staging = mkdtempSync(join(appData, '.playspell-import-'));
  try {
    cpSync(source, staging, {
      recursive: true, verbatimSymlinks: true,
      filter(path) {
        // Chromium process locks and local sockets cannot be reused.
        if (/^Singleton(Lock|Cookie|Socket)$/.test(basename(path))) return false;
        const info = lstatSync(path);
        return info.isDirectory() || info.isFile() || info.isSymbolicLink();
      },
    });
    if (!lstatSync(destination, { throwIfNoEntry: false })) renameSync(staging, destination);
    return destination;
  } finally {
    rmSync(staging, { recursive: true, force: true });
  }
}

async function info(path: string) {
  try {
    return await lstat(path);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw error;
  }
}

export async function migrateProjectDirectory(root: string, id: string): Promise<void> {
  const source = join(root, legacyProjectDir);
  const destination = join(root, '.playspell');
  if (await info(destination) || !(await info(source))?.isDirectory()) return;
  if (!(await info(root))?.isDirectory()) return;
  const marker = join(source, 'project.json');
  const metadata = await info(marker);
  if (!metadata?.isFile() || metadata.size > 2 * 1024 * 1024) return;
  if (JSON.parse(await readFile(marker, 'utf8'))?.id !== id) return;
  const staging = await mkdtemp(join(root, '.playspell-import-'));
  try {
    await cp(source, staging, {
      recursive: true,
      async filter(path) {
        const entry = await lstat(path);
        if (!entry.isDirectory() && !entry.isFile()) throw new Error('项目元数据包含不支持的文件');
        return true;
      },
    });
    if (!(await info(destination))) await rename(staging, destination);
  } finally {
    await rm(staging, { recursive: true, force: true });
  }
}

// Upgrade managed paths and tool names without rewriting the player's idea or instructions.
export function upgradeHostReferences(text: string): string {
  return text.replaceAll(legacyProjectDir + '/', '.playspell/')
    .replaceAll(legacySlug + '-game-builder', 'playspell-game-builder')
    .replaceAll(legacySlug + '-browser-neutral', 'playspell-browser-neutral')
    .replaceAll(legacySlug + '-godot-4-neutral', 'playspell-godot-4-neutral')
    .replaceAll('data-' + legacySlug + '-control', 'data-playspell-control')
    .replaceAll(legacySlug + '_', 'playspell_')
    .replaceAll(legacySlug.toUpperCase() + ':HOST-RUNTIME-POLICY:', 'PLAYSPELL:HOST-RUNTIME-POLICY:');
}
