import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import axios from 'axios';
import { GovLayout } from '../components/layout/GovLayout';
import { MapContainer, TileLayer, Marker, Popup } from 'react-leaflet';
import 'leaflet/dist/leaflet.css';
import L from 'leaflet';
import { Badge } from '../components/ui/Badge';
import { Card } from '../components/ui/Card';
import { Button } from '../components/ui/Button';
import { useAuth } from '../context/AuthContext';
import { Select } from '../components/ui/Select';
import { Filter, Layers } from 'lucide-react';
import { formatEnumLabel } from '../utils/formatters';

delete (L.Icon.Default.prototype as any)._getIconUrl;
L.Icon.Default.mergeOptions({
  iconRetinaUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.7.1/images/marker-icon-2x.png',
  iconUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.7.1/images/marker-icon.png',
  shadowUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.7.1/images/marker-shadow.png',
});

// Custom icons based on risk
const createMarkerIcon = (risk: string) => {
  const color = risk === 'CRITICAL' || risk === 'HIGH' ? '#DC2626' : risk === 'MEDIUM' ? '#D97706' : '#16A34A';
  return L.divIcon({
    className: 'custom-marker',
    html: `<div style="background-color: ${color}; width: 24px; height: 24px; border-radius: 50%; border: 3px solid white; box-shadow: 0 2px 4px rgba(0,0,0,0.3);"></div>`,
    iconSize: [24, 24],
    iconAnchor: [12, 12],
    popupAnchor: [0, -12]
  });
};

