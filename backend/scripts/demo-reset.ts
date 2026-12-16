import { PrismaClient } from '@prisma/client';
import bcrypt from 'bcryptjs';

const prisma = new PrismaClient();

async function resetDemoData() {
  console.log('🧹 Clearing existing demo data...');
  
  // Clear tables (Cascade will handle relations)
  await prisma.reportEvidence.deleteMany({});
  await prisma.report.deleteMany({});
  await prisma.incidentAuditLog.deleteMany({});
  await prisma.incident.deleteMany({});
  await prisma.user.deleteMany({});

  console.log('🌱 Seeding safe synthetic demo accounts...');
  
  const hashedPassword = await bcrypt.hash('Demo1234!', 10);

  const admin = await prisma.user.create({
    data: {
      email: 'admin.demo@example.test',
      password: hashedPassword,
      name: 'Admin Demo',
      role: 'ADMIN',
    }
  });

  const officerA = await prisma.user.create({
    data: {
      email: 'officer.demo@example.test',
      password: hashedPassword,
      name: 'Officer A (SDA Pusat)',
      role: 'GOV_AGENCY',
      agencyId: 'AGENCY-001',
    }
  });

  const officerB = await prisma.user.create({
    data: {
      email: 'officer2.demo@example.test',
      password: hashedPassword,
      name: 'Officer B (SDA Selatan)',
      role: 'GOV_AGENCY',
      agencyId: 'AGENCY-002',
    }
  });

  console.log('🌱 Seeding synthetic incident and reports (Scenario: Genangan Hujan Deras)...');

  // Create an active incident (already clustered)
  const incident1 = await prisma.incident.create({
    data: {
      incidentCode: 'INC-2026-88001',
      title: 'Genangan Incident',
      description: 'Automated incident created from 5 citizen reports.',
      latitude: -6.2,
      longitude: 106.8,
      address: 'Jl. Sudirman, Jakarta Pusat',
      status: 'VERIFICATION_REQUIRED',
      riskLevel: 'HIGH',
      priorityLevel: 'P1',
      confidence: 0.85,
      reportCount: 5,
      evidenceCount: 7,
    }
  });

  // Attach 5 reports to this incident
  for(let i=1; i<=5; i++) {
    await prisma.report.create({
      data: {
        trackingCode: `MJ-DEMO-000${i}`,
        category: 'Genangan',
        description: `Genangan setinggi ${i * 10} cm menghambat jalan.`,
        latitude: -6.2 + (Math.random() * 0.001),
        longitude: 106.8 + (Math.random() * 0.001),
        address: 'Jl. Sudirman (Radius dekat)',
        status: 'VERIFICATION_REQUIRED',
        citizenName: `Citizen Demo ${i}`,
        citizenPhone: `0812000000${i}`,
        incidentId: incident1.id,
        aiRiskLevel: 'HIGH',
        aiPriority: 'P1',
        clusterConfidence: 0.90,
      }
    });
  }

  console.log('✅ Demo Environment Reset Complete!');
  console.log(`
  DEMO ACCOUNTS:
  Admin: admin.demo@example.test / Demo1234!
  Gov A: officer.demo@example.test / Demo1234!
  Gov B: officer2.demo@example.test / Demo1234!
  `);
}

resetDemoData()
  .catch(e => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
