import { ApiProperty } from '@nestjs/swagger';
import { IsEnum, IsOptional } from 'class-validator';

export enum PatientStatsRange {
  LAST = 'last',
  SEVEN = '7',
  THIRTY = '30',
  COMPARE = 'compare',
}

export class PatientStatsQueryDto {
  @ApiProperty({
    required: false,
    enum: PatientStatsRange,
    enumName: 'PatientStatsRange',
    default: PatientStatsRange.LAST,
  })
  @IsOptional()
  @IsEnum(PatientStatsRange)
  range?: PatientStatsRange;
}
