import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  UseGuards,
} from '@nestjs/common';
import { AuthGuard } from '../auth/guards/auth.guard.js';
import { Roles } from '../auth/decorators/roles.decorator.js';
import { RolesGuard } from '../auth/guards/roles.guard.js';
import { UserRole } from '../generated/prisma/enums.js';
import { PatientMessageService } from './patient-message.service.js';
import { CreatePatientMessageDto, PatientMessageDto } from './dto.js';
import {
  ApiForbiddenResponse,
  ApiCreatedResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
} from '@nestjs/swagger';
import { SessionInfo } from '../auth/decorators/session-info.decorator.js';
import { GetSessionInfoDto } from '../auth/dto.js';

@Controller('patients/:patientId/messages')
@UseGuards(AuthGuard, RolesGuard)
@Roles(UserRole.PROVIDER, UserRole.PORTAL_ADMIN)
@ApiForbiddenResponse({
  description: 'The role is not allowed (forbidden-role)',
})
export class PatientMessageController {
  constructor(private patientMessageService: PatientMessageService) {}

  @Get()
  @ApiOkResponse({ type: PatientMessageDto, isArray: true })
  @ApiNotFoundResponse({ description: 'Unknown patient' })
  getMessages(
    @Param('patientId', ParseUUIDPipe) patientId: string,
  ): Promise<PatientMessageDto[]> {
    return this.patientMessageService.getMessages(patientId);
  }

  @Post()
  @ApiCreatedResponse({ type: PatientMessageDto })
  @ApiNotFoundResponse({ description: 'Unknown patient' })
  sendMessage(
    @Param('patientId', ParseUUIDPipe) patientId: string,
    @Body() body: CreatePatientMessageDto,
    @SessionInfo() session: GetSessionInfoDto,
  ): Promise<PatientMessageDto> {
    return this.patientMessageService.sendMessage(patientId, session.id, body);
  }
}
