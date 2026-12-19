import { describe, it, expect } from 'vitest';
import {
  computeReportPriority,
  inferRecommendedAgency,
  parseHandlingHistory,
  type PriorityReportInput,
} from '../../src/services/priorityService';
import { detectAllowedImageFormat } from '../../src/services/storageService';

const BASE_NOW = new Date('2026-12-20T00:00:00.000Z').getTime();

function makeReport(overrides: Partial<PriorityReportInput> = {}): PriorityReportInput {
  return {
    id: 'rep-1',
    trackingCode: 'MJ-2026-100001',
    category: 'ROAD',
    description: 'Jalan berlubang parah di depan pasar induk',
    latitude: -6.2088,
    longitude: 106.8456,
    address: 'Jl. Merdeka No. 10',
    status: 'VERIFICATION_REQUIRED',
    verificationStatus: 'VERIFIED',
    verifiedBy: 'admin-1',
    aiRiskLevel: 'HIGH',
    aiRoutingRecommend: 'Dinas Bina Marga - Satgas Jalan Cepat Tanggap',
    aiAnalysis: 'Deteksi lubang aspal terkonfirmasi',
    createdAt: new Date(BASE_NOW - 2 * 3600000).toISOString(),
    handlingStatus: 'UNASSIGNED',
    duplicateStatus: 'NO_MATCH',
    aiGenerationAssessment: 'LIKELY_AUTHENTIC',
    contentConsistency: 'CONSISTENT',
    confirmedDetections: [{ class: 'pothole', confidence: 0.85, model: 'v2-pothole-gpu' }],
    nearbyCount: 0,
    ...overrides,
  };
}

describe('Priority Scoring & Handling Helpers', () => {
  it('excludes REJECTED and OUT_OF_CONTEXT reports from the priority queue', () => {
    const rejected = computeReportPriority(makeReport({ status: 'REJECTED' }), BASE_NOW);
    expect(rejected.excluded).toBe(true);

    const outOfContext = computeReportPriority(
      makeReport({ contentConsistency: 'OUT_OF_CONTEXT' }),
      BASE_NOW
    );
    expect(outOfContext.excluded).toBe(true);
  });

  it('ranks multi-pothole + nearby citizen support + SLA aging > 3 days as CRITICAL (>= 80)', () => {
    const res = computeReportPriority(
      makeReport({
        createdAt: new Date(BASE_NOW - 80 * 3600000).toISOString(), // > 72 jam
        confirmedDetections: [
          { class: 'pothole', confidence: 0.88 },
          { class: 'pothole', confidence: 0.79 },
          { class: 'pothole', confidence: 0.71 },
        ],
        nearbyCount: 2,
      }),
      BASE_NOW
    );

    expect(res.excluded).toBe(false);
    expect(res.priorityScore).toBeGreaterThanOrEqual(80);
    expect(res.priorityLevel).toBe('CRITICAL');
    expect(res.priorityReasons.some((r) => r.includes('3 deteksi Pothole'))).toBe(true);
    expect(res.priorityReasons.some((r) => r.includes('2 laporan warga berdekatan'))).toBe(true);
    expect(res.priorityReasons.some((r) => r.includes('> 3 hari'))).toBe(true);
    expect(res.awaitingVerification).toBe(false);
  });

  it('caps unverified POTENTIALLY_EDITED / NEEDS_REVIEW reports below HIGH/CRITICAL (< 60) with Menunggu Verifikasi flag', () => {
    const res = computeReportPriority(
      makeReport({
        status: 'NEEDS_REVIEW',
        verificationStatus: 'REVIEW_REQUIRED',
        verifiedBy: null,
        aiGenerationAssessment: 'POTENTIALLY_EDITED',
        contentConsistency: 'NEEDS_MANUAL_REVIEW',
        createdAt: new Date(BASE_NOW - 200 * 3600000).toISOString(), // > 7 hari
        confirmedDetections: [
          { class: 'pothole', confidence: 0.85 },
          { class: 'pothole', confidence: 0.81 },
        ],
        nearbyCount: 3,
      }),
      BASE_NOW
    );

    expect(res.excluded).toBe(false);
    expect(res.awaitingVerification).toBe(true);
    expect(res.verificationFlagLabel).toBe('Menunggu Verifikasi');
    expect(res.priorityScore).toBeLessThan(60);
    expect(res.priorityLevel).toBe('MEDIUM');
  });

  it('gives higher score to Pothole than Crack and higher to Crack than Debris', () => {
    const pothole = computeReportPriority(
      makeReport({ confirmedDetections: [{ class: 'pothole', confidence: 0.75 }] }),
      BASE_NOW
    );
    const crack = computeReportPriority(
      makeReport({ confirmedDetections: [{ class: 'crack', confidence: 0.75 }] }),
      BASE_NOW
    );
    const debris = computeReportPriority(
      makeReport({ confirmedDetections: [{ class: 'debris', confidence: 0.75 }] }),
      BASE_NOW
    );

    expect(pothole.priorityScore).toBeGreaterThan(crack.priorityScore);
    expect(crack.priorityScore).toBeGreaterThan(debris.priorityScore);
  });

  it('does not add SLA aging bonus when ticket is already DISPATCHED or RESOLVED', () => {
    const unassignedOld = computeReportPriority(
      makeReport({
        handlingStatus: 'UNASSIGNED',
        createdAt: new Date(BASE_NOW - 200 * 3600000).toISOString(),
      }),
      BASE_NOW
    );
    const dispatchedOld = computeReportPriority(
      makeReport({
        handlingStatus: 'DISPATCHED',
        createdAt: new Date(BASE_NOW - 200 * 3600000).toISOString(),
      }),
      BASE_NOW
    );

    expect(unassignedOld.priorityScore).toBeGreaterThan(dispatchedOld.priorityScore);
  });

  it('validates JPEG/PNG/WebP magic bytes and parses handling history safely', () => {
    const jpegBuf = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0]);
    const pngBuf = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
    const webpBuf = Buffer.from('RIFF\x00\x00\x00\x00WEBP', 'binary');
    const badBuf = Buffer.from('NOT_AN_IMAGE_FILE', 'utf8');

    expect(detectAllowedImageFormat(jpegBuf).valid).toBe(true);
    expect(detectAllowedImageFormat(pngBuf).valid).toBe(true);
    expect(detectAllowedImageFormat(webpBuf).valid).toBe(true);
    expect(detectAllowedImageFormat(badBuf).valid).toBe(false);

    expect(parseHandlingHistory('invalid-json')).toEqual([]);
    expect(
      parseHandlingHistory(
        JSON.stringify([{ status: 'DISPATCHED', note: 'Tim meluncur', updatedBy: 'Admin', updatedAt: '2026-12-20T00:00:00Z' }])
      )
    ).toHaveLength(1);
    expect(inferRecommendedAgency(null, 'DRAINAGE')).toContain('Sumber Daya Air');
  });
});
