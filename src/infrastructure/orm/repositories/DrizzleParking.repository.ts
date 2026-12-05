import { Injectable } from '@nestjs/common';
import { desc, eq, inArray, sql } from 'drizzle-orm';
import { ParkingRepository } from '../../../application/gateway/Parking.repository';
import { Parking } from '../../../domain/entities/Parking';
import type {
  FindNearByOptions,
  NearbyParkingItem,
  ParkingWithScore,
} from '../../../domain/types/parking.types';
import { CoordinatesVO } from '../../../domain/value-objects/Coordinates.vo';
import { ParkingScoreVO } from '../../../domain/value-objects/ParkingScore.vo';
import { DrizzleService } from '../drizzle/Drizzle.service';
import { parkingPhotos, parkings, users, votes } from '../drizzle/schema';
import { UuidGenerator } from '../../../common/utils/UuidGenerator';
import { ParkingMapper } from '../mapper/Parking.mapper';
import { VERIFIED_THRESHOLD } from '../../../domain/constants/parking.constants';
import { AVAILABILITY_EXPIRY_MINUTES } from '../../../domain/constants/availability.constants';
import { AvailabilityMapper } from '../mapper/Availability.mapper';

interface ParkingRow {
  [key: string]: unknown;
  id: string;
  name: string;
  totalSpots: number;
  photos: string[] | null;
  latitude: number;
  longitude: number;
  addedById: string;
  createdAt: Date;
  updatedAt: Date | null;
}

/** A row of the nearby search: the parking (p.*), its author (u_), votes and latest report (r_). */
interface NearbyRow extends ParkingRow {
  distance: number | string;
  u_id: string;
  u_username: string;
  u_email: string | null;
  u_points: number;
  u_createdAt: Date | string;
  u_updatedAt: Date | string | null;
  upvotes: number;
  downvotes: number;
  r_id: string | null;
  r_reportedById: string | null;
  r_availableSpots: number | null;
  r_reportedAt: Date | string | null;
}

@Injectable()
export class DrizzleParkingRepository implements ParkingRepository {
  constructor(private readonly drizzleService: DrizzleService) {}

  async findNearBy(
    coordinates: CoordinatesVO,
    options: FindNearByOptions = {},
  ): Promise<Parking[]> {
    const { latitude, longitude } = coordinates;
    const { radius = 5000, limit = 10 } = options;

    const result = await this.drizzleService.db.execute<ParkingRow>(sql`
      WITH ref AS (
        SELECT ST_SetSRID(ST_MakePoint(${longitude}, ${latitude}), 4326)::geography AS point
      )
      SELECT p.*
      FROM parkings p, ref
      WHERE ST_DWithin(p.location, ref.point, ${radius})
      ORDER BY ST_Distance(p.location, ref.point) ASC
      LIMIT ${limit}
    `);

    return result.rows.map((row) =>
      ParkingMapper.toDomain({
        ...row,
        createdAt: new Date(row.createdAt),
        updatedAt: row.updatedAt ? new Date(row.updatedAt) : null,
      }),
    );
  }

