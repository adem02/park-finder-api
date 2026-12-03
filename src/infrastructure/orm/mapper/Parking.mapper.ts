import { Parking as DomainParking } from '../../../domain/entities/Parking';
import { CoordinatesVO } from '../../../domain/value-objects/Coordinates.vo';
import { UserMapper } from './User.mapper';
import { User as DomainUser } from '../../../domain/entities/User';
import { PointsBalanceVO } from '../../../domain/value-objects/PointsBalance.vo';
import type {
  FreeWindow,
  ParkingKind,
  ParkingPricing,
} from '../../../domain/types/parking.types';
import { FreeConditionsVO } from '../../../domain/value-objects/FreeConditions.vo';
import {
  ModerationDecisionMapper,
  type ModerationColumns,
} from './ModerationDecision.mapper';

interface UserModel {
  id: string;
  username: string;
  email: string | null;
  points: number;
  createdAt: Date;
  updatedAt: Date | null;
}

interface ParkingModel {
  id: string;
  name: string;
  totalSpots: number;
  /** Absent when the row is built by hand (then `parking`). */
  kind?: ParkingKind;
  /** Absent when the row is built by hand (then totally free). */
  pricing?: ParkingPricing;
  freeFirstMinutes?: number | null;
  maxStayMinutes?: number | null;
  discRequired?: boolean;
  freeWindows?: FreeWindow[] | null;
  photos: string[] | null;
  latitude: number;
  longitude: number;
  addedById: string;
  createdAt: Date;
  updatedAt: Date | null;
  addedBy?: UserModel | null;
  /** Read with the parking row; absent when built by hand (then not "à vérifier"). */
  status?: ModerationColumns['status'];
  moderatedById?: ModerationColumns['moderatedById'];
  moderatedByRole?: ModerationColumns['moderatedByRole'];
  moderatedAt?: ModerationColumns['moderatedAt'];
  moderationReason?: ModerationColumns['moderationReason'];
  moderationNote?: ModerationColumns['moderationNote'];
}

export class ParkingMapper {
  static toDomain(model: ParkingModel): DomainParking {
    const coordinates = CoordinatesVO.reconstruct(
      model.latitude,
      model.longitude,
    );

    const addedBy = model.addedBy
      ? UserMapper.toDomain(model.addedBy)
      : DomainUser.reconstitute({
          id: model.addedById,
          username: '',
          pointsBalance: PointsBalanceVO.create(0),
          createdAt: new Date(),
        });

    return DomainParking.reconstitute({
      id: model.id,
      name: model.name,
      totalSpots: model.totalSpots,
      kind: model.kind,
      freeConditions: FreeConditionsVO.reconstitute({
        pricing: model.pricing,
        freeFirstMinutes: model.freeFirstMinutes,
        maxStayMinutes: model.maxStayMinutes,
        discRequired: model.discRequired,
        freeWindows: model.freeWindows,
      }),
      photos: model.photos ?? [],
      coordinates,
      addedBy,
      createdAt: model.createdAt,
      updatedAt: model.updatedAt ?? undefined,
      verification: model.status
        ? ModerationDecisionMapper.toDomain({
            status: model.status,
            moderatedById: model.moderatedById ?? null,
            moderatedByRole: model.moderatedByRole ?? null,
            moderatedAt: model.moderatedAt ?? null,
            moderationReason: model.moderationReason ?? null,
            moderationNote: model.moderationNote ?? null,
          })
        : null,
    });
  }
}
