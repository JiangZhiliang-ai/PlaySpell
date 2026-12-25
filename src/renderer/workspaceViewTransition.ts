export type WorkspaceViewTarget =
  | { readonly kind: 'home' }
  | { readonly kind: 'library' }
  | { readonly kind: 'project'; readonly projectId: string; readonly edit: boolean };

export const WORKSPACE_HOME_TARGET = { kind: 'home' } as const;
export const WORKSPACE_LIBRARY_TARGET = { kind: 'library' } as const;
export const workspaceProjectTarget = (projectId: string, edit = false): WorkspaceViewTarget =>
  ({ kind: 'project', projectId, edit });

export type WorkspaceViewEvent =
  | { type: 'NAVIGATE'; target: WorkspaceViewTarget }
  | { type: 'SYNC_PROJECTS'; projectIds: readonly string[] };

// Navigation is synchronous. The presentation layer animates the destination
// only, so late animations can never navigate back or replace a live frame.
export function workspaceViewTransitionReducer(
  visible: WorkspaceViewTarget, event: WorkspaceViewEvent,
): WorkspaceViewTarget {
  if (event.type === 'SYNC_PROJECTS') {
    return visible.kind === 'project' && !event.projectIds.includes(visible.projectId)
      ? WORKSPACE_LIBRARY_TARGET : visible;
  }
  const next = event.target;
  if (visible.kind !== next.kind) return next;
  if (visible.kind === 'project' && next.kind === 'project'
    && (visible.projectId !== next.projectId || visible.edit !== next.edit)) return next;
  return visible;
}
