/**
 * Role capability matrix. Enforced server-side on every endpoint; the
 * frontend only hides controls that the server would reject anyway.
 */

export type WorkspaceRole = 'ADMIN' | 'MANAGER' | 'EDITOR';

export type Capability =
  | 'viewAllClients'
  | 'viewAssignedClients'
  | 'addClients'
  | 'archiveClients'
  | 'inviteTeamMembers'
  | 'assignClientAccess'
  | 'connectSocialAccounts'
  | 'renewAuthorization'
  | 'removeSocialAccounts'
  | 'createPosts'
  | 'schedulePosts'
  | 'publishPosts'
  | 'retryFailedPosts'
  | 'viewAnalytics'
  | 'manageWorkspace';

const MATRIX: Record<Capability, WorkspaceRole[]> = {
  viewAllClients: ['ADMIN'],
  viewAssignedClients: ['ADMIN', 'MANAGER', 'EDITOR'],
  addClients: ['ADMIN'],
  archiveClients: ['ADMIN'],
  inviteTeamMembers: ['ADMIN'],
  assignClientAccess: ['ADMIN'],
  connectSocialAccounts: ['ADMIN', 'MANAGER'],
  renewAuthorization: ['ADMIN', 'MANAGER'],
  removeSocialAccounts: ['ADMIN'],
  createPosts: ['ADMIN', 'MANAGER', 'EDITOR'],
  schedulePosts: ['ADMIN', 'MANAGER', 'EDITOR'],
  publishPosts: ['ADMIN', 'MANAGER', 'EDITOR'],
  retryFailedPosts: ['ADMIN', 'MANAGER', 'EDITOR'],
  viewAnalytics: ['ADMIN', 'MANAGER', 'EDITOR'],
  manageWorkspace: ['ADMIN'],
};

export function can(role: WorkspaceRole, capability: Capability): boolean {
  return MATRIX[capability].includes(role);
}

export function canAccessClient(
  role: WorkspaceRole,
  assignedClientIds: readonly string[],
  clientId: string,
): boolean {
  if (role === 'ADMIN') return true;
  return assignedClientIds.includes(clientId);
}

export const ROLE_DESCRIPTIONS: Record<WorkspaceRole, string> = {
  ADMIN: 'Sees every client. Adds clients, manages the team and social connections.',
  MANAGER: 'Works on assigned clients. Connects and renews social accounts.',
  EDITOR: 'Works on assigned clients. Creates, schedules, publishes and retries posts.',
};
