import { it, expect } from 'vitest';
import {
  WORKSPACE_HOME_TARGET as home, WORKSPACE_LIBRARY_TARGET as library,
  workspaceProjectTarget as project, workspaceViewTransitionReducer as reduce,
  type WorkspaceViewTarget,
} from './workspaceViewTransition';

const go = (from: WorkspaceViewTarget, target: WorkspaceViewTarget) =>
  reduce(from, {type:'NAVIGATE', target});
const sync = (from: WorkspaceViewTarget, ...projectIds: string[]) =>
  reduce(from, {type:'SYNC_PROJECTS', projectIds});

it('首页和空作品库可直接互访', () => {
  expect(sync(go(home, library))).toBe(library);
  expect(go(library,home)).toBe(home);
});
it('快速连续导航立即显示最后一个目标', () => {
  expect(go(go(go(home,library),project('a')),project('b'))).toEqual(project('b'));
});
it('区分立即开玩和改版', () => {
  expect(go(project('a'),project('a',true))).toEqual({kind:'project',projectId:'a',edit:true});
  expect(go(project('a',true),project('a'))).toEqual(project('a'));
});
it('状态更新和重复导航不替换当前视图', () => {
  const selected = project('a');
  expect(go(selected,project('a'))).toBe(selected);
  expect(sync(selected,'b','a')).toBe(selected);
});
it('删除当前作品后回到作品库，其余视图保持原样', () => {
  expect(sync(project('a'),'b')).toBe(library);
  expect(sync(home)).toBe(home);
  expect(sync(library,'a')).toBe(library);
});
