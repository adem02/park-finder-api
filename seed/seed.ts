import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import * as bcrypt from 'bcrypt';
import { eq, sql } from 'drizzle-orm';
import { DrizzleService } from '../src/infrastructure/orm/drizzle/Drizzle.service';
import {
  availabilityReports,
  comments,
  contentReports,
  moderationLog,
  monthlyLeaderboard,
  parkingPhotos,
  parkings,
  userCredentials,
  userRoles,
  users,
  votes,
} from '../src/infrastructure/orm/drizzle/schema';
import { AVAILABILITY_EXPIRY_MINUTES } from '../src/domain/constants/availability.constants';
import { POINTS_PER_ACTION } from '../src/domain/constants/points.constants';
import { SYSTEM_USER } from '../src/domain/constants/user.constants';
import type { WeekDay } from '../src/domain/types/parking.types';

/**
 * Données de dev : les 91 parkings gratuits de Reims (OSM, ODbL) et une communauté fictive, plus des
 * scénarios de test fixes (rôles, signalements, photos, seuil de -5 ; voir SCENARIO).
 * Usage : `yarn seed` (ne fait rien si la base contient déjà des parkings) ou `yarn seed --reset`.
 */

interface ParkingSeed {
  id: string;
  name: string;
  totalSpots: number;
  /** `street` pour les places en bord de rue (OSM street_side) ; parking sinon. */
  kind?: 'street';
  latitude: number;
  longitude: number;
}

const DEV_ACCOUNT = {
  email: 'dev@parkfinder.local',
  password: 'Dev123!',
  username: 'dev',
};
const CONTRIBUTORS = ['camille_r', 'theo51', 'ines.m', 'lucas_reims'];
/** Un contributeur qui peut aussi se connecter : un second utilisateur ordinaire, pour voir l'app depuis un autre compte. */
const SECOND_USER = 'camille_r';
/** L'équipe de test : un compte par rôle. Tous les comptes connectables ont le mot de passe du compte de dev. */
const TEAM_ACCOUNTS = {
  superAdmin: {
    email: 'superadmin@parkfinder.local',
    username: 'superadmin_test',
  },
  admin: { email: 'admin@parkfinder.local', username: 'admin_test' },
  moderator: { email: 'moderateur@parkfinder.local', username: 'modo_test' },
} as const;
/**
 * Parkings des scénarios de test (index dans reims-free-parkings.json), toujours les mêmes :
 * - showcase : commentaire et photo d'autrui, commentaire et photo du compte de dev, signalements en attente ;
 * - devParking : ajouté par le compte de dev (pas de « Signaler un problème », « Supprimer » visible) ;
 * - teamComment : un commentaire du modérateur de test, signalé (rang : un modérateur ne le traite pas) ;
 * - nearThreshold : score net de -4, un vote négatif du compte de dev déclenche le signalement système ;
 * - alreadyFlagged : score net de -6, signalement système déjà en attente.
 */
const SCENARIO = {
  showcase: 0,
  devParking: 1,
  teamComment: 2,
  nearThreshold: 4,
  alreadyFlagged: 7,
} as const;
/**
 * Lieux partiellement gratuits (decisions.md, 2026-12-02), pour voir les trois conditions à l'écran :
 * un parking « 30 premières minutes gratuites » et des places en rue « gratuites le midi, la nuit
 * et le dimanche, 2 h max avec disque ».
 */
const PARTIAL_FREE: Partial<
  Record<
    number,
    {
      freeFirstMinutes?: number;
      maxStayMinutes?: number;
      discRequired?: boolean;
      freeWindows?: { days: WeekDay[]; from: string; to: string }[];
    }
  >
