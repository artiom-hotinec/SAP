import { Controller, Get, Param, Query, UseGuards } from '@nestjs/common';
import { AuthGuard } from '../auth/guards/auth.guard.js';
import { Roles } from '../auth/decorators/roles.decorator.js';
import { RolesGuard } from '../auth/guards/roles.guard.js';
import { UserRole } from '../generated/prisma/enums.js';
import { ApiResponse, ApiForbiddenResponse } from '@nestjs/swagger';
import { ProviderDto, ProvidersQueryDto } from './dto.js';
import { ProvidersService } from './providers.service.js';

@Controller('providers')
@UseGuards(AuthGuard, RolesGuard)
@Roles(UserRole.PROVIDER, UserRole.PORTAL_ADMIN, UserRole.SUPER_ADMIN)
@ApiForbiddenResponse({
  description: 'The role is not allowed (forbidden-role)',
})
export class ProvidersController {
  constructor(private providersService: ProvidersService) {}

  @Get()
  @ApiResponse({
    type: ProviderDto,
    isArray: true,
  })
  getProviders(@Query() query: ProvidersQueryDto): Promise<ProviderDto[]> {
    return this.providersService.getAllProviders(query);
  }

  @Get(':id')
  @ApiResponse({
    type: ProviderDto,
  })
  getProvider(@Param('id') id: string): Promise<ProviderDto> {
    return this.providersService.getProviderById(id);
  }
}
