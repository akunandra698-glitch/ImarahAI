import prisma from '../utils/prisma';
import { DAMAGE_CLAIM_MIN_CONFIDENCE } from './contentValidation';

export type HandlingStatus = 'UNASSIGNED' | 'DISPATCHED' | 'IN_PROGRESS' | 'RESOLVED';
export type PriorityLevel = 'CRITICAL' | 'HIGH' | 'MEDIUM' | 'LOW';

export interface HandlingHistoryEntry {
  status: string;
  note: string;
  updatedBy: string;
  updatedAt: string;
}

export interface PriorityDetectionInput {
  class: string;
  confidence: number;
  model?: string | null;
}

export interface PriorityReportInput {
  id: string;
  trackingCode: string;
  category: string | null;
  aiCategory?: string | null;
  description: string;
  latitude: number;
  longitude: number;
  address: string | null;
  status: string;
  verificationStatus: string;
  verifiedBy?: string | null;
  aiRiskLevel?: string | null;
  aiRoutingRecommend?: string | null;
  aiAnalysis?: string | null;
  createdAt: Date | string;
  updatedAt?: Date | string;
  incidentId?: string | null;
  incidentReportCount?: number;
  handlingStatus?: string | null;
  assignedUnit?: string | null;
  handlingNotes?: string | null;
  dispatchedAt?: Date | string | null;
  resolvedAt?: Date | string | null;
  afterImageUrl?: string | null;
  handlingHistory?: string | null;
  duplicateStatus?: string | null;
  aiGenerationAssessment?: string | null;
  contentConsistency?: string | null;
  confirmedDetections: PriorityDetectionInput[];
  nearbyCount: number;
}

export interface PriorityScoreResult {
  excluded: boolean;
  exclusionReason?: string;
  priorityScore: number;
  priorityLevel: PriorityLevel;
  priorityReasons: string[];
  recommendedAgency: string;
  handlingStatus: HandlingStatus;
  awaitingVerification: boolean;
  verificationFlagLabel: string | null;
  ageHours: number;
}

const HIGH_SEVERITY_PATTERNS = [
  'pothole',
  'hole',
  'buckling',
  'manhole',
  'collapsed',
  'sinkhole',
  'ambles',
  'amblas',
  'jebol',
  'roboh',
];

const MEDIUM_SEVERITY_PATTERNS = [
  'crack',
  'fissure',
  'erosion',
  'spalling',
  'rutting',
  'flood',
  'puddle',
  'water',
  'drainage',
  'surface',
  'broken',
  'damaged',
  'leaning',
  'fallen',
  'blocked',
  'banjir',
  'genangan',
  'retak',
];

const LOWER_SEVERITY_PATTERNS = [
  'debris',
  'obstacle',
  'trash',
  'rubbish',
  'graffiti',
  'faded',
  'sampah',
  'vandalisme',
];

export function normalizeHandlingStatus(raw?: string | null): HandlingStatus {
  const norm = (raw || '').trim().toUpperCase();
  if (norm === 'DISPATCHED' || norm === 'IN_PROGRESS' || norm === 'RESOLVED') {
    return norm;
  }
  return 'UNASSIGNED';
}

export function parseHandlingHistory(raw?: string | null): HandlingHistoryEntry[] {
  if (!raw) return [];
  if (Array.isArray(raw)) return raw as HandlingHistoryEntry[];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((item) => item && typeof item === 'object')
      .map((item) => ({
        status: String(item.status || 'UPDATED'),
        note: String(item.note || ''),
        updatedBy: String(item.updatedBy || 'Petugas'),
        updatedAt: String(item.updatedAt || new Date().toISOString()),
      }));
  } catch {
    return [];
  }
}