> = {
  10: { freeFirstMinutes: 30 },
  52: {
    maxStayMinutes: 120,
    discRequired: true,
    freeWindows: [
      {
        days: ['mo', 'tu', 'we', 'th', 'fr', 'sa'],
        from: '12:00',
        to: '14:00',
      },
      {
        days: ['mo', 'tu', 'we', 'th', 'fr', 'sa'],
        from: '19:00',
        to: '09:00',
      },
      { days: ['su'], from: '00:00', to: '23:59' },
    ],
  },
};
const VOTE_OVERRIDES: Partial<Record<number, { up: number; down: number }>> = {
  [SCENARIO.nearThreshold]: { up: 0, down: 4 },
  [SCENARIO.alreadyFlagged]: { up: 0, down: 6 },
};
/** Images de dev (service d'images libres, une graine fixe par photo). */
const photoUrl = (name: string) =>
  `https://picsum.photos/seed/placegratos-${name}/800/600`;
/** Assez de votants pour qu'un parking dépasse le seuil « vérifié » (score net > 10). */
const VOTERS = Array.from(
  { length: 14 },
  (_, index) => `voisin${String(index + 1).padStart(2, '0')}`,
);
const COMMENTS = [
  'Souvent des places le matin avant 9 h.',
  'Accès facile, bien éclairé le soir.',
  'Plein le samedi après-midi.',
  'Attention, une partie est réservée aux riverains.',
  'Pratique pour aller au centre à pied.',
];

const MINUTE_MS = 60 * 1000;
const DAY_MS = 24 * 60 * MINUTE_MS;

const pick = <T>(items: readonly T[], index: number): T =>
  items[index % items.length];

function assertSafeToReset(): void {
  if (process.env.NODE_ENV === 'production') {
    throw new Error('Refusing to reset data with NODE_ENV=production.');
  }
}

