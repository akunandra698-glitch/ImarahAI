import React, { useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import axios from 'axios';
import { GovLayout } from '../components/layout/GovLayout';
import { Card, CardContent, CardHeader, CardTitle } from '../components/ui/Card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../components/ui/Table';
import { Badge } from '../components/ui/Badge';
import { Button } from '../components/ui/Button';
import { Input } from '../components/ui/Input';
import { FileText, AlertTriangle, CheckCircle2, Clock, Activity, Search, Trash2, RefreshCw, AlertCircle } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { formatEnumLabel } from '../utils/formatters';
import { useToast } from '../components/ui/Toast';
import { Alert, AlertTitle, AlertDescription } from '../components/ui/Alert';

const Dashboard: React.FC = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const { token, logout } = useAuth();
  const { toast } = useToast();
  const [incidents, setIncidents] = useState<any[]>([]);
  const [totalReports, setTotalReports] = useState(0);
  const [loading, setLoading] = useState(true);
  const [fetchError, setFetchError] = useState<string | null>(null);
  const [lastUpdated, setLastUpdated] = useState<string>(() =>
    new Date().toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })
  );
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [riskFilter, setRiskFilter] = useState('');

  useEffect(() => {
    const tab = new URLSearchParams(location.search).get('tab');
    if (tab === 'prioritas') {
      navigate('/dashboard/priorities', { replace: true });
    } else if (tab === 'penanganan') {
      navigate('/dashboard/handling', { replace: true });
    }
  }, [location.search, navigate]);

  useEffect(() => {
    if (token) {
      fetchIncidents();
    }
  }, [token]);

  const handleApiAuthError = (err: any): boolean => {
    const status = err?.response?.status;
    const code = err?.response?.data?.code;
    if (status === 401 || code === 'TOKEN_EXPIRED' || code === 'INVALID_TOKEN' || code === 'NO_TOKEN') {
      toast({
        title: 'Sesi Login Berakhir',
        message: 'Sesi autentikasi Anda telah berakhir. Silakan login kembali untuk memuat data.',
        variant: 'error' as any,
      });
      logout();
      navigate('/login');
      return true;
    }
    return false;
  };

  const buildFetchErrorMessage = (err: any): string => {
    const status = err?.response?.status;
    const serverMsg = err?.response?.data?.message;
    if (err?.code === 'ECONNABORTED') {
      return 'Waktu koneksi ke server habis (timeout). Server sedang sibuk — silakan klik "Coba Muat Ulang".';
    }
    if (status === 429) {
      return serverMsg || 'Terlalu banyak permintaan dalam waktu singkat (429). Silakan tunggu beberapa detik lalu muat ulang.';
    }
    if (status === 403) {
      return serverMsg || 'Akses ditolak (403). Akun Anda tidak memiliki izin atau sesi tidak valid.';
    }
    if (status && status >= 500) {
      return serverMsg || `Terjadi gangguan pada server backend (${status}). Data insiden gagal dimuat.`;
    }
    if (!err?.response) {
      return 'Tidak dapat terhubung ke server ImarahAI (localhost:3000). Pastikan layanan backend sedang berjalan.';
    }
    return serverMsg || 'Gagal memuat daftar insiden dari server.';
  };

  const fetchIncidents = async () => {
    setLoading(true);
    setFetchError(null);
    try {
      const cacheBuster = Date.now();
      const [incResult, repResult] = await Promise.allSettled([
        axios.get(`http://localhost:3000/api/incidents?_t=${cacheBuster}`, {
          headers: { Authorization: `Bearer ${token}` },
          timeout: 15000,
        }),
        axios.get(`http://localhost:3000/api/reports/all?_t=${cacheBuster}`, {
          headers: { Authorization: `Bearer ${token}` },
          timeout: 15000,
        }),
      ]);

      if (incResult.status === 'rejected') {
        const err = incResult.reason;
        if (handleApiAuthError(err)) return;
        const msg = buildFetchErrorMessage(err);
        setFetchError(msg);
        console.error('Failed to fetch incidents:', err);
        return;
      }

      if (repResult.status === 'rejected' && handleApiAuthError(repResult.reason)) {
        return;
      }

      const fetchedIncidents: any[] = incResult.value.data?.incidents || [];
      const fetchedReports: any[] =
        repResult.status === 'fulfilled' ? repResult.value.data?.reports || [] : [];

      if (repResult.status === 'fulfilled') {
        setTotalReports(fetchedReports.length);
      } else {
        setTotalReports((prev) => (prev > 0 ? prev : fetchedIncidents.length));
      }

      // Pastikan setiap item memiliki waktu aktivitas terbaru dari laporan anggota klaster
      // dan urutkan dari aktivitas/laporan paling baru (descending)
      const latestReportByIncidentId = new Map<string, any>();
      for (const rep of fetchedReports) {
        if (rep.incidentId) {
          const existing = latestReportByIncidentId.get(rep.incidentId);
          if (!existing || new Date(rep.createdAt).getTime() > new Date(existing.createdAt).getTime()) {
            latestReportByIncidentId.set(rep.incidentId, rep);
          }
        }
      }

      const normalized = fetchedIncidents.map((inc) => {
        const latestRep = latestReportByIncidentId.get(inc.id);
        const candidateDates = [
          inc.latestActivityAt,
          latestRep?.createdAt,
          inc.updatedAt,
          inc.createdAt,
        ]
          .filter(Boolean)
          .map((d) => new Date(d).getTime());
        const maxTs = candidateDates.length > 0 ? Math.max(...candidateDates) : Date.now();

        return {
          ...inc,
          latestActivityAt: new Date(maxTs).toISOString(),
          latestReportId: inc.latestReportId || latestRep?.id || null,
          latestTrackingCode: inc.latestTrackingCode || latestRep?.trackingCode || null,
        };
      });

      normalized.sort(
        (a, b) =>
          new Date(b.latestActivityAt || b.updatedAt || b.createdAt).getTime() -
          new Date(a.latestActivityAt || a.updatedAt || a.createdAt).getTime()
      );

      setIncidents(normalized);
      setLastUpdated(new Date().toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' }));
    } catch (err: any) {
      if (handleApiAuthError(err)) return;
      console.error('Failed to fetch data:', err);
      setFetchError(buildFetchErrorMessage(err));
    } finally {
      setLoading(false);
    }
  };

  const handleDeleteReportItem = async (reportId: string, codeLabel: string) => {
    const confirmed = window.confirm(
      `Apakah Anda yakin ingin menghapus laporan ${codeLabel}? Data laporan dan file bukti akan dihapus permanen.`
    );
    if (!confirmed) return;

    try {
      await axios.delete(`http://localhost:3000/api/reports/${reportId}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      toast({
        title: 'Laporan Dihapus',
        message: `Laporan ${codeLabel} berhasil dihapus.`,
        variant: 'success',
      });
      fetchIncidents();
    } catch (err: any) {
      toast({
        title: 'Gagal Menghapus',
        message: err?.response?.data?.message || 'Gagal menghapus laporan.',
        variant: 'error' as any,
      });
    }
  };

  const stats = {
    totalReports: totalReports,
    uniqueIncidents: incidents.length,
    needVerification: incidents.filter(i => i.status === 'VERIFICATION_REQUIRED').length,
    criticalHigh: incidents.filter(i => i.priorityLevel === 'P1' || i.priorityLevel === 'P2' || i.riskLevel === 'CRITICAL' || i.riskLevel === 'HIGH').length,
    resolved: incidents.filter(i => i.status === 'RESOLVED' || i.status === 'CLOSED').length,
  };

  const filteredIncidents = incidents.filter(i => {
    // Search
    const searchMatch = !searchTerm || 
      (i.incidentCode && i.incidentCode.toLowerCase().includes(searchTerm.toLowerCase())) ||
      (i.latestTrackingCode && i.latestTrackingCode.toLowerCase().includes(searchTerm.toLowerCase())) ||
      (i.title && i.title.toLowerCase().includes(searchTerm.toLowerCase())) ||
      (i.address && i.address.toLowerCase().includes(searchTerm.toLowerCase()));
      
    // Status
    const statusMatch = !statusFilter || (i.status === statusFilter);
      
    // Risk
    const riskMatch = !riskFilter || 
      (riskFilter === 'Tinggi' && (i.riskLevel === 'HIGH' || i.riskLevel === 'CRITICAL')) ||
      (riskFilter === 'Sedang' && i.riskLevel === 'MEDIUM') ||
      (riskFilter === 'Rendah' && i.riskLevel === 'LOW');

    return searchMatch && statusMatch && riskMatch;
  });

  const getRiskBadgeVariant = (risk: string) => {
    switch(risk) {
      case 'CRITICAL': return 'danger';
      case 'HIGH': return 'danger';
      case 'MEDIUM': return 'warning';
      case 'LOW': return 'success';
      default: return 'default';
    }
  };

  const getStatusBadgeVariant = (status: string) => {
    switch(status) {
      case 'Baru': 
      case 'CREATED': return 'info';
      case 'Sedang Ditangani': 
      case 'NEEDS_REVIEW':
      case 'VERIFICATION_REQUIRED': return 'warning';
      case 'REJECTED': return 'danger';
      case 'Selesai':
      case 'RESOLVED':
      case 'CLOSED': return 'success';
      default: return 'default';
    }
  };

  return (
    <GovLayout 
      title="Dashboard Pemantauan" 
      actions={
        <div className="flex items-center gap-3">
          <p className="text-sm text-text-secondary">
            Data terakhir diperbarui: {lastUpdated} WIB
          </p>
          <Button
            variant="outline"
            size="sm"
            onClick={fetchIncidents}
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
          <Alert variant="danger" data-testid="dashboard-fetch-error">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
              <div>
                <AlertTitle>Gagal Memuat Data Insiden</AlertTitle>
                <AlertDescription>
                  {fetchError}
                  {incidents.length > 0 && ' Menampilkan data terakhir yang berhasil dimuat.'}
                </AlertDescription>
              </div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={fetchIncidents}
                disabled={loading}
                className="shrink-0 bg-surface text-danger border-danger/30 hover:bg-danger/10"
              >
                <RefreshCw className={`w-3.5 h-3.5 mr-1.5 ${loading ? 'animate-spin' : ''}`} />
                Coba Muat Ulang
              </Button>
            </div>
          </Alert>
        )}

        {/* Statistic Cards */}
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-5 gap-4">
          <Card>
            <CardContent className="p-4 flex items-center gap-4">
              <div className="w-12 h-12 rounded-lg bg-surface-muted flex items-center justify-center">
                <FileText className="text-text-secondary w-6 h-6" />
              </div>
              <div>
                <p className="text-sm text-text-secondary font-medium">Total Laporan Warga</p>
                <p className="text-2xl font-bold text-text-primary">{stats.totalReports}</p>
              </div>
            </CardContent>
          </Card>
          
          <Card className="border-primary/30">
            <CardContent className="p-4 flex items-center gap-4">
              <div className="w-12 h-12 rounded-lg bg-primary/10 flex items-center justify-center">
                <Activity className="text-primary w-6 h-6" />
              </div>
              <div>
                <p className="text-sm text-text-secondary font-medium">Insiden Unik (Cluster)</p>
                <p className="text-2xl font-bold text-primary">{stats.uniqueIncidents}</p>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardContent className="p-4 flex items-center gap-4">
              <div className="w-12 h-12 rounded-lg bg-danger-bg flex items-center justify-center">
                <AlertTriangle className="text-danger w-6 h-6" />
              </div>
              <div>
                <p className="text-sm text-text-secondary font-medium">Kritis / P1 / P2</p>
                <p className="text-2xl font-bold text-danger">{stats.criticalHigh}</p>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardContent className="p-4 flex items-center gap-4">
              <div className="w-12 h-12 rounded-lg bg-warning-bg flex items-center justify-center">
                <Clock className="text-warning w-6 h-6" />
              </div>
              <div>
                <p className="text-sm text-text-secondary font-medium">Perlu Verifikasi</p>
                <p className="text-2xl font-bold text-warning">{stats.needVerification}</p>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardContent className="p-4 flex items-center gap-4">
              <div className="w-12 h-12 rounded-lg bg-success-bg flex items-center justify-center">
                <CheckCircle2 className="text-success w-6 h-6" />
              </div>
              <div>
                <p className="text-sm text-text-secondary font-medium">Insiden Selesai</p>
                <p className="text-2xl font-bold text-success">{stats.resolved}</p>
              </div>
            </CardContent>
          </Card>
        </div>

        {/* Data Table Section */}
        <Card>
          <CardHeader className="flex flex-col sm:flex-row justify-between sm:items-center gap-4 pb-4 border-b border-border">
            <CardTitle>Daftar Laporan Terkini</CardTitle>
            <div className="flex items-center gap-2">
              <div className="relative w-64">
                <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-4 h-4 text-text-muted" />
                <Input 
                  placeholder="Cari ID, lokasi, kategori..." 
                  className="pl-9 h-9 text-sm"
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                />
              </div>
              <div className="flex gap-2">
                <select 
                  className="h-9 px-3 rounded-md border border-border bg-surface text-sm focus:outline-none focus:ring-2 focus:ring-primary"
                  value={statusFilter}
                  onChange={e => setStatusFilter(e.target.value)}
                >
                  <option value="">Semua Status</option>
                  <option value="CREATED">Baru (CREATED)</option>
                  <option value="VERIFICATION_REQUIRED">Perlu Verifikasi (VERIFICATION REQUIRED)</option>
                  <option value="NEEDS_REVIEW">Perlu Tinjauan (NEEDS REVIEW)</option>
                  <option value="IN_PROGRESS">Sedang Ditangani (IN PROGRESS)</option>
                  <option value="RESOLVED">Selesai (RESOLVED)</option>
                  <option value="CLOSED">Ditutup (CLOSED)</option>
                  <option value="REJECTED">Ditolak (REJECTED)</option>
                </select>
                
                <select 
                  className="h-9 px-3 rounded-md border border-border bg-surface text-sm focus:outline-none focus:ring-2 focus:ring-primary"
                  value={riskFilter}
                  onChange={e => setRiskFilter(e.target.value)}
                >
                  <option value="">Semua Risiko</option>
                  <option value="Tinggi">Risiko Tinggi</option>
                  <option value="Sedang">Risiko Sedang</option>
                  <option value="Rendah">Risiko Rendah</option>
                </select>
              </div>
            </div>
          </CardHeader>
          <CardContent className="p-0">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Kode Insiden</TableHead>
                  <TableHead>Waktu / Laporan</TableHead>
                  <TableHead>Lokasi & Kategori</TableHead>
                  <TableHead>Bukti (Evidence)</TableHead>
                  <TableHead>Risiko</TableHead>
                  <TableHead>Prioritas (AI)</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="text-right">Aksi</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {loading ? (
                  <TableRow>
                    <TableCell colSpan={8} className="h-32 text-center text-text-muted">Memuat data laporan...</TableCell>
                  </TableRow>
                ) : fetchError && incidents.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={8} className="h-40 text-center">
                      <div className="flex flex-col items-center justify-center gap-2 text-danger">
                        <AlertCircle className="w-6 h-6" />
                        <p className="font-medium text-sm">{fetchError}</p>
                        <Button variant="outline" size="sm" onClick={fetchIncidents} className="mt-1">
                          <RefreshCw className="w-3.5 h-3.5 mr-1.5" /> Coba Muat Ulang
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                ) : filteredIncidents.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={8} className="h-32 text-center text-text-muted">Tidak ada laporan yang cocok dengan filter pencarian.</TableCell>
                  </TableRow>
                ) : (
                  filteredIncidents.map(inc => {
                    const displayDate = new Date(inc.latestActivityAt || inc.updatedAt || inc.createdAt);
                    return (
                    <TableRow key={inc.id} className={inc.priorityLevel === 'P1' ? 'bg-danger-bg/20' : ''}>
                      <TableCell className="font-medium font-mono text-xs">
                        <div>{inc.incidentCode}</div>
                        {inc.latestTrackingCode && inc.latestTrackingCode !== inc.incidentCode && (
                          <div className="text-[10px] text-primary mt-0.5">
                            Laporan: {inc.latestTrackingCode}
                          </div>
                        )}
                      </TableCell>
                      <TableCell>
                        <div className="text-sm">
                          {displayDate.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })}
                        </div>
                        <div className="text-xs text-text-muted mt-0.5">
                          {displayDate.toLocaleDateString('id-ID')} &middot; {inc._count?.reports ?? inc.reportCount ?? 1} Laporan
                        </div>
                      </TableCell>
                      <TableCell className="max-w-[200px] truncate" title={inc.address}>
                        <div className="font-medium truncate">{formatEnumLabel(inc.title, 'General Incident')}</div>
                        <div className="text-xs text-text-muted truncate">{inc.address || 'Titik Peta'}</div>
                      </TableCell>
                      <TableCell>
                        <div className="flex gap-2 text-xs text-text-muted">
                          <span>📷 {inc.evidenceCount || 0}</span>
                          <span>🎥 {inc.cctvCount || 0}</span>
                        </div>
                      </TableCell>
                      <TableCell>
                        {inc.riskLevel ? (
                          <Badge variant={getRiskBadgeVariant(inc.riskLevel)}>
                            {inc.riskLevel === 'HIGH' || inc.riskLevel === 'CRITICAL' ? 'Tinggi' : inc.riskLevel === 'MEDIUM' ? 'Sedang' : 'Rendah'}
                          </Badge>
                        ) : '-'}
                      </TableCell>
                      <TableCell>
                        {inc.priorityLevel ? (
                          <Badge variant={getRiskBadgeVariant(inc.priorityLevel)}>
                            {formatEnumLabel(inc.priorityLevel)}
                          </Badge>
                        ) : '-'}
                      </TableCell>
                      <TableCell>
                        <Badge variant={getStatusBadgeVariant(inc.status)}>{formatEnumLabel(inc.status)}</Badge>
                      </TableCell>
                      <TableCell className="text-right">
                        <div className="flex justify-end gap-1.5">
                          {inc.latestReportId && !inc.isUnclusteredReport && (
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={() => navigate(`/dashboard/report/${inc.latestReportId}`)}
                            >
                              Detail Laporan
                            </Button>
                          )}
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() =>
                              navigate(
                                inc.isUnclusteredReport
                                  ? `/dashboard/report/${inc.id}`
                                  : `/dashboard/incident/${inc.id}`
                              )
                            }
                          >
                            {inc.isUnclusteredReport ? 'Tinjau Laporan' : 'Tinjau Insiden'}
                          </Button>
                          {(inc.isUnclusteredReport || inc.latestReportId) && (
                            <Button
                              variant="outline"
                              size="sm"
                              title="Hapus Laporan Terbaru"
                              onClick={() =>
                                handleDeleteReportItem(
                                  inc.isUnclusteredReport ? inc.id : inc.latestReportId,
                                  inc.latestTrackingCode || inc.incidentCode
                                )
                              }
                              className="text-red-600 border-red-200 hover:bg-red-50 px-2"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </Button>
                          )}
                        </div>
                      </TableCell>
                    </TableRow>
                    );
                  })
                )}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      </div>
    </GovLayout>
  );
};

export default Dashboard;
