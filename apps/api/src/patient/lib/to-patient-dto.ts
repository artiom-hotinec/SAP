import { Prisma } from '../../generated/prisma/client.js';
import { PatientDto } from '../dto/PatientDto.js';

export const patientInclude = {
  clinicalInfo: true,
  devices: { take: 1, include: { deviceModel: true } },
  provider: { include: { user: true } },
  sessions: {
    orderBy: { endedAt: 'desc' },
    take: 1,
    select: { endedAt: true },
  },
} satisfies Prisma.PatientInclude;

type PatientWithRelations = Prisma.PatientGetPayload<{
  include: typeof patientInclude;
}>;

export function toPatientDto(p: PatientWithRelations): PatientDto {
  const ci = p.clinicalInfo;
  const device = p.devices[0];

  return {
    id: p.id,
    firstName: p.firstName,
    lastName: p.lastName,
    email: p.email,
    phone: p.phone,
    dob: p.dob,
    sex: p.sex,
    heightIn: p.heightIn,
    weightLb: p.weightLb,
    address: p.address,
    city: p.city,
    state: p.state,
    unit: p.unit,
    zip: p.zip,
    providerId: p.providerId,
    providerName:
      `${p.provider.user.firstName ?? ''} ${p.provider.user.lastName ?? ''}`.trim(),
    lastAppointment: p.sessions[0]?.endedAt ?? null,
    registered: p.userId !== null,
    hasPhoto: p.avatar !== null,
    clinicalInfo: ci
      ? {
          prescribedPressure: ci.prescribedPressureMin,
          maskFitting: ci.maskFitting,
          maskFittingDate: ci.maskFittingDate,
          sleepStudy: ci.sleepStudy,
          sleepStudyDate: ci.sleepStudyDate,
          atHomeStudy: ci.atHomeStudy,
          lastAppointment: ci.lastAppointment,
          sleepStudyBloodOxygenPct: ci.sleepStudyBloodOxygenPct,
          sleepStudyHeartRateBpm: ci.sleepStudyHeartRateBpm,
          sleepStudySnoringHours: ci.sleepStudySnoringHours,
        }
      : null,
    device: device
      ? {
          deviceId: device.deviceId,
          modelName: device.deviceModel.name,
          manufactureDate: device.manufactureDate,
          lastConnectedAt: device.lastConnectedAt,
        }
      : null,
    createdAt: p.createdAt,
  };
}