async function main(): Promise<void> {
  const reset = process.argv.includes('--reset');
  const drizzleService = new DrizzleService();
  const { db } = drizzleService;

  try {
    const [{ value: existing }] = await db
      .select({ value: sql<number>`count(*)::int` })
      .from(parkings);

    if (existing > 0 && !reset) {
      console.log(
        `Base déjà peuplée (${existing} parkings) : rien à faire. « yarn seed --reset » pour repartir de zéro.`,
      );
      return;
    }

    if (reset) {
      assertSafeToReset();
      await db.execute(
        sql.raw(
          // moderation_log n'a pas de clé étrangère : CASCADE ne le viderait pas.
          'TRUNCATE TABLE "content_reports", "moderation_log", "user_roles", "parking_photos", "comments", "votes", "availability_reports", "monthly_leaderboard", "user_badges", "refresh_tokens", "parkings", "user_credentials", "users" RESTART IDENTITY CASCADE',
        ),
      );
      // TRUNCATE "users" also removed the PlaceGratos system account: replay its migration.
      await db.execute(
        sql.raw(
          readFileSync(
            join(
              __dirname,
              '..',
              'drizzle',
              'migrations',
              '0007_seed_system_account.sql',
            ),
            'utf8',
          ),
        ),
      );
    }

    const now = new Date();
    const seeds = JSON.parse(
      readFileSync(join(__dirname, 'reims-free-parkings.json'), 'utf8'),
    ) as ParkingSeed[];

    // --- Utilisateurs ---------------------------------------------------
    const devId = randomUUID();
    const contributorIds = CONTRIBUTORS.map(() => randomUUID());
    const voterIds = VOTERS.map(() => randomUUID());
    const secondUserId = contributorIds[CONTRIBUTORS.indexOf(SECOND_USER)];
    const team = {
      superAdmin: { id: randomUUID(), ...TEAM_ACCOUNTS.superAdmin },
      admin: { id: randomUUID(), ...TEAM_ACCOUNTS.admin },
      moderator: { id: randomUUID(), ...TEAM_ACCOUNTS.moderator },
    };

    await db.insert(users).values([
      {
        id: devId,
        username: DEV_ACCOUNT.username,
        email: DEV_ACCOUNT.email,
        points: 0,
      },
      ...CONTRIBUTORS.map((username, index) => ({
        id: contributorIds[index],
        username,
        email: `${username.replace('.', '-')}@parkfinder.local`,
        points: 0,
      })),
      ...VOTERS.map((username, index) => ({
        id: voterIds[index],
        username,
        email: `${username}@parkfinder.local`,
        points: 0,
      })),
      ...Object.values(team).map(({ id, username, email }) => ({
        id,
        username,
        email,
        points: 0,
      })),
    ]);
    // Comptes connectables : dev, le second utilisateur et l'équipe, avec le même mot de passe.
    const passwordHash = await bcrypt.hash(DEV_ACCOUNT.password, 10);
    await db.insert(userCredentials).values(
      [devId, secondUserId, ...Object.values(team).map(({ id }) => id)].map(
        (userId) => ({
          id: randomUUID(),
          userId,
          provider: 'local' as const,
          passwordHash,
        }),
      ),
    );

    // --- Parkings ---------------------------------------------------------
    const points = new Map<string, number>();
    const award = (userId: string, amount: number) =>
      points.set(userId, (points.get(userId) ?? 0) + amount);

    await db.insert(parkings).values(
      seeds.map((seed, index) => {
        const addedById =
          index === SCENARIO.devParking ? devId : pick(contributorIds, index);
        award(addedById, POINTS_PER_ACTION.PARKING_ADDED);
        return {
          id: seed.id,
          name: seed.name,
          totalSpots: seed.totalSpots,
          kind: seed.kind ?? ('parking' as const),
          ...(PARTIAL_FREE[index]
            ? { pricing: 'partial' as const, ...PARTIAL_FREE[index] }
            : {}),
          photos: [],
          latitude: seed.latitude,
          longitude: seed.longitude,
          addedById,
          // Dates d'ajout étalées : le tri « ajoutés récemment » a du sens.
          createdAt: new Date(now.getTime() - ((index * 13) % 120) * DAY_MS),
        };
      }),
    );
    await db.execute(
      sql`UPDATE parkings SET location = ST_SetSRID(ST_MakePoint(longitude, latitude), 4326)::geography`,
    );

    // --- Signalements : récent, ancien, complet, ou aucun -------------------
    const reports = seeds.flatMap((seed, index) => {
      const minutesAgo = [3, 12, 6, null, null][index % 5];
      if (minutesAgo === null) return [];
      const reportedAt = new Date(now.getTime() - minutesAgo * MINUTE_MS);
      const spots =
        index % 5 === 2
          ? 0
          : Math.max(
              1,
              Math.round(seed.totalSpots * (index % 3 === 0 ? 0.6 : 0.2)),
            );
      const reportedById = pick(contributorIds, index + 1);
      award(reportedById, POINTS_PER_ACTION.AVAILABILITY_REPORTED);
      return [
        {
          id: randomUUID(),
          parkingId: seed.id,
          reportedById,
          availableSpots: Math.min(spots, seed.totalSpots),
          reportedAt,
          expiresAt: new Date(
            reportedAt.getTime() + AVAILABILITY_EXPIRY_MINUTES * MINUTE_MS,
          ),
        },
      ];
    });
    if (reports.length > 0)
      await db.insert(availabilityReports).values(reports);

    // --- Votes : un parking sur trois est « vérifié » (score net > 10) -------
    const voteRows = seeds.flatMap((seed, index) => {
      const override = VOTE_OVERRIDES[index];
      const upvotes =
        override?.up ?? (index % 3 === 0 ? 11 + (index % 4) : index % 4);
      const downvotes = override?.down ?? (index % 3 === 0 ? 0 : index % 2);
      return [
        ...voterIds
          .slice(0, upvotes)
          .map((votedById) => ({ votedById, voteType: 'UPVOTE' as const })),
        ...voterIds.slice(upvotes, upvotes + downvotes).map((votedById) => ({
          votedById,
          voteType: 'DOWNVOTE' as const,
        })),
      ].map((vote) => {
        award(vote.votedById, POINTS_PER_ACTION.VOTE_CAST);
        return { id: randomUUID(), parkingId: seed.id, ...vote };
      });
    });
    if (voteRows.length > 0) await db.insert(votes).values(voteRows);

    // --- Commentaires : un parking sur deux --------------------------------
    const commentRows = seeds.flatMap((seed, index) =>
      index % 2 === 1
        ? []
        : Array.from({ length: (index % 4) + 1 }, (_, position) => ({
            id: randomUUID(),
            parkingId: seed.id,
            authorId: pick(contributorIds, index + position + 1),
            content: pick(COMMENTS, index + position),
            createdAt: new Date(
              now.getTime() -
                (position + 1) * ((index % 5) + 1) * 60 * MINUTE_MS,
            ),
          })),
    );
    if (commentRows.length > 0) await db.insert(comments).values(commentRows);

    // --- Scénarios de test : équipe, contenu à soi et d'autrui, signalements ----
    const scenario = await seedScenarios(db, {
      now,
      seeds,
      devId,
      secondUserId,
      voterIds,
      team,
      othersCommentOnShowcase: commentRows.find(
        (row) => row.parkingId === seeds[SCENARIO.showcase].id,
      ),
    });

    // --- Points et classement du mois -------------------------------------
    const month = now.toISOString().slice(0, 7);
    const ranking = [...points.entries()].sort((a, b) => b[1] - a[1]);
    for (const [userId, total] of ranking) {
      await db
        .update(users)
        .set({ points: total })
        .where(sql`${users.id} = ${userId}`);
    }
    await db.insert(monthlyLeaderboard).values(
      ranking.map(([userId, monthlyPoints], index) => ({
        id: randomUUID(),
        userId,
        month,
        monthlyPoints,
        rank: index + 1,
      })),
    );

    console.log(
      `Seed terminé : ${seeds.length} parkings, ${reports.length} signalements, ${voteRows.length} votes, ${commentRows.length} commentaires.`,
    );
    console.log(
      [
        `Comptes (mot de passe ${DEV_ACCOUNT.password} pour tous) :`,
        `  ${DEV_ACCOUNT.email} (utilisateur)`,
        `  ${SECOND_USER}@parkfinder.local (utilisateur)`,
        `  ${team.moderator.email} (modérateur)`,
        `  ${team.admin.email} (admin)`,
        `  ${team.superAdmin.email} (super-admin)`,
        'Scénarios :',
        `  « ${scenario.showcase} » : commentaires et photos à vous et à d'autres, signalements en attente`,
        `  « ${scenario.devParking} » : ajouté par dev`,
        `  « ${scenario.nearThreshold} » : score -4, un vote négatif de dev déclenche le signalement système`,
        `  « ${scenario.alreadyFlagged} » : score -6, signalement système en attente`,
        `  ${scenario.reports} signalements de contenu (dont 1 déjà classé)`,
      ].join('\n'),
    );
  } finally {
    await drizzleService.onModuleDestroy();
  }
}

