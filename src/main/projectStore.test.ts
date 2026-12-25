import { chmod, lstat, mkdir, mkdtemp, readFile, realpath, rename, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

import { ProjectStore, previewWorkspaceDirectory, resolveEmptyProjectDirectory, resolveExistingProjectDirectory } from './projectStore';

const roots: string[] = [];

afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

describe('ProjectStore renaming', () => {
  it('persists a sidebar display name without moving the workspace directory', async () => {
    const root = await mkdtemp(join(tmpdir(), 'playspell-project-rename-'));
    roots.push(root);
    const workspace = join(root, 'games');
    const storageFile = join(root, 'project-store.json');
    const store = new ProjectStore(storageFile, workspace);
    const project = await store.create({
      name: 'New Game',
      idea: '制作一个小机器人游戏',
      parentDirectory: workspace,
      engine: 'web',
    });

    const illustrated = await store.update(project.id, {
      icon: { path: '.playspell/icon.png', source: 'ai', updatedAt: new Date().toISOString() },
    });
    expect(illustrated.updatedAt).toBe(project.updatedAt);
    const renamed = await store.update(project.id, { name: '小机器人大战僵尸' });

    expect(renamed.name).toBe('小机器人大战僵尸');
    expect(renamed.root).toBe(project.root);
    const persisted = JSON.parse(await readFile(storageFile, 'utf8')) as {
      projects: Array<{ id: string; name: string; root: string }>;
    };
    expect(persisted.projects.find((item) => item.id === project.id)).toMatchObject({
      name: '小机器人大战僵尸',
      root: project.root,
    });
  });
});

describe('ProjectStore selected workspace directory', () => {
  it('leaves unrecognized workspace metadata and the catalog untouched on open', async () => {
    const root = await mkdtemp(join(tmpdir(), 'playspell-existing-workspace-'));
    roots.push(root);
    const workspace = join(root, 'games');
    const index = join(root, 'projects.json');
    const store = new ProjectStore(index, workspace);
    const archived = await store.create({ name: 'Archived game', idea: 'Find the exit', parentDirectory: workspace });
    const current = await store.create({ name: 'Current game', idea: 'Find the lantern', parentDirectory: workspace });
    const archivedMetadata = join(archived.root, '.archived');
    await rename(join(archived.root, '.playspell'), archivedMetadata);
    const before = await readFile(join(archivedMetadata, 'project.json'), 'utf8');
    const catalog = JSON.parse(await readFile(index, 'utf8'));
    const entry = catalog.projects.find((project: { id: string }) => project.id === archived.id);
    entry.icon = { path: '.archived/icon.png', source: 'ai', updatedAt: archived.createdAt };
    const catalogBefore = JSON.stringify(catalog);
    await writeFile(index, catalogBefore);

    const reopened = new ProjectStore(index, workspace);
    expect(await reopened.get(archived.id)).toMatchObject({ root: archived.root, icon: null });
    await expect(resolveExistingProjectDirectory(archived.root, archived.id)).rejects.toThrow('缺少 .playspell/project.json');
    await expect(resolveExistingProjectDirectory(current.root, current.id)).resolves.toBe(current.root);
    await expect(lstat(join(archived.root, '.playspell'))).rejects.toMatchObject({ code: 'ENOENT' });
    await expect(readFile(join(archivedMetadata, 'project.json'), 'utf8')).resolves.toBe(before);
    await expect(readFile(index, 'utf8')).resolves.toBe(catalogBefore);
  });

  it('initializes the exact empty folder selected by the user without nesting another directory', async () => {
    const root = await mkdtemp(join(tmpdir(), 'playspell-selected-workspace-'));
    roots.push(root);
    const selectedDirectory = join(root, '小机器人大战僵尸');
    await mkdir(selectedDirectory);
    const store = new ProjectStore(join(root, 'project-store.json'), join(root, 'default-games'));

    const project = await store.create({
      name: '小机器人大战僵尸',
      idea: '制作一个小机器人对抗僵尸的游戏',
      projectDirectory: selectedDirectory,
      engine: 'web',
      enginePreference: 'web',
    });

    expect(project.root).toBe(await realpath(selectedDirectory));
    await expect(readFile(join(selectedDirectory, 'package.json'), 'utf8')).resolves.toContain('"name"');
    const reopened = new ProjectStore(store.storageFile, store.initialDefaultWorkspace);
    await expect(reopened.get(project.id)).resolves.toMatchObject({ engine: 'web', enginePreference: 'web' });
    const metadata = JSON.parse(await readFile(join(selectedDirectory, '.playspell/project.json'), 'utf8'));
    expect(metadata).toMatchObject({ engine: 'web', enginePreference: 'web' });
  });

  it('previews the same unused path as creation without creating a directory', async () => {
    const root = await mkdtemp(join(tmpdir(), 'playspell-workspace-preview-'));
    roots.push(root);
    const store = new ProjectStore(join(root, 'projects.json'), join(root, 'games'));
    await store.init();
    await mkdir(join(store.initialDefaultWorkspace, '猫咪冒险'));
    const preview = await previewWorkspaceDirectory(store.initialDefaultWorkspace, '猫咪冒险');
    expect(preview).toBe(join(await realpath(store.initialDefaultWorkspace), '猫咪冒险-2'));
    await expect(lstat(preview)).rejects.toMatchObject({ code: 'ENOENT' });
    const project = await store.create({ name: '猫咪冒险', idea: '做一款猫咪冒险游戏', parentDirectory: store.initialDefaultWorkspace });
    expect(project.root).toBe(preview);
  });

  it('persists the ask preference and a new default directory', async () => {
    const root = await mkdtemp(join(tmpdir(), 'playspell-workspace-settings-'));
    roots.push(root);
    const store = new ProjectStore(join(root, 'projects.json'), join(root, 'games'));
    await expect(store.getSettings()).resolves.toMatchObject({
      projectLocationMode: 'default', showGodotRecommendation: true,
    });
    const defaultWorkspace = join(root, '另一处');
    await store.saveSettings({ defaultWorkspace, projectLocationMode: 'ask', showGodotRecommendation: false });
    const reopened = new ProjectStore(store.storageFile, store.initialDefaultWorkspace);
    await expect(reopened.getSettings()).resolves.toMatchObject({
      defaultWorkspace, projectLocationMode: 'ask', showGodotRecommendation: false,
    });
    await expect(reopened.saveSettings({ showGodotRecommendation: true })).resolves.toMatchObject({
      defaultWorkspace, projectLocationMode: 'ask', showGodotRecommendation: true,
    });
  });

  it.skipIf(process.platform === 'win32' || process.getuid?.() === 0)(
    'rejects read-only directories with a message that makes it clear how to recover',
    async () => {
      const root = await mkdtemp(join(tmpdir(), 'playspell-readonly-workspace-'));
      roots.push(root);
      const folder = join(root, '只读');
      await mkdir(folder, { mode: 0o555 });
      try {
        await expect(resolveEmptyProjectDirectory(folder)).rejects.toThrow('无法写入文件夹');
        const store = new ProjectStore(join(root, 'projects.json'), join(root, 'games'));
        await expect(store.create({ name: '测试', idea: '做游戏', parentDirectory: folder }))
          .rejects.toThrow('无法写入文件夹');
        await expect(store.list()).resolves.toEqual([]);
      } finally {
        await chmod(folder, 0o755);
      }
    },
  );

  it.skipIf(process.platform === 'win32')('rejects a symbolic link as an exact selection', async () => {
    const root = await mkdtemp(join(tmpdir(), 'playspell-link-workspace-'));
    roots.push(root);
    await mkdir(join(root, 'empty'));
    const link = join(root, 'link');
    await symlink(join(root, 'empty'), link);
    await expect(resolveEmptyProjectDirectory(link)).rejects.toThrow('请选择实际文件夹');
  });

  it('refuses a non-empty selected folder and preserves the existing files', async () => {
    const root = await mkdtemp(join(tmpdir(), 'playspell-selected-workspace-'));
    roots.push(root);
    const selectedDirectory = join(root, '已有内容');
    await mkdir(selectedDirectory);
    await writeFile(join(selectedDirectory, '重要资料.txt'), '不要覆盖', 'utf8');
    const store = new ProjectStore(join(root, 'project-store.json'), join(root, 'default-games'));

    await expect(store.create({
      name: '已有内容',
      idea: '制作一个游戏',
      projectDirectory: selectedDirectory,
      engine: 'web',
    })).rejects.toThrow('请选择一个空文件夹');
    await expect(readFile(join(selectedDirectory, '重要资料.txt'), 'utf8')).resolves.toBe('不要覆盖');
  });

  it('recovers a project after its folder is renamed in Finder', async () => {
    const root = await mkdtemp(join(tmpdir(), 'playspell-relocate-workspace-'));
    roots.push(root);
    const originalDirectory = join(root, '旧游戏名');
    const renamedDirectory = join(root, '新游戏名');
    await mkdir(originalDirectory);
    const store = new ProjectStore(join(root, 'project-store.json'), join(root, 'default-games'));
    const project = await store.create({
      name: '旧游戏名',
      idea: '制作一个可以运行的游戏',
      projectDirectory: originalDirectory,
      engine: 'web',
    });

    await rename(originalDirectory, renamedDirectory);
    const relocated = await store.relocate(project.id, renamedDirectory);

    expect(relocated.root).toBe(await realpath(renamedDirectory));
    await expect(readFile(join(relocated.root, 'package.json'), 'utf8')).resolves.toContain('"name"');
  });

  it('refuses to reconnect a project to a different PlaySpell game folder', async () => {
    const root = await mkdtemp(join(tmpdir(), 'playspell-relocate-workspace-'));
    roots.push(root);
    const firstDirectory = join(root, '第一个游戏');
    const secondDirectory = join(root, '第二个游戏');
    await mkdir(firstDirectory);
    await mkdir(secondDirectory);
    const store = new ProjectStore(join(root, 'project-store.json'), join(root, 'default-games'));
    const first = await store.create({
      name: '第一个游戏',
      idea: '第一个游戏',
      projectDirectory: firstDirectory,
      engine: 'web',
    });
    await store.create({
      name: '第二个游戏',
      idea: '第二个游戏',
      projectDirectory: secondDirectory,
      engine: 'web',
    });

    await expect(store.relocate(first.id, secondDirectory)).rejects.toThrow('不属于当前游戏');
  });
});
