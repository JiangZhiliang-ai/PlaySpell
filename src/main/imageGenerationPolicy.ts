import { BRAND } from '../shared/brand.js';
/** The manifest has a fixed layout, but production may reference a byte-identical image elsewhere. */
export function isProjectImagePath(path: string): boolean {
  return path.length <= 1_000
    && !/[\\:\u0000-\u001f\u007f<>]/u.test(path)
    && path.split('/').every((part) => part !== '' && part !== '.' && part !== '..')
    && /\.(?:jpe?g|png|webp)$/iu.test(path);
}

export const IMAGE_INGESTION_INSTRUCTIONS = [
  `${BRAND.productName} automatically copies and registers each completed Codex ImageGen output at public/assets/images/<savedPath basename> (normally exec-<uuid>.png).`,
  'Wait for ingestion, then read public/assets/asset-pack.json or playspell_asset_list and use the exact registered relativePath, including any collision suffix.',
  'Do not copy, move, rename, resize, crop, optimize or transcode generated files yourself, even if a general skill suggests it. Keep the original bytes intact.',
  'Scale at render time (drawImage, CSS or Godot). Generate a new image only if different source dimensions or composition are truly necessary.',
].join(' ');
