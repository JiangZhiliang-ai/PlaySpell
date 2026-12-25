import { execFileSync, spawn } from 'node:child_process';
import {
  accessSync, constants, copyFileSync, existsSync, mkdirSync, mkdtempSync,
  readFileSync, renameSync, rmSync,
} from 'node:fs';
import { createRequire } from 'node:module';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const require = createRequire(import.meta.url);

function bundleInfo(bundle) {
  return JSON.parse(execFileSync('/usr/bin/plutil', [
    '-convert', 'json', '-o', '-', join(bundle, 'Contents/Info.plist'),
  ], { encoding: 'utf8' }));
}

export function desktopExecutable() {
  const electron = require('electron');
  if (process.platform !== 'darwin') return electron;

  const { productName, appId, mac } = require('../package.json').build;
  const source = resolve(dirname(electron), '../../');
  const icon = join(root, mac.icon);
  const cache = join(root, '.cache');
  const bundle = join(cache, productName + '.app');
  const binary = join(bundle, 'Contents/MacOS', productName);
  const fields = {
    CFBundleName: productName,
    CFBundleDisplayName: productName,
    CFBundleIdentifier: appId,
    CFBundleExecutable: productName,
    CFBundleIconFile: basename(icon),
  };
  const original = bundleInfo(source);
  if (existsSync(join(bundle, 'Contents/Info.plist'))) {
    try {
      const current = bundleInfo(bundle);
      accessSync(binary, constants.X_OK);
      if (current.CFBundleVersion === original.CFBundleVersion &&
          current.CFBundleShortVersionString === original.CFBundleShortVersionString &&
          Object.entries(fields).every(([key, value]) => current[key] === value) &&
          readFileSync(join(bundle, 'Contents/Resources', basename(icon))).equals(readFileSync(icon))) {
        return binary;
      }
    } catch {
      // An incomplete local cache can be regenerated from the installed runtime.
    }
  }

  mkdirSync(cache, { recursive: true });
  const staging = mkdtempSync(join(cache, '.runtime-'));
  const next = join(staging, basename(bundle));
  const contents = join(next, 'Contents');
  const previous = join(staging, 'previous.app');
  try {
    execFileSync('/usr/bin/ditto', ['--noextattr', '--norsrc', source, next]);
    renameSync(join(contents, 'MacOS', basename(electron)), join(contents, 'MacOS', productName));
    rmSync(join(contents, 'Resources', basename(original.CFBundleIconFile)), { force: true });
    copyFileSync(icon, join(contents, 'Resources', basename(icon)));
    for (const [key, value] of Object.entries(fields)) {
      execFileSync('/usr/bin/plutil', ['-replace', key, '-string', value, join(contents, 'Info.plist')]);
    }
    execFileSync('/usr/bin/codesign', ['--force', '--deep', '-s', '-', next], { stdio: 'pipe' });
    execFileSync('/usr/bin/codesign', ['--verify', '--deep', '--strict', next]);
    // Only replace the last good copy after the new app is complete and signed.
    if (existsSync(bundle)) renameSync(bundle, previous);
    try {
      renameSync(next, bundle);
    } catch (error) {
      if (existsSync(previous) && !existsSync(bundle)) renameSync(previous, bundle);
      throw error;
    }
    return binary;
  } finally {
    rmSync(staging, { recursive: true, force: true });
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  // Direct execution passes the project as an argument and keeps the child attached to the terminal.
  const child = spawn(desktopExecutable(), process.argv.slice(2), { cwd: root, stdio: 'inherit' });
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) {
    process.once(signal, () => child.kill(signal));
  }
  child.on('close', code => { process.exitCode = code ?? 1; });
}
