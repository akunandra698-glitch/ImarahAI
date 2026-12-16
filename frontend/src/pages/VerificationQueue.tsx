import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import axios from 'axios';
import { GovLayout } from '../components/layout/GovLayout';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '../components/ui/Card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../components/ui/Table';
import { Badge } from '../components/ui/Badge';
import { Button } from '../components/ui/Button';
import { Select } from '../components/ui/Select';
import { FileSearch, Trash2, RefreshCw, AlertCircle } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { formatEnumLabel } from '../utils/formatters';
import { useToast } from '../components/ui/Toast';
import { Alert, AlertTitle, AlertDescription } from '../components/ui/Alert';

const VerificationQueue: React.FC = () => {
  const navigate = useNavigate();
  const { token, logout } = useAuth();
  const { toast } = useToast();
  const [queue, setQueue] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [fetchError, setFetchError] = useState<string | null>(null);
  const [filter, setFilter] = useState('');

  useEffect(() => {
    if (token) {
      fetchQueue();
    }
  }, [filter, token]);

  const fetchQueue = async () => {
    setLoading(true);
    setFetchError(null);
    try {
      let url = `http://localhost:3000/api/reports/verification/queue?_t=${Date.now()}`;
      if (filter) {
        url += `&filter=${filter}`;
      }
      const res = await axios.get(url, {
        headers: { Authorization: `Bearer ${token}` },
        timeout: 15000,
      });
      const rawQueue: any[] = res.data.queue || [];
      rawQueue.sort(
        (a, b) =>
          new Date(b.createdAt || b.updatedAt).getTime() -
          new Date(a.createdAt || a.updatedAt).getTime()
      );
      setQueue(rawQueue);
    } catch (err: any) {
      console.error('Failed to fetch verification queue:', err);
      const status = err?.response?.status;
      const code = err?.response?.data?.code;
      if (status === 401 || code === 'TOKEN_EXPIRED' || code === 'INVALID_TOKEN' || code === 'NO_TOKEN') {
        toast({
          title: 'Sesi Login Berakhir',
          message: 'Sesi autentikasi Anda telah berakhir. Silakan login kembali.',
          variant: 'error' as any,
        });
        logout();
        navigate('/login');
        return;
      }

      const serverMsg = err?.response?.data?.message;
      let msg = serverMsg || 'Gagal memuat antrean verifikasi dari server.';
      if (err?.code === 'ECONNABORTED') {
        msg = 'Waktu permintaan ke server habis (timeout). Silakan klik "Coba Muat Ulang".';
      } else if (status === 429) {
        msg = serverMsg || 'Terlalu banyak permintaan ke server (429). Tunggu beberapa saat lalu muat ulang.';
      } else if (!err?.response) {
        msg = 'Tidak dapat terhubung ke server ImarahAI (localhost:3000). Pastikan backend sedang berjalan.';
      }
      setFetchError(msg);
    } finally {
      setLoading(false);
    }
  };

  const handleDeleteFromQueue = async (reportId: string, trackingCode: string) => {
    const confirmed = window.confirm(
      `Apakah Anda yakin ingin menghapus laporan ${trackingCode} dari antrean verifikasi?`
    );
    if (!confirmed) return;

    try {
      await axios.delete(`http://localhost:3000/api/reports/${reportId}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      toast({
        title: 'Laporan Dihapus',
        message: `Laporan ${trackingCode} berhasil dihapus.`,
        variant: 'success',
      });
      fetchQueue();
    } catch (err: any) {
      toast({
        title: 'Gagal Menghapus',
        message: err?.response?.data?.message || 'Gagal menghapus laporan.',
        variant: 'error' as any,
      });
    }
  };

  const getStatusBadge = (status: string) => {
    switch(status) {
      case 'AI_SCREENED': return <Badge variant="info">AI Screened</Badge>;
      case 'REVIEW_REQUIRED': return <Badge variant="warning">Review Required</Badge>;
      case 'INSUFFICIENT_EVIDENCE': return <Badge variant="danger">Butuh Bukti</Badge>;
      default: return <Badge>{formatEnumLabel(status)}</Badge>;
    }
  };

  return (
    <GovLayout
      title="Antrean Verifikasi"
      actions={
        <Button variant="outline" size="sm" onClick={fetchQueue} disabled={loading} className="bg-surface">
          <RefreshCw className={`w-3.5 h-3.5 mr-1.5 ${loading ? 'animate-spin' : ''}`} />
          Muat Ulang
        </Button>
      }
    >
      <div className="space-y-6">
        {fetchError && (
          <Alert variant="danger" data-testid="verification-queue-error">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
              <div>
                <AlertTitle>Gagal Memuat Antrean Verifikasi</AlertTitle>
                <AlertDescription>
                  {fetchError}
                  {queue.length > 0 && ' Menampilkan data antrean terakhir yang berhasil dimuat.'}
                </AlertDescription>
              </div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={fetchQueue}
                disabled={loading}
                className="shrink-0 bg-surface text-danger border-danger/30 hover:bg-danger/10"
              >
                <RefreshCw className={`w-3.5 h-3.5 mr-1.5 ${loading ? 'animate-spin' : ''}`} />
                Coba Muat Ulang
              </Button>
            </div>
          </Alert>
        )}

        <Card>
          <CardHeader className="flex flex-col sm:flex-row justify-between sm:items-center gap-4 pb-4 border-b border-border">
            <div>
              <CardTitle className="text-base flex items-center gap-2">
                <FileSearch className="w-5 h-5 text-primary" /> Laporan Butuh Verifikasi
              </CardTitle>
              <CardDescription>Antrean laporan yang butuh validasi manual oleh petugas</CardDescription>
            </div>
            
            <div className="w-full sm:w-64">
              <Select value={filter} onChange={(e) => setFilter(e.target.value)}>
                <option value="">Semua Laporan</option>
                <option value="location">Konsistensi Lokasi (Mismatch)</option>
                <option value="content">Konsistensi Konten (Mismatch)</option>
                <option value="duplicate">Indikasi Duplikat</option>
                <option value="ai_image">AI Image Assessment (Suspicious)</option>
                <option value="insufficient">Kekurangan Bukti</option>
              </Select>
            </div>
          </CardHeader>
          <CardContent className="p-0">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Tracking Code</TableHead>
                  <TableHead>Waktu Masuk</TableHead>
                  <TableHead>Kategori</TableHead>
                  <TableHead>Alamat</TableHead>
                  <TableHead>Status Engine</TableHead>
                  <TableHead>Verification Status</TableHead>
                  <TableHead className="text-right">Aksi</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {loading ? (
                  <TableRow>
                    <TableCell colSpan={7} className="h-32 text-center text-text-muted">Memuat antrean verifikasi...</TableCell>
                  </TableRow>
                ) : fetchError && queue.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={7} className="h-40 text-center">
                      <div className="flex flex-col items-center justify-center gap-2 text-danger">
                        <AlertCircle className="w-6 h-6" />
                        <p className="font-medium text-sm">{fetchError}</p>
                        <Button variant="outline" size="sm" onClick={fetchQueue} className="mt-1">
                          <RefreshCw className="w-3.5 h-3.5 mr-1.5" /> Coba Muat Ulang
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                ) : queue.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={7} className="h-32 text-center text-text-muted">Tidak ada antrean verifikasi.</TableCell>
                  </TableRow>
                ) : (
                  queue.map(report => (
                    <TableRow key={report.id}>
                      <TableCell className="font-medium font-mono text-xs">{report.trackingCode}</TableCell>
                      <TableCell>
                        <div className="text-sm">{new Date(report.createdAt).toLocaleTimeString('id-ID', {hour:'2-digit', minute:'2-digit'})}</div>
                        <div className="text-xs text-text-muted mt-1">{new Date(report.createdAt).toLocaleDateString('id-ID')}</div>
                      </TableCell>
                      <TableCell>
                        <div className="font-medium">{formatEnumLabel(report.reportCategory?.name || report.category)}</div>
                        <div className="text-xs text-text-muted truncate">{formatEnumLabel(report.subcategory)}</div>
                      </TableCell>
                      <TableCell className="max-w-[200px] truncate" title={report.address}>
                        {report.address || 'Lokasi Peta'}
                      </TableCell>
                      <TableCell>
                        <div className="flex flex-wrap gap-1">
                          {report.verification?.evidenceQuality === 'LOW' && <Badge variant="danger" className="text-[10px] px-1 py-0">Low Quality</Badge>}
                          {report.verification?.locationConsistency === 'LOCATION_MISMATCH' && <Badge variant="danger" className="text-[10px] px-1 py-0">Location Mismatch</Badge>}
                          {['CONTENT_MISMATCH', 'INCONSISTENT', 'OUT_OF_CONTEXT', 'LOW_QUALITY'].includes(report.verification?.contentConsistency) && (
                            <Badge variant="danger" className="text-[10px] px-1 py-0">{formatEnumLabel(report.verification.contentConsistency)}</Badge>
                          )}
                          {report.verification?.contentConsistency === 'NEEDS_MANUAL_REVIEW' && (
                            <Badge variant="warning" className="text-[10px] px-1 py-0">Content Review</Badge>
                          )}
                          {report.verification?.duplicateStatus && report.verification.duplicateStatus !== 'NO_MATCH' && <Badge variant="warning" className="text-[10px] px-1 py-0">Duplicate</Badge>}
                          {['SUSPECTED_AI_GENERATED', 'SUSPECTED_TAMPERED', 'SUSPECTED_AI_AND_TAMPERED', 'LIKELY_AI_GENERATED', 'LIKELY_MANIPULATED'].includes(report.verification?.aiGenerationAssessment) && (
                            <Badge variant="danger" className="text-[10px] px-1 py-0">{formatEnumLabel(report.verification.aiGenerationAssessment)}</Badge>
                          )}
                          {report.verification?.aiGenerationAssessment === 'NEEDS_MANUAL_REVIEW' && (
                            <Badge variant="warning" className="text-[10px] px-1 py-0">Auth Review</Badge>
                          )}
                          {(!report.verification || (report.verification.evidenceQuality === 'HIGH' && report.verification.aiGenerationAssessment === 'LIKELY_AUTHENTIC')) && <Badge variant="success" className="text-[10px] px-1 py-0">Authentic & Clear</Badge>}
                        </div>
                      </TableCell>
                      <TableCell>
                        {getStatusBadge(report.verificationStatus)}
                      </TableCell>
                      <TableCell className="text-right">
                        <div className="flex justify-end gap-1.5">
                          <Button variant="outline" size="sm" onClick={() => navigate(`/dashboard/report/${report.id}`)}>
                            Verifikasi
                          </Button>
                          <Button
                            variant="outline"
                            size="sm"
                            title="Hapus Laporan"
                            onClick={() => handleDeleteFromQueue(report.id, report.trackingCode)}
                            className="text-red-600 border-red-200 hover:bg-red-50 px-2"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </Button>
                        </div>
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      </div>
    </GovLayout>
  );
};

export default VerificationQueue;
