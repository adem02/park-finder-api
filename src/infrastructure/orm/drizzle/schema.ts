import {
  pgTable,
  integer,
  text,
  timestamp,
  pgEnum,
  doublePrecision,
  unique,
  index,
  boolean,
  varchar,
  customType,
  check,
  jsonb,
  uniqueIndex,
  primaryKey,
} from 'drizzle-orm/pg-core';
import { sql, type Column } from 'drizzle-orm';
import {
  CAPABILITIES,
  STORED_ROLES,
} from '../../../domain/constants/role.constants';
import { CONTENT_STATUSES } from '../../../domain/constants/content-moderation.constants';
import { SANCTION_TYPES } from '../../../domain/constants/sanction.constants';
import {
  CONTENT_ITEM_REPORT_REASONS,
  CONTENT_REPORT_STATUSES,
  PARKING_REPORT_REASONS,
  SYSTEM_REPORT_REASON,
} from '../../../domain/constants/content-report.constants';
import {
  PARKING_KINDS,
  PARKING_PRICINGS,
} from '../../../domain/constants/parking.constants';
import type { FreeWindow } from '../../../domain/types/parking.types';

export const providerEnum = pgEnum('Provider', ['local', 'google', 'apple']);
export const voteType = pgEnum('VoteType', ['UPVOTE', 'DOWNVOTE']);
export const refreshTokenRevocation = pgEnum('RefreshTokenRevocation', [
  'rotated',
  'logout',
  'reuse',
]);
export const roleEnum = pgEnum('Role', STORED_ROLES);
export const capabilityEnum = pgEnum('Capability', CAPABILITIES);
export const contentReportReasonEnum = pgEnum('ContentReportReason', [
  ...new Set([
    ...PARKING_REPORT_REASONS,
    ...CONTENT_ITEM_REPORT_REASONS,
    SYSTEM_REPORT_REASON,
  ]),
] as [string, ...string[]]);
export const contentReportStatusEnum = pgEnum(
  'ContentReportStatus',
  CONTENT_REPORT_STATUSES,
);
export const contentStatusEnum = pgEnum('ContentStatus', CONTENT_STATUSES);
export const sanctionTypeEnum = pgEnum('SanctionType', SANCTION_TYPES);
export const parkingKindEnum = pgEnum('ParkingKind', PARKING_KINDS);
export const parkingPricingEnum = pgEnum('ParkingPricing', PARKING_PRICINGS);

/**
 * Moderation state kept on each content (decisions.md A3): the decision that hid it, with the
 * rank of its author at that moment (rule 10). All empty while the content is visible.
 */
const moderationColumns = () => ({
  status: contentStatusEnum('status').notNull().default('visible'),
  moderatedById: text('moderatedById').references(() => users.id, {
    onDelete: 'set null',
    onUpdate: 'cascade',
  }),
  moderatedByRole: roleEnum('moderatedByRole'),
  moderatedAt: timestamp('moderatedAt', { withTimezone: true }),
  moderationReason: contentReportReasonEnum('moderationReason'),
  moderationNote: varchar('moderationNote', { length: 500 }),
});

/**
 * Moderation state check: a content is visible, or carries a decision (`hidden` for comments and
 * photos, `to_verify` for parkings, which stay shown); a decided one carries the whole decision,
 * a visible one none.
 */
const moderationChecks = (
  table: string,
  columns: Record<keyof ReturnType<typeof moderationColumns>, Column>,
  decided: 'hidden' | 'to_verify' = 'hidden',
) => {
  const decidedStatus = sql.raw(`'${decided}'`);
  return [
    check(
      `${table}_status_check`,
      sql`${columns.status} IN ('visible', ${decidedStatus})`,
    ),
    check(
      `${table}_moderation_check`,
      sql`(${columns.status} = ${decidedStatus}
          AND ${columns.moderatedByRole} IS NOT NULL
          AND ${columns.moderatedAt} IS NOT NULL
          AND ${columns.moderationReason} IS NOT NULL)
        OR (${columns.status} = 'visible'
          AND ${columns.moderatedById} IS NULL
          AND ${columns.moderatedByRole} IS NULL
          AND ${columns.moderatedAt} IS NULL
          AND ${columns.moderationReason} IS NULL
          AND ${columns.moderationNote} IS NULL)`,
    ),
  ];
};