export function inferRecommendedAgency(
  aiRoutingRecommend?: string | null,
  category?: string | null
): string {
  const explicit = (aiRoutingRecommend || '').trim();
  if (explicit) return explicit;

  const cat = (category || '').trim().toUpperCase();
  if (cat.includes('DRAIN') || cat.includes('FLOOD') || cat.includes('BANJIR') || cat.includes('AIR')) {
    return 'Dinas Sumber Daya Air (SDA)';
  }
  if (cat.includes('LIGHT') || cat.includes('PJU') || cat.includes('LAMPU')) {
    return 'Dinas Bina Marga - Unit Penerangan Jalan Umum (PJU)';
  }
  if (cat.includes('SIDEWALK') || cat.includes('TROTOAR')) {
    return 'Dinas Bina Marga - Bidang Penataan Trotoar';
  }
  if (cat.includes('TRAFFIC') || cat.includes('SIGN') || cat.includes('RAMBU') || cat.includes('LALU')) {
    return 'Dinas Perhubungan (Dishub)';
  }
  if (cat.includes('FACILITY') || cat.includes('FASILITAS') || cat.includes('TAMAN') || cat.includes('SAMPAH')) {
    return 'Dinas Lingkungan Hidup & Pertamanan';
  }
  if (cat.includes('ROAD') || cat.includes('JALAN') || cat.includes('INFRA')) {
    return 'Dinas Bina Marga - Satgas Jalan Cepat Tanggap';
  }
  return 'Tim Reaksi Cepat Infrastruktur Daerah';
}

export function calculateHaversineKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

/**
 * Counts nearby non-rejected reports within `radiusMeters` for each report ID.
 * Uses PostGIS `ST_DWithin` when connected to PostgreSQL/PostGIS (with automatic Haversine fallback).
 */
export async function computeNearbyReportCounts(
  reports: Array<{ id: string; latitude: number; longitude: number }>,
  radiusMeters = 150
): Promise<Map<string, number>> {
  const counts = new Map<string, number>();
  for (const r of reports) counts.set(r.id, 0);
  if (reports.length <= 1) return counts;

  const dbUrl = (process.env.DATABASE_URL || '').toLowerCase();
  const isPostgres = dbUrl.startsWith('postgres://') || dbUrl.startsWith('postgresql://');

  if (isPostgres) {
    try {
      const rows = (await prisma.$queryRawUnsafe(
        `
        SELECT a.id AS report_id, COUNT(b.id)::int AS nearby_count
        FROM "Report" a
        LEFT JOIN "Report" b
          ON a.id <> b.id
          AND b.status <> 'REJECTED'
          AND ST_DWithin(
            ST_SetSRID(ST_MakePoint(a.longitude, a.latitude), 4326)::geography,
            ST_SetSRID(ST_MakePoint(b.longitude, b.latitude), 4326)::geography,
            $1
          )
        WHERE a.status <> 'REJECTED'
        GROUP BY a.id
        `,
        radiusMeters
      )) as Array<{ report_id: string; nearby_count: number }>;

      for (const row of rows) {
        counts.set(row.report_id, Number(row.nearby_count) || 0);
      }
      return counts;
    } catch {
      // Fall through cleanly to Haversine when PostGIS extension is unavailable
    }
  }

  const radiusKm = radiusMeters / 1000;
  for (let i = 0; i < reports.length; i++) {
    const a = reports[i];
    if (!Number.isFinite(a.latitude) || !Number.isFinite(a.longitude)) continue;
    let nearby = 0;
    for (let j = 0; j < reports.length; j++) {
      if (i === j) continue;
      const b = reports[j];
      if (!Number.isFinite(b.latitude) || !Number.isFinite(b.longitude)) continue;
      if (Math.abs(a.latitude - b.latitude) > 0.005 || Math.abs(a.longitude - b.longitude) > 0.005) {
        continue;
      }
      if (calculateHaversineKm(a.latitude, a.longitude, b.latitude, b.longitude) <= radiusKm) {
        nearby++;
      }
    }
    counts.set(a.id, nearby);
  }
  return counts;
}

function classifyDetectionSeverity(className: string): 'HIGH' | 'MEDIUM' | 'LOW' {
  const c = (className || '').trim().toLowerCase();
  if (HIGH_SEVERITY_PATTERNS.some((p) => c.includes(p))) return 'HIGH';
  if (MEDIUM_SEVERITY_PATTERNS.some((p) => c.includes(p))) return 'MEDIUM';
  if (LOWER_SEVERITY_PATTERNS.some((p) => c.includes(p))) return 'LOW';
  return 'LOW';
}

function formatDetectionLabel(className: string): string {
  return (className || 'Kerusakan')
    .replace(/_/g, ' ')
    .replace(/\b\w/g, (ch) => ch.toUpperCase());
}

