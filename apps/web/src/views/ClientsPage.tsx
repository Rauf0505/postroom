'use client';

import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from '../lib/router';
import type { ClientDto } from '@postroom/shared';
import { api, errorMessage } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { Avatar, Icon, Loading, Modal, PlatformChip } from '../components/ui';

const TIMEZONES = ['Asia/Karachi', 'Asia/Dubai', 'Asia/Kolkata', 'Europe/London', 'America/New_York', 'America/Los_Angeles', 'Australia/Sydney'];

export function ClientsPage() {
  const { isAdmin } = useAuth();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const toast = useToast();
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState('');
  const [timezone, setTimezone] = useState('Asia/Karachi');
  const [busy, setBusy] = useState(false);

  const { data, isLoading, isError, error } = useQuery({ queryKey: ['clients'], queryFn: () => api<ClientDto[]>('/clients') });

  const create = async () => {
    setBusy(true);
    try {
      const client = await api<ClientDto>('/clients', { method: 'POST', body: { name, timezone } });
      await qc.invalidateQueries({ queryKey: ['clients'] });
      setAdding(false);
      setName('');
      toast(`${client.name} added. Connect their accounts next.`);
      navigate(`/clients/${client.id}`);
    } catch (err) {
      toast(errorMessage(err), 'bad');
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <div className="page-h">
        <div>
          <h1>Clients</h1>
          <p className="sub">{data?.length ?? 0} {data?.length === 1 ? 'client' : 'clients'}. Each keeps its own social accounts.</p>
        </div>
        {isAdmin ? (
          <button className="btn primary" type="button" onClick={() => setAdding(true)}>
            <Icon name="plus" size={16} /> Add client
          </button>
        ) : null}
      </div>

      {isLoading ? (
        <Loading />
      ) : isError ? (
        <p className="form-error">{errorMessage(error)}</p>
      ) : (
        <div className="cgrid">
          {(data ?? []).map((c) => {
            const bad = c.accounts.filter((a) => a.status !== 'CONNECTED').length;
            return (
              <button className="card ccard" key={c.id} type="button" onClick={() => navigate(`/clients/${c.id}`)}>
                <span className="hd">
                  <Avatar name={c.name} hue={c.hue} lg />
                  <span>
                    <b>{c.name}</b>
                    <small>{c.timezone}</small>
                  </span>
                </span>
                <span className="accs">
                  {c.accounts.length ? c.accounts.map((a) => <PlatformChip key={a.id} provider={a.provider} />) : <span className="note">No accounts yet</span>}
                </span>
                <span className="st">
                  <span>{c.scheduledCount} scheduled</span>
                  <span>{bad ? `${bad} login${bad > 1 ? 's' : ''} to renew` : 'All logins healthy'}</span>
                </span>
              </button>
            );
          })}
          {!data?.length ? <p className="empty">No clients yet.</p> : null}
        </div>
      )}

      {adding ? (
        <Modal
          title="Add client"
          onClose={() => setAdding(false)}
          footer={
            <>
              <button className="btn" type="button" onClick={() => setAdding(false)}>Cancel</button>
              <button className="btn primary" type="button" disabled={!name.trim() || busy} onClick={() => void create()}>{busy ? 'Creating…' : 'Create client'}</button>
            </>
          }
        >
          <div className="fld">
            <label className="lbl" htmlFor="cn">Client name</label>
            <input id="cn" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Karim Motors" />
          </div>
          <div className="fld">
            <label className="lbl" htmlFor="ctz">Timezone</label>
            <select id="ctz" value={timezone} onChange={(e) => setTimezone(e.target.value)}>
              {TIMEZONES.map((t) => <option key={t}>{t}</option>)}
            </select>
            <span className="note">Scheduling is stored in UTC and displayed in this timezone.</span>
          </div>
        </Modal>
      ) : null}
    </>
  );
}
