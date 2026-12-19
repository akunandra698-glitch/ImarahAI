import { Request, Response } from 'express';
import prisma from '../utils/prisma';
import { DAMAGE_CLAIM_MIN_CONFIDENCE } from '../services/contentValidation';
import {
  computeNearbyReportCounts,
  computeReportPriority,
  inferRecommendedAgency,
  normalizeHandlingStatus,
  parseHandlingHistory,
  type HandlingHistoryEntry,
  type HandlingStatus,
} from '../services/priorityService';
import { uploadHandlingAfterImage } from '../services/storageService';

const VALID_TARGET_HANDLING_STATUSES: HandlingStatus[] = [
  'DISPATCHED',
  'IN_PROGRESS',
  'RESOLVED',
];

const formatErrorDetails = (error: unknown): string => {
  if (error instanceof Error) return error.message;
  return String(error);
};

function isValidReportId(id: string): boolean {
  return Boolean(id && /^[a-zA-Z0-9_-]{1,64}$/.test(id));
}

function getActorDisplayName(user: any): string {
  return (user?.name || user?.email || user?.role || 'Petugas').toString();
}

function getConfirmedDetections(evidence: any[]): Array<{ class: string; confidence: number; model: string }> {
  const out: Array<{ class: string; confidence: number; model: string }> = [];
  for (const ev of evidence || []) {
    for (const det of ev.visionDetections || []) {
      if (typeof det.confidence === 'number' && det.confidence >= DAMAGE_CLAIM_MIN_CONFIDENCE) {
        out.push({
          class: det.class,
          confidence: det.confidence,
          model: det.model || 'YOLO11',
        });
      }
    }
  }
  out.sort((a, b) => b.confidence - a.confidence);
  return out;
}

/**
 * GET /api/reports/priorities
 * Computes deterministic priority queue over real DB reports (excluding REJECTED / OUT_OF_CONTEXT).
 */
