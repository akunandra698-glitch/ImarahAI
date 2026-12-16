import { Request, Response } from 'express';
import prisma from '../utils/prisma';

const formatErrorDetails = (error: unknown): string => {
  if (error instanceof Error) return error.message;
  return String(error);
};

// GET /api/incidents
export const getIncidents = async (req: Request, res: Response): Promise<any> => {
  try {
    const rawLimit = Number(req.query.limit);
    const rawSkip = Number(req.query.skip);
    const safeLimit = Number.isFinite(rawLimit) && rawLimit > 0 ? Math.min(200, Math.floor(rawLimit)) : 50;
    const safeSkip = Number.isFinite(rawSkip) && rawSkip >= 0 ? Math.floor(rawSkip) : 0;
    const status = req.query.status as string | undefined;
    const where: any = {};
    if (status) where.status = status;

    const incidents = await prisma.incident.findMany({
      where,
      orderBy: [
        { updatedAt: 'desc' },
        { createdAt: 'desc' }
      ],
      take: safeLimit,
      skip: safeSkip,
      include: {
        _count: {
          select: { reports: true }
        },
        reports: {
          orderBy: { createdAt: 'desc' },
          take: 1,
          select: {
            id: true,
            trackingCode: true,
            createdAt: true,
            updatedAt: true,
            address: true,
            category: true,
          }
        }
      }
    });

    const enrichedIncidents = incidents.map((inc: any) => {
      const latestReport = inc.reports?.[0] || null;
      const incUpdatedMs = new Date(inc.updatedAt || inc.createdAt).getTime();
      const repCreatedMs = latestReport ? new Date(latestReport.createdAt).getTime() : 0;
      const latestActivityAt =
        repCreatedMs > incUpdatedMs ? latestReport.createdAt : (inc.updatedAt || inc.createdAt);

      return {
        ...inc,
        latestActivityAt,
        latestReportId: latestReport?.id || null,
        latestTrackingCode: latestReport?.trackingCode || null,
      };
    });

    const whereReport: any = { incidentId: null };
    if (status) whereReport.status = status;

    const unassignedReports = await prisma.report.findMany({
      where: whereReport,
      include: { _count: { select: { evidence: true } } },
      orderBy: [{ createdAt: 'desc' }, { updatedAt: 'desc' }],
      take: safeLimit
    });

    const mappedReports = unassignedReports.map(r => ({
      id: r.id,
      incidentCode: r.trackingCode,
      title: r.category ? `${r.category} (Standalone Report)` : 'Unassigned Report',
      description: r.description,
      latitude: r.latitude,
      longitude: r.longitude,
      address: r.address,
      status: r.status,
      riskLevel: r.aiRiskLevel,
      priorityLevel: r.aiPriority,
      confidence: r.aiConfidence !== null && r.aiConfidence !== undefined ? r.aiConfidence / 100 : null,
      reportCount: 1,
      evidenceCount: r._count.evidence,
      cctvCount: 0,
      firstReportedAt: r.createdAt,
      createdAt: r.createdAt,
      updatedAt: r.updatedAt,
      latestActivityAt: r.createdAt,
      latestReportId: r.id,
      latestTrackingCode: r.trackingCode,
      isUnclusteredReport: true
    }));

    const allItems = [...enrichedIncidents, ...mappedReports].sort(
      (a, b) =>
        new Date(b.latestActivityAt || b.updatedAt || b.createdAt).getTime() -
        new Date(a.latestActivityAt || a.updatedAt || a.createdAt).getTime()
    );

    res.json({ incidents: allItems });
  } catch (error) {
    console.error("Error fetching incidents:", error);
    res.status(500).json({
      message: 'Gagal memuat daftar insiden dari database.',
      details: formatErrorDetails(error),
    });
  }
};

// GET /api/incidents/:id
export const getIncidentById = async (req: Request, res: Response): Promise<any> => {
  try {
    const id = req.params.id as string;
    const incident = await prisma.incident.findUnique({
      where: { id },
      include: {
        reports: {
          include: { evidence: true }
        },
        auditLogs: {
          orderBy: { createdAt: 'desc' }
        }
      }
    });

    if (!incident) return res.status(404).json({ message: 'Insiden tidak ditemukan.' });
    res.json({ incident });
  } catch (error) {
    console.error("Error fetching incident:", error);
    res.status(500).json({
      message: 'Gagal memuat detail insiden dari server.',
      details: formatErrorDetails(error),
    });
  }
};

// PATCH /api/incidents/:id
// Petugas melakukan human override
export const updateIncident = async (req: Request, res: Response): Promise<any> => {
  try {
    const id = req.params.id as string;
    const { status, riskLevel, priorityLevel, assignedAgencyId, internalNote } = req.body;
    
    // Auth user should be passed via req.user (middleware)
    const user = (req as any).user;
    const userId = user?.id || 'UNKNOWN_OFFICER';

    const oldIncident = await prisma.incident.findUnique({ where: { id } });
    if (!oldIncident) return res.status(404).json({ message: 'Incident not found' });

    // Enforce Jurisdiction (IDOR Fix)
    if (user?.role === 'GOV_AGENCY' && oldIncident.assignedAgencyId) {
      if (oldIncident.assignedAgencyId !== user.agencyId) {
        return res.status(403).json({ message: 'Forbidden: Outside jurisdiction' });
      }
    }

    // Track changes for Audit Log
    const logs: Array<{ action: string, old?: string, new?: string }> = [];
    if (status && status !== oldIncident.status) logs.push({ action: 'STATUS_CHANGE', old: oldIncident.status, new: status });
    if (riskLevel && riskLevel !== oldIncident.riskLevel) logs.push({ action: 'RISK_CHANGE', old: oldIncident.riskLevel || '', new: riskLevel });
    if (priorityLevel && priorityLevel !== oldIncident.priorityLevel) logs.push({ action: 'PRIORITY_CHANGE', old: oldIncident.priorityLevel || '', new: priorityLevel });

    const updated = await prisma.$transaction(async (tx) => {
      const inc = await tx.incident.update({
        where: { id },
        data: { status, riskLevel, priorityLevel, assignedAgencyId, internalNote }
      });

      // Synchronize status to all underlying reports to ensure citizen tracking is updated
      if (status) {
        await tx.report.updateMany({
          where: { incidentId: id },
          data: { status }
        });
      }

      for (const log of logs) {
        await tx.incidentAuditLog.create({
          data: {
            incidentId: id,
            action: log.action,
            actorId: userId,
            oldValue: log.old,
            newValue: log.new,
            reason: 'Human Override'
          }
        });
      }
      return inc;
    });

    res.json({ message: 'Incident updated successfully', data: updated });
  } catch (error) {
    console.error("Error updating incident:", error);
    res.status(500).json({ message: 'Server error', error });
  }
};

