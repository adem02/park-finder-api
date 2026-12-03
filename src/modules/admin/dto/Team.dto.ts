import { ApiProperty } from '@nestjs/swagger';
import { IsString, MaxLength, MinLength } from 'class-validator';
import type { TeamGrantor } from '../../../application/gateway';
import type { TeamMemberView } from '../../../application/moderation/ListTeam.use-case';
import type { UserSearchView } from '../../../application/moderation/SearchUsers.use-case';
import { USER_SEARCH_MIN_LENGTH } from '../../../domain/constants/team.constants';
import { USERNAME_MAX_LENGTH } from '../../../domain/constants/user.constants';
import { CAPABILITIES } from '../../../domain/constants/role.constants';

class TeamGrantorDTO {
  @ApiProperty({ enum: ['user', 'workflow'] })
  readonly kind!: string;

  @ApiProperty({ required: false, description: 'kind "user": a user id' })
  readonly id?: string;

  @ApiProperty({
    required: false,
    type: String,
    nullable: true,
    description:
      'kind "user": pseudonym, null if the account was deleted since',
  })
  readonly username?: string | null;

  @ApiProperty({
    required: false,
    description: 'kind "workflow": the GitHub login that ran it',
  })
  readonly login?: string;
}

class TeamCapabilityDTO {
  @ApiProperty({ enum: CAPABILITIES })
  readonly name!: string;

  @ApiProperty({ type: Date, nullable: true, description: 'null: no end' })
  readonly expiresAt!: Date | null;
}

export class TeamMemberDTO {
  @ApiProperty() readonly userId: string;
  @ApiProperty({ description: 'Pseudonym, never the email' })
  readonly username: string;
  @ApiProperty({ enum: ['moderator', 'admin', 'super_admin'] })
  readonly role: string;
  @ApiProperty() readonly grantedAt: Date;
  @ApiProperty({ type: TeamGrantorDTO }) readonly grantedBy: TeamGrantor;
  @ApiProperty({ description: 'Whether the caller may take this role back' })
  readonly canRemove: boolean;
  @ApiProperty({
    type: [TeamCapabilityDTO],
    description:
      'An admin’s capabilities in force (super-admin only); empty otherwise',
  })
  readonly capabilities: TeamCapabilityDTO[];

  constructor(member: TeamMemberView) {
    this.userId = member.userId;
    this.username = member.username;
    this.role = member.role;
    this.grantedAt = member.grantedAt;
    this.grantedBy = { ...member.grantedBy };
    this.canRemove = member.canRemove;
    this.capabilities = member.capabilities.map((grant) => ({
      name: grant.capability,
      expiresAt: grant.expiresAt,
    }));
  }
}

export class TeamOutputDTO {
  @ApiProperty({ type: [TeamMemberDTO] })
  readonly members: TeamMemberDTO[];

  constructor(members: TeamMemberView[]) {
    this.members = members.map((member) => new TeamMemberDTO(member));
  }
}

export class UserSearchQueryDTO {
  @ApiProperty({
    minLength: USER_SEARCH_MIN_LENGTH,
    maxLength: USERNAME_MAX_LENGTH,
    description: 'Start of the username, case-insensitive',
  })
  @IsString()
  @MinLength(USER_SEARCH_MIN_LENGTH)
  @MaxLength(USERNAME_MAX_LENGTH)
  q!: string;
}

export class UserSearchResultDTO {
  @ApiProperty() readonly userId: string;
  @ApiProperty({ description: 'Pseudonym, never the email' })
  readonly username: string;
  @ApiProperty({ enum: ['user', 'moderator', 'admin', 'super_admin'] })
  readonly role: string;
  @ApiProperty({ description: 'A mute in force: cannot be appointed (D7)' })
  readonly isMuted: boolean;
  @ApiProperty({
    enum: ['moderator', 'admin'],
    isArray: true,
    description: 'The roles the caller may appoint this person to now',
  })
  readonly canAppointAs: string[];

  constructor(person: UserSearchView) {
    this.userId = person.userId;
    this.username = person.username;
    this.role = person.role;
    this.isMuted = person.isMuted;
    this.canAppointAs = [...person.canAppointAs];
  }
}

export class UserSearchOutputDTO {
  @ApiProperty({ type: [UserSearchResultDTO] })
  readonly users: UserSearchResultDTO[];

  constructor(people: UserSearchView[]) {
    this.users = people.map((person) => new UserSearchResultDTO(person));
  }
}