export const getPrioritizedReports = async (req: Request, res: Response): Promise<any> => {
  try {
    const user = (req as any).user;
    const levelFilter = ((req.query.level as string) || '').trim().toUpperCase();
    const agencyFilter = ((req.query.agency as string) || '').trim().toLowerCase();
    const handlingStatusFilter = ((req.query.handlingStatus as string) || '').trim().toUpperCase();
    const search = ((req.query.search as string) || '').trim().toLowerCase();

    const whereClause: any = {
      status: { not: 'REJECTED' },
      verificationStatus: { not: 'REJECTED' },
    };

    // Enforce agency jurisdiction if user is GOV_AGENCY with assigned agencyId
    if (user?.role === 'GOV_AGENCY' && user?.agencyId) {
      whereClause.OR = [
        { incident: { assignedAgencyId: user.agencyId } },
        { incident: { assignedAgencyId: null } },
        { incidentId: null },
      ];
    }

    const dbReports = await prisma.report.findMany({
      where: whereClause,
      include: {
        evidence: {
          orderBy: { createdAt: 'asc' },
          include: { visionDetections: true },
        },
        verification: true,
        incident: {
          select: {
            id: true,
            incidentCode: true,
            reportCount: true,
            status: true,
            assignedAgencyId: true,
          },
        },
      },
      orderBy: { createdAt: 'desc' },
    });

    const nearbyCounts = await computeNearbyReportCounts(
      dbReports.map((r) => ({ id: r.id, latitude: r.latitude, longitude: r.longitude })),
      150
    );

    const nowMs = Date.now();
    const allScored: any[] = [];
    const agencySet = new Set<string>();

    for (const r of dbReports) {
      const confirmedDetections = getConfirmedDetections(r.evidence);
      const nearbyCount = nearbyCounts.get(r.id) || 0;

      const computed = computeReportPriority(
        {
          id: r.id,
          trackingCode: r.trackingCode,
          category: r.category,
          aiCategory: r.aiCategory,
          description: r.description,
          latitude: r.latitude,
          longitude: r.longitude,
          address: r.address,
          status: r.status,
          verificationStatus: r.verificationStatus,
          verifiedBy: r.verifiedBy,
          aiRiskLevel: r.aiRiskLevel,
          aiRoutingRecommend: r.aiRoutingRecommend,
          aiAnalysis: r.aiAnalysis,
          createdAt: r.createdAt,
          updatedAt: r.updatedAt,
          incidentId: r.incidentId,
          incidentReportCount: r.incident?.reportCount ?? 1,
          handlingStatus: r.handlingStatus,
          assignedUnit: r.assignedUnit,
          handlingNotes: r.handlingNotes,
          dispatchedAt: r.dispatchedAt,
          resolvedAt: r.resolvedAt,
          afterImageUrl: r.afterImageUrl,
          handlingHistory: r.handlingHistory,
          duplicateStatus: r.verification?.duplicateStatus ?? null,
          aiGenerationAssessment: r.verification?.aiGenerationAssessment ?? null,
          contentConsistency: r.verification?.contentConsistency ?? null,
          confirmedDetections,
          nearbyCount,
        },
        nowMs
      );

      if (computed.excluded) continue;

      const effectiveAgency = r.assignedUnit || computed.recommendedAgency;
      if (effectiveAgency) agencySet.add(effectiveAgency);
      if (computed.recommendedAgency) agencySet.add(computed.recommendedAgency);

      allScored.push({
        id: r.id,
        trackingCode: r.trackingCode,
        category: r.category || r.aiCategory || 'GENERAL',
        description: r.description,
        address: r.address,
        latitude: r.latitude,
        longitude: r.longitude,
        status: r.status,
        verificationStatus: r.verificationStatus,
        aiRiskLevel: r.aiRiskLevel,
        createdAt: r.createdAt,
        updatedAt: r.updatedAt,
        incidentId: r.incidentId,
        incidentCode: r.incident?.incidentCode ?? null,
        thumbnailUrl: r.evidence?.[0]?.fileUrl ?? null,
        confirmedDetections,
        nearbyCount,
        priorityScore: computed.priorityScore,
        priorityLevel: computed.priorityLevel,
        priorityReasons: computed.priorityReasons,
        recommendedAgency: computed.recommendedAgency,
        handlingStatus: computed.handlingStatus,
        assignedUnit: r.assignedUnit,
        handlingNotes: r.handlingNotes,
        dispatchedAt: r.dispatchedAt,
        resolvedAt: r.resolvedAt,
        afterImageUrl: r.afterImageUrl,
        awaitingVerification: computed.awaitingVerification,
        verificationFlagLabel: computed.verificationFlagLabel,
        ageHours: computed.ageHours,
      });
    }

    // Sort deterministically: highest score first, verified before awaiting verification on ties, oldest first on ties
    allScored.sort((a, b) => {
      if (b.priorityScore !== a.priorityScore) return b.priorityScore - a.priorityScore;
      if (a.awaitingVerification !== b.awaitingVerification) {
        return a.awaitingVerification ? 1 : -1;
      }
      return new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime();
    });

    const summary = {
      total: allScored.length,
      criticalCount: allScored.filter((r) => r.priorityLevel === 'CRITICAL').length,
      highCount: allScored.filter((r) => r.priorityLevel === 'HIGH').length,
      mediumCount: allScored.filter((r) => r.priorityLevel === 'MEDIUM').length,
      lowCount: allScored.filter((r) => r.priorityLevel === 'LOW').length,
      mediumLowCount: allScored.filter(
        (r) => r.priorityLevel === 'MEDIUM' || r.priorityLevel === 'LOW'
      ).length,
      unassignedCount: allScored.filter((r) => r.handlingStatus === 'UNASSIGNED').length,
      awaitingVerificationCount: allScored.filter((r) => r.awaitingVerification).length,
    };

    const filtered = allScored.filter((item) => {
      if (levelFilter && item.priorityLevel !== levelFilter) return false;
      if (handlingStatusFilter && item.handlingStatus !== handlingStatusFilter) return false;
      if (agencyFilter) {
        const recMatch = (item.recommendedAgency || '').toLowerCase().includes(agencyFilter);
        const unitMatch = (item.assignedUnit || '').toLowerCase().includes(agencyFilter);
        if (!recMatch && !unitMatch) return false;
      }
      if (search) {
        const hay = [
          item.trackingCode,
          item.description,
          item.address,
          item.category,
          item.recommendedAgency,
          item.assignedUnit,
          ...(item.priorityReasons || []),
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        if (!hay.includes(search)) return false;
      }
      return true;
    });

    res.json({
      summary,
      filteredCount: filtered.length,
      agencies: Array.from(agencySet).sort((a, b) => a.localeCompare(b)),
      reports: filtered,
    });
  } catch (error) {
    console.error('[getPrioritizedReports] Error:', error);
    res.status(500).json({
      message: 'Gagal memuat antrean prioritas laporan.',
      details: formatErrorDetails(error),
    });
  }
};

/**
 * GET /api/reports/handling
 * Returns active/resolved handling tickets (handling_status != 'UNASSIGNED' by default)
 * along with per-status KPI counts, Before & After images, and handling history.
 */
export const getHandlingTickets = async (req: Request, res: Response): Promise<any> => {
  try {
    const user = (req as any).user;
    const statusFilter = ((req.query.status as string) || '').trim().toUpperCase();
    const agencyFilter = ((req.query.agency as string) || '').trim().toLowerCase();
    const search = ((req.query.search as string) || '').trim().toLowerCase();
    const includeUnassigned = req.query.includeUnassigned === 'true' || statusFilter === 'UNASSIGNED';

    const baseWhere: any = {
      status: { not: 'REJECTED' },
      ...(includeUnassigned ? {} : { handlingStatus: { not: 'UNASSIGNED' } }),
    };

    if (user?.role === 'GOV_AGENCY' && user?.agencyId) {
      baseWhere.OR = [
        { incident: { assignedAgencyId: user.agencyId } },
        { incident: { assignedAgencyId: null } },
        { incidentId: null },
      ];
    }

    const dbReports = await prisma.report.findMany({
      where: baseWhere,
      include: {
        evidence: {
          orderBy: { createdAt: 'asc' },
          include: { visionDetections: true },
        },
        verification: true,
        incident: {
          select: {
            id: true,
            incidentCode: true,
            reportCount: true,
            status: true,
          },
        },
      },
      orderBy: [{ updatedAt: 'desc' }, { dispatchedAt: 'desc' }, { createdAt: 'desc' }],
    });

    const nowMs = Date.now();
    const agencySet = new Set<string>();

    const allTickets = dbReports.map((r) => {
      const confirmedDetections = getConfirmedDetections(r.evidence);
      const computed = computeReportPriority(
        {
          id: r.id,
          trackingCode: r.trackingCode,
          category: r.category,
          aiCategory: r.aiCategory,
          description: r.description,
          latitude: r.latitude,
          longitude: r.longitude,
          address: r.address,
          status: r.status,
          verificationStatus: r.verificationStatus,
          verifiedBy: r.verifiedBy,
          aiRiskLevel: r.aiRiskLevel,
          aiRoutingRecommend: r.aiRoutingRecommend,
          aiAnalysis: r.aiAnalysis,
          createdAt: r.createdAt,
          updatedAt: r.updatedAt,
          incidentId: r.incidentId,
          incidentReportCount: r.incident?.reportCount ?? 1,
          handlingStatus: r.handlingStatus,
          assignedUnit: r.assignedUnit,
          handlingNotes: r.handlingNotes,
          dispatchedAt: r.dispatchedAt,
          resolvedAt: r.resolvedAt,
          afterImageUrl: r.afterImageUrl,
          handlingHistory: r.handlingHistory,
          duplicateStatus: r.verification?.duplicateStatus ?? null,
          aiGenerationAssessment: r.verification?.aiGenerationAssessment ?? null,
          contentConsistency: r.verification?.contentConsistency ?? null,
          confirmedDetections,
          nearbyCount: 0,
        },
        nowMs
      );

      const recommendedAgency = inferRecommendedAgency(
        r.aiRoutingRecommend,
        r.category || r.aiCategory
      );
      const assignedUnit = r.assignedUnit || recommendedAgency;
      if (assignedUnit) agencySet.add(assignedUnit);

      return {
        id: r.id,
        trackingCode: r.trackingCode,
        category: r.category || r.aiCategory || 'GENERAL',
        description: r.description,
        address: r.address,
        latitude: r.latitude,
        longitude: r.longitude,
        status: r.status,
        verificationStatus: r.verificationStatus,
        handlingStatus: normalizeHandlingStatus(r.handlingStatus),
        assignedUnit,
        recommendedAgency,
        handlingNotes: r.handlingNotes || '',
        dispatchedAt: r.dispatchedAt,
        resolvedAt: r.resolvedAt,
        beforeImageUrl: r.evidence?.[0]?.fileUrl ?? null,
        afterImageUrl: r.afterImageUrl ?? null,
        handlingHistory: parseHandlingHistory(r.handlingHistory),
        confirmedDetections,
        priorityScore: computed.priorityScore,
        priorityLevel: computed.priorityLevel,
        incidentId: r.incidentId,
        incidentCode: r.incident?.incidentCode ?? null,
        createdAt: r.createdAt,
        updatedAt: r.updatedAt,
      };
    });

    const summary = {
      dispatchedCount: allTickets.filter((t) => t.handlingStatus === 'DISPATCHED').length,
      inProgressCount: allTickets.filter((t) => t.handlingStatus === 'IN_PROGRESS').length,
      resolvedCount: allTickets.filter((t) => t.handlingStatus === 'RESOLVED').length,
      totalActive: allTickets.filter(
        (t) => t.handlingStatus === 'DISPATCHED' || t.handlingStatus === 'IN_PROGRESS'
      ).length,
      total: allTickets.length,
    };

    const filtered = allTickets.filter((t) => {
      if (statusFilter && statusFilter !== 'ALL' && t.handlingStatus !== statusFilter) {
        return false;
      }
      if (agencyFilter) {
        const unitMatch = (t.assignedUnit || '').toLowerCase().includes(agencyFilter);
        const recMatch = (t.recommendedAgency || '').toLowerCase().includes(agencyFilter);
        if (!unitMatch && !recMatch) return false;
      }
      if (search) {
        const hay = [
          t.trackingCode,
          t.description,
          t.address,
          t.category,
          t.assignedUnit,
          t.handlingNotes,
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        if (!hay.includes(search)) return false;
      }
      return true;
    });

    res.json({
      summary,
      filteredCount: filtered.length,
      agencies: Array.from(agencySet).sort((a, b) => a.localeCompare(b)),
      tickets: filtered,
    });
  } catch (error) {
    console.error('[getHandlingTickets] Error:', error);
    res.status(500).json({
      message: 'Gagal memuat daftar tiket penanganan.',
      details: formatErrorDetails(error),
    });
  }
};

/**
 * PATCH /api/reports/:id/handling
 * Updates handlingStatus ('DISPATCHED' | 'IN_PROGRESS' | 'RESOLVED'), assignedUnit, handlingNotes,
 * appends handlingHistory entry, and synchronizes Report & parent Incident status cleanly.
 */
export const updateReportHandling = async (req: Request, res: Response): Promise<any> => {
  try {
    const id = ((req.params.id as string) || '').trim();
    const user = (req as any).user;

    if (!isValidReportId(id)) {
      return res.status(400).json({ message: 'Parameter ID laporan tidak valid.' });
    }

    const existing = await prisma.report.findUnique({
      where: { id },
      include: { incident: true, verification: true, evidence: true },
    });

    if (!existing) {
      return res.status(404).json({ message: 'Laporan tidak ditemukan.' });
    }

    // Jurisdiction enforcement for GOV_AGENCY
    if (user?.role === 'GOV_AGENCY' && existing.incident?.assignedAgencyId) {
      if (existing.incident.assignedAgencyId !== user.agencyId) {
        return res.status(403).json({ message: 'Forbidden: Outside jurisdiction' });
      }
    }

    if (
      existing.status === 'REJECTED' ||
      existing.verificationStatus === 'REJECTED' ||
      existing.verification?.contentConsistency === 'OUT_OF_CONTEXT'
    ) {
      return res.status(400).json({
        message: 'Laporan berstatus REJECTED / OUT OF CONTEXT tidak dapat ditugaskan ke alur penanganan.',
      });
    }

    const rawStatus =
      typeof req.body?.handlingStatus === 'string'
        ? req.body.handlingStatus.trim().toUpperCase()
        : typeof req.body?.handling_status === 'string'
          ? req.body.handling_status.trim().toUpperCase()
          : '';

    const currentHandling = normalizeHandlingStatus(existing.handlingStatus);
    const targetHandling = (rawStatus || currentHandling) as HandlingStatus;

    if (!VALID_TARGET_HANDLING_STATUSES.includes(targetHandling)) {
      return res.status(400).json({
        message: `Status penanganan tidak valid. Gunakan salah satu dari: ${VALID_TARGET_HANDLING_STATUSES.join(', ')}.`,
      });
    }

    const rawAssignedUnit =
      req.body?.assignedUnit !== undefined ? req.body.assignedUnit : req.body?.assigned_unit;
    const rawHandlingNotes =
      req.body?.handlingNotes !== undefined ? req.body.handlingNotes : req.body?.handling_notes;

    const defaultAgency = inferRecommendedAgency(
      existing.aiRoutingRecommend,
      existing.category || existing.aiCategory
    );
    const assignedUnit =
      typeof rawAssignedUnit === 'string' && rawAssignedUnit.trim().length > 0
        ? rawAssignedUnit.trim()
        : existing.assignedUnit || defaultAgency;

    const noteText =
      typeof rawHandlingNotes === 'string' ? rawHandlingNotes.trim() : existing.handlingNotes || '';

    const now = new Date();
    const dispatchedAt =
      existing.dispatchedAt || (targetHandling !== 'UNASSIGNED' ? now : null);
    const resolvedAt =
      targetHandling === 'RESOLVED' ? now : existing.resolvedAt;

    const history = parseHandlingHistory(existing.handlingHistory);
    const statusLabelMap: Record<HandlingStatus, string> = {
      UNASSIGNED: 'Belum Ditugaskan',
      DISPATCHED: 'Ditugaskan ke Tim',
      IN_PROGRESS: 'Dalam Pengerjaan',
      RESOLVED: 'Selesai Ditangani',
    };
    const defaultNote =
      targetHandling === 'DISPATCHED'
        ? `Ditugaskan ke ${assignedUnit}`
        : `Status diperbarui menjadi ${statusLabelMap[targetHandling]}`;

    const newEntry: HandlingHistoryEntry = {
      status: targetHandling,
      note: noteText || defaultNote,
      updatedBy: getActorDisplayName(user),
      updatedAt: now.toISOString(),
    };
    const nextHistory = [...history, newEntry];

    // Synchronize Report.status cleanly for Dashboard & Peta Risiko
    let nextReportStatus = existing.status;
    if (targetHandling === 'RESOLVED') {
      nextReportStatus = 'RESOLVED';
    } else if (targetHandling === 'IN_PROGRESS') {
      nextReportStatus = 'IN_PROGRESS';
    } else if (targetHandling === 'DISPATCHED' && existing.status === 'CREATED') {
      nextReportStatus = 'VERIFICATION_REQUIRED';
    }

    const updatedReport = await prisma.$transaction(async (tx) => {
      const updated = await tx.report.update({
        where: { id },
        data: {
          handlingStatus: targetHandling,
          assignedUnit,
          handlingNotes: noteText || existing.handlingNotes || defaultNote,
          dispatchedAt,
          resolvedAt,
          handlingHistory: JSON.stringify(nextHistory),
          status: nextReportStatus,
          assignee: assignedUnit,
          internalNote: noteText || existing.internalNote,
        },
        include: {
          evidence: { include: { visionDetections: true } },
          verification: true,
          incident: true,
        },
      });

      // Synchronize parent Incident status so Dashboard & Peta Risiko reflect IN_PROGRESS / RESOLVED
      if (existing.incidentId) {
        if (targetHandling === 'RESOLVED') {
          const unresolvedSiblings = await tx.report.count({
            where: {
              incidentId: existing.incidentId,
              id: { not: id },
              status: { notIn: ['RESOLVED', 'CLOSED', 'REJECTED'] },
            },
          });

          if (unresolvedSiblings === 0) {
            await tx.incident.update({
              where: { id: existing.incidentId },
              data: { status: 'RESOLVED' },
            });
            await tx.incidentAuditLog.create({
              data: {
                incidentId: existing.incidentId,
                action: 'STATUS_CHANGE',
                actorId: user?.id || null,
                reason: `Laporan ${existing.trackingCode} diselesaikan oleh ${assignedUnit}`,
                oldValue: existing.incident?.status || null,
                newValue: 'RESOLVED',
              },
            });
          }
        } else if (
          targetHandling === 'IN_PROGRESS' &&
          existing.incident &&
          ['DETECTED', 'VERIFICATION_REQUIRED', 'VERIFIED'].includes(existing.incident.status)
        ) {
          await tx.incident.update({
            where: { id: existing.incidentId },
            data: { status: 'IN_PROGRESS' },
          });
          await tx.incidentAuditLog.create({
            data: {
              incidentId: existing.incidentId,
              action: 'STATUS_CHANGE',
              actorId: user?.id || null,
              reason: `Penanganan dimulai oleh ${assignedUnit}`,
              oldValue: existing.incident.status,
              newValue: 'IN_PROGRESS',
            },
          });
        }
      }

      return updated;
    });

    res.json({
      message: 'Status penanganan laporan berhasil diperbarui.',
      report: {
        ...updatedReport,
        handlingHistory: nextHistory,
      },
    });
  } catch (error) {
    console.error('[updateReportHandling] Error:', error);
    res.status(500).json({
      message: 'Gagal memperbarui status penanganan laporan.',
      details: formatErrorDetails(error),
    });
  }
};

/**
 * POST /api/reports/:id/handling/after-image
 * Receives JPEG/PNG/WebP completion proof image, uploads to MinIO (`handling-after/` prefix)
 * via storageService (with local disk fallback), and saves URL to `after_image_url`.
 */
export const uploadHandlingAfterImageHandler = async (req: Request, res: Response): Promise<any> => {
  try {
    const id = ((req.params.id as string) || '').trim();
    const user = (req as any).user;

    if (!isValidReportId(id)) {
      return res.status(400).json({ message: 'Parameter ID laporan tidak valid.' });
    }

    const existing = await prisma.report.findUnique({
      where: { id },
      include: { incident: true },
    });

    if (!existing) {
      return res.status(404).json({ message: 'Laporan tidak ditemukan.' });
    }

    if (user?.role === 'GOV_AGENCY' && existing.incident?.assignedAgencyId) {
      if (existing.incident.assignedAgencyId !== user.agencyId) {
        return res.status(403).json({ message: 'Forbidden: Outside jurisdiction' });
      }
    }

    const files = (req.files as Express.Multer.File[]) || [];
    const file = (req.file as Express.Multer.File | undefined) || files[0];
    if (!file || !file.buffer) {
      return res.status(400).json({
        message: 'File foto bukti perbaikan wajib disertakan (field: afterImage).',
      });
    }

    const uploaded = await uploadHandlingAfterImage({
      buffer: file.buffer,
      reportId: id,
    });

    const history = parseHandlingHistory(existing.handlingHistory);
    const noteText =
      typeof req.body?.note === 'string' && req.body.note.trim()
        ? req.body.note.trim()
        : `Mengunggah foto bukti perbaikan (${uploaded.provider === 'minio' ? 'MinIO' : 'Storage lokal'})`;

    const nextHistory: HandlingHistoryEntry[] = [
      ...history,
      {
        status: normalizeHandlingStatus(existing.handlingStatus),
        note: noteText,
        updatedBy: getActorDisplayName(user),
        updatedAt: new Date().toISOString(),
      },
    ];

    const updated = await prisma.report.update({
      where: { id },
      data: {
        afterImageUrl: uploaded.url,
        handlingHistory: JSON.stringify(nextHistory),
      },
    });

    res.status(200).json({
      message: 'Foto bukti perbaikan berhasil diunggah.',
      afterImageUrl: uploaded.url,
      objectKey: uploaded.objectKey,
      storageProvider: uploaded.provider,
      report: {
        ...updated,
        handlingHistory: nextHistory,
      },
    });
  } catch (error: any) {
    console.error('[uploadHandlingAfterImageHandler] Error:', error);
    const msg = error?.message || 'Gagal mengunggah foto bukti perbaikan.';
    const isClientError =
      msg.includes('Format foto tidak valid') ||
      msg.includes('maksimal 5 MB') ||
      msg.includes('kosong');
    res.status(isClientError ? 400 : 500).json({
      message: msg,
      details: formatErrorDetails(error),
    });
  }
};
