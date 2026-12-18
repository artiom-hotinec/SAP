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
import { CreatePatientNoteDto, PatientNoteDto } from './dto.js';
import { PatientNoteService } from './patient-note.service.js';
import {
  ApiForbiddenResponse,
  ApiCreatedResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
} from '@nestjs/swagger';
import { SessionInfo } from '../auth/decorators/session-info.decorator.js';
import { GetSessionInfoDto } from '../auth/dto.js';

@Controller('patients/:patientId/notes')
@UseGuards(AuthGuard, RolesGuard)
@Roles(UserRole.PROVIDER, UserRole.PORTAL_ADMIN)
@ApiForbiddenResponse({
  description: 'The role is not allowed (forbidden-role)',
})
export class PatientNoteController {
  constructor(private patientNoteService: PatientNoteService) {}

  @Get()
  @ApiOkResponse({ type: PatientNoteDto, isArray: true })
  @ApiNotFoundResponse({ description: 'Unknown patient' })
  getNotes(
    @Param('patientId', ParseUUIDPipe) patientId: string,
  ): Promise<PatientNoteDto[]> {
    return this.patientNoteService.getNotes(patientId);
  }

  @Post()
  @ApiCreatedResponse({ type: PatientNoteDto })
  @ApiNotFoundResponse({ description: 'Unknown patient' })
  createNote(
    @Param('patientId', ParseUUIDPipe) patientId: string,
    @Body() body: CreatePatientNoteDto,
    @SessionInfo() session: GetSessionInfoDto,
  ): Promise<PatientNoteDto> {
    return this.patientNoteService.createNote(patientId, session.id, body);
  }
}