type Database = DrizzleService['db'];

/**
 * Les scénarios de test (voir SCENARIO). Les rôles passent par user_roles comme en prod, avec leurs
 * entrées au journal ; la nomination d'un admin n'a pas encore d'action au journal (phase 2).
 */
async function seedScenarios(
  db: Database,
  input: {
    now: Date;
    seeds: ParkingSeed[];
    devId: string;
    secondUserId: string;
    voterIds: string[];
    team: Record<'superAdmin' | 'admin' | 'moderator', { id: string }>;
    othersCommentOnShowcase: { id: string } | undefined;
  },
): Promise<{
  showcase: string;
  devParking: string;
  nearThreshold: string;
  alreadyFlagged: string;
  reports: number;
}> {
  const { now, seeds, devId, secondUserId, voterIds, team } = input;
  const at = (minutesAgo: number) =>
    new Date(now.getTime() - minutesAgo * MINUTE_MS);
  const showcase = seeds[SCENARIO.showcase];

  await db.insert(userRoles).values([
    {
      userId: team.superAdmin.id,
      role: 'super_admin',
      grantedBy: 'github:seed',
    },
    { userId: team.admin.id, role: 'admin', grantedBy: team.superAdmin.id },
    {
      userId: team.moderator.id,
      role: 'moderator',
      grantedBy: team.superAdmin.id,
    },
  ]);
  await db.insert(moderationLog).values([
    {
      id: randomUUID(),
      actor: 'github:seed',
      actorRole: 'workflow',
      action: 'super_admin.granted',
      targetType: 'user',
      targetId: team.superAdmin.id,
      reason: 'Données de dev',
      metadata: { previousRole: 'user' },
      createdAt: at(60 * 24),
    },
    {
      id: randomUUID(),
      actor: team.superAdmin.id,
      actorRole: 'super_admin',
      action: 'moderator.appointed',
      targetType: 'user',
      targetId: team.moderator.id,
      reason: 'Données de dev',
      createdAt: at(60 * 23),
    },
  ]);

  const devCommentId = randomUUID();
  const teamCommentId = randomUUID();
  await db.insert(comments).values([
    {
      id: devCommentId,
      parkingId: showcase.id,
      authorId: devId,
      content: 'Mon commentaire de test : pas de drapeau sur le mien.',
      createdAt: at(10),
    },
    {
      id: teamCommentId,
      parkingId: seeds[SCENARIO.teamComment].id,
      authorId: team.moderator.id,
      content: 'Commentaire du modérateur de test.',
      createdAt: at(20),
    },
  ]);

  const othersPhoto = {
    id: randomUUID(),
    parkingId: showcase.id,
    url: photoUrl('camille'),
    addedById: secondUserId,
  };
  const devPhoto = {
    id: randomUUID(),
    parkingId: showcase.id,
    url: photoUrl('dev'),
    addedById: devId,
  };
  await db.insert(parkingPhotos).values([othersPhoto, devPhoto]);
  await db
    .update(parkings)
    .set({ photos: [othersPhoto.url, devPhoto.url] })
    .where(eq(parkings.id, showcase.id));

  const reports = [
    {
      reporterId: voterIds[0],
      parkingId: showcase.id,
      reason: 'paying' as const,
      details: 'Un panneau payant a été posé à l’entrée.',
    },
    {
      reporterId: secondUserId,
      parkingId: showcase.id,
      commentId: devCommentId,
      reason: 'inappropriate' as const,
    },
    {
      reporterId: voterIds[2],
      parkingId: showcase.id,
      photoId: othersPhoto.id,
      reason: 'personal_data' as const,
      details: 'On lit une plaque d’immatriculation.',
    },
    {
      reporterId: voterIds[3],
      parkingId: seeds[SCENARIO.teamComment].id,
      commentId: teamCommentId,
      reason: 'other' as const,
      details: 'Ton agressif.',
    },
    {
      reporterId: SYSTEM_USER.id,
      parkingId: seeds[SCENARIO.alreadyFlagged].id,
      reason: 'downvoted' as const,
    },
    ...(input.othersCommentOnShowcase
      ? [
          {
            reporterId: voterIds[1],
            parkingId: showcase.id,
            commentId: input.othersCommentOnShowcase.id,
            reason: 'spam' as const,
          },
        ]
      : []),
    // Historique : un signalement déjà classé sans suite par le modérateur.
    {
      reporterId: voterIds[4],
      parkingId: seeds[SCENARIO.devParking].id,
      reason: 'not_exists' as const,
      status: 'dismissed' as const,
      handledById: team.moderator.id,
      handledAt: at(30),
    },
  ];
  await db.insert(contentReports).values(
    reports.map((report, index) => ({
      id: randomUUID(),
      createdAt: at(90 - index * 10),
      ...report,
    })),
  );

  return {
    showcase: showcase.name,
    devParking: seeds[SCENARIO.devParking].name,
    nearThreshold: seeds[SCENARIO.nearThreshold].name,
    alreadyFlagged: seeds[SCENARIO.alreadyFlagged].name,
    reports: reports.length,
  };
}

main().catch((error: unknown) => {
  console.error('Seed failed:', error);
  process.exit(1);
});
