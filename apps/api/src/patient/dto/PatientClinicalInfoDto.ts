import { ApiProperty } from '@nestjs/swagger';

export class PatientClinicalInfoDto {
  @ApiProperty({
    type: Number,
    nullable: true,
    description: 'Prescribed pressure in cmH2O (the min of the stored range)',
  })
  prescribedPressure: number | null;

  @ApiProperty()
  maskFitting: boolean;

  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  maskFittingDate: Date | null;

  @ApiProperty()
  sleepStudy: boolean;

  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  sleepStudyDate: Date | null;

  @ApiProperty()
  atHomeStudy: boolean;

  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  lastAppointment: Date | null;

  @ApiProperty({ type: Number, nullable: true })
  sleepStudyBloodOxygenPct: number | null;

  @ApiProperty({ type: Number, nullable: true })
  sleepStudyHeartRateBpm: number | null;

  @ApiProperty({ type: Number, nullable: true })
  sleepStudySnoringHours: number | null;
}
