'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate, useSearchParams } from '../lib/router';
import { PLATFORM_CAPABILITIES, parseLocalDateTime, toDateTimeLocalValue, type ClientDto, type PostDto, type Provider } from '@postroom/shared';
import { api, errorMessage } from '../lib/api';
import { useToast } from '../context/ToastContext';
import { Avatar, Icon, PlatformChip, Seg } from '../components/ui';

type PostType = 'VIDEO' | 'PHOTO' | 'CAROUSEL';
interface UploadedFile {
  mediaAssetId: string;
  filename: string;
  mimeType: string;
  kind: 'IMAGE' | 'VIDEO';
  localUrl: string;
  durationSeconds?: number;
}

interface TikTokCreatorInfo {
  creatorAvatarUrl?: string;
  creatorUsername?: string;
  creatorNickname?: string;
  privacyLevelOptions: string[];
  commentDisabled: boolean;
  duetDisabled: boolean;
  stitchDisabled: boolean;
  maxVideoPostDurationSec?: number;
}

async function probe(file: File): Promise<{ width?: number; height?: number; durationSeconds?: number }> {
  if (file.type.startsWith('image/')) {
    try {
      const bitmap = await createImageBitmap(file);
      const out = { width: bitmap.width, height: bitmap.height };
      bitmap.close();
      return out;
    } catch {
      return {};
    }
  }
  if (file.type.startsWith('video/')) {
    return new Promise((resolve) => {
      const video = document.createElement('video');
      video.preload = 'metadata';
      const url = URL.createObjectURL(file);
      video.onloadedmetadata = () => {
        resolve({ width: video.videoWidth, height: video.videoHeight, durationSeconds: video.duration });
        URL.revokeObjectURL(url);
      };
      video.onerror = () => {
        resolve({});
        URL.revokeObjectURL(url);
      };
      video.src = url;
    });
  }
  return {};
}

