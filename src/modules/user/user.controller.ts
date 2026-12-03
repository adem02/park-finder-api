import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Patch,
  Query,
  Res,
} from '@nestjs/common';
import type { Response } from 'express';
import {
  ApiBearerAuth,
  ApiNoContentResponse,
  ApiOperation,
  ApiQuery,
  ApiResponse,
} from '@nestjs/swagger';
import { GetUser } from '../auth/decorators/get-user.decorator';
import type { DecodedToken } from '../../application/types/auth.types';
import { GetUserProfileUseCase } from '../../application/user/GetUserProfile.use-case';
import { GetLeaderboardUseCase } from '../../application/leaderboard/GetLeaderboard.use-case';
import { DeleteAccountUseCase } from '../../application/user/DeleteAccount.use-case';
import { UpdateProfileUseCase } from '../../application/user/UpdateProfile.use-case';
import {
  UpdateProfileInputDTO,
  UpdateProfileOutputDTO,
} from './dto/UpdateProfile.dto';
import { RefreshTokenCookie } from '../auth/RefreshTokenCookie';
import { GetUserProfileOutputDTO } from './dto/GetUserProfile.dto';
import { GetLeaderboardOutputDTO } from './dto/GetLeaderboard.dto';
import type { YearMonth } from '../../domain/types/leaderboard.types';

@ApiBearerAuth()
@Controller('users')
export class UserController {
  constructor(
    private readonly getUserProfileUseCase: GetUserProfileUseCase,
    private readonly getLeaderboardUseCase: GetLeaderboardUseCase,
    private readonly deleteAccountUseCase: DeleteAccountUseCase,
    private readonly updateProfileUseCase: UpdateProfileUseCase,
    private readonly refreshCookie: RefreshTokenCookie,
  ) {}

  @Get('me')
  @ApiOperation({ summary: 'Get the authenticated user full profile' })
  @ApiResponse({ status: 200, type: GetUserProfileOutputDTO })
  async getMe(@GetUser() user: DecodedToken) {
    const response = await this.getUserProfileUseCase.execute({
      userId: user.userId,
    });

    return new GetUserProfileOutputDTO(response);
  }

  @Patch('me')
  @ApiOperation({
    summary:
      'Edit the authenticated profile: username, removing the (Google) photo',
  })
  @ApiResponse({ status: 200, type: UpdateProfileOutputDTO })
  @ApiResponse({
    status: 409,
    description: 'Username already taken (case ignored)',
  })
  async updateMe(
    @GetUser() user: DecodedToken,
    @Body() body: UpdateProfileInputDTO,
  ) {
    const response = await this.updateProfileUseCase.execute({
      userId: user.userId,
      username: body.username,
      removePhoto: body.removePhoto,
    });
    return new UpdateProfileOutputDTO(response);
  }

  @Delete('me')
  @HttpCode(204)
  @ApiOperation({
    summary:
      'Delete the authenticated account (anonymized: parkings kept under PlaceGratos, comments deleted)',
  })
  @ApiNoContentResponse()
  async deleteMe(
    @GetUser() user: DecodedToken,
    @Res({ passthrough: true }) res: Response,
  ): Promise<void> {
    await this.deleteAccountUseCase.execute({ userId: user.userId });
    this.refreshCookie.clear(res);
  }

  @Get('leaderboard')
  @ApiOperation({ summary: 'Get the monthly leaderboard' })
  @ApiQuery({
    name: 'month',
    required: false,
    example: '2026-05',
    description: 'YearMonth (YYYY-MM). Defaults to current month.',
  })
  @ApiResponse({ status: 200, type: GetLeaderboardOutputDTO })
  async getLeaderboard(
    @GetUser() user: DecodedToken,
    @Query('month') month?: YearMonth,
  ) {
    const response = await this.getLeaderboardUseCase.execute({
      month,
      userId: user.userId,
    });

    return new GetLeaderboardOutputDTO(response);
  }
}
