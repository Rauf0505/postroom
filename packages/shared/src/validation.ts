import { z } from 'zod';
import type { Provider } from './types';

export const PROVIDERS = ['FACEBOOK', 'INSTAGRAM', 'TIKTOK', 'YOUTUBE', 'LINKEDIN'] as const;

export const DESTINATIONS = ['FEED', 'STORY', 'SHORT', 'REEL'] as const;

export interface PlatformCapabilities {
  provider: Provider;
  label: string;
  short: string;
  colorVar: string;
  postTypes: Array<'VIDEO' | 'PHOTO' | 'CAROUSEL'>;
  supportsStory: boolean;
  maxCaptionLength: number | null;
  requiresTitle: boolean;
  notes: string[];
}

/**
 * Capability table. This is a UX/server validation gate, not a guarantee of
 * provider approval: each account's real eligibility is checked at connect
 * time and again before publishing.
 */
export const PLATFORM_CAPABILITIES: Record<Provider, PlatformCapabilities> = {
  FACEBOOK: {
    provider: 'FACEBOOK',
    label: 'Facebook',
    short: 'FB',
    colorVar: '--p-fb',
    postTypes: ['VIDEO', 'PHOTO', 'CAROUSEL'],
    supportsStory: true,
    maxCaptionLength: 63206,
    requiresTitle: false,
    notes: ['Publishes to Facebook Pages (not personal profiles).', 'Stories require an eligible Page.'],
  },
  INSTAGRAM: {
    provider: 'INSTAGRAM',
    label: 'Instagram',
    short: 'IG',
    colorVar: '--p-ig',
    postTypes: ['VIDEO', 'PHOTO', 'CAROUSEL'],
    supportsStory: true,
    maxCaptionLength: 2200,
    requiresTitle: false,
    notes: ['Professional (Creator/Business) accounts only.', 'Carousels support up to 10 items.', 'Stories require eligible accounts.'],
  },
  TIKTOK: {
    provider: 'TIKTOK',
    label: 'TikTok',
    short: 'TT',
    colorVar: '--p-tt',
    postTypes: ['VIDEO', 'PHOTO', 'CAROUSEL'],
    supportsStory: false,
    maxCaptionLength: 2200,
    requiresTitle: false,
    notes: ['Direct public posting requires an approved audit.', 'Privacy and interaction settings require explicit creator consent.'],
  },
  YOUTUBE: {
    provider: 'YOUTUBE',
    label: 'YouTube',
    short: 'YT',
    colorVar: '--p-yt',
    postTypes: ['VIDEO'],
    supportsStory: false,
    maxCaptionLength: 5000,
    requiresTitle: true,
    notes: ['Video only.', 'Public uploads may require channel verification.', 'Uploads consume Google API quota.'],
  },
  LINKEDIN: {
    provider: 'LINKEDIN',
    label: 'LinkedIn',
    short: 'IN',
    colorVar: '--p-li',
    postTypes: ['VIDEO', 'PHOTO', 'CAROUSEL'],
    supportsStory: false,
    maxCaptionLength: 3000,
    requiresTitle: false,
    notes: ['Personal profiles and organizations need different products.', 'Organization posting requires an approved Community Management product.'],
  },
};

export const PROVIDER_LABELS: Record<Provider, string> = {
  FACEBOOK: 'Facebook',
  INSTAGRAM: 'Instagram',
  TIKTOK: 'TikTok',
  YOUTUBE: 'YouTube',
  LINKEDIN: 'LinkedIn',
};

// ---------------------------------------------------------------------------
// API request schemas
// ---------------------------------------------------------------------------

const email = z.string().trim().toLowerCase().email().max(254);
const password = z
  .string()
  .min(10, 'Use at least 10 characters.')
  .max(200, 'Password is too long.')
  .regex(/[a-z]/, 'Include a lowercase letter.')
  .regex(/[A-Z]/, 'Include an uppercase letter.')
  .regex(/[0-9]/, 'Include a number.');

export const registerSchema = z.object({
  name: z.string().trim().min(1).max(120),
  email,
  password,
  workspaceName: z.string().trim().min(1).max(120).optional(),
});

export const loginSchema = z.object({
  email,
  password: z.string().min(1).max(200),
});

export const forgotPasswordSchema = z.object({ email });

const verificationCode = z
  .string()
  .trim()
  .regex(/^\d{6}$/, 'Enter the 6-digit code.');

export const verifyEmailSchema = z.union([
  z.object({ token: z.string().min(20).max(200) }),
  z.object({ email, code: verificationCode }),
]);

export const resendVerificationSchema = z.object({ email });

export const resetPasswordSchema = z.union([
  z.object({ token: z.string().min(20).max(200), password }),
  z.object({ email, code: verificationCode, password }),
]);

