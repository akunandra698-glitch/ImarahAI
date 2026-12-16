import React from 'react';
import { useAuth } from '../../context/AuthContext';
import { useNavigate, Link, useLocation } from 'react-router-dom';
import { 
  LogOut, 
  LayoutDashboard, 
  Map as MapIcon, 
  Video, 
  AlertTriangle,
  ClipboardList,
  Bell,
  Settings,
  ShieldCheck,
  FileSearch
} from 'lucide-react';
import { Button } from '../ui/Button';

interface GovLayoutProps {
  children: React.ReactNode;
  title?: string;
  actions?: React.ReactNode;
}

export const GovLayout: React.FC<GovLayoutProps> = ({ children, title, actions }) => {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();

  const handleLogout = () => {
    logout();
    navigate('/');
  };

  const navItems = [
    { name: 'Dashboard', path: '/dashboard', icon: <LayoutDashboard size={20} /> },
    { name: 'Peta Risiko', path: '/dashboard/map', icon: <MapIcon size={20} /> },
    { name: 'Antrean Verifikasi', path: '/dashboard/verification', icon: <FileSearch size={20} /> },
    { name: 'Prioritas (Mock)', path: '/dashboard?tab=prioritas', icon: <AlertTriangle size={20} /> },
    { name: 'Penanganan (Mock)', path: '/dashboard?tab=penanganan', icon: <ClipboardList size={20} /> },
    { name: 'CCTV Integrasi (Mock)', path: '/dashboard?tab=cctv', icon: <Video size={20} /> },
  ];

  const bottomNavItems = [
    { name: 'Notifikasi', path: '/dashboard/notifications', icon: <Bell size={20} /> },
    ...(user?.role === 'ADMIN' ? [{ name: 'Konfigurasi', path: '/admin', icon: <Settings size={20} /> }] : [])
  ];

  return (
    <div className="flex h-screen bg-background overflow-hidden">
      {/* Sidebar */}
      <aside className="w-64 bg-surface border-r border-border flex flex-col hidden md:flex shrink-0">
        <div className="h-16 flex items-center px-6 border-b border-border">
          <Link to="/" className="flex items-center gap-2">
            <div className="w-8 h-8 rounded bg-primary flex items-center justify-center">
              <ShieldCheck className="text-white w-5 h-5" />
            </div>
            <div>
              <h2 className="text-lg font-bold text-text-primary leading-tight">ImarahAI</h2>
              <p className="text-[10px] uppercase font-semibold text-text-muted tracking-wider">Gov Portal</p>
            </div>
          </Link>
        </div>
        
        <div className="flex-1 overflow-y-auto py-4 px-3 space-y-1">
          <div className="px-3 mb-2 text-xs font-semibold text-text-muted uppercase tracking-wider">Menu Utama</div>
          {navItems.map((item) => {
            const isActive = location.pathname === item.path.split('?')[0] && (item.path.includes('?') ? location.search === `?${item.path.split('?')[1]}` : location.search === '');
            return (
              <Link 
                key={item.name} 
                to={item.path} 
                className={`flex items-center gap-3 px-3 py-2.5 rounded-md transition-colors ${
                  isActive 
                    ? 'bg-primary/10 text-primary font-medium' 
                    : 'text-text-secondary hover:bg-surface-muted hover:text-text-primary'
                }`}
              >
                {item.icon}
                <span className="text-sm">{item.name}</span>
              </Link>
            );
          })}

          <div className="px-3 mt-6 mb-2 text-xs font-semibold text-text-muted uppercase tracking-wider">Sistem</div>
          {bottomNavItems.map((item) => {
             const isActive = location.pathname === item.path.split('?')[0] && (item.path.includes('?') ? location.search === `?${item.path.split('?')[1]}` : location.search === '');
             return (
              <Link 
                key={item.name} 
                to={item.path} 
                className={`flex items-center gap-3 px-3 py-2.5 rounded-md transition-colors ${
                  isActive 
                    ? 'bg-primary/10 text-primary font-medium' 
                    : 'text-text-secondary hover:bg-surface-muted hover:text-text-primary'
                }`}
              >
                {item.icon}
                <span className="text-sm">{item.name}</span>
              </Link>
            )
          })}
        </div>

        <div className="p-4 border-t border-border bg-surface-muted/30">
          <div className="flex items-center gap-3 mb-4">
            <div className="w-10 h-10 rounded-full bg-primary/20 flex items-center justify-center text-primary font-bold">
              {user?.name?.charAt(0) || 'U'}
            </div>
            <div className="overflow-hidden">
              <p className="text-sm font-semibold text-text-primary truncate">{user?.name}</p>
              <p className="text-xs text-text-secondary truncate">{user?.role}</p>
            </div>
          </div>
          <Button variant="ghost" className="w-full justify-start text-danger hover:bg-danger-bg hover:text-danger" onClick={handleLogout}>
            <LogOut size={18} className="mr-2" /> Keluar
          </Button>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
        {/* Topbar */}
        <header className="h-16 bg-surface border-b border-border flex items-center justify-between px-6 shrink-0 z-10">
          <div className="flex items-center gap-4">
            {/* Mobile menu button could go here */}
            {title && (
              <h1 className="text-lg font-semibold text-text-primary">{title}</h1>
            )}
          </div>
          <div className="flex items-center gap-4">
            {actions}
          </div>
        </header>

        {/* Page Content */}
        <main className="flex-1 overflow-x-hidden overflow-y-auto bg-background p-6">
          <div className="max-w-7xl mx-auto h-full">
            {children}
          </div>
        </main>
      </div>
    </div>
  );
};
