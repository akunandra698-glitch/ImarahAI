import React, { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import axios from 'axios';
import {
  AlertTriangle,
  ArrowUpRight,
  CheckCircle2,
  Clock,
  ImageOff,
  MapPin,
  RefreshCw,
  Search,
  Send,
  ShieldAlert,
  Wrench,
  X,
} from 'lucide-react';
import { GovLayout } from '../components/layout/GovLayout';
import { Card, CardContent, CardHeader, CardTitle } from '../components/ui/Card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../components/ui/Table';
import { Badge } from '../components/ui/Badge';
import { Button } from '../components/ui/Button';
import { Input } from '../components/ui/Input';
import { Alert, AlertDescription, AlertTitle } from '../components/ui/Alert';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../components/ui/Toast';
import { formatEnumLabel } from '../utils/formatters';

interface PriorityDetection {
  class: string;
  confidence: number;
  model?: string;
}

interface PrioritizedReportItem {
  id: string;
  trackingCode: string;
  category: string;
  description: string;
  address: string | null;
  latitude: number;
  longitude: number;
  status: string;
  verificationStatus: string;
  aiRiskLevel: string | null;
  createdAt: string;
  incidentCode: string | null;
  thumbnailUrl: string | null;
  confirmedDetections: PriorityDetection[];
  nearbyCount: number;
  priorityScore: number;
  priorityLevel: 'CRITICAL' | 'HIGH' | 'MEDIUM' | 'LOW';
  priorityReasons: string[];
  recommendedAgency: string;
  handlingStatus: 'UNASSIGNED' | 'DISPATCHED' | 'IN_PROGRESS' | 'RESOLVED';
  assignedUnit: string | null;
  handlingNotes: string | null;
  awaitingVerification: boolean;
  verificationFlagLabel: string | null;
  ageHours: number;
}

interface PrioritySummary {
  total: number;
  criticalCount: number;
  highCount: number;
  mediumLowCount: number;
  unassignedCount: number;
  awaitingVerificationCount: number;
}

const API_BASE = 'http://localhost:3000';
const PAGE_SIZE = 25;

function resolveMediaUrl(url?: string | null): string | null {
  if (!url) return null;
  if (/^https?:\/\//i.test(url)) return url;
  return `${API_BASE}/${url.replace(/^\/+/, '').replace(/\\/g, '/')}`;
}

function formatAgeLabel(ageHours: number): string {
  if (!Number.isFinite(ageHours) || ageHours < 1) return 'Baru saja';
  if (ageHours < 24) return `${Math.floor(ageHours)} jam lalu`;
  const days = Math.floor(ageHours / 24);
  return `${days} hari lalu`;
}

function getPriorityStyle(level: string): { label: string; badgeClass: string } {
  switch (level) {
    case 'CRITICAL':
      return {
        label: 'Kritis',
        badgeClass: 'bg-red-100 text-red-800 border border-red-300',
      };
    case 'HIGH':
      return {
        label: 'Tinggi',
        badgeClass: 'bg-orange-100 text-orange-800 border border-orange-300',
      };
    case 'MEDIUM':
      return {
        label: 'Sedang',
        badgeClass: 'bg-amber-100 text-amber-900 border border-amber-300',
      };
    default:
      return {
        label: 'Rendah',
        badgeClass: 'bg-slate-100 text-slate-700 border border-slate-300',
      };
  }
}

function getHandlingBadge(status: string): {
  label: string;
  variant: 'default' | 'info' | 'warning' | 'success';
} {
  switch (status) {
    case 'DISPATCHED':
      return { label: 'Menunggu Tim', variant: 'info' };
    case 'IN_PROGRESS':
      return { label: 'Dalam Pengerjaan', variant: 'warning' };
    case 'RESOLVED':
      return { label: 'Selesai', variant: 'success' };
    default:
      return { label: 'Belum Ditugaskan', variant: 'default' };
  }
}

const Priorities: React.FC = () => {
  const { token, logout } = useAuth();
  const { toast } = useToast();
  const navigate = useNavigate();

  const [reports, setReports] = useState<PrioritizedReportItem[]>([]);
  const [summary, setSummary] = useState<PrioritySummary>({
    total: 0,
    criticalCount: 0,
    highCount: 0,
    mediumLowCount: 0,
    unassignedCount: 0,
    awaitingVerificationCount: 0,
  });
  const [agencies, setAgencies] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [fetchError, setFetchError] = useState<string | null>(null);

  const [levelFilter, setLevelFilter] = useState('');
  const [agencyFilter, setAgencyFilter] = useState('');
  const [handlingFilter, setHandlingFilter] = useState('');
  const [searchTerm, setSearchTerm] = useState('');
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);

  // Dispatch Modal State
  const [dispatchTarget, setDispatchTarget] = useState<PrioritizedReportItem | null>(null);
  const [unitInput, setUnitInput] = useState('');
  const [notesInput, setNotesInput] = useState('');
  const [submittingDispatch, setSubmittingDispatch] = useState(false);

  const handleAuthError = (err: any): boolean => {
    const status = err?.response?.status;
    if (status === 401) {
      toast({
        title: 'Sesi Login Berakhir',
        message: 'Silakan login kembali untuk mengakses antrean prioritas.',
        variant: 'error' as any,
      });
      logout();
      navigate('/login');
      return true;
    }
    return false;
  };

  const fetchPriorities = async () => {
    if (!token) return;
    setLoading(true);
    setFetchError(null);
    try {
      const params: Record<string, string> = {};
      if (levelFilter) params.level = levelFilter;
      if (agencyFilter) params.agency = agencyFilter;
      if (handlingFilter) params.handlingStatus = handlingFilter;
      if (searchTerm.trim()) params.search = searchTerm.trim();

      const res = await axios.get(`${API_BASE}/api/reports/priorities`, {
        headers: { Authorization: `Bearer ${token}` },
        params,
        timeout: 15000,
      });

      setReports(res.data?.reports || []);
      if (res.data?.summary) setSummary(res.data.summary);
      if (Array.isArray(res.data?.agencies)) setAgencies(res.data.agencies);
      setVisibleCount(PAGE_SIZE);
    } catch (err: any) {
      if (handleAuthError(err)) return;
      setFetchError(
        err?.response?.data?.message ||
          'Gagal memuat antrean prioritas dari server. Pastikan layanan backend aktif.'
      );
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchPriorities();
  }, [token, levelFilter, agencyFilter, handlingFilter]);

  // Client-side instant search refinement on top of fetched results
  const displayedReports = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    if (!q) return reports;
    return reports.filter((item) => {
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
      return hay.includes(q);
    });
  }, [reports, searchTerm]);

  const paginatedReports = displayedReports.slice(0, visibleCount);

  const openDispatchModal = (item: PrioritizedReportItem) => {
    setDispatchTarget(item);
    setUnitInput(item.assignedUnit || item.recommendedAgency || '');
    setNotesInput(item.handlingNotes || '');
  };

  const closeDispatchModal = () => {
    if (submittingDispatch) return;
    setDispatchTarget(null);
    setUnitInput('');
    setNotesInput('');
  };

  const handleConfirmDispatch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!dispatchTarget) return;

    const unit = unitInput.trim();
    if (!unit) {
      toast({
        title: 'Unit Pelaksana Wajib Diisi',
        message: 'Mohon tentukan instansi atau unit pelaksana terlebih dahulu.',
        variant: 'error' as any,
      });
      return;
    }

    setSubmittingDispatch(true);
    try {
      await axios.patch(
        `${API_BASE}/api/reports/${dispatchTarget.id}/handling`,
        {
          handlingStatus: 'DISPATCHED',
          assignedUnit: unit,
          handlingNotes: notesInput.trim(),
        },
        {
          headers: { Authorization: `Bearer ${token}` },
          timeout: 15000,
        }
      );

      toast({
        title: 'Penanganan Ditugaskan',
        message: `Laporan ${dispatchTarget.trackingCode} berhasil ditugaskan ke ${unit}.`,
        variant: 'success',
      });
      setDispatchTarget(null);
      setUnitInput('');
      setNotesInput('');
      await fetchPriorities();
    } catch (err: any) {
      if (handleAuthError(err)) return;
      toast({
        title: 'Gagal Menugaskan Penanganan',
        message: err?.response?.data?.message || 'Terjadi kesalahan saat menyimpan penugasan.',
        variant: 'error' as any,
      });
    } finally {
      setSubmittingDispatch(false);
    }
  };

  return (
    <GovLayout
      title="Antrean Prioritas Penanganan"
      actions={
        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() => navigate('/dashboard/handling')}
            className="bg-surface"
          >
            <Wrench className="w-3.5 h-3.5 mr-1.5" />
            Buka Penanganan
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={fetchPriorities}
            disabled={loading}
            className="bg-surface"
          >
            <RefreshCw className={`w-3.5 h-3.5 mr-1.5 ${loading ? 'animate-spin' : ''}`} />
            Muat Ulang
          </Button>
        </div>
      }
    >
      <div className="space-y-6">
        {fetchError && (
          <Alert variant="danger">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
              <div>
                <AlertTitle>Gagal Memuat Data Prioritas</AlertTitle>
                <AlertDescription>{fetchError}</AlertDescription>
              </div>
              <Button
                variant="outline"
                size="sm"
                onClick={fetchPriorities}
                className="shrink-0 bg-surface text-danger border-danger/30 hover:bg-danger/10"
              >
                <RefreshCw className="w-3.5 h-3.5 mr-1.5" />
                Coba Lagi
              </Button>
            </div>
          </Alert>
        )}

        {/* KPI Cards */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <Card className="border-red-200">
            <CardContent className="p-4 flex items-center gap-4">
              <div className="w-12 h-12 rounded-lg bg-red-100 flex items-center justify-center shrink-0">
                <AlertTriangle className="text-red-700 w-6 h-6" />
              </div>
              <div>
                <p className="text-xs text-text-secondary font-medium uppercase tracking-wide">
                  Total Kritis (&ge; 80)
                </p>
                <p className="text-2xl font-bold text-red-700">{summary.criticalCount}</p>
              </div>
            </CardContent>
          </Card>

          <Card className="border-orange-200">
            <CardContent className="p-4 flex items-center gap-4">
              <div className="w-12 h-12 rounded-lg bg-orange-100 flex items-center justify-center shrink-0">
                <ShieldAlert className="text-orange-700 w-6 h-6" />
              </div>
              <div>
                <p className="text-xs text-text-secondary font-medium uppercase tracking-wide">
                  Prioritas Tinggi (60–79)
                </p>
                <p className="text-2xl font-bold text-orange-700">{summary.highCount}</p>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardContent className="p-4 flex items-center gap-4">
              <div className="w-12 h-12 rounded-lg bg-amber-100 flex items-center justify-center shrink-0">
                <Clock className="text-amber-800 w-6 h-6" />
              </div>
              <div>
                <p className="text-xs text-text-secondary font-medium uppercase tracking-wide">
                  Sedang / Rendah
                </p>
                <p className="text-2xl font-bold text-text-primary">{summary.mediumLowCount}</p>
                {summary.awaitingVerificationCount > 0 && (
                  <p className="text-[11px] text-amber-700 mt-0.5">
                    {summary.awaitingVerificationCount} menunggu verifikasi
                  </p>
                )}
              </div>
            </CardContent>
          </Card>

          <Card className="border-primary/30">
            <CardContent className="p-4 flex items-center gap-4">
              <div className="w-12 h-12 rounded-lg bg-primary/10 flex items-center justify-center shrink-0">
                <Send className="text-primary w-6 h-6" />
              </div>
              <div>
                <p className="text-xs text-text-secondary font-medium uppercase tracking-wide">
                  Belum Ditugaskan
                </p>
                <p className="text-2xl font-bold text-primary">{summary.unassignedCount}</p>
              </div>
            </CardContent>
          </Card>
        </div>

        {/* Filters + Ranked Table */}
        <Card>
          <CardHeader className="pb-4 border-b border-border space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <CardTitle>Daftar Peringkat Prioritas Laporan</CardTitle>
                <p className="text-xs text-text-secondary mt-1">
                  Diurutkan otomatis berdasarkan skor keparahan deteksi YOLO (&ge; 60%), dukungan laporan warga radius 150m, umur SLA, dan gerbang integritas verifikasi.
                </p>
              </div>
              <Badge variant="default" className="self-start sm:self-auto">
                Menampilkan {paginatedReports.length} dari {displayedReports.length} laporan
              </Badge>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-2.5">
              <div className="relative">
                <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-4 h-4 text-text-muted" />
                <Input
                  placeholder="Cari kode laporan / deskripsi..."
                  className="pl-9 h-9 text-sm"
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                />
              </div>

              <select
                className="h-9 px-3 rounded-md border border-border bg-surface text-sm text-text-primary focus:outline-none focus:ring-2 focus:ring-primary"
                value={levelFilter}
                onChange={(e) => setLevelFilter(e.target.value)}
              >
                <option value="">Semua Level Prioritas</option>
                <option value="CRITICAL">Kritis (&ge; 80)</option>
                <option value="HIGH">Tinggi (60–79)</option>
                <option value="MEDIUM">Sedang (40–59)</option>
                <option value="LOW">Rendah (&lt; 40)</option>
              </select>

              <select
                className="h-9 px-3 rounded-md border border-border bg-surface text-sm text-text-primary focus:outline-none focus:ring-2 focus:ring-primary"
                value={agencyFilter}
                onChange={(e) => setAgencyFilter(e.target.value)}
              >
                <option value="">Semua Instansi Tujuan</option>
                {agencies.map((ag) => (
                  <option key={ag} value={ag}>
                    {ag}
                  </option>
                ))}
              </select>

              <select
                className="h-9 px-3 rounded-md border border-border bg-surface text-sm text-text-primary focus:outline-none focus:ring-2 focus:ring-primary"
                value={handlingFilter}
                onChange={(e) => setHandlingFilter(e.target.value)}
              >
                <option value="">Semua Status Penugasan</option>
                <option value="UNASSIGNED">Belum Ditugaskan</option>
                <option value="DISPATCHED">Menunggu Tim</option>
                <option value="IN_PROGRESS">Dalam Pengerjaan</option>
                <option value="RESOLVED">Selesai</option>
              </select>
            </div>
          </CardHeader>

          <CardContent className="p-0">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="w-[84px]">Bukti</TableHead>
                  <TableHead>Laporan &amp; Deteksi</TableHead>
                  <TableHead>Lokasi</TableHead>
                  <TableHead>Skor Prioritas</TableHead>
                  <TableHead>Alasan Prioritas</TableHead>
                  <TableHead>Instansi &amp; Status</TableHead>
                  <TableHead className="text-right">Aksi</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {loading ? (
                  <TableRow>
                    <TableCell colSpan={7} className="h-36 text-center text-text-muted">
                      Menghitung peringkat prioritas laporan...
                    </TableCell>
                  </TableRow>
                ) : paginatedReports.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={7} className="h-36 text-center text-text-muted">
                      Tidak ada laporan prioritas yang sesuai dengan filter saat ini.
                    </TableCell>
                  </TableRow>
                ) : (
                  paginatedReports.map((item) => {
                    const thumb = resolveMediaUrl(item.thumbnailUrl);
                    const pStyle = getPriorityStyle(item.priorityLevel);
                    const hBadge = getHandlingBadge(item.handlingStatus);

                    return (
                      <TableRow
                        key={item.id}
                        className={item.priorityLevel === 'CRITICAL' ? 'bg-red-50/40' : ''}
                      >
                        <TableCell>
                          <Link
                            to={`/dashboard/report/${item.id}`}
                            className="block w-16 h-12 rounded-md overflow-hidden border border-border bg-surface-muted shrink-0"
                          >
                            {thumb ? (
                              <img
                                src={thumb}
                                alt={item.trackingCode}
                                className="w-full h-full object-cover"
                                loading="lazy"
                              />
                            ) : (
                              <div className="w-full h-full flex items-center justify-center text-text-muted">
                                <ImageOff className="w-4 h-4" />
                              </div>
                            )}
                          </Link>
                        </TableCell>

                        <TableCell className="max-w-[230px]">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <Link
                              to={`/dashboard/report/${item.id}`}
                              className="font-mono text-xs font-bold text-primary hover:underline inline-flex items-center gap-0.5"
                            >
                              {item.trackingCode}
                              <ArrowUpRight className="w-3 h-3" />
                            </Link>
                            {item.awaitingVerification && (
                              <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-semibold bg-amber-100 text-amber-900 border border-amber-300">
                                {item.verificationFlagLabel || 'Menunggu Verifikasi'}
                              </span>
                            )}
                          </div>
                          <div className="text-xs font-semibold text-text-primary mt-0.5">
                            {formatEnumLabel(item.category, 'Umum')}
                          </div>
                          <p className="text-[11px] text-text-secondary line-clamp-2 mt-0.5">
                            {item.description}
                          </p>
                          {item.confirmedDetections.length > 0 && (
                            <div className="flex flex-wrap gap-1 mt-1.5">
                              {item.confirmedDetections.slice(0, 3).map((det, dIdx) => (
                                <span
                                  key={dIdx}
                                  className="inline-flex items-center px-1.5 py-0.5 rounded bg-primary/10 text-primary text-[10px] font-medium capitalize"
                                >
                                  {formatEnumLabel(det.class)} · {Math.round(det.confidence * 100)}%
                                </span>
                              ))}
                              {item.confirmedDetections.length > 3 && (
                                <span className="text-[10px] text-text-muted">
                                  +{item.confirmedDetections.length - 3} lainnya
                                </span>
                              )}
                            </div>
                          )}
                        </TableCell>

                        <TableCell className="max-w-[180px]">
                          <div className="flex items-start gap-1 text-xs text-text-primary">
                            <MapPin className="w-3.5 h-3.5 text-text-muted shrink-0 mt-0.5" />
                            <span className="line-clamp-2" title={item.address || ''}>
                              {item.address || `${item.latitude.toFixed(4)}, ${item.longitude.toFixed(4)}`}
                            </span>
                          </div>
                          <div className="text-[11px] text-text-muted mt-1">
                            {formatAgeLabel(item.ageHours)}
                          </div>
                        </TableCell>

                        <TableCell>
                          <div className="inline-flex flex-col items-start gap-1">
                            <span
                              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-bold whitespace-nowrap ${pStyle.badgeClass}`}
                            >
                              <span>{item.priorityScore}</span>
                              <span>·</span>
                              <span>{pStyle.label}</span>
                            </span>
                          </div>
                        </TableCell>

                        <TableCell className="max-w-[260px]">
                          <ul className="list-disc pl-4 space-y-0.5 text-[11px] text-text-secondary leading-snug">
                            {item.priorityReasons.slice(0, 3).map((reason, idx) => (
                              <li key={idx}>{reason}</li>
                            ))}
                          </ul>
                        </TableCell>

                        <TableCell className="max-w-[200px]">
                          <div className="text-xs font-medium text-text-primary line-clamp-2">
                            {item.assignedUnit || item.recommendedAgency}
                          </div>
                          <div className="mt-1.5">
                            <Badge variant={hBadge.variant} className="text-[10px]">
                              {hBadge.label}
                            </Badge>
                          </div>
                        </TableCell>

                        <TableCell className="text-right">
                          {item.handlingStatus === 'UNASSIGNED' ? (
                            <Button
                              size="sm"
                              onClick={() => openDispatchModal(item)}
                              className="whitespace-nowrap"
                            >
                              <Send className="w-3.5 h-3.5 mr-1.5" />
                              Tugaskan Penanganan
                            </Button>
                          ) : item.handlingStatus === 'RESOLVED' ? (
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={() => navigate(`/dashboard/handling?search=${encodeURIComponent(item.trackingCode)}`)}
                              className="whitespace-nowrap text-emerald-700 border-emerald-200 hover:bg-emerald-50"
                            >
                              <CheckCircle2 className="w-3.5 h-3.5 mr-1.5" />
                              Lihat Hasil
                            </Button>
                          ) : (
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={() => navigate(`/dashboard/handling?search=${encodeURIComponent(item.trackingCode)}`)}
                              className="whitespace-nowrap"
                            >
                              <Wrench className="w-3.5 h-3.5 mr-1.5" />
                              Pantau Progres
                            </Button>
                          )}
                        </TableCell>
                      </TableRow>
                    );
                  })
                )}
              </TableBody>
            </Table>

            {displayedReports.length > visibleCount && (
              <div className="p-4 border-t border-border flex justify-center">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setVisibleCount((prev) => prev + PAGE_SIZE)}
                >
                  Tampilkan {Math.min(PAGE_SIZE, displayedReports.length - visibleCount)} Laporan Berikutnya
                </Button>
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Modal: Tugaskan Penanganan */}
      {dispatchTarget && (
        <div
          className="fixed inset-0 z-50 bg-black/50 backdrop-blur-[1px] flex items-center justify-center p-4"
          onClick={closeDispatchModal}
        >
          <div
            className="bg-surface rounded-xl border border-border shadow-xl w-full max-w-lg overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 border-b border-border flex items-center justify-between">
              <div>
                <h3 className="text-base font-bold text-text-primary">Tugaskan Penanganan Lapangan</h3>
                <p className="text-xs text-text-secondary mt-0.5">
                  Kode Laporan: <span className="font-mono font-semibold text-primary">{dispatchTarget.trackingCode}</span>
                </p>
              </div>
              <button
                type="button"
                onClick={closeDispatchModal}
                className="p-1.5 rounded-md text-text-muted hover:text-text-primary hover:bg-surface-muted"
                aria-label="Tutup modal"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleConfirmDispatch} className="p-5 space-y-4">
              {dispatchTarget.awaitingVerification && (
                <div className="rounded-md bg-amber-50 border border-amber-300 p-3 text-xs text-amber-900 flex items-start gap-2">
                  <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5 text-amber-700" />
                  <div>
                    <span className="font-semibold block">Laporan Masih Berstatus Menunggu Verifikasi</span>
                    Pastikan petugas telah memeriksa foto bukti di halaman Detail Laporan sebelum menerjunkan tim lapangan.
                  </div>
                </div>
              )}

              <div className="bg-surface-muted rounded-md p-3 border border-border text-xs space-y-1">
                <div className="flex items-center justify-between">
                  <span className="text-text-secondary">Skor &amp; Level Prioritas</span>
                  <span
                    className={`px-2 py-0.5 rounded font-bold ${
                      getPriorityStyle(dispatchTarget.priorityLevel).badgeClass
                    }`}
                  >
                    {dispatchTarget.priorityScore} · {getPriorityStyle(dispatchTarget.priorityLevel).label}
                  </span>
                </div>
                <div className="text-text-secondary">
                  Lokasi:{' '}
                  <span className="text-text-primary font-medium">
                    {dispatchTarget.address ||
                      `${dispatchTarget.latitude.toFixed(5)}, ${dispatchTarget.longitude.toFixed(5)}`}
                  </span>
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-semibold text-text-primary">
                  Unit Pelaksana / Instansi Tujuan <span className="text-danger">*</span>
                </label>
                <Input
                  value={unitInput}
                  onChange={(e) => setUnitInput(e.target.value)}
                  placeholder="Contoh: Dinas Bina Marga - Satgas Jalan"
                  required
                />
                <p className="text-[11px] text-text-muted">
                  Diisi otomatis dari saran Smart Routing dan dapat disesuaikan sebelum ditugaskan.
                </p>
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-semibold text-text-primary">
                  Catatan Awal / Instruksi Lapangan
                </label>
                <textarea
                  rows={3}
                  value={notesInput}
                  onChange={(e) => setNotesInput(e.target.value)}
                  placeholder="Tambahkan arahan lapangan, kebutuhan material, atau prioritas pengamanan area..."
                  className="w-full rounded-md border border-border bg-surface px-3 py-2 text-sm text-text-primary placeholder:text-text-muted focus:outline-none focus:ring-2 focus:ring-primary"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-border">
                <Button
                  type="button"
                  variant="outline"
                  onClick={closeDispatchModal}
                  disabled={submittingDispatch}
                >
                  Batal
                </Button>
                <Button type="submit" disabled={submittingDispatch}>
                  <Send className="w-3.5 h-3.5 mr-1.5" />
                  {submittingDispatch ? 'Menugaskan...' : 'Konfirmasi Penugasan'}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}
    </GovLayout>
  );
};

export default Priorities;
