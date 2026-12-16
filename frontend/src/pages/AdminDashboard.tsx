import React, { useState, useEffect } from 'react';
import { GovLayout } from '../components/layout/GovLayout';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '../components/ui/Card';
import { Badge } from '../components/ui/Badge';
import { Button } from '../components/ui/Button';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../components/ui/Table';
import { Users, Activity, Power, ShieldAlert, Cpu } from 'lucide-react';
import axios from 'axios';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../components/ui/Toast';
import { formatEnumLabel } from '../utils/formatters';

const AdminDashboard: React.FC = () => {
  const { toast } = useToast();
  
  // Mock State for AI Worker
  const [aiEnabled, setAiEnabled] = useState(true);
  const [pollingRate, setPollingRate] = useState('30');
  
  const [users, setUsers] = useState<any[]>([]);
  const { token } = useAuth();

  useEffect(() => {
    fetchUsers();
  }, []);

  const fetchUsers = async () => {
    try {
      const res = await axios.get('http://localhost:3000/api/auth/users', {
        headers: { Authorization: `Bearer ${token}` }
      });
      setUsers(res.data.users);
    } catch (err) {
      console.error(err);
    }
  };

  // Mock State for System Logs
  const [logs] = useState([
    { id: 101, time: new Date().toISOString(), type: 'AI_WORKER', message: 'Processed report MJ-2026-123456. Confidence: 89%', level: 'INFO' },
    { id: 102, time: new Date(Date.now() - 300000).toISOString(), type: 'AUTH', message: 'Failed login attempt from 192.168.1.1', level: 'WARN' },
    { id: 103, time: new Date(Date.now() - 3600000).toISOString(), type: 'SYSTEM', message: 'Database backup completed successfully', level: 'INFO' },
    { id: 104, time: new Date(Date.now() - 7200000).toISOString(), type: 'API', message: 'Rate limit exceeded for IP 10.0.0.5', level: 'WARN' },
  ]);

  const toggleAiWorker = () => {
    setAiEnabled(!aiEnabled);
    toast({
      title: 'Sistem Diperbarui',
      message: `AI Worker berhasil di${!aiEnabled ? 'aktifkan' : 'nonaktifkan'}.`,
      variant: !aiEnabled ? 'success' : 'warning' // warning is valid
    });
  };

  const getLogLevelBadge = (level: string) => {
    switch(level) {
      case 'INFO': return 'info';
      case 'WARN': return 'warning';
      case 'ERROR': return 'danger';
      default: return 'default';
    }
  };

  return (
    <GovLayout title="Konfigurasi & Manajemen Sistem">
      <div className="space-y-6">
        
        {/* Top Row: AI Control & System Health */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <Card className="border-primary/20 shadow-sm">
            <CardHeader className="pb-3 border-b border-border">
              <div className="flex justify-between items-center">
                <CardTitle className="text-base flex items-center gap-2">
                  <Cpu className="w-5 h-5 text-primary" /> AI Worker Control <Badge variant="warning" className="ml-2 text-[8px] py-0">DEV MOCK</Badge>
                </CardTitle>
                <Badge variant={aiEnabled ? 'success' : 'danger'}>
                  {aiEnabled ? 'ACTIVE' : 'OFFLINE'}
                </Badge>
              </div>
            </CardHeader>
            <CardContent className="pt-4 space-y-4">
              <p className="text-sm text-text-secondary">
                Kendali manual untuk layanan AI otonom yang bertugas memproses dan mendistribusikan laporan baru.
              </p>
              
              <div className="flex items-center justify-between p-3 bg-surface-muted rounded-md border border-border">
                <div>
                  <h4 className="text-sm font-semibold text-text-primary">Status Engine</h4>
                  <p className="text-xs text-text-muted">Proses AI berjalan di latar belakang</p>
                </div>
                <Button 
                  variant={aiEnabled ? 'outline' : 'primary'} 
                  onClick={toggleAiWorker}
                  className={aiEnabled ? 'text-danger hover:bg-danger hover:text-white border-danger' : ''}
                >
                  <Power className="w-4 h-4 mr-2" />
                  {aiEnabled ? 'Matikan AI' : 'Hidupkan AI'}
                </Button>
              </div>

              <div className="space-y-2">
                <label className="text-xs font-semibold text-text-secondary uppercase">Interval Polling (Detik)</label>
                <select 
                  value={pollingRate} 
                  onChange={(e) => setPollingRate(e.target.value)}
                  className="w-full rounded-md border border-border bg-surface px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary"
                  disabled={!aiEnabled}
                >
                  <option value="10">10 Detik (Real-time, High CPU)</option>
                  <option value="30">30 Detik (Balanced)</option>
                  <option value="60">60 Detik (Eco Mode)</option>
                </select>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-3 border-b border-border">
              <CardTitle className="text-base flex items-center gap-2">
                <Activity className="w-5 h-5" /> Status Infrastruktur <Badge variant="warning" className="ml-2 text-[8px] py-0">DEV MOCK</Badge>
              </CardTitle>
            </CardHeader>
            <CardContent className="pt-4 space-y-4">
              <div className="grid grid-cols-2 gap-4">
                <div className="p-3 border border-border rounded-lg bg-surface flex flex-col items-center justify-center text-center">
                  <span className="text-[10px] font-bold uppercase text-text-muted mb-1">Database API</span>
                  <Badge variant="success" className="px-3">ONLINE (12ms)</Badge>
                </div>
                <div className="p-3 border border-border rounded-lg bg-surface flex flex-col items-center justify-center text-center">
                  <span className="text-[10px] font-bold uppercase text-text-muted mb-1">CCTV Gateway</span>
                  <Badge variant="warning" className="px-3">DEGRADED (2 offline)</Badge>
                </div>
                <div className="p-3 border border-border rounded-lg bg-surface flex flex-col items-center justify-center text-center">
                  <span className="text-[10px] font-bold uppercase text-text-muted mb-1">Redis Cache</span>
                  <Badge variant="success" className="px-3">ONLINE (2ms)</Badge>
                </div>
                <div className="p-3 border border-border rounded-lg bg-surface flex flex-col items-center justify-center text-center">
                  <span className="text-[10px] font-bold uppercase text-text-muted mb-1">Storage Node</span>
                  <Badge variant="success" className="px-3">ONLINE (74% free)</Badge>
                </div>
              </div>
            </CardContent>
          </Card>
        </div>

        {/* User Management */}
        <Card>
          <CardHeader className="pb-3 border-b border-border flex flex-row justify-between items-center">
            <div>
              <CardTitle className="text-base flex items-center gap-2">
                <Users className="w-5 h-5" /> Manajemen Pengguna
              </CardTitle>
              <CardDescription>Atur akses petugas pemerintahan</CardDescription>
            </div>
            <Button size="sm">Tambah Petugas</Button>
          </CardHeader>
          <CardContent className="p-0">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Nama</TableHead>
                  <TableHead>Email</TableHead>
                  <TableHead>Instansi</TableHead>
                  <TableHead>Role</TableHead>
                  <TableHead className="text-right">Aksi</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                  {users.map((u: any) => (
                    <TableRow key={u.id}>
                      <TableCell className="font-medium">{u.name}</TableCell>
                      <TableCell className="text-text-secondary">{u.email}</TableCell>
                      <TableCell>{u.agencyId || 'Pusat'}</TableCell>
                      <TableCell>
                        <Badge variant={u.role === 'ADMIN' ? 'warning' : 'info'}>{formatEnumLabel(u.role)}</Badge>
                      </TableCell>
                      <TableCell className="text-right">
                        <Button variant="ghost" size="sm" className="text-primary">Edit</Button>
                      </TableCell>
                    </TableRow>
                  ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>

        {/* System Logs */}
        <Card>
          <CardHeader className="pb-3 border-b border-border">
            <CardTitle className="text-base flex items-center gap-2">
              <ShieldAlert className="w-5 h-5" /> System & Audit Logs <Badge variant="warning" className="ml-2 text-[8px] py-0">DEV MOCK</Badge>
            </CardTitle>
            <CardDescription>Perekaman aktivitas sistem dan AI</CardDescription>
          </CardHeader>
          <CardContent className="p-0">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="w-48">Waktu</TableHead>
                  <TableHead className="w-32">Level</TableHead>
                  <TableHead className="w-32">Modul</TableHead>
                  <TableHead>Pesan</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {logs.map(log => (
                  <TableRow key={log.id}>
                    <TableCell className="text-xs text-text-secondary font-mono">
                      {new Date(log.time).toLocaleString('id-ID')}
                    </TableCell>
                    <TableCell>
                      <Badge variant={getLogLevelBadge(log.level)} className="text-[10px] px-1.5 py-0">
                        {log.level}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-xs font-semibold">{formatEnumLabel(log.type)}</TableCell>
                    <TableCell className="text-sm font-mono text-text-secondary">{log.message}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>

      </div>
    </GovLayout>
  );
};

export default AdminDashboard;
