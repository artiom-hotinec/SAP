// Seeds the dev DB so `test@gmail.com` can use the patients UI (Provider row + facility + patients).
// Idempotent: safe to run again. Run `npm run build -w api` first (it uses dist/generated).
//
//   DATABASE_URL=... node apps/api/prisma/seed-test-provider.mjs
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../dist/generated/prisma/client.js';

const url = process.env.DATABASE_URL;
if (!url) throw new Error('DATABASE_URL is not configured');
const db = new PrismaClient({
  adapter: new PrismaPg({ connectionString: url }),
});

const EMAIL = 'test@gmail.com';
const EIN = 'TEST-FAC-0001';

const user = await db.user.findUnique({ where: { email: EMAIL } });
if (!user)
  throw new Error(
    `${EMAIL} does not exist; register it first (POST /auth/register)`,
  );

// Registration needs an email confirmation before sign-in; the seed confirms
// the test user so it can log in without reading the mail.
if (!user.emailVerifiedAt) {
  await db.user.update({
    where: { id: user.id },
    data: { emailVerifiedAt: new Date() },
  });
}

// Every clinical route is limited by role (see the access matrix in
// apps/api/CLAUDE.md), and registration creates a PATIENT. The test user is a
// PROVIDER; a SUPER_ADMIN could not open the patient pages.
if (user.role !== 'PROVIDER') {
  await db.user.update({
    where: { id: user.id },
    data: { role: 'PROVIDER' },
  });
}

// The provider name is shown in the patients list and on the patient page.
if (!user.firstName && !user.lastName) {
  await db.user.update({
    where: { id: user.id },
    data: { firstName: 'Test', lastName: 'Provider' },
  });
}

const facility =
  (await db.facility.findUnique({ where: { ein: EIN } })) ??
  (await db.facility.create({
    data: {
      ein: EIN,
      permit: 'TEST-PERMIT',
      npi: '1234567890',
      name: 'Test Sleep Clinic',
      city: 'Austin',
      state: 'TX',
      phone: '5125550100',
      address: '1 Test Street',
      zip: '78701',
      contactName: 'Test Contact',
      contactEmail: 'contact@test-clinic.example',
    },
  }));

const provider =
  (await db.provider.findUnique({ where: { userId: user.id } })) ??
  (await db.provider.create({
    data: {
      userId: user.id,
      facilityId: facility.id,
      phone: '5125550101',
      address: '1 Test Street',
    },
  }));

const patients = [
  {
    firstName: 'Jane',
    lastName: 'Doe',
    email: 'seed.jane.doe@example.com',
    phone: '5125550111',
    dob: new Date('1985-04-12'),
    sex: 'FEMALE',
    heightIn: 66,
    weightLb: 150,
    address: '10 Main St',
    city: 'Austin',
    state: 'TX',
    zip: '78701',
    full: true,
  },
  {
    firstName: 'Robert',
    lastName: 'Smith',
    email: 'seed.robert.smith@example.com',
    phone: '5125550112',
    dob: new Date('1972-09-03'),
    sex: 'MALE',
    heightIn: 71,
    weightLb: 210,
    address: '22 Oak Ave',
    city: 'Dallas',
    state: 'TX',
    zip: '75201',
  },
  // Empty optional fields (no dob/sex/height/weight/address), no device, no clinical info
  {
    firstName: 'Alex',
    lastName: 'Minimal',
    email: 'seed.alex.minimal@example.com',
    phone: '5125550113',
  },
  {
    firstName: 'Maria',
    lastName: 'Garcia',
    email: 'seed.maria.garcia@example.com',
    phone: '5125550114',
    dob: new Date('1990-01-30'),
    sex: 'FEMALE',
  },
  {
    firstName: 'Delete',
    lastName: 'Me',
    email: 'seed.delete.me@example.com',
    phone: '5125550115',
  },
];

const created = {};
for (const { full, ...data } of patients) {
  created[data.email] =
    (await db.patient.findUnique({ where: { email: data.email } })) ??
    (await db.patient.create({
      data: { ...data, providerId: provider.id, facilityId: facility.id },
    }));
}

// Jane: clinical info, a device with settings, a message thread and notes.
const jane = created['seed.jane.doe@example.com'];
await db.patientClinicalInfo.upsert({
  where: { patientId: jane.id },
  update: {},
  create: {
    patientId: jane.id,
    prescribedPressureMin: 6,
    prescribedPressureMax: 12,
    approvalStatus: 'APPROVED',
    sleepStudy: true,
    sleepStudyDate: new Date('2026-09-01'),
    maskFitting: true,
    maskFittingDate: new Date('2026-09-10'),
    lastAppointment: new Date('2026-11-15'),
    sleepStudyBloodOxygenPct: 90,
    sleepStudyHeartRateBpm: 56,
    sleepStudySnoringHours: 3,
  },
});

const model = await db.deviceModel.findFirst();
if (model && !(await db.device.findFirst({ where: { patientId: jane.id } }))) {
  await db.device.create({
    data: {
      deviceId: '(01)00827002005112(11)210821(10)SEED(21)0001',
      shortId: 'SEED0001',
      displayName: 'Kälm CPAP 2.0',
      manufactureDate: new Date('2025-08-21'),
      pairedAt: new Date('2026-09-12'),
      lastConnectedAt: new Date('2026-11-26'),
      deviceModelId: model.id,
      facilityId: facility.id,
      patientId: jane.id,
      settings: {
        create: {
          smartAlarm: true,
          smartAlarmTime: '07:30',
          bedtime: '23:00',
          pressure: 8,
          humidityPercent: 80,
        },
      },
    },
  });
}

if ((await db.providerMessage.count({ where: { patientId: jane.id } })) === 0) {
  await db.providerMessage.createMany({
    data: [
      {
        patientId: jane.id,
        providerId: provider.id,
        direction: 'PROVIDER_TO_PATIENT',
        body: 'Hi Jane, how is the new mask feeling?',
      },
      {
        patientId: jane.id,
        providerId: provider.id,
        direction: 'PATIENT_TO_PROVIDER',
        body: 'Much better, thank you!',
      },
    ],
  });
}

if ((await db.patientNote.count({ where: { patientId: jane.id } })) === 0) {
  await db.patientNote.create({
    data: {
      patientId: jane.id,
      authorId: user.id,
      body: 'Follow up in 4 weeks about pressure settings.',
    },
  });
}

console.log(
  `Seeded: provider ${provider.id} (${EMAIL}) in facility "${facility.name}" with ${patients.length} patients.`,
);
await db.$disconnect();
