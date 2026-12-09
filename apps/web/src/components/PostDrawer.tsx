'use client';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useSearchParams } from '../lib/router';
import type { PostDto } from '@postroom/shared';
import { api, errorMessage } from '../lib/api';
import { fmtDateTime, TARGET_STATUS_LABEL } from '../lib/format';
import { useToast } from '../context/ToastContext';
import { Avatar, Icon, PlatformChip, StatusPill } from './ui';

export function PostDrawer() {
  const [params, setParams] = useSearchParams();
  const postId = params.get('post');
  const qc = useQueryClient();
  const toast = useToast();

  const { data: post, isLoading } = useQuery({
    queryKey: ['post', postId],
    queryFn: () => api<PostDto>(`/posts/${postId}`),
    enabled: Boolean(postId),
  });

  const close = () => {
    const next = new URLSearchParams(params);
    next.delete('post');
    setParams(next, { replace: true });
  };

  const refresh = async () => {
    await Promise.all([
      qc.invalidateQueries({ queryKey: ['post', postId] }),
      qc.invalidateQueries({ queryKey: ['dashboard'] }),
      qc.invalidateQueries({ queryKey: ['calendar'] }),
      qc.invalidateQueries({ queryKey: ['posts'] }),
      qc.invalidateQueries({ queryKey: ['client'] }),
    ]);
  };

  const act = async (fn: () => Promise<unknown>, message: string) => {
    try {
      await fn();
      toast(message);
      await refresh();
    } catch (err) {
      toast(errorMessage(err), 'bad');
    }
  };

  const retry = (targetId: string, confirmAfterReconnect: boolean) =>
    act(
      () => api(`/targets/${targetId}/retry`, { method: 'POST', body: { confirmAfterReconnect } }),
      'Retry queued for that platform only.',
    );

  const reconnect = async (accountId: string) => {
    try {
      const res = await api<{ authorizationUrl: string }>(`/accounts/${accountId}/reconnect`, { method: 'POST' });
      window.location.href = res.authorizationUrl;
    } catch (err) {
      toast(errorMessage(err), 'bad');
    }
  };

  if (!postId) return null;

  return (
    <div id="drawer" className="open">
      <div className="scrim" onClick={close} />
      <aside className="sheet" role="dialog" aria-label="Post details">
        {isLoading || !post ? (
          <div className="loading">
            <span className="spinner" />
          </div>
        ) : (
          <>
            <header>
              <div style={{ display: 'flex', gap: 10, alignItems: 'center', minWidth: 0 }}>
                <Avatar name={post.clientName} hue={post.clientHue} />
                <div style={{ minWidth: 0 }}>
                  <h2>{post.clientName}</h2>
                  <span className="note">
                    {post.type.charAt(0) + post.type.slice(1).toLowerCase()} · by {post.authorName}
                  </span>
                </div>
              </div>
              <button className="btn sm" type="button" onClick={close} aria-label="Close">
                <Icon name="x" size={16} />
              </button>
            </header>
            <div className="meta">
              <StatusPill status={post.status} />
              <span>{post.scheduledAt ? fmtDateTime(post.scheduledAt, post.timezone) : 'No time set'}</span>
              <span>{post.timezone}</span>
            </div>
            <p className="cap">{post.caption || 'No caption'}</p>
            {post.media.length ? <p className="note">Media: {post.media.map((m) => m.filename).join(', ')}</p> : null}

            <section>
              <h2 style={{ marginBottom: 4 }}>Platforms</h2>
              {post.targets.map((t) => {
                const canRetry = ['FAILED', 'NEEDS_RECONCILIATION', 'AWAITING_USER_ACTION'].includes(t.status);
                const isAuth = t.lastErrorCategory === 'AUTH';
                return (
                  <div className="trow" key={t.id}>
                    <PlatformChip provider={t.provider} story={t.destination === 'STORY'} />
                    <span className="th">{t.accountName}</span>
                    <StatusPill status={t.status} target />
                    {t.lastError ? <p className="terr">{t.lastError}</p> : null}
                    {canRetry ? (
                      <div style={{ flexBasis: '100%', display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                        {isAuth ? (
                          <button className="btn sm" type="button" onClick={() => void reconnect(t.socialAccountId)}>
                            Reconnect account
                          </button>
                        ) : null}
                        <button
                          className="btn sm primary"
                          type="button"
                          onClick={() => {
                            if (isAuth && !window.confirm('The account was reconnected. Retrying may publish this post now. Continue?')) return;
                            void retry(t.id, isAuth);
                          }}
                        >
                          Retry {TARGET_STATUS_LABEL[t.status] === 'Check needed' ? '(check first)' : ''}
                        </button>
                      </div>
                    ) : null}
                    {t.attempts ? (
                      <span className="note" style={{ flexBasis: '100%' }}>
                        Attempts: {t.attempts}/{t.maxAttempts}
                        {t.providerPostId ? ` · provider id ${t.providerPostId}` : ''}
                      </span>
                    ) : null}
                  </div>
                );
              })}
            </section>

            <div className="row2">
              {['DRAFT', 'SCHEDULED', 'FAILED', 'PARTIAL'].includes(post.status) ? (
                <button className="btn primary" type="button" onClick={() => void act(() => api(`/posts/${post.id}/publish`, { method: 'POST' }), 'Publishing started.')}>
                  Publish now
                </button>
              ) : null}
              {['SCHEDULED', 'PUBLISHING', 'PARTIAL', 'FAILED'].includes(post.status) ? (
                <button className="btn" type="button" onClick={() => void act(() => api(`/posts/${post.id}/cancel`, { method: 'POST' }), 'Post cancelled.')}>
                  Cancel
                </button>
              ) : null}
              {post.status === 'DRAFT' ? (
                <button
                  className="btn danger"
                  type="button"
                  onClick={() => {
                    if (!window.confirm('Delete this draft? This cannot be undone.')) return;
                    void act(async () => {
                      await api(`/posts/${post.id}`, { method: 'DELETE' });
                      close();
                    }, 'Draft deleted.');
                  }}
                >
                  Delete
                </button>
              ) : null}
            </div>
            <p className="note">
              Deleting or cancelling in Postroom never deletes the published post on the social network.
            </p>
          </>
        )}
      </aside>
    </div>
  );
}
