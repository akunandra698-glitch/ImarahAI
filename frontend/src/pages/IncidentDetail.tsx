import React, { useEffect, useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import axios from 'axios';
import { GovLayout } from '../components/layout/GovLayout';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '../components/ui/Card';
import { Badge } from '../components/ui/Badge';
import { Button } from '../components/ui/Button';
import { useAuth } from '../context/AuthContext';
import { ArrowLeft, MapPin, Calendar, Bot, Layers, Combine, Maximize2, ExternalLink, X } from 'lucide-react';
import { formatEnumLabel } from '../utils/formatters';

const IncidentDetail: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { token } = useAuth();
  const [incident, setIncident] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [lightboxItem, setLightboxItem] = useState<{ url: string; reportId?: string; trackingCode?: string } | null>(null);

  useEffect(() => {
    fetchIncident();
  }, [id]);

  const fetchIncident = async () => {
    setLoading(true);
    try {
      const res = await axios.get(`http://localhost:3000/api/incidents/${id}`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      setIncident(res.data.incident);
    } catch (err) {
      console.error('Failed to fetch incident:', err);
    } finally {
      setLoading(false);
    }
  };

  const handleUpdateStatus = async (status: string) => {
    try {
      await axios.patch(`http://localhost:3000/api/incidents/${id}`, { status }, {
        headers: { Authorization: `Bearer ${token}` }
      });
      fetchIncident();
    } catch (err) {
      console.error(err);
    }
  };

  if (loading) {
    return (
      <GovLayout title="Memuat Data...">
        <div className="flex items-center justify-center h-64 text-text-muted">Memuat detail insiden...</div>
      </GovLayout>
    );
  }

  if (!incident) {
    return (
      <GovLayout title="Tidak Ditemukan">
        <div className="flex items-center justify-center h-64 text-text-muted">Insiden tidak ditemukan.</div>
      </GovLayout>
    );
  }

  // Aggregate all evidence from reports along with parent reportId & trackingCode
  const allEvidence =
    incident.reports?.flatMap((r: any) =>
      (r.evidence || []).map((ev: any) => ({
        ...ev,
        reportId: ev.reportId || r.id,
        trackingCode: r.trackingCode,
      }))
    ) || [];

  return (
    <GovLayout 
      title={`Detail Insiden: ${incident.incidentCode}`}
      actions={
        <Button variant="outline" size="sm" onClick={() => navigate('/dashboard')} className="bg-surface">
          <ArrowLeft className="w-4 h-4 mr-2" /> Kembali
        </Button>
      }
    >
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Left Column: Details & Evidence */}
        <div className="lg:col-span-2 space-y-6">
          <Card>
            <CardHeader className="flex flex-row justify-between items-start border-b border-border pb-4">
              <div>
                <CardTitle>Ringkasan Insiden (Cluster)</CardTitle>
                <CardDescription>Agregasi dari {incident.reports?.length || 0} laporan warga</CardDescription>
              </div>
              <Badge variant={incident.status === 'VERIFICATION_REQUIRED' ? 'warning' : 'info'}>
                {formatEnumLabel(incident.status)}
              </Badge>
            </CardHeader>
            <CardContent className="pt-6 space-y-6">
              <div>
                <h4 className="text-sm font-semibold text-text-muted uppercase mb-2">Deskripsi AI</h4>
                <p className="text-text-primary bg-surface-muted p-4 rounded-lg border border-border">
                  {incident.description || 'Tidak ada deskripsi.'}
                </p>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                <div className="flex gap-3 items-start">
                  <div className="w-8 h-8 rounded-full bg-primary/10 flex items-center justify-center shrink-0">
                    <MapPin className="w-4 h-4 text-primary" />
                  </div>
                  <div>
                    <h4 className="text-xs font-semibold text-text-muted uppercase">Lokasi Koordinat</h4>
                    <p className="text-sm text-text-primary font-medium mt-1">{incident.latitude}, {incident.longitude}</p>
                    <a href={`https://www.google.com/maps/search/?api=1&query=${incident.latitude},${incident.longitude}`} target="_blank" rel="noreferrer" className="text-xs text-primary hover:underline mt-1 inline-block">Buka di Maps &rarr;</a>
                  </div>
                </div>
                
                <div className="flex gap-3 items-start">
                  <div className="w-8 h-8 rounded-full bg-primary/10 flex items-center justify-center shrink-0">
                    <Calendar className="w-4 h-4 text-primary" />
                  </div>
                  <div>
                    <h4 className="text-xs font-semibold text-text-muted uppercase">Waktu Insiden</h4>
                    <p className="text-sm text-text-primary font-medium mt-1">
                      {new Date(incident.firstReportedAt).toLocaleDateString('id-ID', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' })}
                    </p>
                    <p className="text-xs text-text-secondary mt-1">
                      Pukul {new Date(incident.firstReportedAt).toLocaleTimeString('id-ID')} WIB
                    </p>
                  </div>
                </div>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="border-b border-border pb-4 flex flex-row items-center justify-between">
              <CardTitle>Bukti Visual (Evidence Fusion)</CardTitle>
              <Badge variant="default">{allEvidence.length} Media Terlampir</Badge>
            </CardHeader>
            <CardContent className="pt-6">
              {allEvidence.length === 0 ? (
                <div className="text-center py-8 text-text-muted border-2 border-dashed border-border rounded-lg">
                  Tidak ada foto/video yang diunggah.
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  {allEvidence.map((ev: any, idx: number) => {
                    const imgUrl = ev.fileUrl.startsWith('http')
                      ? ev.fileUrl
                      : `http://localhost:3000/${ev.fileUrl.replace(/\\/g, '/')}`;
                    return (
                      <div key={idx} className="rounded-lg overflow-hidden border border-border bg-surface flex flex-col">
                        <div className="relative w-full h-60 bg-slate-100 flex items-center justify-center p-2 group">
                          <img
                            src={imgUrl}
                            alt={`Bukti Laporan ${ev.trackingCode || idx + 1}`}
                            className="max-h-full max-w-full object-contain mx-auto transition-transform"
                          />
                          <div className="absolute inset-0 bg-black/50 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center gap-2 p-3">
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              onClick={() =>
                                setLightboxItem({
                                  url: imgUrl,
                                  reportId: ev.reportId,
                                  trackingCode: ev.trackingCode,
                                })
                              }
                              className="text-white border-white hover:bg-white/20"
                            >
                              <Maximize2 className="w-3.5 h-3.5 mr-1.5" /> Lihat Penuh
                            </Button>
                            {ev.reportId && (
                              <Button
                                type="button"
                                variant="primary"
                                size="sm"
                                onClick={() => navigate(`/dashboard/report/${ev.reportId}`)}
                              >
                                <ExternalLink className="w-3.5 h-3.5 mr-1.5" /> Detail Laporan
                              </Button>
                            )}
                          </div>
                        </div>
                        <div className="px-3 py-2 border-t border-border bg-surface-muted/60 flex items-center justify-between text-xs">
                          <span className="font-mono text-text-secondary font-medium">
                            {ev.trackingCode || `Media #${idx + 1}`}
                          </span>
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() =>
                                setLightboxItem({
                                  url: imgUrl,
                                  reportId: ev.reportId,
                                  trackingCode: ev.trackingCode,
                                })
                              }
                              className="text-primary hover:underline font-medium"
                            >
                              Lihat Penuh
                            </button>
                            {ev.reportId && (
                              <>
                                <span className="text-border">|</span>
                                <button
                                  type="button"
                                  onClick={() => navigate(`/dashboard/report/${ev.reportId}`)}
                                  className="text-primary hover:underline font-semibold"
                                >
                                  Buka Laporan &rarr;
                                </button>
                              </>
                            )}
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

        {/* Right Column: AI Analysis & Actions */}
        <div className="space-y-6">
          <Card className="border-primary/30 shadow-sm shadow-primary/10">
            <CardHeader className="bg-primary/5 pb-4 border-b border-primary/10">
              <div className="flex items-center gap-2">
                <Bot className="w-5 h-5 text-primary" />
                <CardTitle className="text-primary">AI Triage</CardTitle>
              </div>
              <p className="text-xs text-primary/80 mt-1">Confidence Score: {incident.confidence !== null && incident.confidence !== undefined ? (incident.confidence * 100).toFixed(0) + '%' : 'Tidak tersedia'}</p>
            </CardHeader>
            <CardContent className="pt-6 space-y-4">
              <div className="flex gap-4">
                <div className="flex-1 bg-surface-muted rounded p-3">
                  <p className="text-[10px] text-text-muted uppercase font-semibold mb-1">Risiko</p>
                  <p className={`text-sm font-bold ${incident.riskLevel === 'CRITICAL' ? 'text-danger' : 'text-warning'}`}>{formatEnumLabel(incident.riskLevel, 'UNKNOWN')}</p>
                </div>
                <div className="flex-1 bg-surface-muted rounded p-3">
                  <p className="text-[10px] text-text-muted uppercase font-semibold mb-1">Prioritas</p>
                  <p className={`text-sm font-bold ${incident.priorityLevel === 'P1' ? 'text-danger' : 'text-warning'}`}>{formatEnumLabel(incident.priorityLevel, 'UNKNOWN')}</p>
                </div>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-4 border-b border-border">
              <div className="flex items-center gap-2">
                <Layers className="w-5 h-5 text-text-primary" />
                <CardTitle>Tindakan & Disposisi</CardTitle>
              </div>
            </CardHeader>
            <CardContent className="pt-6 space-y-4">
              <Button className="w-full" onClick={() => handleUpdateStatus('IN_PROGRESS')}>Verifikasi & Tangani</Button>
              <Button variant="outline" className="w-full border-danger text-danger hover:bg-danger-bg" onClick={() => handleUpdateStatus('REJECTED')}>Tolak (Bukan Insiden)</Button>
              <div className="pt-4 border-t border-border mt-4">
                <Button variant="secondary" className="w-full mb-2">
                  <Combine className="w-4 h-4 mr-2" /> Merge ke Insiden Lain
                </Button>
                <Button variant="secondary" className="w-full">Split Insiden</Button>
              </div>
            </CardContent>
          </Card>
        </div>
      </div>

      {/* Fullscreen Lightbox Modal */}
      {lightboxItem && (
        <div
          role="dialog"
          aria-modal="true"
          onClick={() => setLightboxItem(null)}
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="relative max-w-5xl w-full bg-surface rounded-xl overflow-hidden shadow-2xl border border-border flex flex-col"
          >
            <div className="flex items-center justify-between px-4 py-3 border-b border-border bg-surface">
              <div className="text-sm font-semibold text-text-primary">
                Pratinjau Penuh Bukti Visual {lightboxItem.trackingCode ? `(${lightboxItem.trackingCode})` : ''}
              </div>
              <div className="flex items-center gap-2">
                {lightboxItem.reportId && (
                  <Button
                    type="button"
                    variant="primary"
                    size="sm"
                    onClick={() => {
                      const targetId = lightboxItem.reportId;
                      setLightboxItem(null);
                      navigate(`/dashboard/report/${targetId}`);
                    }}
                  >
                    <ExternalLink className="w-3.5 h-3.5 mr-1.5" /> Detail Laporan &amp; Analisis AI
                  </Button>
                )}
                <button
                  type="button"
                  aria-label="Tutup pratinjau"
                  onClick={() => setLightboxItem(null)}
                  className="p-1.5 rounded-md text-text-secondary hover:text-text-primary hover:bg-surface-muted transition-colors"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>
            <div className="bg-slate-100 flex items-center justify-center p-4 max-h-[80vh]">
              <img
                src={lightboxItem.url}
                alt="Pratinjau Bukti Penuh"
                className="max-h-[75vh] max-w-full object-contain mx-auto"
              />
            </div>
          </div>
        </div>
      )}
    </GovLayout>
  );
};

export default IncidentDetail;
