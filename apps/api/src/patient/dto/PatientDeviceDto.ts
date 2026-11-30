import { ApiProperty } from '@nestjs/swagger';

export class PatientDeviceDto {
  @ApiProperty({ description: 'The long GS1-style device ID' })
  deviceId: string;

  @ApiProperty()
  modelName: string;

  @ApiProperty({ type: String, format: 'date-time' })
  manufactureDate: Date;

  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  lastConnectedAt: Date | null;
}