  /**
   * The nearest parkings with their score and latest report, in one query (audit Slow 4G, lot 3).
   * The filters (spots, available, verified) are applied before the limit: a filtered search finds
   * every match within the radius, not only among the N nearest.
   */
  async findNearByWithDetails(
    coordinates: CoordinatesVO,
    options: FindNearByOptions = {},
  ): Promise<NearbyParkingItem[]> {
    const { latitude, longitude } = coordinates;
    const {
      radius = 5000,
      limit = 10,
      minSpots,
      available,
      verified,
      pricing,
    } = options;

    const result = await this.drizzleService.db.execute<NearbyRow>(sql`
      WITH ref AS (
        SELECT ST_SetSRID(ST_MakePoint(${longitude}, ${latitude}), 4326)::geography AS point
      )
      SELECT p.*,
        ST_Distance(p.location, ref.point) AS distance,
        u.id AS "u_id", u.username AS "u_username", u.email AS "u_email",
        u.points AS "u_points", u."createdAt" AS "u_createdAt", u."updatedAt" AS "u_updatedAt",
        v.upvotes, v.downvotes,
        r.id AS "r_id", r."reportedById" AS "r_reportedById",
        r."availableSpots" AS "r_availableSpots", r."reportedAt" AS "r_reportedAt"
      FROM parkings p
      CROSS JOIN ref
      JOIN users u ON u.id = p."addedById"
      CROSS JOIN LATERAL (
        SELECT count(*) FILTER (WHERE "voteType" = 'UPVOTE')::int AS upvotes,
               count(*) FILTER (WHERE "voteType" = 'DOWNVOTE')::int AS downvotes
        FROM votes WHERE "parkingId" = p.id
      ) v
      LEFT JOIN LATERAL (
        SELECT id, "reportedById", "availableSpots", "reportedAt"
        FROM availability_reports
        WHERE "parkingId" = p.id AND expired = false
        ORDER BY "reportedAt" DESC
        LIMIT 1
      ) r ON true
      WHERE ST_DWithin(p.location, ref.point, ${radius})
        ${minSpots !== undefined ? sql`AND p."totalSpots" >= ${minSpots}` : sql``}
        ${verified ? sql`AND (v.upvotes - v.downvotes) > ${VERIFIED_THRESHOLD}` : sql``}
        ${pricing ? sql`AND p.pricing = ${pricing}` : sql``}
        ${
          available
            ? sql`AND r."availableSpots" > 0
                AND r."reportedAt" > now() - make_interval(mins => ${AVAILABILITY_EXPIRY_MINUTES})`
            : sql``
        }
      ORDER BY distance ASC
      LIMIT ${limit}
    `);

    return result.rows.map((row) => {
      const parkingWithAddedBy = {
        ...row,
        createdAt: new Date(row.createdAt),
        updatedAt: row.updatedAt ? new Date(row.updatedAt) : null,
        addedBy: {
          id: row.u_id,
          username: row.u_username,
          email: row.u_email,
          points: row.u_points,
          createdAt: new Date(row.u_createdAt),
          updatedAt: row.u_updatedAt ? new Date(row.u_updatedAt) : null,
        },
      };
      const latestReport = row.r_id
        ? AvailabilityMapper.toDomain({
            id: row.r_id,
            parkingId: row.id,
            reportedById: row.r_reportedById ?? '',
            availableSpots: Number(row.r_availableSpots),
            reportedAt: new Date(row.r_reportedAt ?? 0),
            parking: parkingWithAddedBy,
          })
        : null;

      return {
        parking: ParkingMapper.toDomain(parkingWithAddedBy),
        score: ParkingScoreVO.create(
          Number(row.upvotes),
          Number(row.downvotes),
        ),
        latestReport,
        distanceMeters: Number(row.distance),
      };
    });
  }

  async findById(id: string): Promise<Parking | null> {
    const [row] = await this.drizzleService.db
      .select({ parking: parkings, addedBy: users })
      .from(parkings)
      .innerJoin(users, eq(parkings.addedById, users.id))
      .where(eq(parkings.id, id))
      .limit(1);

    return row
      ? ParkingMapper.toDomain({ ...row.parking, addedBy: row.addedBy })
      : null;
  }