export function ComposerPage() {
  const [search] = useSearchParams();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const toast = useToast();
  const fileInput = useRef<HTMLInputElement>(null);
  const dragCounter = useRef(0);

  const { data: clients } = useQuery({ queryKey: ['clients'], queryFn: () => api<ClientDto[]>('/clients') });
  const [clientId, setClientId] = useState(search.get('client') ?? '');
  const client = clients?.find((c) => c.id === clientId);
  const accounts = useMemo(() => (client?.accounts ?? []).filter((a) => a.status !== 'REVOKED'), [client]);

  const [type, setType] = useState<PostType>('VIDEO');
  const [caption, setCaption] = useState('');
  const [files, setFiles] = useState<UploadedFile[]>([]);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [stories, setStories] = useState<Set<string>>(new Set());
  const [when, setWhen] = useState<'now' | 'later'>('now');
  const [dt, setDt] = useState('');
  const [ytTitle, setYtTitle] = useState('');
  const [ytPrivacy, setYtPrivacy] = useState<'private' | 'unlisted' | 'public'>('private');
  const [tiktokPrivacy, setTiktokPrivacy] = useState(''); // TikTok requires an explicit choice; no default.
  const [tiktokConsent, setTiktokConsent] = useState(false);
  const [tiktokBrand, setTiktokBrand] = useState(false);
  const [tiktokYourBrand, setTiktokYourBrand] = useState(false);
  const [tiktokDisableComment, setTiktokDisableComment] = useState(false);
  const [tiktokDisableDuet, setTiktokDisableDuet] = useState(false);
  const [tiktokDisableStitch, setTiktokDisableStitch] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!clientId && clients?.length) setClientId(clients[0].id);
  }, [clients, clientId]);

  useEffect(() => {
    if (!client) return;
    setDt(toDateTimeLocalValue(new Date(Date.now() + 3600_000), client.timezone));
  }, [client]);

  // Reset target selection when the client changes.
  useEffect(() => {
    setFiles([]);
    setStories(new Set());
    if (!client) {
      setSelected(new Set());
      return;
    }
    setSelected(new Set(client.accounts.filter((a) => a.status !== 'REVOKED' && PLATFORM_CAPABILITIES[a.provider as Provider]?.postTypes.includes(type)).map((a) => a.id)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clientId]);

  const capsFor = (provider: Provider) => PLATFORM_CAPABILITIES[provider];
  const changeType = (t: PostType) => {
    setType(t);
    setFiles([]);
    setStories(new Set());
    setSelected(new Set(accounts.filter((a) => capsFor(a.provider as Provider)?.postTypes.includes(t)).map((a) => a.id)));
  };

  const togglePlatform = (accountId: string) => {
    const next = new Set(selected);
    if (next.has(accountId)) next.delete(accountId);
    else next.add(accountId);
    setSelected(next);
    const account = accounts.find((a) => a.id === accountId);
    if (account && !next.has(accountId)) {
      const storyNext = new Set(stories);
      storyNext.delete(account.provider);
      setStories(storyNext);
    }
  };

  const toggleStory = (provider: Provider) => {
    const next = new Set(stories);
    if (next.has(provider)) next.delete(provider);
    else next.add(provider);
    setStories(next);
  };

  const addFiles = async (list: FileList | File[]) => {
    if (!clientId) {
      toast('Choose a client first.', 'bad');
      return;
    }
    const incoming = Array.from(list);
    if (!incoming.length) return;
    const limit = type === 'CAROUSEL' ? 10 - files.length : 1;
    const chosen = incoming.slice(0, Math.max(limit, 0));
    setUploading(true);
    try {
      for (const file of chosen) {
        const isImage = file.type.startsWith('image/');
        if (type === 'VIDEO' && !file.type.startsWith('video/')) throw new Error('Video posts need a video file.');
        if (type !== 'VIDEO' && !isImage) throw new Error('This post type accepts images only.');
        const meta = await probe(file);
        const ticket = await api<{ mediaAssetId: string; uploadUrl: string; headers: Record<string, string>; fields?: Record<string, string>; method?: string }>(
          '/media/upload-url',
          {
            method: 'POST',
            body: { clientId, filename: file.name, mimeType: file.type || 'application/octet-stream', sizeBytes: file.size },
          },
        );
        const form = new FormData();
        form.append('file', file, file.name);
        for (const [key, value] of Object.entries(ticket.fields ?? {})) form.append(key, value);
        const put = await fetch(ticket.uploadUrl, { method: ticket.method ?? 'POST', body: form });
        if (!put.ok) throw new Error(`Upload failed (HTTP ${put.status}).`);
        const providerResponse = (await put.json().catch(() => ({}))) as { fileId?: string; size?: number; mime?: string };
        await api('/media/complete', {
          method: 'POST',
          body: { mediaAssetId: ticket.mediaAssetId, providerFileId: providerResponse.fileId, ...meta },
        });
        setFiles((prev) => [
          ...prev,
          {
            mediaAssetId: ticket.mediaAssetId,
            filename: file.name,
            mimeType: file.type,
            kind: isImage ? 'IMAGE' : 'VIDEO',
            localUrl: URL.createObjectURL(file),
            durationSeconds: meta.durationSeconds,
          },
        ]);
      }
      toast('Media uploaded.');
    } catch (err) {
      toast(errorMessage(err), 'bad');
    } finally {
      setUploading(false);
      if (fileInput.current) fileInput.current.value = '';
    }
  };

  const removeFile = (index: number) => setFiles((prev) => prev.filter((_, i) => i !== index));

  const selectedAccounts = accounts.filter((a) => selected.has(a.id));
  const storyProviders = Array.from(new Set(selectedAccounts.map((a) => a.provider as Provider).filter((p) => capsFor(p)?.supportsStory)));
  const hasYt = selectedAccounts.some((a) => a.provider === 'YOUTUBE');
  const hasTt = selectedAccounts.some((a) => a.provider === 'TIKTOK');
  const ttAccount = selectedAccounts.find((a) => a.provider === 'TIKTOK');
  const ttAccountId = ttAccount?.id ?? '';
  const creatorInfo = useQuery({
    queryKey: ['tiktok-creator-info', ttAccountId],
    queryFn: () => api<TikTokCreatorInfo>(`/accounts/${ttAccountId}/tiktok/creator-info`),
    enabled: hasTt && Boolean(ttAccountId) && ttAccount?.status === 'CONNECTED',
    retry: false,
  });
  const privacyOptions = (creatorInfo.data?.privacyLevelOptions ?? []).filter((option) => !(tiktokBrand && option === 'SELF_ONLY'));
  const commentDisabled = creatorInfo.data?.commentDisabled ?? false;
  const duetDisabled = creatorInfo.data?.duetDisabled ?? false;
  const stitchDisabled = creatorInfo.data?.stitchDisabled ?? false;
  const maxVideoPostDurationSec = creatorInfo.data?.maxVideoPostDurationSec;
  const captionTooLong = selectedAccounts.some((a) => {
    const max = capsFor(a.provider as Provider)?.maxCaptionLength;
    return max ? caption.length > max : false;
  });

  const submit = async (mode: 'publish' | 'schedule' | 'draft') => {
    if (!client) return toast('Choose a client first.', 'bad');
    if (mode !== 'draft' && !selected.size) return toast('Pick at least one platform.', 'bad');
    if (mode === 'draft' && !selected.size) return toast('Pick at least one platform so the draft keeps its targets.', 'bad');
    if (mode !== 'draft') {
      const need = type === 'CAROUSEL' ? 2 : 1;
      if (files.length < need) return toast(type === 'CAROUSEL' ? 'Add at least 2 images for a carousel.' : `Add a ${type === 'VIDEO' ? 'video' : 'photo'} first.`, 'bad');
      if (hasYt && !ytTitle.trim()) return toast('YouTube needs a title.', 'bad');
      if (captionTooLong) return toast('Caption is too long for one of the selected platforms.', 'bad');
      if (hasTt && !tiktokPrivacy) return toast('TikTok needs you to choose a privacy level.', 'bad');
      if (hasTt && privacyOptions.length && !privacyOptions.includes(tiktokPrivacy)) return toast('Choose a privacy level TikTok returned for this creator.', 'bad');
      if (hasTt && !tiktokConsent) return toast('Confirm that you can share this content to TikTok.', 'bad');
      if (hasTt && tiktokBrand && tiktokPrivacy === 'SELF_ONLY') return toast('TikTok branded content cannot use private “Only me” visibility.', 'bad');
      if (hasTt && type === 'VIDEO' && maxVideoPostDurationSec) {
        const tooLong = files.find((f) => f.kind === 'VIDEO' && (f.durationSeconds ?? 0) > maxVideoPostDurationSec);
        if (tooLong) return toast(`This creator can post videos up to ${maxVideoPostDurationSec} seconds.`, 'bad');
      }
    }
    let scheduledAt: string | null = null;
    try {
      if (mode === 'schedule') {
        if (!dt) return toast('Pick a date and time.', 'bad');
        scheduledAt = parseLocalDateTime(dt, client.timezone).toISOString();
      }
    } catch (err) {
      return toast(errorMessage(err), 'bad');
    }

    const targets: Array<{ socialAccountId: string; destination: 'FEED' | 'STORY' }> = [];
    for (const account of selectedAccounts) {
      targets.push({ socialAccountId: account.id, destination: 'FEED' });
      if (stories.has(account.provider) && capsFor(account.provider as Provider)?.supportsStory) {
        targets.push({ socialAccountId: account.id, destination: 'STORY' });
      }
    }

    setBusy(true);
    try {
      const created = await api<PostDto>('/posts', {
        method: 'POST',
        body: {
          clientId,
          type,
          caption,
          scheduledAt,
          timezone: client.timezone,
          media: files.map((f, i) => ({ mediaAssetId: f.mediaAssetId, position: i })),
          targets,
          providerSettings: {
            youtubeTitle: hasYt ? ytTitle : undefined,
            youtubePrivacy: hasYt ? ytPrivacy : undefined,
            tiktokPrivacy: hasTt ? tiktokPrivacy : undefined,
            tiktokConsent: hasTt ? tiktokConsent : undefined,
            tiktokBrandContent: hasTt ? tiktokBrand : undefined,
            tiktokYourBrand: hasTt ? tiktokYourBrand : undefined,
            tiktokDisableComment: hasTt ? tiktokDisableComment || commentDisabled : undefined,
            tiktokDisableDuet: hasTt ? tiktokDisableDuet || duetDisabled : undefined,
            tiktokDisableStitch: hasTt ? tiktokDisableStitch || stitchDisabled : undefined,
          },
          publishNow: mode === 'publish',
          saveAsDraft: mode === 'draft',
        },
      });
      await Promise.all([
        qc.invalidateQueries({ queryKey: ['dashboard'] }),
        qc.invalidateQueries({ queryKey: ['calendar'] }),
        qc.invalidateQueries({ queryKey: ['posts'] }),
        qc.invalidateQueries({ queryKey: ['client', clientId] }),
      ]);
      toast(mode === 'draft' ? 'Draft saved.' : mode === 'publish' ? 'Publishing started.' : 'Post scheduled.');
      if (mode === 'publish') navigate(`/?post=${created.id}`);
      else navigate('/');
    } catch (err) {
      toast(errorMessage(err), 'bad');
    } finally {
      setBusy(false);
    }
  };

  const hint = { VIDEO: 'Add one video file', CAROUSEL: 'Add 2 or more images', PHOTO: 'Add one image' }[type];
  const first = files[0];

  return (
    <>
      <div className="page-h">
        <div>
          <h1>New post</h1>
          <p className="sub">Write once, send to every account you tick</p>
        </div>
      </div>

      {!clients?.length ? (
        <p className="empty">No clients are assigned to you yet. Ask an admin for access.</p>
      ) : (
        <div className="comp">
          <section className="card form">
            <div className="fld">
              <label className="lbl" htmlFor="cclient">Client</label>
              <select id="cclient" value={clientId} onChange={(e) => setClientId(e.target.value)}>
                {(clients ?? []).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </div>

            <div className="fld">
              <span className="lbl">Post type</span>
              <Seg
                value={type}
                label="Post type"
                options={[
                  { value: 'VIDEO', label: 'Video' },
                  { value: 'PHOTO', label: 'Photo' },
                  { value: 'CAROUSEL', label: 'Carousel' },
                ]}
                onChange={(v) => changeType(v as PostType)}
              />
            </div>

            <div className="fld">
              <span className="lbl">Media</span>
              <label
                className="drop"
                htmlFor="files"
                onDragOver={(e) => { e.preventDefault(); }}
                onDrop={(e) => { e.preventDefault(); dragCounter.current = 0; void addFiles(e.dataTransfer.files); }}
              >
                <Icon name="up" size={22} />
                <b>{uploading ? 'Uploading…' : hint}</b>
                <span>Click to choose, or drop files here</span>
              </label>
              <input
                id="files"
                ref={fileInput}
                type="file"
                hidden
                multiple={type === 'CAROUSEL'}
                accept={type === 'VIDEO' ? 'video/*' : 'image/*'}
                onChange={(e) => e.target.files && void addFiles(e.target.files)}
              />
              <div className="files">
                {files.map((f, i) => (
                  <span className="file" key={f.mediaAssetId}>
                    <span>{f.filename}</span>
                    <button type="button" onClick={() => removeFile(i)} aria-label={`Remove ${f.filename}`}><Icon name="x" size={14} /></button>
                  </span>
                ))}
              </div>
            </div>

            <div className="fld">
              <label className="lbl" htmlFor="cap">Caption</label>
              <textarea id="cap" rows={5} placeholder="Write your caption and hashtags" value={caption} onChange={(e) => setCaption(e.target.value)} />
              <span className="cnt">{caption.length} characters</span>
            </div>

            {hasYt ? (
              <div className="fld">
                <label className="lbl" htmlFor="yttitle">YouTube title</label>
                <input id="yttitle" value={ytTitle} maxLength={100} onChange={(e) => setYtTitle(e.target.value)} placeholder="Required by YouTube" />
                <label className="lbl" htmlFor="ytpriv">YouTube privacy</label>
                <select id="ytpriv" value={ytPrivacy} onChange={(e) => setYtPrivacy(e.target.value as any)}>
                  <option value="private">Private</option>
                  <option value="unlisted">Unlisted</option>
                  <option value="public">Public (may need channel verification)</option>
                </select>
              </div>
            ) : null}

            {hasTt ? (
              <div className="fld">
                <label className="lbl" htmlFor="ttpriv">TikTok privacy (required; no default)</label>
                {creatorInfo.data ? (
                  <p className="note">
                    Connecting as {creatorInfo.data.creatorNickname ?? 'this creator'}
                    {creatorInfo.data.creatorUsername ? ` (@${creatorInfo.data.creatorUsername})` : ''}. Choose a visibility TikTok returns for this account.
                  </p>
                ) : creatorInfo.isLoading ? (
                  <p className="note">Loading creator privacy options from TikTok…</p>
                ) : creatorInfo.isError ? (
                  <p className="form-error">Could not load TikTok creator settings. Reconnect TikTok or try again.</p>
                ) : null}
                <select
                  id="ttpriv"
                  value={tiktokPrivacy}
                  disabled={creatorInfo.isLoading || Boolean(creatorInfo.isError) || !privacyOptions.length}
                  onChange={(e) => setTiktokPrivacy(e.target.value)}
                >
                  <option value="" disabled>Choose privacy…</option>
                  {privacyOptions.map((option) => {
                    const label =
                      option === 'PUBLIC_TO_EVERYONE' ? 'Everyone' :
                      option === 'MUTUAL_FOLLOW_FRIENDS' ? 'Friends' :
                      option === 'FOLLOWER_OF_CREATOR' ? 'Followers' :
                      option === 'SELF_ONLY' ? 'Only me' : option;
                    return <option key={option} value={option}>{label}</option>;
                  })}
                </select>

                <label className="checkline">
                  <input type="checkbox" checked={tiktokDisableComment || commentDisabled} disabled={commentDisabled} onChange={(e) => setTiktokDisableComment(e.target.checked)} />
                  Disable comments {commentDisabled ? '(restricted by creator)' : ''}
                </label>
                {type === 'VIDEO' ? (
                  <>
                    <label className="checkline">
                      <input type="checkbox" checked={tiktokDisableDuet || duetDisabled} disabled={duetDisabled} onChange={(e) => setTiktokDisableDuet(e.target.checked)} />
                      Disable Duet {duetDisabled ? '(restricted by creator)' : ''}
                    </label>
                    <label className="checkline">
                      <input type="checkbox" checked={tiktokDisableStitch || stitchDisabled} disabled={stitchDisabled} onChange={(e) => setTiktokDisableStitch(e.target.checked)} />
                      Disable Stitch {stitchDisabled ? '(restricted by creator)' : ''}
                    </label>
                  </>
                ) : null}
                {maxVideoPostDurationSec ? <span className="note">Creator maximum video duration: {maxVideoPostDurationSec} seconds.</span> : null}

                <label className="checkline">
                  <input type="checkbox" checked={tiktokYourBrand} onChange={(e) => setTiktokYourBrand(e.target.checked)} />
                  Content promotes your brand (not a paid partnership with another brand)
                </label>
                <label className="checkline">
                  <input
                    type="checkbox"
                    checked={tiktokBrand}
                    onChange={(e) => {
                      setTiktokBrand(e.target.checked);
                      if (e.target.checked && tiktokPrivacy === 'SELF_ONLY') setTiktokPrivacy('');
                    }}
                  />
                  Content promotes another brand or business (branded content)
                </label>
                <label className="checkline">
                  <input type="checkbox" checked={tiktokConsent} onChange={(e) => setTiktokConsent(e.target.checked)} />
                  I have permission to share this content to TikTok and explicitly consent to publishing it with these settings.
                </label>
                <span className="note">Unaudited apps are restricted to private viewing. Public posting requires TikTok’s audit and the visibility options TikTok returns.</span>
              </div>
            ) : null}

            <div className="fld">
              <span className="lbl">Post to</span>
              {accounts.length ? (
                <div className="plats">
                  {accounts.map((a) => {
                    const caps = capsFor(a.provider as Provider);
                    const ok = caps?.postTypes.includes(type);
                    const on = selected.has(a.id);
                    return (
                      <button key={a.id} type="button" className={`plat${on ? ' on' : ''}`} disabled={!ok} aria-pressed={on} onClick={() => togglePlatform(a.id)}>
                        <PlatformChip provider={a.provider as Provider} />
                        <small>
                          <span className={`dot ${a.status.toLowerCase()}`} />
                          {ok ? a.accountName : `${caps?.label} does not support this post type`}
                        </small>
                      </button>
                    );
                  })}
                </div>
              ) : (
                <div className="banner warn">
                  <span>This client has no connected accounts yet.</span>
                  <button className="btn sm" type="button" onClick={() => navigate(`/clients/${clientId}`)}>Connect an account</button>
                </div>
              )}
            </div>

            {storyProviders.length ? (
              <div className="fld">
                <span className="lbl">Also share as Story</span>
                <div className="plats">
                  {storyProviders.map((p) => {
                    const on = stories.has(p);
                    return (
                      <button key={p} type="button" className={`plat${on ? ' on' : ''}`} aria-pressed={on} onClick={() => toggleStory(p)}>
                        <PlatformChip provider={p} story />
                        <small>{on ? 'Story goes up with the post' : 'Feed post only'}</small>
                      </button>
                    );
                  })}
                </div>
                <span className="note">Stories are opt-in. Stories disappear after 24 hours and accept one media item.</span>
              </div>
            ) : null}

            {selectedAccounts.map((a) =>
              a.status === 'EXPIRED' || a.status === 'ERROR' ? (
                <div className="banner bad" key={a.id}>
                  <span>{a.provider} login has expired. This post will fail until you reconnect.</span>
                  <button
                    className="btn sm"
                    type="button"
                    onClick={async () => {
                      try {
                        const res = await api<{ authorizationUrl: string }>(`/accounts/${a.id}/reconnect`, { method: 'POST' });
                        window.location.href = res.authorizationUrl;
                      } catch (err) {
                        toast(errorMessage(err), 'bad');
                      }
                    }}
                  >
                    Reconnect
                  </button>
                </div>
              ) : a.status === 'EXPIRING' ? (
                <div className="banner warn" key={a.id}><span>{a.provider} login expires soon. Renew it to avoid failed posts.</span></div>
              ) : null,
            )}
            {captionTooLong ? <div className="banner warn"><span>Caption is over the limit for at least one selected platform.</span></div> : null}

            <div className="fld">
              <span className="lbl">When</span>
              <div className="row2">
                <Seg value={when} label="When" options={[{ value: 'now', label: 'Now' }, { value: 'later', label: 'Schedule' }]} onChange={setWhen} />
                {when === 'later' ? (
                  <>
                    <input type="datetime-local" id="dt" value={dt} onChange={(e) => setDt(e.target.value)} aria-label="Date and time" />
                    <span className="note">{client?.timezone}</span>
                  </>
                ) : null}
              </div>
            </div>

            <div className="actions">
              <button className="btn primary" type="button" disabled={busy} onClick={() => void submit(when === 'now' ? 'publish' : 'schedule')}>
                {busy ? 'Saving…' : when === 'now' ? 'Post now' : 'Schedule post'}
              </button>
              <button className="btn" type="button" disabled={busy} onClick={() => void submit('draft')}>Save draft</button>
            </div>
          </section>

          <section className="card pv">
            <div className="card-h"><h2>Preview</h2><span className="note">Generic layout</span></div>
            <div className="pv-in">
              <div className="pv-h">
                {client ? <Avatar name={client.name} hue={client.hue} /> : null}
                <div>
                  <b>{client?.name ?? 'No client'}</b>
                  <small>{when === 'now' ? 'Posting now' : 'Scheduled'}</small>
                </div>
              </div>
              <div className="pv-m">
                {first ? (
                  first.kind === 'IMAGE' ? <img src={first.localUrl} alt="" /> : <video src={first.localUrl} controls muted />
                ) : (
                  <span>No media yet</span>
                )}
              </div>
              <p className={`pv-cap${caption ? '' : ' ph'}`}>{caption || 'Your caption appears here.'}</p>
              <div className="accs">
                {selectedAccounts.length ? (
                  selectedAccounts.map((a) => <PlatformChip key={a.id} provider={a.provider as Provider} story={stories.has(a.provider)} />)
                ) : (
                  <span className="note">No platforms selected</span>
                )}
              </div>
            </div>
          </section>
        </div>
      )}
    </>
  );
}
