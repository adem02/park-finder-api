import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { RefreshTokenResponse } from '../../../application/auth/RefreshToken.use-case';

export class RefreshTokenOutputDTO {
  @ApiProperty({ example: 'eyJhbGci...' })
  readonly accessToken: string;

  @ApiPropertyOptional({
    example: { id: 'a1b2c3', username: 'johndoe', email: 'john@example.com' },
    description:
      'Who the session belongs to (same shape as login): the app needs no /users/me to resume.',
  })
  readonly user?: {
    id: string;
    username: string;
    email?: string;
    photoUrl?: string;
  };

  constructor(response: RefreshTokenResponse) {
    this.accessToken = response.accessToken;
    if (response.user) {
      this.user = {
        id: response.user.id,
        username: response.user.username,
        email: response.user.email,
        photoUrl: response.user.photoUrl,
      };
    }
  }
}
