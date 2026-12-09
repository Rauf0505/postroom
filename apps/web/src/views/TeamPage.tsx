'use client';

import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { ClientDto, InvitationDto, MemberDto, Role } from '@postroom/shared';
import { api, errorMessage } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { Avatar, Icon, Loading, Modal } from '../components/ui';

const ROLE_PILL: Record<Role, string> = { ADMIN: 'scheduled', MANAGER: 'published', EDITOR: 'draft' };

export function TeamPage() {
  const { isAdmin, session } = useAuth();
  const qc = useQueryClient();
  const toast = useToast();
  const [inviteOpen, setInviteOpen] = useState(false);
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<Role>('EDITOR');
  const [clientIds, setClientIds] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);

  const { data: members, isLoading } = useQuery({ queryKey: ['team'], queryFn: () => api<MemberDto[]>('/team') });
  const { data: invitations } = useQuery({ queryKey: ['invitations'], queryFn: () => api<InvitationDto[]>('/team/invitations') });
  const { data: clients } = useQuery({ queryKey: ['clients'], queryFn: () => api<ClientDto[]>('/clients') });

  const patchMember = async (memberId: string, body: { role?: Role; clientIds?: string[] }) => {
    try {
      await api(`/team/members/${memberId}`, { method: 'PATCH', body });
      await qc.invalidateQueries({ queryKey: ['team'] });
      toast('Team updated.');
    } catch (err) {
      toast(errorMessage(err), 'bad');
    }
  };

  const toggleClient = (m: MemberDto, clientId: string) => {
    const next = m.clientIds.includes(clientId) ? m.clientIds.filter((id) => id !== clientId) : [...m.clientIds, clientId];
    void patchMember(m.id, { clientIds: next });
  };

  const removeMember = async (m: MemberDto) => {
    if (!window.confirm(`Remove ${m.name} from the workspace?`)) return;
    try {
      await api(`/team/members/${m.id}`, { method: 'DELETE' });
      await qc.invalidateQueries({ queryKey: ['team'] });
      toast('Member removed.');
    } catch (err) {
      toast(errorMessage(err), 'bad');
    }
  };

  const invite = async () => {
    setBusy(true);
    try {
      await api('/team/invitations', { method: 'POST', body: { email, role, clientIds: Array.from(clientIds) } });
      await qc.invalidateQueries({ queryKey: ['invitations'] });
      setInviteOpen(false);
      setEmail('');
      setClientIds(new Set());
      toast(`Invitation sent to ${email}.`);
    } catch (err) {
      toast(errorMessage(err), 'bad');
    } finally {
      setBusy(false);
    }
  };

  const revoke = async (id: string) => {
    try {
      await api(`/team/invitations/${id}`, { method: 'DELETE' });
      await qc.invalidateQueries({ queryKey: ['invitations'] });
      toast('Invitation revoked.');
    } catch (err) {
      toast(errorMessage(err), 'bad');
    }
  };

  if (isLoading) return <Loading />;

  return (
    <>
      <div className="page-h">
        <div>
          <h1>Team</h1>
          <p className="sub">
            Give each person only the clients they work on{isAdmin ? '. Change roles or click a client to grant access.' : '.'}
          </p>
        </div>
        {isAdmin ? (
          <button className="btn primary" type="button" onClick={() => setInviteOpen(true)}>
            <Icon name="plus" size={16} /> Invite member
          </button>
        ) : null}
      </div>

      <div className="stack">
        <section className="card tw">
          <table className="tbl">
            <thead>
              <tr><th>Member</th><th>Role</th><th>Client access</th><th></th></tr>
            </thead>
            <tbody>
              {(members ?? []).map((m) => (
                <tr key={m.id}>
                  <td>
                    <div className="who-c">
                      <Avatar name={m.name} hue={(m.name.charCodeAt(0) * 43) % 360} />
                      <div>
                        <b>{m.name}</b>
                        <small>{m.email ?? 'Email hidden'}</small>
                      </div>
                    </div>
                  </td>
                  <td>
                    {isAdmin && m.userId !== session?.user.id ? (
                      <select value={m.role} aria-label={`Role for ${m.name}`} onChange={(e) => void patchMember(m.id, { role: e.target.value as Role })} style={{ minWidth: 110 }}>
                        <option value="ADMIN">Admin</option>
                        <option value="MANAGER">Manager</option>
                        <option value="EDITOR">Editor</option>
                      </select>
                    ) : (
                      <span className={`pill st-${ROLE_PILL[m.role]}`}>{m.role}</span>
                    )}
                  </td>
                  <td>
                    {m.role === 'ADMIN' ? (
                      <span className="all muted">All clients</span>
                    ) : (
                      <div className="tgl">
                        {(clients ?? []).map((c) => {
                          const on = m.clientIds.includes(c.id);
                          return (
                            <button key={c.id} type="button" className={on ? 'on' : ''} aria-pressed={on} disabled={!isAdmin} onClick={() => toggleClient(m, c.id)}>
                              {c.name}
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </td>
                  <td className="right">
                    {isAdmin && !m.isSelf ? (
                      <button className="btn sm danger" type="button" onClick={() => void removeMember(m)}>Remove</button>
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>

        {invitations?.length ? (
          <section className="card">
            <div className="card-h"><h2>Pending invitations</h2></div>
            {invitations.map((inv) => (
              <div className="arow" key={inv.id}>
                <span>{inv.role}</span>
                <span className="s">{inv.email} · expires {new Date(inv.expiresAt).toLocaleDateString()}</span>
                <span className="btns">
                  {isAdmin ? <button className="btn sm danger" type="button" onClick={() => void revoke(inv.id)}>Revoke</button> : null}
                </span>
              </div>
            ))}
          </section>
        ) : null}

        <section className="card">
          <div className="card-h"><h2>What each role can do</h2></div>
          <div className="roles">
            <div><b>Admin</b><span>Sees every client. Adds clients, manages the team and connections.</span></div>
            <div><b>Manager</b><span>Works on assigned clients. Connects and renews accounts.</span></div>
            <div><b>Editor</b><span>Works on assigned clients. Creates, schedules, publishes and retries posts.</span></div>
          </div>
        </section>
      </div>

      {inviteOpen ? (
        <Modal
          title="Invite team member"
          onClose={() => setInviteOpen(false)}
          footer={
            <>
              <button className="btn" type="button" onClick={() => setInviteOpen(false)}>Cancel</button>
              <button className="btn primary" type="button" disabled={!email.trim() || busy} onClick={() => void invite()}>{busy ? 'Sending…' : 'Send invite'}</button>
            </>
          }
        >
          <div className="fld">
            <label className="lbl" htmlFor="ie">Email</label>
            <input id="ie" type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
          </div>
          <div className="fld">
            <label className="lbl" htmlFor="ir">Role</label>
            <select id="ir" value={role} onChange={(e) => setRole(e.target.value as Role)}>
              <option value="EDITOR">Editor</option>
              <option value="MANAGER">Manager</option>
              <option value="ADMIN">Admin</option>
            </select>
          </div>
          <div className="fld">
            <span className="lbl">Client access (can be changed later)</span>
            <div className="tgl">
              {(clients ?? []).map((c) => (
                <button
                  key={c.id}
                  type="button"
                  className={clientIds.has(c.id) ? 'on' : ''}
                  onClick={() => {
                    const next = new Set(clientIds);
                    if (next.has(c.id)) next.delete(c.id);
                    else next.add(c.id);
                    setClientIds(next);
                  }}
                >
                  {c.name}
                </button>
              ))}
            </div>
          </div>
          <p className="note">The invite email is sent through the configured mail provider. You choose which clients they can see after they join.</p>
        </Modal>
      ) : null}
    </>
  );
}
