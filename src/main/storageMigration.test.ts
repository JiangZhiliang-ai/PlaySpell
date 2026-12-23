import { afterEach, expect, it } from 'vitest';
import { lstat, mkdir, mkdtemp, readFile, rename, rm, symlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { ProjectStore, resolveExistingProjectDirectory } from './projectStore.js';
import { legacyProjectDir, legacySlug, prepareUserData, migrateProjectDirectory } from './storageMigration.js';
import { synchronizeWorkspaceHostPolicy } from './workspaceTemplate.js';

const roots: string[] = [];
async function temporary() {
  const root = await mkdtemp(join(tmpdir(), 'playspell-migration-'));
  roots.push(root);
  return root;
}
afterEach(async () => {
  await Promise.all(roots.splice(0).map(root => rm(root, { recursive: true, force: true })));
});

it('copies the previous profile once without inheriting process locks or overwriting new settings', async () => {
  const root = await temporary();
  const previous = join(root, 'Noo' + 'bi.ai');
  await mkdir(join(previous, 'events'), { recursive: true });
  await writeFile(join(previous, 'events', 'history.jsonl'), 'history');
  await writeFile(join(previous, 'projects.json'), 'old');
  await writeFile(join(previous, 'SingletonCookie'), 'lock');
  const destination = prepareUserData(root);
  expect(destination).toBe(join(root, 'PlaySpell'));
  expect(await readFile(join(destination, 'events', 'history.jsonl'), 'utf8')).toBe('history');
  await expect(lstat(join(destination, 'SingletonCookie'))).rejects.toMatchObject({ code: 'ENOENT' });
  await writeFile(join(destination, 'projects.json'), 'new');
  expect(await readFile(join(prepareUserData(root), 'projects.json'), 'utf8')).toBe('new');
  expect(await readFile(join(previous, 'projects.json'), 'utf8')).toBe('old');
});

it('opens a legacy game, keeps its icon, settings and playtest, then refreshes the builder skill', async () => {
  const root = await temporary();
  const index = join(root, 'projects.json');
  const games = join(root, 'games');
  const original = new ProjectStore(index, games);
  const game = await original.create({ name: '迷宫', idea: '寻找出口', engine: 'web', parentDirectory: games });
  await original.saveSettings({ theme: 'dark' });
  const before = join(game.root, legacyProjectDir);
  await rename(join(game.root, '.playspell'), before);
  await writeFile(join(before, 'icon.png'), 'original');
  const stored = JSON.parse(await readFile(index, 'utf8'));
  stored.projects[0].icon = { source: 'ai', path: legacyProjectDir + '/icon.png', updatedAt: game.createdAt };
  await writeFile(index, JSON.stringify(stored));
  const skills = join(game.root, '.codex/skills');
  const oldSkill = join(skills, legacySlug + '-game-builder');
  const newSkill = join(skills, 'playspell-game-builder');
  await rename(newSkill, oldSkill);
  for (const file of [join(game.root, 'AGENTS.md'), join(oldSkill, 'SKILL.md')]) {
    const contents = (await readFile(file, 'utf8')).replaceAll('PLAYSPELL', legacySlug.toUpperCase())
      .replaceAll('playspell', legacySlug);
    await writeFile(file, contents + '\nCustom instructions\n');
  }
  const reopened = new ProjectStore(index, games);
  const migrated = await reopened.get(game.id);
  expect((await reopened.getSettings()).theme).toBe('dark');
  expect(migrated.icon?.path).toBe('.playspell/icon.png');
  expect(JSON.parse(await readFile(index, 'utf8')).projects[0].icon.path).toBe('.playspell/icon.png');
  expect(await readFile(join(game.root, migrated.icon!.path), 'utf8')).toBe('original');
  expect(await readFile(join(game.root, '.playspell/playtest.json'))).toEqual(await readFile(join(before, 'playtest.json')));
  await synchronizeWorkspaceHostPolicy(game.root, migrated);
  await synchronizeWorkspaceHostPolicy(game.root, migrated);
  for (const file of [join(game.root, 'AGENTS.md'), join(newSkill, 'SKILL.md')]) {
    const contents = await readFile(file, 'utf8');
    expect(contents).toContain('Custom instructions');
    expect(contents).toContain('playspell_image_generate');
    expect(contents.split('PLAYSPELL:HOST-RUNTIME-POLICY:START')).toHaveLength(2);
  }
  expect(await readFile(join(oldSkill, 'SKILL.md'), 'utf8')).toContain(legacySlug + '_image_generate');
  await writeFile(join(game.root, migrated.icon!.path), 'new');
  await resolveExistingProjectDirectory(game.root, game.id);
  expect(await readFile(join(game.root, migrated.icon!.path), 'utf8')).toBe('new');
});

it('does not import a foreign marker or a symlinked metadata folder', async () => {
  const root = await temporary();
  const dir = join(root, legacyProjectDir);
  await mkdir(dir);
  await writeFile(join(dir, 'project.json'), JSON.stringify({ id: 'other' }));
  await migrateProjectDirectory(root, 'mine');
  await expect(lstat(join(root, '.playspell'))).rejects.toMatchObject({code: 'ENOENT'});
  const second = await temporary();
  await symlink(dir, join(second, legacyProjectDir), 'dir');
  await migrateProjectDirectory(second, 'other');
  await expect(lstat(join(second, '.playspell'))).rejects.toMatchObject({code: 'ENOENT'});
});