export const createClientSchema = z.object({
  name: z.string().trim().min(1).max(120),
  timezone: z.string().trim().min(1).max(64).default('Asia/Karachi'),
});

export const updateClientSchema = z.object({
  name: z.string().trim().min(1).max(120).optional(),
  timezone: z.string().trim().min(1).max(64).optional(),
});

export const inviteMemberSchema = z.object({
  email,
  role: z.enum(['ADMIN', 'MANAGER', 'EDITOR']).default('EDITOR'),
  clientIds: z.array(z.string().uuid()).default([]),
});

export const acceptInvitationSchema = z.object({
  token: z.string().min(20).max(200),
  name: z.string().trim().min(1).max(120).optional(),
  password,
});

export const updateMemberSchema = z.object({
  role: z.enum(['ADMIN', 'MANAGER', 'EDITOR']).optional(),
  clientIds: z.array(z.string().uuid()).optional(),
});

export const postMediaInput = z.object({
  mediaAssetId: z.string().uuid(),
  position: z.number().int().min(0).max(9),
});

export const createPostSchema = z.object({
  clientId: z.string().uuid(),
  type: z.enum(['VIDEO', 'PHOTO', 'CAROUSEL']),
  caption: z.string().max(63206).default(''),
  scheduledAt: z.string().datetime({ offset: true }).nullable().optional(),
  timezone: z.string().max(64).optional(),
  media: z.array(postMediaInput).max(10).default([]),
  targets: z
    .array(
      z.object({
        socialAccountId: z.string().uuid(),
        destination: z.enum(DESTINATIONS).default('FEED'),
      }),
    )
    .min(1)
    .max(10),
  providerSettings: z
    .object({
      youtubeTitle: z.string().max(100).optional(),
      youtubePrivacy: z.enum(['public', 'unlisted', 'private']).optional(),
      youtubeMadeForKids: z.boolean().optional(),
      tiktokPrivacy: z.enum(['PUBLIC_TO_EVERYONE', 'MUTUAL_FOLLOW_FRIENDS', 'FOLLOWER_OF_CREATOR', 'SELF_ONLY']).optional(),
      tiktokConsent: z.boolean().optional(),
      tiktokDisableComment: z.boolean().optional(),
      tiktokDisableDuet: z.boolean().optional(),
      tiktokDisableStitch: z.boolean().optional(),
      tiktokBrandContent: z.boolean().optional(),
      tiktokYourBrand: z.boolean().optional(),
      linkedinAuthorType: z.enum(['person', 'organization']).optional(),
    })
    .default({}),
  publishNow: z.boolean().default(false),
  saveAsDraft: z.boolean().default(false),
});

export const updatePostSchema = createPostSchema.partial().omit({ clientId: true });

export const schedulePostSchema = z.object({
  scheduledAt: z.string().datetime({ offset: true }),
});

export const selectAccountSchema = z.object({
  selectionToken: z.string().min(20),
  externalAccountIds: z.array(z.string().min(1)).min(1).max(10),
});

export const createConnectionRequestSchema = z.object({
  clientId: z.string().uuid(),
  provider: z.enum(PROVIDERS),
});

export const mediaUploadUrlSchema = z.object({
  clientId: z.string().uuid(),
  filename: z.string().min(1).max(255),
  mimeType: z.string().min(3).max(120),
  sizeBytes: z.number().int().positive(),
});

export const mediaCompleteSchema = z.object({
  mediaAssetId: z.string().uuid(),
  providerFileId: z.string().min(1).max(300).optional(),
  checksum: z.string().max(128).optional(),
  width: z.number().int().positive().optional(),
  height: z.number().int().positive().optional(),
  durationSeconds: z.number().nonnegative().optional(),
});

export const paginationSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});

export const postListSchema = paginationSchema.extend({
  clientId: z.string().uuid().optional(),
  status: z
    .enum(['DRAFT', 'SCHEDULED', 'PUBLISHING', 'PUBLISHED', 'PARTIAL', 'FAILED', 'CANCELLED'])
    .optional(),
  from: z.string().datetime({ offset: true }).optional(),
  to: z.string().datetime({ offset: true }).optional(),
});

export const analyticsQuerySchema = z.object({
  range: z.coerce.number().int().refine((n) => n === 7 || n === 30, 'Range must be 7 or 30 days.').default(7),
  clientId: z.string().uuid().optional(),
});

export const calendarQuerySchema = z.object({
  from: z.string().datetime({ offset: true }),
  to: z.string().datetime({ offset: true }),
  clientId: z.string().uuid().optional(),
});

export type RegisterInput = z.infer<typeof registerSchema>;
export type LoginInput = z.infer<typeof loginSchema>;
export type CreatePostInput = z.infer<typeof createPostSchema>;
