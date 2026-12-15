import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Post,
  UseGuards,
} from '@nestjs/common';
import { ApiResponse, ApiForbiddenResponse } from '@nestjs/swagger';
import { AuthGuard } from '../auth/guards/auth.guard.js';
import { Roles } from '../auth/decorators/roles.decorator.js';
import { RolesGuard } from '../auth/guards/roles.guard.js';
import { UserRole } from '../generated/prisma/enums.js';
import {
  AddDeviceModelItemDto,
  DeviceModelDto,
  UpdateDeviceModelItemDto,
} from './dto.js';
import { DeviceModelService } from './device-model.service.js';
import { GtinPipe } from './gtin.pipe.js';

@Controller('device-model')
@UseGuards(AuthGuard, RolesGuard)
@Roles(UserRole.PROVIDER, UserRole.PORTAL_ADMIN, UserRole.SUPER_ADMIN)
@ApiForbiddenResponse({
  description: 'The role is not allowed (forbidden-role)',
})
export class DeviceModelController {
  constructor(private deviceModelService: DeviceModelService) {}

  @Get(':gtin')
  @ApiResponse({
    type: DeviceModelDto,
  })
  getDeviceModelByGtin(
    @Param('gtin', GtinPipe) gtin: string,
  ): Promise<DeviceModelDto> {
    return this.deviceModelService.getDeviceModelByGtin(gtin);
  }

  @Roles(UserRole.SUPER_ADMIN)
  @Post()
  @ApiResponse({
    type: DeviceModelDto,
  })
  createDeviceModel(
    @Body() body: AddDeviceModelItemDto,
  ): Promise<DeviceModelDto> {
    return this.deviceModelService.createDeviceModel(body);
  }

  @Roles(UserRole.SUPER_ADMIN)
  @Patch(':id')
  @ApiResponse({
    type: DeviceModelDto,
  })
  updateDeviceModel(
    @Param('id') id: string,
    @Body() body: UpdateDeviceModelItemDto,
  ): Promise<DeviceModelDto> {
    return this.deviceModelService.updateDeviceModel(id, body);
  }
}