export const geoPoint = customType<{ data: string }>({
  dataType() {
    return 'geography(Point, 4326)';
  },
});

export const userCredentials = pgTable(
  'user_credentials',
  {
    id: text('id').notNull().primaryKey(),
    userId: text('userId')
      .notNull()
      .unique()
      .references(() => users.id, { onDelete: 'cascade', onUpdate: 'cascade' }),
    provider: providerEnum('provider').notNull(),
    providerId: text('providerId'),
    passwordHash: text('passwordHash'),
    firstName: text('firstName'),
    lastName: text('lastName'),
    photoUrl: text('photoUrl'),
  },
  (table) => [
    unique('user_credentials_provider_providerId_key').on(
      table.provider,
      table.providerId,
    ),
  ],
);

export const users = pgTable('users', {
  id: text('id').notNull().primaryKey(),
  username: text('username').notNull().unique(),
  email: text('email').unique(),
  photoUrl: text('photoUrl'),
  points: integer('points').notNull().default(0),
  createdAt: timestamp('createdAt', { withTimezone: true })
    .notNull()
    .defaultNow(),
  updatedAt: timestamp('updatedAt', { withTimezone: true }).$onUpdate(
    () => new Date(),
  ),
});

export const parkings = pgTable(
  'parkings',
  {
    id: text('id').notNull().primaryKey(),
    name: text('name').notNull(),
    totalSpots: integer('totalSpots').notNull(),
    kind: parkingKindEnum('kind').notNull().default('parking'),
    // Partially free: structured conditions (decisions.md, 2026-12-02), all empty when free.
    pricing: parkingPricingEnum('pricing').notNull().default('free'),
    freeFirstMinutes: integer('freeFirstMinutes'),
    maxStayMinutes: integer('maxStayMinutes'),
    discRequired: boolean('discRequired').notNull().default(false),
    freeWindows: jsonb('freeWindows').$type<FreeWindow[]>(),
    photos: text('photos').array(),
    latitude: doublePrecision('latitude').notNull(),
    longitude: doublePrecision('longitude').notNull(),
    location: geoPoint('location'),
    addedById: text('addedById')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade', onUpdate: 'cascade' }),
    createdAt: timestamp('createdAt', { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp('updatedAt', { withTimezone: true }).$onUpdate(
      () => new Date(),
    ),
    ...moderationColumns(),
  },
  (table) => [
    index('parkings_location_idx').using('gist', table.location),
    // A person's parkings (profile, badges, account deletion): audit Slow 4G, lot 3.
    index('parkings_addedById_idx').on(table.addedById),
    ...moderationChecks('parkings', table, 'to_verify'),
    // Totally free: no condition (FreeConditionsVO enforces the rest).
    check(
      'parkings_free_without_conditions',
      sql`${table.pricing} = 'partial' OR (${table.freeFirstMinutes} IS NULL AND ${table.maxStayMinutes} IS NULL AND ${table.discRequired} = false AND ${table.freeWindows} IS NULL)`,
    ),
  ],
);

/**
 * Photo ledger: who posted which photo. `parkings.photos` stays the display list read everywhere;
 * both are always written together, in one transaction (DrizzleParkingRepository.create and
 * DrizzleParkingPhotoRepository).
 */
export const parkingPhotos = pgTable(
  'parking_photos',
  {
    id: text('id').notNull().primaryKey(),
    parkingId: text('parkingId')
      .notNull()
      .references(() => parkings.id, {
        onDelete: 'cascade',
        onUpdate: 'cascade',
      }),
    url: text('url').notNull(),
    /** Points given for this photo (0 for photos posted with the parking), taken back on removal. */
    awardedPoints: integer('awardedPoints').notNull().default(0),
    addedById: text('addedById')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade', onUpdate: 'cascade' }),
    createdAt: timestamp('createdAt', { withTimezone: true })
      .notNull()
      .defaultNow(),
    ...moderationColumns(),
  },
  (table) => [
    index('parking_photos_parkingId_idx').on(table.parkingId),
    unique('parking_photos_parkingId_url_key').on(table.parkingId, table.url),
    ...moderationChecks('parking_photos', table),
  ],
);

export const availabilityReports = pgTable(
  'availability_reports',
  {
    id: text('id').notNull().primaryKey(),
    parkingId: text('parkingId')
      .notNull()
      .references(() => parkings.id, {
        onDelete: 'cascade',
        onUpdate: 'cascade',
      }),
    reportedById: text('reportedById')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade', onUpdate: 'cascade' }),
    availableSpots: integer('availableSpots').notNull(),
    reportedAt: timestamp('reportedAt', { withTimezone: true }).notNull(),
    expiresAt: timestamp('expiresAt', { withTimezone: true }).notNull(),
    expired: boolean('expired').notNull().default(false),
  },
  (table) => [
    index('availability_reports_parkingId_reportedAt_idx').on(
      table.parkingId,
      table.reportedAt.desc(),
    ),
    index('availability_reports_expiresAt_idx').on(table.expiresAt),
    // A person's reports (profile stats, account deletion).
    index('availability_reports_reportedById_idx').on(table.reportedById),
  ],
);

export const votes = pgTable(
  'votes',
  {
    id: text('id').notNull().primaryKey(),
    parkingId: text('parkingId')
      .notNull()
      .references(() => parkings.id, {
        onDelete: 'cascade',
        onUpdate: 'cascade',
      }),
    votedById: text('votedById')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade', onUpdate: 'cascade' }),
    voteType: voteType('voteType').notNull(),
    createdAt: timestamp('createdAt', { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp('updatedAt', { withTimezone: true }).$onUpdate(
      () => new Date(),
    ),
  },
  (table) => [
    unique('votes_parkingId_votedById_key').on(
      table.parkingId,
      table.votedById,
    ),
    // A person's votes (profile stats): the unique key starts with the parking, not the voter.
    index('votes_votedById_idx').on(table.votedById),
  ],
);

export const comments = pgTable(
  'comments',
  {
    id: text('id').notNull().primaryKey(),
    content: varchar('content', { length: 500 }).notNull(),
    parkingId: text('parkingId')
      .notNull()
      .references(() => parkings.id, {
        onDelete: 'cascade',
        onUpdate: 'cascade',
      }),
    authorId: text('authorId')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade', onUpdate: 'cascade' }),
    createdAt: timestamp('createdAt', { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp('updatedAt', { withTimezone: true }).$onUpdate(
      () => new Date(),
    ),
    ...moderationColumns(),
  },
  (table) => [
    index('comments_parkingId_createdAt_idx').on(
      table.parkingId,
      table.createdAt.desc(),
    ),
    // A person's comments (account deletion, moderation of an author).
    index('comments_authorId_idx').on(table.authorId),
    ...moderationChecks('comments', table),
  ],
);

export const badges = pgTable('badges', {
  id: text('id').notNull().primaryKey(),
  name: text('name').notNull().unique(),
  description: text('description').notNull(),
  iconUrl: text('iconUrl').notNull(),
  criteriaType: text('criteriaType').notNull(),
  criteriaThreshold: integer('criteriaThreshold').notNull(),
});

export const userBadges = pgTable(
  'user_badges',
  {
    id: text('id').notNull().primaryKey(),
    userId: text('userId')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade', onUpdate: 'cascade' }),
    badgeId: text('badgeId')
      .notNull()
      .references(() => badges.id, {
        onDelete: 'cascade',
        onUpdate: 'cascade',
      }),
    earnedAt: timestamp('earnedAt', { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    unique('user_badges_userId_badgeId_key').on(table.userId, table.badgeId),
  ],
);

export const monthlyLeaderboard = pgTable(
  'monthly_leaderboard',
  {
    id: text('id').notNull().primaryKey(),
    userId: text('userId')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade', onUpdate: 'cascade' }),
    month: text('month').notNull(),
    monthlyPoints: integer('monthlyPoints').notNull().default(0),
    rank: integer('rank').notNull(),
  },
  (table) => [
    unique('monthly_leaderboard_userId_month_key').on(
      table.userId,
      table.month,
    ),
    index('monthly_leaderboard_month_monthlyPoints_idx').on(
      table.month,
      table.monthlyPoints.desc(),
    ),
  ],
);

export const refreshTokens = pgTable(
  'refresh_tokens',
  {
    id: text('id').notNull().primaryKey(),
    userId: text('userId')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade', onUpdate: 'cascade' }),
    familyId: text('familyId').notNull(),
    tokenHash: text('tokenHash').notNull().unique(),
    expiresAt: timestamp('expiresAt', { withTimezone: true }).notNull(),
    createdAt: timestamp('createdAt', { withTimezone: true })
      .notNull()
      .defaultNow(),
    revokedAt: timestamp('revokedAt', { withTimezone: true }),
    revokedReason: refreshTokenRevocation('revokedReason'),
  },
  (table) => [
    index('refresh_tokens_userId_idx').on(table.userId),
    index('refresh_tokens_familyId_idx').on(table.familyId),
  ],
);

/**
 * One team role at most per user; no row means a plain user. `grantedBy` is a user id, or
 * `github:<login>` for the super-admin workflow: only that workflow may create a super-admin.
 */
export const userRoles = pgTable(
  'user_roles',
  {
    userId: text('userId')
      .notNull()
      .primaryKey()
      .references(() => users.id, { onDelete: 'cascade', onUpdate: 'cascade' }),
    role: roleEnum('role').notNull(),
    grantedBy: text('grantedBy').notNull(),
    grantedAt: timestamp('grantedAt', { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    check(
      'user_roles_super_admin_granted_by_github',
      sql`${table.role} <> 'super_admin' OR ${table.grantedBy} LIKE 'github:%'`,
    ),
  ],
);

/**
 * Capabilities an admin holds on top of the admin base (D1-D5, decisions.md PR 12). Tied to the
 * role row: when the role goes, its capabilities go in the same write (cascade). In force while
 * `expiresAt` is null or in the future; an ended row is simply ignored (no job, no entry).
 */
export const adminCapabilities = pgTable(
  'admin_capabilities',
  {
    userId: text('userId')
      .notNull()
      .references(() => userRoles.userId, {
        onDelete: 'cascade',
        onUpdate: 'cascade',
      }),
    capability: capabilityEnum('capability').notNull(),
    grantedBy: text('grantedBy').notNull(),
    grantedAt: timestamp('grantedAt', { withTimezone: true })
      .notNull()
      .defaultNow(),
    expiresAt: timestamp('expiresAt', { withTimezone: true }),
  },
  (table) => [primaryKey({ columns: [table.userId, table.capability] })],
);

/**
 * Audit log, append-only: a trigger refuses UPDATE and DELETE (except DELETE during the yearly
 * purge, see migration 0004). `actor` is a user id or `github:<login>`, so no foreign key; ids and
 * reasons only, never a copy of the moderated content.
 */
export const moderationLog = pgTable(
  'moderation_log',
  {
    id: text('id').notNull().primaryKey(),
    actor: text('actor').notNull(),
    actorRole: text('actorRole').notNull(),
    action: text('action').notNull(),
    targetType: text('targetType').notNull(),
    targetId: text('targetId').notNull(),
    reason: text('reason'),
    metadata: jsonb('metadata'),
    createdAt: timestamp('createdAt', { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index('moderation_log_createdAt_idx').on(table.createdAt.desc()),
    index('moderation_log_actor_idx').on(table.actor),
    index('moderation_log_target_idx').on(table.targetType, table.targetId),
  ],
);

/**
 * « Signaler un problème » on a parking, a comment or a photo. `parkingId` is always set (context);
 * `commentId` or `photoId` narrows the target, never both. One pending report per reporter and
 * target (partial unique index): once handled, the same person may report it again.
 */
export const contentReports = pgTable(
  'content_reports',
  {
    id: text('id').notNull().primaryKey(),
    reporterId: text('reporterId')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade', onUpdate: 'cascade' }),
    parkingId: text('parkingId')
      .notNull()
      .references(() => parkings.id, {
        onDelete: 'cascade',
        onUpdate: 'cascade',
      }),
    commentId: text('commentId').references(() => comments.id, {
      onDelete: 'cascade',
      onUpdate: 'cascade',
    }),
    photoId: text('photoId').references(() => parkingPhotos.id, {
      onDelete: 'cascade',
      onUpdate: 'cascade',
    }),
    reason: contentReportReasonEnum('reason').notNull(),
    details: varchar('details', { length: 300 }),
    status: contentReportStatusEnum('status').notNull().default('pending'),
    handledById: text('handledById').references(() => users.id, {
      onDelete: 'set null',
      onUpdate: 'cascade',
    }),
    handledAt: timestamp('handledAt', { withTimezone: true }),
    createdAt: timestamp('createdAt', { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    check(
      'content_reports_one_target',
      sql`num_nonnulls(${table.commentId}, ${table.photoId}) <= 1`,
    ),
    uniqueIndex('content_reports_one_pending_per_reporter_idx')
      .on(
        table.reporterId,
        table.parkingId,
        sql`coalesce(${table.commentId}, '')`,
        sql`coalesce(${table.photoId}, '')`,
      )
      .where(sql`${table.status} = 'pending'`),
    index('content_reports_pending_idx')
      .on(table.createdAt)
      .where(sql`${table.status} = 'pending'`),
  ],
);

/**
 * Sanctions (PR 8). In force is computed, never stored: not lifted, and no end or an end still to
 * come (rule 7). Kept with the person's anonymized row when an account is deleted; purged a year
 * after their end (decisions.md, P4 n° 6).
 */
export const sanctions = pgTable(
  'sanctions',
  {
    id: text('id').notNull().primaryKey(),
    userId: text('userId')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade', onUpdate: 'cascade' }),
    type: sanctionTypeEnum('type').notNull(),
    reason: varchar('reason', { length: 500 }).notNull(),
    startsAt: timestamp('startsAt', { withTimezone: true }).notNull(),
    endsAt: timestamp('endsAt', { withTimezone: true }),
    issuedById: text('issuedById').references(() => users.id, {
      onDelete: 'set null',
      onUpdate: 'cascade',
    }),
    issuedByRole: roleEnum('issuedByRole').notNull(),
    liftedAt: timestamp('liftedAt', { withTimezone: true }),
    liftedById: text('liftedById').references(() => users.id, {
      onDelete: 'set null',
      onUpdate: 'cascade',
    }),
    liftReason: varchar('liftReason', { length: 500 }),
    createdAt: timestamp('createdAt', { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    // Checked on every comment and photo: the sanctions of a person that are not lifted.
    index('sanctions_userId_not_lifted_idx')
      .on(table.userId)
      .where(sql`${table.liftedAt} IS NULL`),
    check(
      'sanctions_warning_has_no_end',
      sql`${table.type} = 'mute' OR ${table.endsAt} IS NULL`,
    ),
    check(
      'sanctions_ends_after_start',
      sql`${table.endsAt} IS NULL OR ${table.endsAt} > ${table.startsAt}`,
    ),
  ],
);
