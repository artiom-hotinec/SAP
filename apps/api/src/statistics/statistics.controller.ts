import {
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  UseGuards,
} from '@nestjs/common';
import { StatisticsService } from './statistics.service.js';
import { ApiOkResponse, ApiForbiddenResponse } from '@nestjs/swagger';
import { StatisticsDto } from './dto.js';
import { AuthGuard } from '../auth/guards/auth.guard.js';
import { Roles } from '../auth/decorators/roles.decorator.js';
import { RolesGuard } from '../auth/guards/roles.guard.js';
import { UserRole } from '../generated/prisma/enums.js';

@Controller('statistics')
@UseGuards(AuthGuard, RolesGuard)
@Roles(UserRole.PROVIDER, UserRole.PORTAL_ADMIN, UserRole.SUPER_ADMIN)
@ApiForbiddenResponse({
  description: 'The role is not allowed (forbidden-role)',
})
export class StatisticsController {
  constructor(private statisticsService: StatisticsService) {}

  @Get()
  @ApiOkResponse({
    type: StatisticsDto,
  })
  @HttpCode(HttpStatus.OK)
  getStatistics(): Promise<StatisticsDto> {
    return this.statisticsService.getStatisticsByUserId();
  }
}
