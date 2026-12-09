import { can, canAccessClient } from './permissions';

describe('RBAC matrix', () => {
  it('only admins manage clients, team and connections removal', () => {
    expect(can('ADMIN', 'addClients')).toBe(true);
    expect(can('MANAGER', 'addClients')).toBe(false);
    expect(can('EDITOR', 'inviteTeamMembers')).toBe(false);
    expect(can('MANAGER', 'removeSocialAccounts')).toBe(false);
  });

  it('managers and admins can connect or renew accounts, editors cannot', () => {
    expect(can('ADMIN', 'connectSocialAccounts')).toBe(true);
    expect(can('MANAGER', 'connectSocialAccounts')).toBe(true);
    expect(can('EDITOR', 'connectSocialAccounts')).toBe(false);
    expect(can('EDITOR', 'renewAuthorization')).toBe(false);
  });

  it('all roles can create, schedule, publish and retry posts', () => {
    for (const role of ['ADMIN', 'MANAGER', 'EDITOR'] as const) {
      expect(can(role, 'createPosts')).toBe(true);
      expect(can(role, 'schedulePosts')).toBe(true);
      expect(can(role, 'publishPosts')).toBe(true);
      expect(can(role, 'retryFailedPosts')).toBe(true);
    }
  });

  it('scopes client access by assignment for non-admins', () => {
    expect(canAccessClient('ADMIN', [], 'c1')).toBe(true);
    expect(canAccessClient('MANAGER', ['c1'], 'c1')).toBe(true);
    expect(canAccessClient('MANAGER', ['c1'], 'c2')).toBe(false);
    expect(canAccessClient('EDITOR', [], 'c1')).toBe(false);
  });
});
