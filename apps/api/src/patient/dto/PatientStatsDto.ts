import { ApiProperty } from '@nestjs/swagger';
import { PatientStatsRange } from './PatientStatsQueryDto.js';

export class LastSessionStatsDto {
  @ApiProperty()
  id: string;

  @ApiProperty({ type: String, format: 'date-time' })
  startedAt: Date;

  @ApiProperty({ type: String, format: 'date-time' })
  endedAt: Date;

  @ApiProperty({ description: 'Hours of therapy use' })
  usageHours: number;

  @ApiProperty({ type: Number, nullable: true })
  bloodOxygenPct: number | null;

  @ApiProperty({ type: Number, nullable: true })
  heartRateBpm: number | null;

  @ApiProperty({ type: Number, nullable: true })
  snoringMinutes: number | null;

  @ApiProperty({ type: Number, nullable: true })
  movementCount: number | null;
}

export class PatientStatsDto {
  @ApiProperty({ enum: PatientStatsRange, enumName: 'PatientStatsRange' })
  range: PatientStatsRange;

  @ApiProperty({
    type: LastSessionStatsDto,
    nullable: true,
    description: 'The newest session, or null if the patient has none',
  })
  session: LastSessionStatsDto | null;
}
