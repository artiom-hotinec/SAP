import { ApiProperty } from '@nestjs/swagger';
import { PatientStatsRange } from './PatientStatsQueryDto.js';
import { MetricStatus } from '../lib/kam-status.js';

export class SeriesPointDto {
  @ApiProperty({ type: String, format: 'date-time' })
  at: Date;

  @ApiProperty()
  value: number;
}

export class SessionEventDto {
  @ApiProperty({ type: String, format: 'date-time' })
  at: Date;

  @ApiProperty()
  durationSeconds: number;
}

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

  @ApiProperty({
    type: SeriesPointDto,
    isArray: true,
    description: 'Downsampled, time-ordered; empty without samples',
  })
  bloodOxygenSeries: SeriesPointDto[];

  @ApiProperty({ type: SeriesPointDto, isArray: true })
  heartRateSeries: SeriesPointDto[];

  @ApiProperty({ type: SessionEventDto, isArray: true })
  snoringEvents: SessionEventDto[];

  @ApiProperty({ type: SessionEventDto, isArray: true })
  movementEvents: SessionEventDto[];

  @ApiProperty({ enum: MetricStatus, enumName: 'MetricStatus', nullable: true })
  bloodOxygenStatus: MetricStatus | null;

  @ApiProperty({ enum: MetricStatus, enumName: 'MetricStatus', nullable: true })
  heartRateStatus: MetricStatus | null;

  @ApiProperty({ enum: MetricStatus, enumName: 'MetricStatus', nullable: true })
  snoringStatus: MetricStatus | null;

  @ApiProperty({ enum: MetricStatus, enumName: 'MetricStatus', nullable: true })
  movementStatus: MetricStatus | null;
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
