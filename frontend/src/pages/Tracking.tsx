import React, { useState, useEffect } from 'react';
import { useSearchParams, Link } from 'react-router-dom';
import { ArrowLeft, Search, CheckCircle2, Clock, MapPin, FileText } from 'lucide-react';
import axios from 'axios';
import { Button } from '../components/ui/Button';
import { Input } from '../components/ui/Input';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '../components/ui/Card';
import { Badge } from '../components/ui/Badge';
import { Alert, AlertDescription, AlertTitle } from '../components/ui/Alert';
import { formatEnumLabel } from '../utils/formatters';

const Tracking: React.FC = () => {
  const [searchParams] = useSearchParams();
  const initialCode = searchParams.get('code') || '';
  const [trackingCode, setTrackingCode] = useState(initialCode);
  const [report, setReport] = useState<any>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const handleSearch = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!trackingCode) return;
    
    setLoading(true);
    setError('');
    setReport(null);
    try {
      const res = await axios.get(`http://localhost:3000/api/reports/tracking/${trackingCode}`);
      const fetchedReport = res.data.report;
      
      fetchedReport.history = [
        { status: 'Laporan Diterima', date: fetchedReport.createdAt, current: fetchedReport.status === 'CREATED' },
        ...(fetchedReport.status !== 'CREATED' ? [
          { status: fetchedReport.status, date: new Date().toISOString(), current: true }
        ] : [])
      ];
      setReport(fetchedReport);
    } catch (err: any) {
      setError('Laporan tidak ditemukan. Pastikan Tracking Code yang dimasukkan benar.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (initialCode) handleSearch();
  }, [initialCode]);

  return (
    <div className="min-h-screen bg-background flex flex-col">
      <header className="bg-surface border-b border-border py-3 px-6 sticky top-0 z-50">
        <div className="max-w-3xl mx-auto flex items-center">
          <Link to="/">
            <Button variant="ghost" size="sm" className="-ml-3">
              <ArrowLeft className="w-4 h-4 mr-2" /> Kembali ke Beranda
            </Button>
          </Link>
        </div>
      </header>
      
      <main className="flex-1 max-w-3xl w-full mx-auto p-6 py-12">
        <div className="text-center mb-10">
          <h1 className="text-3xl font-bold mb-3 text-text-primary">Lacak Status Laporan</h1>
          <p className="text-text-secondary">Masukkan Tracking Code laporan Anda untuk melihat progres penanganan.</p>
        </div>
        
        <form onSubmit={handleSearch} className="flex flex-col sm:flex-row gap-3 mb-10 max-w-xl mx-auto">
          <div className="flex-1 relative">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-text-muted" />
            <Input 
              type="text" 
              placeholder="Contoh: MJ-2026-123456" 
              value={trackingCode} 
              onChange={e => setTrackingCode(e.target.value)} 
              className="pl-9"
              required
            />
          </div>
          <Button type="submit" isLoading={loading} className="w-full sm:w-auto">
            {loading ? 'Mencari...' : 'Cari Laporan'}
          </Button>
        </form>

        {error && (
          <Alert variant="warning" className="max-w-xl mx-auto mb-8">
            <AlertTitle>Tidak Ditemukan</AlertTitle>
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}

        {report && (
          <div className="space-y-6 animate-in fade-in slide-in-from-bottom-4 duration-500">
            <Card>
              <CardHeader className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-border pb-4">
                <div>
                  <CardDescription className="uppercase font-semibold tracking-wider text-xs mb-1">Tracking Code</CardDescription>
                  <CardTitle className="font-mono text-xl">{report.trackingCode}</CardTitle>
                </div>
                <Badge variant={report.status === 'Selesai' ? 'success' : report.status === 'Sedang Ditangani' ? 'info' : 'warning'} className="text-sm px-3 py-1">
                  Status: {formatEnumLabel(report.status)}
                </Badge>
              </CardHeader>
              
              <CardContent className="pt-6 grid grid-cols-1 md:grid-cols-2 gap-6">
                <div>
                  <h3 className="text-sm font-semibold text-text-muted uppercase mb-4 flex items-center gap-2">
                    <Clock className="w-4 h-4" /> Timeline Penanganan
                  </h3>
                  <div className="space-y-4 ml-2">
                    {report.history.map((step: any, idx: number) => (
                      <div key={idx} className="relative pl-6">
                        {idx !== report.history.length - 1 && (
                          <div className={`absolute left-[0.45rem] top-6 bottom-[-1rem] w-px ${step.current || step.pending ? 'bg-border' : 'bg-primary'}`} />
                        )}
                        <div className={`absolute left-0 top-1 w-4 h-4 rounded-full border-2 ${
                          step.pending 
                            ? 'border-border bg-surface' 
                            : step.current 
                              ? 'border-primary bg-primary' 
                              : 'border-primary bg-primary'
                        } flex items-center justify-center`}>
                          {!step.pending && !step.current && <CheckCircle2 className="w-3 h-3 text-white" />}
                        </div>
                        <div>
                          <p className={`font-medium ${step.pending ? 'text-text-muted' : 'text-text-primary'}`}>{formatEnumLabel(step.status)}</p>
                          {!step.pending && (
                            <p className="text-xs text-text-secondary mt-0.5">
                              {new Date(step.date).toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' })}
                            </p>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="space-y-6">
                  <div>
                    <h3 className="text-sm font-semibold text-text-muted uppercase mb-2 flex items-center gap-2">
                      <FileText className="w-4 h-4" /> Deskripsi
                    </h3>
                    <p className="text-sm text-text-primary leading-relaxed bg-surface-muted p-3 rounded-md">
                      {report.description}
                    </p>
                  </div>
                  
                  <div>
                    <h3 className="text-sm font-semibold text-text-muted uppercase mb-2 flex items-center gap-2">
                      <MapPin className="w-4 h-4" /> Lokasi Laporan
                    </h3>
                    <p className="text-sm text-text-primary">
                      Koordinat: {report.latitude}, {report.longitude}
                    </p>
                    <p className="text-xs text-text-secondary mt-1">
                      Dilaporkan pada: {new Date(report.createdAt).toLocaleDateString('id-ID')}
                    </p>
                  </div>
                </div>
              </CardContent>
            </Card>
          </div>
        )}
      </main>
    </div>
  );
};

export default Tracking;
