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

export class RangeSessionDto {
  @ApiProperty()
  id: string;

  @ApiProperty({ type: String, format: 'date-time' })
  startedAt: Date;

  @ApiProperty({ type: String, format: 'date-time' })
  endedAt: Date;

  @ApiProperty({ description: 'Hours of therapy use' })
  usageHours: number;

  @ApiProperty({ description: 'Usage is below the minimum (red ring)' })
  lowUsage: boolean;

  @ApiProperty({ type: Number, nullable: true })
  bloodOxygenPct: number | null;

  @ApiProperty({ type: Number, nullable: true })
  heartRateBpm: number | null;

  @ApiProperty({ type: Number, nullable: true })
  snoringMinutes: number | null;

  @ApiProperty({ type: Number, nullable: true })
  movementCount: number | null;
}

export class RangeAveragesDto {
  @ApiProperty({ type: Number, nullable: true })
  usageHours: number | null;

  @ApiProperty({ type: Number, nullable: true })
  bloodOxygenPct: number | null;

  @ApiProperty({ type: Number, nullable: true })
  heartRateBpm: number | null;

  @ApiProperty({ type: Number, nullable: true })
  snoringMinutes: number | null;

  @ApiProperty({ type: Number, nullable: true })
  movementCount: number | null;
}

export class RangeStatusesDto {
  @ApiProperty({ enum: MetricStatus, enumName: 'MetricStatus', nullable: true })
  bloodOxygen: MetricStatus | null;

  @ApiProperty({ enum: MetricStatus, enumName: 'MetricStatus', nullable: true })
  heartRate: MetricStatus | null;

  @ApiProperty({ enum: MetricStatus, enumName: 'MetricStatus', nullable: true })
  snoring: MetricStatus | null;

  @ApiProperty({ enum: MetricStatus, enumName: 'MetricStatus', nullable: true })
  movement: MetricStatus | null;
}

export class RangeSummaryDto {
  @ApiProperty({ description: 'Number of sessions asked for (7 or 30)' })
  requested: number;

  @ApiProperty({
    type: RangeSessionDto,
    isArray: true,
    description: 'The sessions that exist (at most `requested`), oldest first',
  })
  sessions: RangeSessionDto[];

  @ApiProperty({ type: RangeAveragesDto })
  averages: RangeAveragesDto;

  @ApiProperty({ type: RangeStatusesDto })
  statuses: RangeStatusesDto;
}

export class MetricPairDto {
  @ApiProperty({ type: Number, nullable: true, description: 'KAM average' })
  kam: number | null;

  @ApiProperty({
    type: Number,
    nullable: true,
    description: 'Sleep-study value; null without a sleep study',
  })
  sleepStudy: number | null;
}

export class ComparisonDto {
  @ApiProperty({ description: 'The patient has any sleep-study value' })
  hasSleepStudy: boolean;

  @ApiProperty({ type: MetricPairDto, description: 'Percent' })
  bloodOxygen: MetricPairDto;

  @ApiProperty({ type: MetricPairDto, description: 'BPM' })
  heartRate: MetricPairDto;

  @ApiProperty({
    type: MetricPairDto,
    description: 'Hours on both sides (KAM minutes are converted)',
  })
  snoringHours: MetricPairDto;
}

export class PatientStatsDto {
  @ApiProperty({ enum: PatientStatsRange, enumName: 'PatientStatsRange' })
  range: PatientStatsRange;

  @ApiProperty({
    type: LastSessionStatsDto,
    nullable: true,
    description:
      'range=last: the newest session, or null if the patient has none; null for other ranges',
  })
  session: LastSessionStatsDto | null;

  @ApiProperty({
    type: RangeSummaryDto,
    nullable: true,
    description: 'Set for range=7 and range=30, otherwise null',
  })
  summary: RangeSummaryDto | null;

  @ApiProperty({
    type: ComparisonDto,
    nullable: true,
    description:
      'range=compare: 7-session KAM averages next to the sleep-study values, otherwise null',
  })
  comparison: ComparisonDto | null;
}
