import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Equals, IsOptional, IsString, MaxLength } from 'class-validator';
import { USERNAME_MAX_LENGTH } from '../../../domain/constants/user.constants';
import type { UpdateProfileResponse } from '../../../application/user/UpdateProfile.use-case';

export class UpdateProfileInputDTO {
  @ApiPropertyOptional({
    example: 'camille_r',
    description:
      'New username (3 to 50 characters once trimmed, unique without case).',
  })
  @IsOptional()
  @IsString()
  // Trimmed then checked by the domain; this only bounds the raw input.
  @MaxLength(USERNAME_MAX_LENGTH + 20)
  username?: string;

  @ApiPropertyOptional({
    enum: [true],
    description: 'Stop showing the photo (the one from Google): it is erased.',
  })
  @IsOptional()
  @Equals(true)
  removePhoto?: true;
}

export class UpdateProfileOutputDTO {
  @ApiProperty()
  readonly id: string;

  @ApiProperty({ example: 'camille_r' })
  readonly username: string;

  @ApiProperty({ nullable: true, type: String })
  readonly photoUrl: string | null;

  constructor(response: UpdateProfileResponse) {
    this.id = response.id;
    this.username = response.username;
    this.photoUrl = response.photoUrl;
  }
}
