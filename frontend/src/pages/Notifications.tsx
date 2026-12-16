import React, { useEffect, useState } from 'react';
import axios from 'axios';
import { useNavigate } from 'react-router-dom';
import { GovLayout } from '../components/layout/GovLayout';
import { Card, CardContent } from '../components/ui/Card';
import { Button } from '../components/ui/Button';
import { useAuth } from '../context/AuthContext';
import { AlertTriangle, Info, CheckCircle, Bell } from 'lucide-react';
import { useToast } from '../components/ui/Toast';

const Notifications: React.FC = () => {
  const { token } = useAuth();
  const navigate = useNavigate();
  const { toast } = useToast();
  const [notifications, setNotifications] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetchNotifications();
  }, []);

  const fetchNotifications = async () => {
    try {
      const res = await axios.get('http://localhost:3000/api/notifications', {
        headers: { Authorization: `Bearer ${token}` }
      });
      setNotifications(res.data.notifications || []);
    } catch (err) {
      console.error(err);
      toast({ title: 'Error', message: 'Gagal mengambil notifikasi', variant: 'error' as any });
    } finally {
      setLoading(false);
    }
  };

  const markAsRead = async (id: string, link: string | null) => {
    try {
      await axios.put(`http://localhost:3000/api/notifications/${id}/read`, {}, {
        headers: { Authorization: `Bearer ${token}` }
      });
      setNotifications(notifications.map(n => n.id === id ? { ...n, isRead: true } : n));
      if (link) {
        navigate(link);
      }
    } catch (err) {
      console.error(err);
    }
  };

  const markAllAsRead = async () => {
    try {
      await axios.put(`http://localhost:3000/api/notifications/read-all`, {}, {
        headers: { Authorization: `Bearer ${token}` }
      });
      setNotifications(notifications.map(n => ({ ...n, isRead: true })));
      toast({ title: 'Sukses', message: 'Semua notifikasi ditandai sudah dibaca', variant: 'success' });
    } catch (err) {
      console.error(err);
    }
  };

  const getIcon = (type: string) => {
    switch(type) {
      case 'CRITICAL': return <AlertTriangle className="text-danger w-5 h-5" />;
      case 'WARNING': return <AlertTriangle className="text-warning w-5 h-5" />;
      case 'SUCCESS': return <CheckCircle className="text-success w-5 h-5" />;
      default: return <Info className="text-info w-5 h-5" />;
    }
  };

  return (
    <GovLayout 
      title="Pusat Notifikasi" 
      actions={
        <Button variant="outline" size="sm" onClick={markAllAsRead}>
          Tandai Semua Sudah Dibaca
        </Button>
      }
    >
      <Card>
        <CardContent className="p-0">
          {loading ? (
            <div className="p-8 text-center text-text-muted">Memuat notifikasi...</div>
          ) : notifications.length === 0 ? (
            <div className="p-12 text-center text-text-muted flex flex-col items-center">
              <Bell className="w-12 h-12 mb-4 text-border" />
              <p>Tidak ada notifikasi saat ini.</p>
            </div>
          ) : (
            <div className="divide-y divide-border">
              {notifications.map((n) => (
                <div 
                  key={n.id} 
                  className={`p-4 flex gap-4 hover:bg-surface-muted transition-colors cursor-pointer ${!n.isRead ? 'bg-primary/5' : ''}`}
                  onClick={() => markAsRead(n.id, n.link)}
                >
                  <div className="mt-1 flex-shrink-0">
                    {getIcon(n.type)}
                  </div>
                  <div className="flex-1">
                    <div className="flex justify-between items-start">
                      <h4 className={`text-sm ${!n.isRead ? 'font-bold text-text-primary' : 'font-medium text-text-secondary'}`}>
                        {n.title}
                      </h4>
                      <span className="text-[10px] text-text-muted">
                        {new Date(n.createdAt).toLocaleString('id-ID')}
                      </span>
                    </div>
                    <p className="text-sm text-text-secondary mt-1">{n.message}</p>
                  </div>
                  {!n.isRead && (
                    <div className="flex items-center justify-center">
                      <div className="w-2 h-2 rounded-full bg-primary"></div>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </GovLayout>
  );
};

export default Notifications;
