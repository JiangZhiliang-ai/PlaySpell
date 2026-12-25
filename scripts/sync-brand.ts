import { readFileSync, writeFileSync } from 'node:fs';
import { BRAND } from '../src/shared/brand.js';

const manifestPath = new URL('../package.json', import.meta.url);
const manifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as typeof import('../package.json');
const original = JSON.stringify(manifest);

manifest.description = BRAND.about.description;
manifest.author = BRAND.maintainer;
manifest.build.appId = BRAND.appId;
manifest.build.productName = BRAND.productName;
manifest.build.mac.icon = 'build/icon.icns';
manifest.build.dmg.title = BRAND.productName + ' ${version}';

if (original !== JSON.stringify(manifest)) {
  if (process.argv.includes('--check')) {
    console.error('Brand metadata is out of sync. Run npm run brand:sync.');
    process.exitCode = 1;
  } else {
    writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + '\n');
  }
}