  async create(parking: Parking): Promise<void> {
    await this.drizzleService.db.transaction(async (tx) => {
      await tx.insert(parkings).values({
        id: parking.id,
        name: parking.name,
        totalSpots: parking.totalSpots,
        kind: parking.kind,
        pricing: parking.freeConditions.pricing,
        freeFirstMinutes: parking.freeConditions.freeFirstMinutes,
        maxStayMinutes: parking.freeConditions.maxStayMinutes,
        discRequired: parking.freeConditions.discRequired,
        freeWindows:
          parking.freeConditions.freeWindows.length > 0
            ? [...parking.freeConditions.freeWindows]
            : null,
        photos: parking.photos as string[],
        latitude: parking.coordinates.latitude,
        longitude: parking.coordinates.longitude,
        addedById: parking.addedBy.id,
        createdAt: parking.createdAt,
        updatedAt: parking.updatedAt,
      });

      await tx.execute(sql`
        UPDATE parkings
        SET location = ST_SetSRID(ST_MakePoint(${parking.coordinates.longitude}, ${parking.coordinates.latitude}), 4326)::geography
        WHERE id = ${parking.id}
      `);

      // Photos posted with the parking: in the ledger too, worth no points of their own.
      if (parking.photos.length > 0) {
        await tx.insert(parkingPhotos).values(
          parking.photos.map((url) => ({
            id: UuidGenerator.Generate(),
            parkingId: parking.id,
            url,
            addedById: parking.addedBy.id,
            awardedPoints: 0,
            createdAt: parking.createdAt,
          })),
        );
      }
    });
  }

  async findByUserId(
    userId: string,
    limit?: number,
  ): Promise<ParkingWithScore[]> {
    const query = this.drizzleService.db
      .select({ parking: parkings, addedBy: users })
      .from(parkings)
      .innerJoin(users, eq(parkings.addedById, users.id))
      .where(eq(parkings.addedById, userId))
      .orderBy(desc(parkings.createdAt));
    // The profile shows 5: no need to load (and score) every parking of the person.
    const parkingRows = await (limit === undefined
      ? query
      : query.limit(limit));

    const parkingIds = parkingRows.map((row) => row.parking.id);
    // Votes counted by the database, per parking (not loaded row by row).
    const counts = parkingIds.length
      ? await this.drizzleService.db
          .select({
            parkingId: votes.parkingId,
            upvotes: sql<number>`count(*) filter (where ${votes.voteType} = 'UPVOTE')::int`,
            downvotes: sql<number>`count(*) filter (where ${votes.voteType} = 'DOWNVOTE')::int`,
          })
          .from(votes)
          .where(inArray(votes.parkingId, parkingIds))
          .groupBy(votes.parkingId)
      : [];
    const countsByParkingId = new Map(
      counts.map((row) => [row.parkingId, row]),
    );

    return parkingRows.map((row) => {
      const count = countsByParkingId.get(row.parking.id);
      const upvotes = count?.upvotes ?? 0;
      const downvotes = count?.downvotes ?? 0;

      return {
        parking: ParkingMapper.toDomain({
          ...row.parking,
          addedBy: row.addedBy,
        }),
        score: ParkingScoreVO.create(upvotes, downvotes),
        votesCount: upvotes + downvotes,
      };
    });
  }

  async lockForUpdate(id: string): Promise<void> {
    // NO KEY UPDATE: waits for another vote change on this parking, but does not block inserts
    // that only reference it (votes, comments, photos take a KEY SHARE lock for their foreign key).
    await this.drizzleService.db
      .select({ id: parkings.id })
      .from(parkings)
      .where(eq(parkings.id, id))
      .for('no key update');
  }

  async deleteById(id: string): Promise<void> {
    await this.drizzleService.db.delete(parkings).where(eq(parkings.id, id));
  }

  async hasContributionsFromOthers(
    parkingId: string,
    authorId: string,
  ): Promise<boolean> {
    const { rows } = await this.drizzleService.db.execute<{
      contributed: boolean;
    }>(sql`
      SELECT
        EXISTS (SELECT 1 FROM votes WHERE "parkingId" = ${parkingId} AND "votedById" <> ${authorId})
        OR EXISTS (SELECT 1 FROM comments WHERE "parkingId" = ${parkingId} AND "authorId" <> ${authorId})
        OR EXISTS (SELECT 1 FROM parking_photos WHERE "parkingId" = ${parkingId} AND "addedById" <> ${authorId})
        OR EXISTS (
          SELECT 1 FROM availability_reports
          WHERE "parkingId" = ${parkingId} AND "reportedById" <> ${authorId}
        ) AS contributed
    `);
    return rows[0]?.contributed === true;
  }
}