// POST /api/incidents/:id/merge
export const mergeIncidents = async (req: Request, res: Response): Promise<any> => {
  try {
    const id = req.params.id as string; // Target incident
    const { sourceIncidentId, reason } = req.body; // Source incident to be merged into Target
    const user = (req as any).user;
    const userId = user?.id || 'UNKNOWN_OFFICER';

    if (id === sourceIncidentId) return res.status(400).json({ message: 'Cannot merge incident into itself' });

    const sourceInc = await prisma.incident.findUnique({ where: { id: sourceIncidentId } });
    const targetInc = await prisma.incident.findUnique({ where: { id } });
    if (!sourceInc || !targetInc) return res.status(404).json({ message: 'Incident not found' });

    if (user?.role === 'GOV_AGENCY') {
      if ((sourceInc.assignedAgencyId && sourceInc.assignedAgencyId !== user.agencyId) || 
          (targetInc.assignedAgencyId && targetInc.assignedAgencyId !== user.agencyId)) {
        return res.status(403).json({ message: 'Forbidden: Outside jurisdiction' });
      }
    }

    const updatedTarget = await prisma.$transaction(async (tx) => {
      const source = await tx.incident.findUnique({ where: { id: sourceIncidentId } });
      const target = await tx.incident.findUnique({ where: { id } });

      if (!source || !target) throw new Error("Incident not found");

      // 1. Move all reports from source to target
      await tx.report.updateMany({
        where: { incidentId: sourceIncidentId },
        data: { incidentId: id }
      });

      // 2. Update source status to MERGED
      await tx.incident.update({
        where: { id: sourceIncidentId },
        data: { status: 'MERGED' }
      });

      // 3. Log Audit
      await tx.incidentAuditLog.create({
        data: {
          incidentId: id,
          action: 'MERGE_INTO',
          actorId: userId,
          oldValue: sourceIncidentId,
          reason: reason || 'Manual Merge by Officer'
        }
      });
      await tx.incidentAuditLog.create({
        data: {
          incidentId: sourceIncidentId,
          action: 'MERGED_TO',
          actorId: userId,
          newValue: id,
          reason: reason || 'Manual Merge by Officer'
        }
      });

      return target;
    });

    res.json({ message: 'Incidents merged successfully', incident: updatedTarget });
  } catch (error: any) {
    console.error("Error merging incidents:", error);
    res.status(500).json({ message: error.message || 'Server error' });
  }
};

// POST /api/incidents/:id/split
export const splitIncident = async (req: Request, res: Response): Promise<any> => {
  try {
    const id = req.params.id as string; // Original incident
    const { reportIdsToMove, reason } = req.body;
    const user = (req as any).user;
    const userId = user?.id || 'UNKNOWN_OFFICER';

    if (!reportIdsToMove || !reportIdsToMove.length) {
      return res.status(400).json({ message: 'No reports specified for split' });
    }

    const originalInc = await prisma.incident.findUnique({ where: { id } });
    if (!originalInc) return res.status(404).json({ message: 'Original incident not found' });

    if (user?.role === 'GOV_AGENCY' && originalInc.assignedAgencyId) {
      if (originalInc.assignedAgencyId !== user.agencyId) {
        return res.status(403).json({ message: 'Forbidden: Outside jurisdiction' });
      }
    }

    const newIncident = await prisma.$transaction(async (tx) => {
      const original = await tx.incident.findUnique({ where: { id } });
      if (!original) throw new Error("Original incident not found");

      // Create new incident
      const newInc = await tx.incident.create({
        data: {
          incidentCode: `MJ-SPLIT-${Date.now()}`,
          title: `Split from ${original.incidentCode}`,
          latitude: original.latitude,
          longitude: original.longitude,
          status: 'VERIFICATION_REQUIRED',
        }
      });

      // Move reports
      await tx.report.updateMany({
        where: { id: { in: reportIdsToMove } },
        data: { incidentId: newInc.id }
      });

      // Log Audit on original
      await tx.incidentAuditLog.create({
        data: {
          incidentId: id,
          action: 'SPLIT_OUT',
          actorId: userId,
          newValue: newInc.id,
          reason: reason || 'Manual Split'
        }
      });
      // Log Audit on new
      await tx.incidentAuditLog.create({
        data: {
          incidentId: newInc.id,
          action: 'SPLIT_FROM',
          actorId: userId,
          oldValue: id,
          reason: reason || 'Manual Split'
        }
      });

      return newInc;
    });

    res.json({ message: 'Incident split successfully', newIncident });
  } catch (error: any) {
    console.error("Error splitting incident:", error);
    res.status(500).json({ message: error.message || 'Server error' });
  }
};