const DashboardMap: React.FC = () => {
  const { token } = useAuth();
  const [incidents, setIncidents] = useState<any[]>([]);
  const [statusFilter, setStatusFilter] = useState('');
  const [riskFilter, setRiskFilter] = useState('');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetchIncidents();
  }, []);

  const fetchIncidents = async () => {
    try {
      const res = await axios.get('http://localhost:3000/api/incidents', {
        headers: { Authorization: `Bearer ${token}` }
      });
      setIncidents(res.data.incidents || []);
      setError(null);
    } catch (err) {
      console.error(err);
      setError('Gagal memuat data peta. Silakan coba lagi nanti.');
      // Fallback empty
      setIncidents([]);
    }
  };

  const filteredIncidents = incidents.filter(i => {
    const statusMatch = !statusFilter || (i.status === statusFilter);
      
    const riskMatch = !riskFilter || 
      (riskFilter === 'Tinggi' && (i.riskLevel === 'HIGH' || i.riskLevel === 'CRITICAL')) ||
      (riskFilter === 'Sedang' && i.riskLevel === 'MEDIUM') ||
      (riskFilter === 'Rendah' && i.riskLevel === 'LOW');

    const hasValidCoords = 
      typeof i.latitude === 'number' && typeof i.longitude === 'number' && 
      !isNaN(i.latitude) && !isNaN(i.longitude) &&
      i.latitude >= -90 && i.latitude <= 90 &&
      i.longitude >= -180 && i.longitude <= 180;

    return statusMatch && riskMatch && hasValidCoords;
  });

  return (
    <GovLayout 
      title="Peta Situasi Terkini"
      actions={
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" className="gap-2 bg-surface">
            <Layers className="w-4 h-4" /> Layer
          </Button>
          <Button variant="outline" size="sm" className="gap-2 bg-surface">
            <Filter className="w-4 h-4" /> Filter
          </Button>
        </div>
      }
    >
      <div className="h-[calc(100vh-8rem)] rounded-xl overflow-hidden border border-border shadow-sm flex flex-col relative z-0">
        
        {/* Floating Filter Panel Overlay */}
        <Card className="absolute top-4 left-4 z-[400] w-72 bg-surface/90 backdrop-blur-md shadow-lg border-border">
          <div className="p-4 space-y-4">
            <h3 className="font-semibold text-sm">Filter Peta</h3>
            <div className="space-y-3">
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-text-secondary">Status</label>
                <Select className="h-8 text-xs" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
                  <option value="">Semua Status</option>
                  <option value="CREATED">Baru (CREATED)</option>
                  <option value="VERIFICATION_REQUIRED">Perlu Verifikasi (VERIFICATION REQUIRED)</option>
                  <option value="NEEDS_REVIEW">Perlu Tinjauan (NEEDS REVIEW)</option>
                  <option value="IN_PROGRESS">Sedang Ditangani (IN PROGRESS)</option>
                  <option value="RESOLVED">Selesai (RESOLVED)</option>
                  <option value="CLOSED">Ditutup (CLOSED)</option>
                  <option value="REJECTED">Ditolak (REJECTED)</option>
                </Select>
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-text-secondary">Tingkat Risiko</label>
                <Select className="h-8 text-xs" value={riskFilter} onChange={(e) => setRiskFilter(e.target.value)}>
                  <option value="">Semua Risiko</option>
                  <option value="Tinggi">Tinggi / Kritis</option>
                  <option value="Sedang">Sedang</option>
                  <option value="Rendah">Rendah</option>
                </Select>
              </div>
            </div>
            
            {/* Legend */}
            <div className="pt-3 border-t border-border/50">
              <h4 className="text-xs font-medium text-text-secondary mb-2">Legenda</h4>
              <div className="space-y-2 text-xs">
                <div className="flex items-center gap-2"><div className="w-3 h-3 rounded-full bg-danger border border-white shadow-sm"></div> Risiko Tinggi</div>
                <div className="flex items-center gap-2"><div className="w-3 h-3 rounded-full bg-warning border border-white shadow-sm"></div> Risiko Sedang</div>
                <div className="flex items-center gap-2"><div className="w-3 h-3 rounded-full bg-success border border-white shadow-sm"></div> Risiko Rendah</div>
              </div>
            </div>
          </div>
        </Card>

        {error && (
          <div className="absolute top-4 right-4 z-[400] bg-danger text-white px-4 py-2 rounded shadow-md text-sm">
            {error}
          </div>
        )}

        <MapContainer center={[-6.2088, 106.8456]} zoom={12} style={{ height: '100%', width: '100%' }}>
          <TileLayer 
            attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
            url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png" 
          />
          
          {filteredIncidents.map(inc => (
            <Marker 
              key={inc.id} 
              position={[inc.latitude, inc.longitude]}
              icon={createMarkerIcon(inc.riskLevel || 'LOW')}
            >
              <Popup className="gov-popup">
                <div className="p-1 min-w-[200px]">
                  <div className="flex justify-between items-start mb-2">
                    <h4 className="font-bold text-sm text-text-primary">{inc.incidentCode}</h4>
                    <Badge variant={inc.riskLevel === 'HIGH' || inc.riskLevel === 'CRITICAL' ? 'danger' : inc.riskLevel === 'MEDIUM' ? 'warning' : 'success'} className="text-[10px] px-1.5 py-0">
                      {formatEnumLabel(inc.riskLevel, 'PENDING')}
                    </Badge>
                  </div>
                  <p className="text-xs text-text-secondary mb-3 leading-relaxed">
                    {formatEnumLabel(inc.title, 'General Incident')}
                  </p>
                  <p className="text-[10px] text-text-muted mb-3">
                    {inc._count?.reports} Laporan &middot; {inc.evidenceCount} Media
                  </p>
                  
                  <div className="flex justify-between items-center border-t border-border pt-2 mt-2">
                    <span
                      className={`text-[10px] font-semibold uppercase ${
                        inc.status === 'RESOLVED' || inc.status === 'CLOSED'
                          ? 'text-emerald-700 bg-emerald-50 px-1.5 py-0.5 rounded border border-emerald-200'
                          : 'text-text-muted'
                      }`}
                    >
                      {formatEnumLabel(inc.status)}
                    </span>
                    <Link to={`/dashboard/incident/${inc.id}`} className="text-xs font-medium text-primary hover:underline">
                      Lihat Detail &rarr;
                    </Link>
                  </div>
                </div>
              </Popup>
            </Marker>
          ))}
        </MapContainer>
      </div>
    </GovLayout>
  );
};

export default DashboardMap;
