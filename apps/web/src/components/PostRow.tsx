'use client';

import type { PostDto } from '@postroom/shared';
import { fmtTime, whenLabel, POST_STATUS_LABEL } from '../lib/format';
import { Avatar, StatusPill } from './ui';
import type { TargetDto } from '@postroom/shared';

export function targetChip(t: TargetDto): string {
  return `${t.provider}${t.destination === 'STORY' ? ' S' : ''}`;
}

export function PostRow({ post, onOpen }: { post: PostDto; onOpen: (id: string) => void }) {
  const timezone = post.timezone || 'Asia/Karachi';
  const isDraft = post.status === 'DRAFT';
  return (
    <button className="prow" type="button" onClick={() => onOpen(post.id)}>
      <span className="pr-when">
        <b>{isDraft ? 'Draft' : whenLabel(post.scheduledAt, timezone)}</b>
        <small>{isDraft || !post.scheduledAt ? 'No time set' : fmtTime(post.scheduledAt, timezone)}</small>
      </span>
      <span className="pr-main">
        <span className="pr-top">
          <Avatar name={post.clientName} hue={post.clientHue} />
          <b>{post.clientName}</b>
          <em>
            {post.type.charAt(0) + post.type.slice(1).toLowerCase()}
            {post.targets.some((t) => t.destination === 'STORY') ? ' + Story' : ''}
          </em>
        </span>
        <span className="pr-cap">{post.caption || 'No caption'}</span>
      </span>
      <span className="pr-side">
        <span className="pdots">
          {post.targets.map((t) => (
            <i
              key={t.id}
              className={`pd st-${t.status === 'PUBLISHED' ? 'published' : t.status === 'FAILED' ? 'failed' : t.status === 'PROCESSING' || t.status === 'UPLOADING' ? 'publishing' : 'scheduled'}`}
              title={`${t.provider}${t.destination === 'STORY' ? ' Story' : ''}: ${t.status}`}
            >
              {t.provider.slice(0, 2)}
              {t.destination === 'STORY' ? ' S' : ''}
            </i>
          ))}
        </span>
        <StatusPill status={post.status} />
      </span>
    </button>
  );
}

export function postTypeLabel(post: PostDto): string {
  return post.type.charAt(0) + post.type.slice(1).toLowerCase();
}

export function statusLabel(status: string): string {
  return POST_STATUS_LABEL[status] ?? status;
}