/**
 * Deterministic, transparent, rule-based priority scoring engine (0–100).
 */
export function computeReportPriority(
  input: PriorityReportInput,
  nowMs: number = Date.now()
): PriorityScoreResult {
  const handlingStatus = normalizeHandlingStatus(input.handlingStatus);
  const recommendedAgency = inferRecommendedAgency(
    input.aiRoutingRecommend,
    input.category || input.aiCategory
  );

  const createdMs = new Date(input.createdAt).getTime();
  const ageHours = Number.isFinite(createdMs) ? Math.max(0, (nowMs - createdMs) / 3600000) : 0;

  // Gate 4a: Excluded reports (REJECTED or OUT_OF_CONTEXT never enter execution priority queue)
  const contentConsistency = (input.contentConsistency || '').toUpperCase();
  const isOutOfContext =
    contentConsistency === 'OUT_OF_CONTEXT' ||
    /OUT[_ ]OF[_ ]CONTEXT|di luar konteks infrastruktur/i.test(input.aiAnalysis || '');

  if (
    input.status === 'REJECTED' ||
    input.verificationStatus === 'REJECTED' ||
    isOutOfContext
  ) {
    return {
      excluded: true,
      exclusionReason: isOutOfContext
        ? 'Laporan terdeteksi OUT OF CONTEXT (bukan kerusakan infrastruktur).'
        : 'Laporan berstatus REJECTED.',
      priorityScore: 0,
      priorityLevel: 'LOW',
      priorityReasons: [],
      recommendedAgency,
      handlingStatus,
      awaitingVerification: false,
      verificationFlagLabel: null,
      ageHours,
    };
  }

  let score = 0;
  const reasons: string[] = [];

  // 1. Keparahan & jumlah deteksi YOLO terkonfirmasi (>= 60%)
  const confirmed = (input.confirmedDetections || []).filter(
    (d) => typeof d.confidence === 'number' && d.confidence >= DAMAGE_CLAIM_MIN_CONFIDENCE
  );

  if (confirmed.length > 0) {
    const highList = confirmed.filter((d) => classifyDetectionSeverity(d.class) === 'HIGH');
    const medList = confirmed.filter((d) => classifyDetectionSeverity(d.class) === 'MEDIUM');
    const lowList = confirmed.filter((d) => classifyDetectionSeverity(d.class) === 'LOW');

    let visionPts = 0;
    if (highList.length > 0) {
      const topLabel = formatDetectionLabel(highList[0].class);
      visionPts = Math.min(56, 40 + (highList.length - 1) * 8);
      const maxHighConf = Math.max(...highList.map((d) => d.confidence));
      if (maxHighConf >= 0.8) visionPts += 5;
      reasons.push(
        `${highList.length} deteksi ${topLabel} terkonfirmasi (maks. ${Math.round(maxHighConf * 100)}%)`
      );
      if (medList.length > 0) {
        visionPts += Math.min(6, medList.length * 3);
      }
    } else if (medList.length > 0) {
      const topLabel = formatDetectionLabel(medList[0].class);
      visionPts = Math.min(40, 28 + (medList.length - 1) * 6);
      const maxMedConf = Math.max(...medList.map((d) => d.confidence));
      if (maxMedConf >= 0.8) visionPts += 4;
      reasons.push(
        `${medList.length} deteksi ${topLabel} terkonfirmasi (maks. ${Math.round(maxMedConf * 100)}%)`
      );
    } else {
      const topLabel = formatDetectionLabel(lowList[0].class);
      visionPts = Math.min(26, 18 + (lowList.length - 1) * 4);
      const maxLowConf = Math.max(...lowList.map((d) => d.confidence));
      reasons.push(
        `${lowList.length} deteksi ${topLabel} terkonfirmasi (maks. ${Math.round(maxLowConf * 100)}%)`
      );
    }

    if (confirmed.length > 1) {
      visionPts += 6;
      if (highList.length !== confirmed.length && medList.length !== confirmed.length) {
        reasons.push(`Total ${confirmed.length} titik objek kerusakan terdeteksi pada bukti visual`);
      }
    }

    score += Math.min(62, visionPts);
  } else {
    const risk = (input.aiRiskLevel || '').toUpperCase();
    const riskBase =
      risk === 'CRITICAL' ? 28 : risk === 'HIGH' ? 22 : risk === 'MEDIUM' ? 14 : 8;
    score += riskBase;
    reasons.push(
      `Belum ada deteksi YOLO >= 60% (menggunakan skor dasar risiko ${risk || 'LOW'})`
    );
  }

  // 2. Dukungan laporan warga: radius dekat (PostGIS / Haversine 150m) & near-duplicate / klaster insiden
  const clusterExtras = Math.max(0, (input.incidentReportCount || 1) - 1);
  const supportCount = Math.max(input.nearbyCount || 0, clusterExtras);
  const isNearDup =
    input.duplicateStatus === 'NEAR_DUPLICATE' || input.duplicateStatus === 'EXACT_DUPLICATE';

  if (supportCount > 0 || isNearDup) {
    let supportPts = 0;
    if (supportCount >= 3) supportPts = 20;
    else if (supportCount === 2) supportPts = 15;
    else if (supportCount === 1) supportPts = 10;

    if (isNearDup) supportPts += 4;
    score += Math.min(24, supportPts);

    if (supportCount > 0) {
      reasons.push(`${supportCount} laporan warga berdekatan di radius 150m`);
    } else if (isNearDup) {
      reasons.push('Terdeteksi laporan serupa (near-duplicate) dari lokasi yang sama');
    }
  }

  // 3. Umur laporan (SLA Aging) — hanya menambah urgensi saat masih UNASSIGNED
  if (handlingStatus === 'UNASSIGNED') {
    if (ageHours >= 168) {
      score += 22;
      reasons.push(`Menunggu penanganan > 7 hari (${Math.floor(ageHours / 24)} hari)`);
    } else if (ageHours >= 72) {
      score += 14;
      reasons.push(`Menunggu penanganan > 3 hari (${Math.floor(ageHours / 24)} hari)`);
    } else if (ageHours >= 24) {
      score += 8;
      reasons.push(`Menunggu penanganan > 24 jam (${Math.floor(ageHours)} jam)`);
    }
  }

  // 4b. Gate integritas & verifikasi: tahan laporan mencurigakan / belum diverifikasi manual agar tidak masuk CRITICAL/HIGH
  const isManuallyVerified =
    input.verificationStatus === 'VERIFIED' || Boolean(input.verifiedBy);
  const aiAssessment = (input.aiGenerationAssessment || '').toUpperCase();
  const isSuspiciousAuth = [
    'POTENTIALLY_EDITED',
    'SUSPICIOUS',
    'SUSPECTED_TAMPERED',
    'SUSPECTED_AI_GENERATED',
    'SUSPECTED_AI_AND_TAMPERED',
    'LIKELY_AI_GENERATED',
    'LIKELY_MANIPULATED',
    'NEEDS_MANUAL_REVIEW',
  ].includes(aiAssessment);
  const isUnverifiedFlaggedContent = [
    'NEEDS_MANUAL_REVIEW',
    'LOW_QUALITY',
    'INCONSISTENT',
    'CONTENT_MISMATCH',
  ].includes(contentConsistency);

  const awaitingVerification =
    !isManuallyVerified &&
    (input.status === 'NEEDS_REVIEW' || isSuspiciousAuth || isUnverifiedFlaggedContent);

  let verificationFlagLabel: string | null = null;
  if (awaitingVerification) {
    verificationFlagLabel = 'Menunggu Verifikasi';
    if (score > 59) {
      score = 59;
    }
    reasons.push(
      'Skor dibatasi (< 60) — bukti berstatus Menunggu Verifikasi manual sebelum prioritas tinggi/kritis'
    );
  }

  const priorityScore = Math.max(0, Math.min(100, Math.round(score)));
  const priorityLevel: PriorityLevel =
    priorityScore >= 80
      ? 'CRITICAL'
      : priorityScore >= 60
        ? 'HIGH'
        : priorityScore >= 40
          ? 'MEDIUM'
          : 'LOW';

  return {
    excluded: false,
    priorityScore,
    priorityLevel,
    priorityReasons: reasons,
    recommendedAgency,
    handlingStatus,
    awaitingVerification,
    verificationFlagLabel,
    ageHours: Number(ageHours.toFixed(1)),
  };
}
