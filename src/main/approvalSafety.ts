import { lstatSync, realpathSync } from 'node:fs';
import { isAbsolute, join, parse, relative, resolve, sep } from 'node:path';
import type { ApprovalKind } from '../shared/contracts.js';

// A request must positively match a routine action. This list explains refusals,
// not a list of substrings whose absence would make an arbitrary shell safe.
export const APPROVAL_RISKS = {
  scope: '无法确认当前项目、生成回合或操作范围',
  network: '联网或修改网络策略，需要单独确认',
  privilege: '申请额外权限、扩大写入范围或修改执行策略',
  path: '项目外、受保护、链接或无法核实的路径',
  destructive: '删除或移动文件，需要单独确认',
  command: '脚本、复合命令或未列入常规清单的命令',
  patch: '缺少可核实的文件变更清单',
  input: '需要本人回答',
} as const;

type RecordValue = Record<string, unknown>;
export type ApprovalCheck = { risk: keyof typeof APPROVAL_RISKS } | { routine: string };

function record(value: unknown): RecordValue | null {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as RecordValue : null;
}

export function allowsOnce(params: RecordValue): boolean {
  const choices = params.availableDecisions;
  return choices == null || (Array.isArray(choices) && choices.includes('accept'));
}

// Never follow a link (including a dangling one), device or hard-linked file.
// The host supplies a canonical workspace root. Inspect existing ancestors of
// future files too. Insufficient evidence or an I/O error means manual review.
function inside(root: string, base: string, path: unknown, target: 'dir' | 'read' | 'write'): boolean {
  if (typeof path !== 'string' || !path || path.length > 4096 || /[\x00-\x1f~\\:]/u.test(path)
    || path.startsWith('//') || path.split('/').includes('..')) return false;
  const rel = relative(root, resolve(base, path));
  if (!rel) return target === 'dir';
  if (isAbsolute(rel) || rel === '..' || rel.startsWith('..' + sep)) return false;
  const parts = rel.split(sep);
  if (parts.length > 64 || parts.some(part => /^(\.git|\.codex|\.agents|\.ssh)$/iu.test(part))) return false;
  let current = root;
  for (const [index, part] of parts.entries()) {
    current = join(current, part);
    const entry = lstatSync(current, { throwIfNoEntry: false });
    if (!entry) return target === 'write';
    if (entry.isSymbolicLink()) return false;
    if (index < parts.length - 1 || target === 'dir') {
      if (!entry.isDirectory()) return false;
    } else if (!entry.isFile() || entry.nlink !== 1) return false;
  }
  return true;
}

const COMMON_FIELDS = ['threadId', 'turnId', 'itemId', 'startedAtMs', 'availableDecisions'];
const COMMAND_FIELDS = new Set([...COMMON_FIELDS, 'cwd', 'command', 'commandActions']);
const FILE_FIELDS = new Set(COMMON_FIELDS);

export function checkApproval(
  root: string, kind: ApprovalKind, params: RecordValue, changes?: unknown,
): ApprovalCheck {
  if (kind === 'input') return { risk: 'input' };
  const choices = params.availableDecisions;
  // No network destinations are implicitly trusted by the approval broker.
  if (params.networkApprovalContext != null || params.proposedNetworkPolicyAmendments != null
    || record(params.permissions)?.network != null || record(params.additionalPermissions)?.network != null
    || (Array.isArray(choices) && choices.some(choice => record(choice)?.applyNetworkPolicyAmendment != null))) {
    return { risk: 'network' };
  }
  const known = kind === 'command' ? COMMAND_FIELDS : FILE_FIELDS;
  if (kind === 'permissions' || Object.keys(params).some(key => params[key] != null && !known.has(key))
    || (Array.isArray(choices) && choices.some(choice => !['accept', 'acceptForSession', 'decline', 'cancel'].includes(choice)))) {
    // Includes grantRoot, reason, additionalPermissions, remote environments,
    // zsh subcommands, policy amendments and future protocol extensions.
    return { risk: 'privilege' };
  }
  if (!allowsOnce(params)) return { risk: 'scope' };
  try {
    if (!isAbsolute(root) || root === parse(root).root || realpathSync.native(root) !== root
      || !lstatSync(root).isDirectory()) return { risk: 'path' };
    if (kind === 'command') {
      const { cwd, command, commandActions } = params;
      if (typeof cwd !== 'string' || !isAbsolute(cwd) || !inside(root, root, cwd, 'dir')) return { risk: 'path' };
      // commandActions is only display metadata. Never approve a shell wrapper,
      // interpolation, redirects, arbitrary argv, a build or a package script.
      if (commandActions != null && (!Array.isArray(commandActions) || commandActions.length > 1
        || commandActions.some(action => record(action)?.command !== command))) return { risk: 'command' };
      if (command === 'pwd') return { routine: 'pwd' };
      if (typeof command !== 'string' || /[^a-zA-Z0-9_./ -]/u.test(command)) return { risk: 'command' };
      const list = /^ls(?: -[alh]+)?(?: ((?!-)[\w./-]+))?$/u.exec(command);
      if (list) return inside(root, cwd, list[1] ?? '.', 'dir') ? { routine: 'ls' } : { risk: 'path' };
      const read = /^cat ((?!-)[\w./-]+)$/u.exec(command);
      if (read) return inside(root, cwd, read[1], 'read') ? { routine: 'cat' } : { risk: 'path' };
      return { risk: 'command' };
    }
    if (!Array.isArray(changes) || !changes.length || changes.length > 100) return { risk: 'patch' };
    for (const change of changes) {
      const file = record(change);
      const action = record(file?.kind);
      if (!file || !action || typeof file.diff !== 'string') return { risk: 'patch' };
      if (action.type === 'delete' || action.move_path != null || action.movePath != null) return { risk: 'destructive' };
      if ((action.type !== 'add' && action.type !== 'update')
        || Object.keys(action).some(key => key !== 'type' && key !== 'move_path')
        || Object.keys(file).some(key => !['kind', 'path', 'diff'].includes(key))) return { risk: 'patch' };
      if (!inside(root, root, file.path, 'write')) return { risk: 'path' };
    }
    return { routine: '项目内新增或更新 ' + changes.length + ' 个文件' };
  } catch {
    return { risk: 'path' };
  }
}
