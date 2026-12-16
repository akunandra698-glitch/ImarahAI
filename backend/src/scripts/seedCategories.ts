import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

const CATEGORIES = [
  { code: 'DRAINAGE', name: 'Drainase', description: 'Permasalahan saluran air dan drainase' },
  { code: 'ROAD', name: 'Jalan', description: 'Permasalahan infrastruktur jalan' },
  { code: 'STREET_LIGHTING', name: 'Lampu Jalan', description: 'Permasalahan lampu penerangan jalan umum' },
  { code: 'SIDEWALK', name: 'Trotoar', description: 'Permasalahan fasilitas pejalan kaki' },
  { code: 'PUBLIC_FACILITY', name: 'Fasilitas Publik', description: 'Permasalahan fasilitas umum dan taman' },
  { code: 'TRAFFIC', name: 'Rambu & Lalu Lintas', description: 'Permasalahan rambu dan lampu lalu lintas' },
  { code: 'OTHER', name: 'Lainnya', description: 'Permasalahan infrastruktur lainnya' }
];

const SUBCATEGORIES: Record<string, Array<{code: string, name: string}>> = {
  DRAINAGE: [
    { code: 'CLOGGED_DRAINAGE', name: 'Saluran Tersumbat' },
    { code: 'DAMAGED_DRAINAGE', name: 'Saluran Rusak' },
    { code: 'FLOODING', name: 'Banjir / Genangan' },
    { code: 'DRAINAGE_BLOCKAGE', name: 'Sumbatan Drainase' },
    { code: 'DRAINAGE_OTHER', name: 'Lainnya' }
  ],
  ROAD: [
    { code: 'POTHOLE', name: 'Jalan Berlubang' },
    { code: 'ROAD_CRACK', name: 'Jalan Retak' },
    { code: 'DAMAGED_SURFACE', name: 'Kerusakan Permukaan' },
    { code: 'UNEVEN_ROAD', name: 'Jalan Tidak Rata' },
    { code: 'ROAD_OTHER', name: 'Lainnya' }
  ],
  STREET_LIGHTING: [
    { code: 'LIGHT_OFF', name: 'Lampu Mati' },
    { code: 'DAMAGED_POLE', name: 'Tiang Rusak' },
    { code: 'DAMAGED_FIXTURE', name: 'Armatur Rusak' },
    { code: 'STREET_LIGHTING_OTHER', name: 'Lainnya' }
  ],
  SIDEWALK: [
    { code: 'DAMAGED_SIDEWALK', name: 'Trotoar Rusak' },
    { code: 'BLOCKED_SIDEWALK', name: 'Trotoar Terhalang' },
    { code: 'DAMAGED_PEDESTRIAN_FACILITY', name: 'Fasilitas Pejalan Kaki Rusak' },
    { code: 'SIDEWALK_OTHER', name: 'Lainnya' }
  ],
  PUBLIC_FACILITY: [
    { code: 'DAMAGED_BENCH', name: 'Bangku Rusak' },
    { code: 'DAMAGED_PARK', name: 'Taman Rusak' },
    { code: 'DAMAGED_TRASH_BIN', name: 'Tempat Sampah Rusak' },
    { code: 'DAMAGED_PUBLIC_FACILITY', name: 'Fasilitas Umum Rusak' },
    { code: 'PUBLIC_FACILITY_OTHER', name: 'Lainnya' }
  ],
  TRAFFIC: [
    { code: 'DAMAGED_SIGN', name: 'Rambu Rusak' },
    { code: 'MISSING_SIGN', name: 'Rambu Hilang' },
    { code: 'BROKEN_TRAFFIC_LIGHT', name: 'Lampu Lalu Lintas Rusak' },
    { code: 'DAMAGED_TRAFFIC_FACILITY', name: 'Fasilitas Lalu Lintas Rusak' },
    { code: 'TRAFFIC_OTHER', name: 'Lainnya' }
  ],
  OTHER: [
    { code: 'OTHER_INFRASTRUCTURE', name: 'Infrastruktur Lainnya' }
  ]
};

async function main() {
  console.log('Seeding categories...');
  
  for (const cat of CATEGORIES) {
    const category = await prisma.reportCategory.upsert({
      where: { code: cat.code },
      update: { name: cat.name, description: cat.description },
      create: { code: cat.code, name: cat.name, description: cat.description }
    });
    console.log(`Created category: ${category.name}`);
    
    const subs = SUBCATEGORIES[cat.code] || [];
    for (const sub of subs) {
      await prisma.reportSubcategory.upsert({
        where: { code: sub.code },
        update: { name: sub.name, categoryId: category.id },
        create: { code: sub.code, name: sub.name, categoryId: category.id }
      });
      console.log(`  Created subcategory: ${sub.name}`);
    }
  }

  // Migrate existing drainage reports
  const existingReports = await prisma.report.findMany({
    where: {
      category: { not: null },
      categoryId: null
    }
  });

  console.log(`Found ${existingReports.length} existing reports to migrate.`);

  for (const report of existingReports) {
    let newCategoryId = null;
    let newSubcategoryId = null;
    
    // Default to DRAINAGE if not specified or unknown
    const catCode = report.category?.toUpperCase() || 'DRAINAGE';
    const subCode = report.subcategory?.toUpperCase();
    
    const categoryRec = await prisma.reportCategory.findUnique({
      where: { code: catCode }
    });
    
    if (categoryRec) {
      newCategoryId = categoryRec.id;
    } else {
      const defaultDrainage = await prisma.reportCategory.findUnique({ where: { code: 'DRAINAGE' } });
      if (defaultDrainage) newCategoryId = defaultDrainage.id;
    }
    
    if (subCode && newCategoryId) {
      const subcategoryRec = await prisma.reportSubcategory.findFirst({
        where: { code: subCode, categoryId: newCategoryId }
      });
      if (subcategoryRec) {
        newSubcategoryId = subcategoryRec.id;
      }
    }
    
    await prisma.report.update({
      where: { id: report.id },
      data: {
        categoryId: newCategoryId,
        subcategoryId: newSubcategoryId,
        category: catCode // Update to match standard format
      }
    });
  }
  
  console.log('Seeding finished.');
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
