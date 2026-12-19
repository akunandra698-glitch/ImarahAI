import React, { useEffect, useMemo, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import axios from 'axios';
import {
  ArrowUpRight,
  Camera,
  CheckCircle2,
  ClipboardList,
  Clock,
  History,
  ImageOff,
  MapPin,
  RefreshCw,
  Search,
  Upload,
  Wrench,
  X,
  ZoomIn,
} from 'lucide-react';
import { GovLayout } from '../components/layout/GovLayout';
import { Card, CardContent, CardHeader } from '../components/ui/Card';
import { Badge } from '../components/ui/Badge';
import { Button } from '../components/ui/Button';
import { Input } from '../components/ui/Input';
import { Alert, AlertDescription, AlertTitle } from '../components/ui/Alert';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../components/ui/Toast';
import { formatEnumLabel } from '../utils/formatters';

type HandlingStatusValue = 'DISPATCHED' | 'IN_PROGRESS' | 'RESOLVED';

interface HandlingHistoryEntry {
  status: string;
  note: string;
  updatedBy: string;
  updatedAt: string;
}

interface HandlingTicket {
  id: string;
  trackingCode: string;
  category: string;
  description: string;
  address: string | null;
  latitude: number;
  longitude: number;
  status: string;
  handlingStatus: HandlingStatusValue;
  assignedUnit: string;
  recommendedAgency: string;
  handlingNotes: string;
  dispatchedAt: string | null;
  resolvedAt: string | null;
  beforeImageUrl: string | null;
  afterImageUrl: string | null;
  handlingHistory: HandlingHistoryEntry[];
  confirmedDetections: Array<{ class: string; confidence: number; model?: string }>;
  priorityScore: number;
  priorityLevel: 'CRITICAL' | 'HIGH' | 'MEDIUM' | 'LOW';
  createdAt: string;
  updatedAt: string;
}

interface HandlingSummary {
  dispatchedCount: number;
  inProgressCount: number;
  resolvedCount: number;
  totalActive: number;
  total: number;
}

const API_BASE = 'http://localhost:3000';
const MAX_AFTER_IMAGE_BYTES = 5 * 1024 * 1024;

function resolveMediaUrl(url?: string | null): string | null {
  if (!url) return null;
  if (/^https?:\/\//i.test(url)) return url;
  return `${API_BASE}/${url.replace(/^\/+/, '').replace(/\\/g, '/')}`;
}

function formatDateTimeId(iso?: string | null): string {
  if (!iso) return '-';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '-';
  return `${d.toLocaleDateString('id-ID', { day: '2-digit', month: 'short', year: 'numeric' })} · ${d.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })} WIB`;
}

function getHandlingStatusMeta(status: string): {
  label: string;
  variant: 'info' | 'warning' | 'success' | 'default';
} {
  switch (status) {
    case 'DISPATCHED':
      return { label: 'Menunggu Tim', variant: 'info' };
    case 'IN_PROGRESS':
      return { label: 'Dalam Pengerjaan', variant: 'warning' };
    case 'RESOLVED':
      return { label: 'Selesai', variant: 'success' };
    default:
      return { label: formatEnumLabel(status), variant: 'default' };
  }
}

const Handling: React.FC = () => {
  const { token, logout } = useAuth();
  const { toast } = useToast();
  const navigate = useNavigate();
  const location = useLocation();

  const initialQuerySearch = useMemo(() => {
    const sp = new URLSearchParams(location.search);
    return sp.get('search') || '';
  }, [location.search]);

  const [tickets, setTickets] = useState<HandlingTicket[]>([]);
  const [summary, setSummary] = useState<HandlingSummary>({
    dispatchedCount: 0,
    inProgressCount: 0,
    resolvedCount: 0,
    totalActive: 0,
    total: 0,
  });
  const [agencies, setAgencies] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [fetchError, setFetchError] = useState<string | null>(null);

  const [activeTab, setActiveTab] = useState<'ALL' | HandlingStatusValue>('ALL');
  const [agencyFilter, setAgencyFilter] = useState('');
  const [searchTerm, setSearchTerm] = useState(initialQuerySearch);

  // Update Progress Modal State
  const [editTarget, setEditTarget] = useState<HandlingTicket | null>(null);
  const [statusInput, setStatusInput] = useState<HandlingStatusValue>('IN_PROGRESS');
  const [unitInput, setUnitInput] = useState('');
  const [notesInput, setNotesInput] = useState('');
  const [afterFile, setAfterFile] = useState<File | null>(null);
  const [afterPreviewUrl, setAfterPreviewUrl] = useState<string | null>(null);
  const [submittingUpdate, setSubmittingUpdate] = useState(false);

  // Lightbox Modal State
  const [lightbox, setLightbox] = useState<{ url: string; title: string } | null>(null);

  useEffect(() => {
    if (initialQuerySearch) {
      setSearchTerm(initialQuerySearch);
    }
  }, [initialQuerySearch]);

  useEffect(() => {
    return () => {
      if (afterPreviewUrl) URL.revokeObjectURL(afterPreviewUrl);
    };
  }, [afterPreviewUrl]);

  const handleAuthError = (err: any): boolean => {
    if (err?.response?.status === 401) {
      toast({
        title: 'Sesi Login Berakhir',
        message: 'Silakan login kembali untuk mengakses halaman penanganan.',
        variant: 'error' as any,
      });
      logout();
      navigate('/login');
      return true;
    }
    return false;
  };

  const fetchTickets = async () => {
    if (!token) return;
    setLoading(true);
    setFetchError(null);
    try {
      const params: Record<string, string> = {};
      if (activeTab !== 'ALL') params.status = activeTab;
      if (agencyFilter) params.agency = agencyFilter;

      const res = await axios.get(`${API_BASE}/api/reports/handling`, {
        headers: { Authorization: `Bearer ${token}` },
        params,
        timeout: 15000,
      });

      setTickets(res.data?.tickets || []);
      if (res.data?.summary) setSummary(res.data.summary);
      if (Array.isArray(res.data?.agencies)) setAgencies(res.data.agencies);
    } catch (err: any) {
      if (handleAuthError(err)) return;
      setFetchError(
        err?.response?.data?.message ||
          'Gagal memuat daftar tiket penanganan dari server.'
      );
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchTickets();
  }, [token, activeTab, agencyFilter]);

  const filteredTickets = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    if (!q) return tickets;
    return tickets.filter((t) => {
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
      return hay.includes(q);
    });
  }, [tickets, searchTerm]);

  const openUpdateModal = (ticket: HandlingTicket) => {
    setEditTarget(ticket);
    setStatusInput(ticket.handlingStatus);
    setUnitInput(ticket.assignedUnit || ticket.recommendedAgency || '');
    setNotesInput(ticket.handlingNotes || '');
    setAfterFile(null);
    if (afterPreviewUrl) {
      URL.revokeObjectURL(afterPreviewUrl);
      setAfterPreviewUrl(null);
    }
  };

  const closeUpdateModal = () => {
    if (submittingUpdate) return;
    setEditTarget(null);
    setAfterFile(null);
    if (afterPreviewUrl) {
      URL.revokeObjectURL(afterPreviewUrl);
      setAfterPreviewUrl(null);
    }
  };

  const handleAfterFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) {
      setAfterFile(null);
      if (afterPreviewUrl) {
        URL.revokeObjectURL(afterPreviewUrl);
        setAfterPreviewUrl(null);
      }
      return;
    }

    const allowedTypes = ['image/jpeg', 'image/jpg', 'image/png', 'image/webp'];
    if (!allowedTypes.includes(file.type)) {
      toast({
        title: 'Format Foto Tidak Didukung',
        message: 'Unggah foto bukti perbaikan dengan format JPG, PNG, atau WEBP.',
        variant: 'error' as any,
      });
      e.target.value = '';
      return;
    }

    if (file.size > MAX_AFTER_IMAGE_BYTES) {
      toast({
        title: 'Ukuran Foto Terlalu Besar',
        message: 'Ukuran maksimal foto bukti perbaikan adalah 5 MB.',
        variant: 'error' as any,
      });
      e.target.value = '';
      return;
    }

    if (afterPreviewUrl) URL.revokeObjectURL(afterPreviewUrl);
    setAfterFile(file);
    setAfterPreviewUrl(URL.createObjectURL(file));
  };

  const handleSaveProgress = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editTarget) return;

    const unit = unitInput.trim();
    if (!unit) {
      toast({
        title: 'Unit Pelaksana Wajib Diisi',
        message: 'Mohon isi nama instansi atau unit pelaksana.',
        variant: 'error' as any,
      });
      return;
    }

    setSubmittingUpdate(true);
    try {
      await axios.patch(
        `${API_BASE}/api/reports/${editTarget.id}/handling`,
        {
          handlingStatus: statusInput,
          assignedUnit: unit,
          handlingNotes: notesInput.trim(),
        },
        {
          headers: { Authorization: `Bearer ${token}` },
          timeout: 15000,
        }
      );

      let uploadMessage = '';
      if (afterFile) {
        const formData = new FormData();
        formData.append('afterImage', afterFile);
        if (notesInput.trim()) {
          formData.append('note', `Bukti perbaikan diunggah: ${notesInput.trim()}`);
        }
        const upRes = await axios.post(
          `${API_BASE}/api/reports/${editTarget.id}/handling/after-image`,
          formData,
          {
            headers: {
              Authorization: `Bearer ${token}`,
              'Content-Type': 'multipart/form-data',
            },
            timeout: 30000,
          }
        );
        const provider = upRes.data?.storageProvider === 'minio' ? 'MinIO' : 'storage server';
        uploadMessage = ` Foto bukti perbaikan berhasil diunggah ke ${provider}.`;
      }

      toast({
        title: 'Progres Penanganan Diperbarui',
        message: `Tiket ${editTarget.trackingCode} diperbarui ke status "${getHandlingStatusMeta(statusInput).label}".${uploadMessage}`,
        variant: 'success',
      });

      setEditTarget(null);
      setAfterFile(null);
      if (afterPreviewUrl) {
        URL.revokeObjectURL(afterPreviewUrl);
        setAfterPreviewUrl(null);
      }
      await fetchTickets();
    } catch (err: any) {
      if (handleAuthError(err)) return;
      toast({
        title: 'Gagal Memperbarui Progres',
        message: err?.response?.data?.message || 'Terjadi kesalahan saat memperbarui tiket penanganan.',
        variant: 'error' as any,
      });
    } finally {
      setSubmittingUpdate(false);
    }
  };

  return (
    <GovLayout
      title="Manajemen Penanganan Lapangan"
      actions={
        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() => navigate('/dashboard/priorities')}
            className="bg-surface"
          >
            <ClipboardList className="w-3.5 h-3.5 mr-1.5" />
            Antrean Prioritas
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={fetchTickets}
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
                <AlertTitle>Gagal Memuat Tiket Penanganan</AlertTitle>
                <AlertDescription>{fetchError}</AlertDescription>
              </div>
              <Button
                variant="outline"
                size="sm"
                onClick={fetchTickets}
                className="shrink-0 bg-surface text-danger border-danger/30 hover:bg-danger/10"
              >
                <RefreshCw className="w-3.5 h-3.5 mr-1.5" />
                Coba Lagi
              </Button>
            </div>
          </Alert>
        )}

        {/* 3 Summary KPI Cards */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <Card className="border-blue-200">
            <CardContent className="p-4 flex items-center gap-4">
              <div className="w-12 h-12 rounded-lg bg-blue-100 flex items-center justify-center shrink-0">
                <Clock className="text-blue-700 w-6 h-6" />
              </div>
              <div>
                <p className="text-xs text-text-secondary font-medium uppercase tracking-wide">
                  Menunggu Tim (Dispatched)
                </p>
                <p className="text-2xl font-bold text-blue-700">{summary.dispatchedCount}</p>
              </div>
            </CardContent>
          </Card>

          <Card className="border-amber-200">
            <CardContent className="p-4 flex items-center gap-4">
              <div className="w-12 h-12 rounded-lg bg-amber-100 flex items-center justify-center shrink-0">
                <Wrench className="text-amber-800 w-6 h-6" />
              </div>
              <div>
                <p className="text-xs text-text-secondary font-medium uppercase tracking-wide">
                  Dalam Pengerjaan (In Progress)
                </p>
                <p className="text-2xl font-bold text-amber-800">{summary.inProgressCount}</p>
              </div>
            </CardContent>
          </Card>

          <Card className="border-emerald-200">
            <CardContent className="p-4 flex items-center gap-4">
              <div className="w-12 h-12 rounded-lg bg-emerald-100 flex items-center justify-center shrink-0">
                <CheckCircle2 className="text-emerald-700 w-6 h-6" />
              </div>
              <div>
                <p className="text-xs text-text-secondary font-medium uppercase tracking-wide">
                  Selesai (Resolved)
                </p>
                <p className="text-2xl font-bold text-emerald-700">{summary.resolvedCount}</p>
              </div>
            </CardContent>
          </Card>
        </div>

        {/* Filter Bar & Status Tabs */}
        <Card>
          <CardHeader className="pb-4 border-b border-border space-y-3">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
              {/* Status Tabs */}
              <div className="inline-flex flex-wrap items-center gap-1 bg-surface-muted p-1 rounded-lg border border-border self-start">
                {(
                  [
                    { key: 'ALL', label: `Semua (${summary.total})` },
                    { key: 'DISPATCHED', label: `Menunggu Tim (${summary.dispatchedCount})` },
                    { key: 'IN_PROGRESS', label: `Dalam Pengerjaan (${summary.inProgressCount})` },
                    { key: 'RESOLVED', label: `Selesai (${summary.resolvedCount})` },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.key}
                    type="button"
                    onClick={() => setActiveTab(tab.key)}
                    className={`px-3 py-1.5 rounded-md text-xs font-medium whitespace-nowrap transition-colors ${
                      activeTab === tab.key
                        ? 'bg-surface text-primary shadow-sm border border-border font-semibold'
                        : 'text-text-secondary hover:text-text-primary'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                <div className="relative sm:w-64">
                  <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-4 h-4 text-text-muted" />
                  <Input
                    placeholder="Cari kode, unit, catatan..."
                    className="pl-9 h-9 text-sm"
                    value={searchTerm}
                    onChange={(e) => setSearchTerm(e.target.value)}
                  />
                </div>
                <select
                  className="h-9 px-3 rounded-md border border-border bg-surface text-sm text-text-primary focus:outline-none focus:ring-2 focus:ring-primary"
                  value={agencyFilter}
                  onChange={(e) => setAgencyFilter(e.target.value)}
                >
                  <option value="">Semua Instansi / Unit</option>
                  {agencies.map((ag) => (
                    <option key={ag} value={ag}>
                      {ag}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </CardHeader>

          <CardContent className="p-4 sm:p-6">
            {loading ? (
              <div className="py-16 text-center text-text-muted text-sm">
                Memuat daftar tiket penanganan...
              </div>
            ) : filteredTickets.length === 0 ? (
              <div className="py-16 text-center space-y-3 border-2 border-dashed border-border rounded-lg">
                <ClipboardList className="w-10 h-10 text-text-muted mx-auto opacity-60" />
                <div className="space-y-1">
                  <p className="text-sm font-semibold text-text-primary">
                    {summary.total === 0
                      ? 'Belum Ada Tiket yang Ditugaskan'
                      : 'Tidak Ada Tiket yang Cocok dengan Filter'}
                  </p>
                  <p className="text-xs text-text-secondary max-w-md mx-auto">
                    {summary.total === 0
                      ? 'Pilih laporan dari menu Prioritas lalu klik "Tugaskan Penanganan" untuk menerjunkan unit pelaksana lapangan.'
                      : 'Ubah tab status, filter instansi, atau kata kunci pencarian untuk melihat tiket lain.'}
                  </p>
                </div>
                {summary.total === 0 && (
                  <Button size="sm" onClick={() => navigate('/dashboard/priorities')}>
                    Buka Menu Prioritas
                  </Button>
                )}
              </div>
            ) : (
              <div className="space-y-4">
                {filteredTickets.map((ticket) => {
                  const statusMeta = getHandlingStatusMeta(ticket.handlingStatus);
                  const beforeUrl = resolveMediaUrl(ticket.beforeImageUrl);
                  const afterUrl = resolveMediaUrl(ticket.afterImageUrl);
                  const recentHistory = [...(ticket.handlingHistory || [])].reverse().slice(0, 3);

                  return (
                    <div
                      key={ticket.id}
                      className="rounded-xl border border-border bg-surface overflow-hidden shadow-sm"
                    >
                      {/* Ticket Header */}
                      <div className="px-4 py-3 bg-surface-muted/50 border-b border-border flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <Link
                            to={`/dashboard/report/${ticket.id}`}
                            className="font-mono text-sm font-bold text-primary hover:underline inline-flex items-center gap-1"
                          >
                            {ticket.trackingCode}
                            <ArrowUpRight className="w-3.5 h-3.5" />
                          </Link>
                          <Badge variant={statusMeta.variant}>{statusMeta.label}</Badge>
                          <Badge variant="default" className="text-[11px]">
                            {formatEnumLabel(ticket.category, 'Umum')}
                          </Badge>
                          {ticket.confirmedDetections.slice(0, 2).map((det, idx) => (
                            <span
                              key={idx}
                              className="inline-flex items-center px-2 py-0.5 rounded bg-primary/10 text-primary text-[10px] font-semibold capitalize"
                            >
                              {formatEnumLabel(det.class)} · {Math.round(det.confidence * 100)}%
                            </span>
                          ))}
                        </div>

                        <div className="flex items-center gap-2">
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => navigate(`/dashboard/report/${ticket.id}`)}
                          >
                            Detail Laporan
                          </Button>
                          <Button size="sm" onClick={() => openUpdateModal(ticket)}>
                            <Wrench className="w-3.5 h-3.5 mr-1.5" />
                            Update Progres
                          </Button>
                        </div>
                      </div>

                      {/* Ticket Content Grid */}
                      <div className="p-4 grid grid-cols-1 lg:grid-cols-12 gap-5">
                        {/* Left: Unit, Location, Notes & Progress History */}
                        <div className="lg:col-span-7 space-y-3">
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                            <div className="p-2.5 rounded-lg bg-surface-muted border border-border/70">
                              <span className="text-[10px] uppercase font-bold text-text-muted block">
                                Unit Pelaksana
                              </span>
                              <span className="text-sm font-semibold text-text-primary mt-0.5 block">
                                {ticket.assignedUnit}
                              </span>
                            </div>
                            <div className="p-2.5 rounded-lg bg-surface-muted border border-border/70">
                              <span className="text-[10px] uppercase font-bold text-text-muted block">
                                Lokasi Gangguan
                              </span>
                              <span className="text-xs font-medium text-text-primary mt-0.5 flex items-start gap-1">
                                <MapPin className="w-3.5 h-3.5 text-primary shrink-0 mt-0.5" />
                                <span className="line-clamp-2">
                                  {ticket.address ||
                                    `${ticket.latitude.toFixed(5)}, ${ticket.longitude.toFixed(5)}`}
                                </span>
                              </span>
                            </div>
                          </div>

                          <div className="text-xs space-y-1">
                            <span className="text-[10px] uppercase font-bold text-text-muted block">
                              Catatan Lapangan Terakhir
                            </span>
                            <p className="text-text-primary bg-surface-muted/60 p-2.5 rounded-md border border-border/70 leading-relaxed">
                              {ticket.handlingNotes || 'Belum ada catatan lapangan.'}
                            </p>
                          </div>

                          <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-text-muted">
                            <span>Ditugaskan: {formatDateTimeId(ticket.dispatchedAt)}</span>
                            {ticket.resolvedAt && (
                              <span className="text-emerald-700 font-medium">
                                Selesai: {formatDateTimeId(ticket.resolvedAt)}
                              </span>
                            )}
                          </div>

                          {/* Short Handling History Timeline */}
                          {recentHistory.length > 0 && (
                            <div className="pt-2 border-t border-border/60">
                              <div className="flex items-center gap-1.5 text-[10px] uppercase font-bold text-text-muted mb-1.5">
                                <History className="w-3.5 h-3.5" />
                                <span>Riwayat Progres Terkini</span>
                              </div>
                              <div className="space-y-1.5">
                                {recentHistory.map((h, hIdx) => (
                                  <div
                                    key={hIdx}
                                    className="text-[11px] flex flex-wrap items-baseline justify-between gap-2 bg-surface-muted/40 px-2.5 py-1.5 rounded border border-border/50"
                                  >
                                    <div className="min-w-0">
                                      <span className="font-semibold text-text-primary">
                                        {getHandlingStatusMeta(h.status).label}
                                      </span>
                                      {h.note && (
                                        <span className="text-text-secondary"> — {h.note}</span>
                                      )}
                                    </div>
                                    <span className="text-[10px] text-text-muted shrink-0">
                                      {h.updatedBy} · {formatDateTimeId(h.updatedAt)}
                                    </span>
                                  </div>
                                ))}
                              </div>
                            </div>
                          )}
                        </div>

                        {/* Right: Side-by-Side Before vs After Visual Comparison */}
                        <div className="lg:col-span-5 flex flex-col justify-between">
                          <div>
                            <div className="flex items-center justify-between mb-2">
                              <span className="text-[10px] uppercase font-bold text-text-muted flex items-center gap-1">
                                <Camera className="w-3.5 h-3.5" />
                                Perbandingan Foto Before vs After
                              </span>
                              {afterUrl && (
                                <Badge variant="success" className="text-[10px]">
                                  Bukti Perbaikan Tersedia
                                </Badge>
                              )}
                            </div>

                            <div className="grid grid-cols-2 gap-2.5">
                              {/* Before Image */}
                              <div className="space-y-1">
                                <div className="text-[10px] font-semibold text-text-secondary uppercase">
                                  Before (Laporan Awal)
                                </div>
                                <div className="relative h-36 rounded-lg overflow-hidden border border-border bg-slate-100 flex items-center justify-center group">
                                  {beforeUrl ? (
                                    <>
                                      <img
                                        src={beforeUrl}
                                        alt={`Before ${ticket.trackingCode}`}
                                        className="w-full h-full object-contain"
                                        loading="lazy"
                                      />
                                      <button
                                        type="button"
                                        onClick={() =>
                                          setLightbox({
                                            url: beforeUrl,
                                            title: `${ticket.trackingCode} — Foto Sebelum Penanganan (Before)`,
                                          })
                                        }
                                        className="absolute bottom-1.5 right-1.5 bg-black/70 text-white p-1 rounded opacity-90 hover:opacity-100"
                                        title="Perbesar foto Before"
                                      >
                                        <ZoomIn className="w-3.5 h-3.5" />
                                      </button>
                                    </>
                                  ) : (
                                    <div className="flex flex-col items-center text-text-muted text-[11px] gap-1">
                                      <ImageOff className="w-5 h-5" />
                                      <span>Tidak ada foto</span>
                                    </div>
                                  )}
                                </div>
                              </div>

                              {/* After Image */}
                              <div className="space-y-1">
                                <div className="text-[10px] font-semibold text-emerald-700 uppercase">
                                  After (Hasil Perbaikan)
                                </div>
                                <div className="relative h-36 rounded-lg overflow-hidden border border-border bg-slate-100 flex items-center justify-center">
                                  {afterUrl ? (
                                    <>
                                      <img
                                        src={afterUrl}
                                        alt={`After ${ticket.trackingCode}`}
                                        className="w-full h-full object-contain"
                                        loading="lazy"
                                      />
                                      <button
                                        type="button"
                                        onClick={() =>
                                          setLightbox({
                                            url: afterUrl,
                                            title: `${ticket.trackingCode} — Foto Bukti Perbaikan (After)`,
                                          })
                                        }
                                        className="absolute bottom-1.5 right-1.5 bg-black/70 text-white p-1 rounded opacity-90 hover:opacity-100"
                                        title="Perbesar foto After"
                                      >
                                        <ZoomIn className="w-3.5 h-3.5" />
                                      </button>
                                    </>
                                  ) : (
                                    <button
                                      type="button"
                                      onClick={() => openUpdateModal(ticket)}
                                      className="w-full h-full flex flex-col items-center justify-center gap-1.5 text-text-muted hover:text-primary hover:bg-primary/5 transition-colors p-2 text-center"
                                    >
                                      <Upload className="w-5 h-5" />
                                      <span className="text-[11px] font-medium leading-tight">
                                        Belum ada foto sesudah
                                      </span>
                                      <span className="text-[10px] text-primary underline">
                                        Unggah via Update Progres
                                      </span>
                                    </button>
                                  )}
                                </div>
                              </div>
                            </div>
                          </div>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Modal: Update Progres Penanganan */}
      {editTarget && (
        <div
          className="fixed inset-0 z-50 bg-black/50 backdrop-blur-[1px] flex items-center justify-center p-4"
          onClick={closeUpdateModal}
        >
          <div
            className="bg-surface rounded-xl border border-border shadow-xl w-full max-w-lg overflow-hidden max-h-[90vh] flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 border-b border-border flex items-center justify-between shrink-0">
              <div>
                <h3 className="text-base font-bold text-text-primary">Update Progres Penanganan</h3>
                <p className="text-xs text-text-secondary mt-0.5">
                  Kode Laporan: <span className="font-mono font-semibold text-primary">{editTarget.trackingCode}</span>
                </p>
              </div>
              <button
                type="button"
                onClick={closeUpdateModal}
                className="p-1.5 rounded-md text-text-muted hover:text-text-primary hover:bg-surface-muted"
                aria-label="Tutup modal"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveProgress} className="p-5 space-y-4 overflow-y-auto">
              <div className="space-y-1.5">
                <label className="block text-xs font-semibold text-text-primary">
                  Status Penanganan
                </label>
                <select
                  value={statusInput}
                  onChange={(e) => setStatusInput(e.target.value as HandlingStatusValue)}
                  className="w-full h-10 px-3 rounded-md border border-border bg-surface text-sm text-text-primary focus:outline-none focus:ring-2 focus:ring-primary"
                >
                  <option value="DISPATCHED">Menunggu Tim (Dispatched)</option>
                  <option value="IN_PROGRESS">Dalam Pengerjaan (In Progress)</option>
                  <option value="RESOLVED">Selesai (Resolved)</option>
                </select>
                {statusInput === 'RESOLVED' && (
                  <p className="text-[11px] text-emerald-700">
                    Menyelesaikan tiket ini akan menyinkronkan status laporan &amp; insiden menjadi RESOLVED pada Dashboard dan Peta Risiko.
                  </p>
                )}
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-semibold text-text-primary">
                  Unit Pelaksana <span className="text-danger">*</span>
                </label>
                <Input
                  value={unitInput}
                  onChange={(e) => setUnitInput(e.target.value)}
                  placeholder="Nama unit / dinas pelaksana"
                  required
                />
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-semibold text-text-primary">
                  Catatan Lapangan
                </label>
                <textarea
                  rows={3}
                  value={notesInput}
                  onChange={(e) => setNotesInput(e.target.value)}
                  placeholder="Catat perkembangan pengerjaan, kendala di lokasi, atau hasil perbaikan..."
                  className="w-full rounded-md border border-border bg-surface px-3 py-2 text-sm text-text-primary placeholder:text-text-muted focus:outline-none focus:ring-2 focus:ring-primary"
                />
              </div>

              <div className="space-y-2">
                <label className="block text-xs font-semibold text-text-primary">
                  Foto Bukti Perbaikan / After (Opsional)
                </label>
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  onChange={handleAfterFileChange}
                  className="block w-full text-xs text-text-secondary file:mr-3 file:py-2 file:px-3 file:rounded-md file:border file:border-border file:text-xs file:font-semibold file:bg-surface-muted file:text-text-primary hover:file:bg-border/50"
                />
                <p className="text-[11px] text-text-muted">
                  Format JPG, PNG, atau WEBP (maks. 5 MB). Disimpan pada prefix <code className="font-mono">handling-after/</code>.
                </p>

                {afterPreviewUrl && (
                  <div className="rounded-lg border border-border bg-slate-100 p-2">
                    <img
                      src={afterPreviewUrl}
                      alt="Pratinjau foto perbaikan"
                      className="max-h-44 mx-auto object-contain rounded"
                    />
                  </div>
                )}
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-border">
                <Button
                  type="button"
                  variant="outline"
                  onClick={closeUpdateModal}
                  disabled={submittingUpdate}
                >
                  Batal
                </Button>
                <Button type="submit" disabled={submittingUpdate}>
                  <CheckCircle2 className="w-3.5 h-3.5 mr-1.5" />
                  {submittingUpdate ? 'Menyimpan...' : 'Simpan Progres'}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Fullscreen Lightbox for Before / After Image */}
      {lightbox && (
        <div
          className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4"
          onClick={() => setLightbox(null)}
        >
          <div
            className="bg-surface rounded-xl overflow-hidden max-w-4xl w-full max-h-[90vh] flex flex-col shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-4 py-3 border-b border-border flex items-center justify-between">
              <span className="text-sm font-semibold text-text-primary truncate">{lightbox.title}</span>
              <button
                type="button"
                onClick={() => setLightbox(null)}
                className="p-1 rounded-md text-text-muted hover:text-text-primary hover:bg-surface-muted"
                aria-label="Tutup pratinjau"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-4 bg-slate-900 flex items-center justify-center overflow-auto">
              <img
                src={lightbox.url}
                alt={lightbox.title}
                className="max-h-[75vh] max-w-full object-contain"
              />
            </div>
          </div>
        </div>
      )}
    </GovLayout>
  );
};

export default Handling;
