import { DrizzleModerationLogReader } from '../../src/infrastructure/orm/repositories/DrizzleModerationLogReader.repository';
import { moderationLog } from '../../src/infrastructure/orm/drizzle/schema';
import type { ModerationLogScope } from '../../src/domain/types/moderation.types';
import {
  createTestDatabase,
  TestDatabase,
} from './support/database/create-test-database';
import { resetDatabase } from './support/database/reset-database';
import { TestDataFactory } from './support/factories/test-data.factory';

const ALL: ModerationLogScope = { kind: 'all' };
const NO_FILTER = { person: null, action: null };
const minutesAgo = (minutes: number) =>
  new Date(Date.now() - minutes * 60 * 1000);

describe('DrizzleModerationLogReader (integration)', () => {
  let testDb: TestDatabase;
  let factory: TestDataFactory;
  let reader: DrizzleModerationLogReader;
  let sequence = 0;

  const entry = async (input: {
    actor: string;
    actorRole?: string;
    action: string;
    targetType: string;
    targetId: string;
    metadata?: Record<string, string>;
    reason?: string;
    minutesAgo?: number;
    at?: Date;
  }) => {
    const id = `log-${(sequence += 1)}`;
    await testDb.drizzleService.db.insert(moderationLog).values({
      id,
      actor: input.actor,
      actorRole: input.actorRole ?? 'moderator',
      action: input.action,
      targetType: input.targetType,
      targetId: input.targetId,
      reason: input.reason ?? null,
      metadata: input.metadata ?? null,
      createdAt: input.at ?? minutesAgo(input.minutesAgo ?? 0),
    });
    return id;
  };

  /** A moderator hid a comment, an admin muted its author, the workflow named a super-admin. */
  const scene = async () => {
    const modo = await factory.user().withUsername('modo').create();
    const chef = await factory.user().withUsername('chef').create();
    const troll = await factory.user().withUsername('troll').create();
    const parking = await factory
      .parking()
      .withName('Parking Erlon')
      .addedBy(troll.id)
      .create();
    const comment = await factory
      .comment()
      .forParking(parking.id)
      .writtenBy(troll.id)
      .withContent('Texte injurieux')
      .create();
    const hidden = await entry({
      actor: modo.id,
      action: 'comment.hidden',
      targetType: 'comment',
      targetId: comment.id,
      metadata: {
        parkingId: parking.id,
        reasonCode: 'spam',
        closedReports: '2',
      },
      minutesAgo: 30,
    });
    const muted = await entry({
      actor: chef.id,
      actorRole: 'admin',
      action: 'user.muted',
      targetType: 'user',
      targetId: troll.id,
      reason: 'Insultes',
      metadata: { sanctionId: 's1', endsAt: 'none' },
      minutesAgo: 20,
    });
    const granted = await entry({
      actor: 'github:ahmed',
      actorRole: 'workflow',
      action: 'super_admin.granted',
      targetType: 'user',
      targetId: chef.id,
      metadata: { runId: '42', previousRole: 'admin' },
      minutesAgo: 10,
    });
    return { modo, chef, troll, parking, hidden, muted, granted };
  };

  beforeAll(async () => {
    testDb = await createTestDatabase();
    factory = new TestDataFactory(testDb.drizzleService);
    reader = new DrizzleModerationLogReader(testDb.drizzleService);
  });

  afterEach(async () => {
    await resetDatabase(testDb.drizzleService);
  });

  afterAll(async () => {
    await testDb.stop();
  });

  it('lists the newest first, with people and the parking named, never the content', async () => {
    const { modo, troll, parking, hidden, muted, granted } = await scene();

    const page = await reader.findPage(ALL, NO_FILTER, null, 10);

    expect(page.map((item) => item.id)).toEqual([granted, muted, hidden]);
    expect(page[2]).toMatchObject({
      action: 'comment.hidden',
      actor: { id: modo.id, username: 'modo', role: 'moderator' },
      target: {
        type: 'comment',
        username: null,
        parkingId: parking.id,
        parkingName: 'Parking Erlon',
      },
      metadata: { reasonCode: 'spam', closedReports: '2' },
    });
    expect(page[1].target).toMatchObject({
      type: 'user',
      username: 'troll',
      id: troll.id,
    });
    expect(page[0].actor).toEqual({
      id: 'github:ahmed',
      username: null,
      role: 'workflow',
    });
    expect(JSON.stringify(page)).not.toContain('Texte injurieux');
  });

  it('keeps a moderator to his own entries', async () => {
    const { modo, hidden } = await scene();

    const page = await reader.findPage(
      { kind: 'own', actorId: modo.id },
      NO_FILTER,
      null,
      10,
    );

    expect(page.map((item) => item.id)).toEqual([hidden]);
  });

  it('filters by person, as actor or as target, and by action', async () => {
    const { chef, muted, granted } = await scene();

    const aboutChef = await reader.findPage(
      ALL,
      { person: chef.id, action: null },
      null,
      10,
    );
    const mutes = await reader.findPage(
      ALL,
      { person: null, action: 'user.muted' },
      null,
      10,
    );

    expect(aboutChef.map((item) => item.id)).toEqual([granted, muted]);
    expect(mutes.map((item) => item.id)).toEqual([muted]);
  });

  it('pages with the cursor without skipping nor repeating an entry, even at the same instant', async () => {
    const { modo } = await scene();
    // Two entries at the same instant: the id breaks the tie.
    const instant = minutesAgo(5);
    for (const suffix of ['a', 'b']) {
      await entry({
        actor: modo.id,
        action: 'reports.dismissed',
        targetType: 'parking',
        targetId: `p-${suffix}`,
        at: instant,
      });
    }

    const seen: string[] = [];
    let cursor: { createdAt: Date; id: string } | null = null;
    for (let turn = 0; turn < 10; turn += 1) {
      const page = await reader.findPage(ALL, NO_FILTER, cursor, 2);
      seen.push(...page.map((item) => item.id));
      if (page.length < 2) break;
      const last = page[page.length - 1];
      cursor = { createdAt: last.createdAt, id: last.id };
    }

    expect(seen).toHaveLength(5);
    expect(new Set(seen).size).toBe(5);
  });
});
