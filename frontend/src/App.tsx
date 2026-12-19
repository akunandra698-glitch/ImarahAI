import React from 'react';
import { BrowserRouter as Router, Routes, Route, Navigate } from 'react-router-dom';
import { AuthProvider, useAuth } from './context/AuthContext';
import { ReportFormProvider } from './context/ReportFormContext';
import { ToastProvider } from './components/ui/Toast';
import Login from './pages/Login';
import Home from './pages/Home';
import Report from './pages/Report';
import Tracking from './pages/Tracking';

import Dashboard from './pages/Dashboard';
import DashboardMap from './pages/DashboardMap';
import ReportDetail from './pages/ReportDetail';
import IncidentDetail from './pages/IncidentDetail';
import AdminDashboard from './pages/AdminDashboard';
import VerificationQueue from './pages/VerificationQueue';
import Notifications from './pages/Notifications';
import Priorities from './pages/Priorities';
import Handling from './pages/Handling';

const ProtectedRoute = ({ children, allowedRoles }: { children: React.ReactNode, allowedRoles?: string[] }) => {
  const { isAuthenticated, user } = useAuth();
  
  if (!isAuthenticated) return <Navigate to="/login" />;
  if (allowedRoles && user && !allowedRoles.includes(user.role)) return <Navigate to="/" />;
  
  return <>{children}</>;
};

function App() {
  return (
    <AuthProvider>
      <ToastProvider>
        <ReportFormProvider>
          <Router>
            <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/login" element={<Login />} />
          <Route path="/report" element={<Report />} />
          <Route path="/tracking" element={<Tracking />} />
          
          <Route 
            path="/dashboard" 
            element={
              <ProtectedRoute allowedRoles={['ADMIN', 'GOV_AGENCY']}>
                <Dashboard />
              </ProtectedRoute>
            } 
          />
          <Route 
            path="/dashboard/map" 
            element={
              <ProtectedRoute allowedRoles={['ADMIN', 'GOV_AGENCY']}>
                <DashboardMap />
              </ProtectedRoute>
            } 
          />
          <Route 
            path="/dashboard/report/:id" 
            element={
              <ProtectedRoute allowedRoles={['ADMIN', 'GOV_AGENCY']}>
                <ReportDetail />
              </ProtectedRoute>
            } 
          />
          <Route 
            path="/dashboard/incident/:id" 
            element={
              <ProtectedRoute allowedRoles={['ADMIN', 'GOV_AGENCY']}>
                <IncidentDetail />
              </ProtectedRoute>
            } 
          />
          <Route 
            path="/dashboard/verification" 
            element={
              <ProtectedRoute allowedRoles={['ADMIN', 'GOV_AGENCY']}>
                <VerificationQueue />
              </ProtectedRoute>
            } 
          />
          <Route 
            path="/dashboard/priorities" 
            element={
              <ProtectedRoute allowedRoles={['ADMIN', 'GOV_AGENCY']}>
                <Priorities />
              </ProtectedRoute>
            } 
          />
          <Route 
            path="/dashboard/handling" 
            element={
              <ProtectedRoute allowedRoles={['ADMIN', 'GOV_AGENCY']}>
                <Handling />
              </ProtectedRoute>
            } 
          />
          <Route 
            path="/dashboard/notifications" 
            element={
              <ProtectedRoute allowedRoles={['ADMIN', 'GOV_AGENCY']}>
                <Notifications />
              </ProtectedRoute>
            } 
          />
          <Route 
            path="/admin" 
            element={
              <ProtectedRoute allowedRoles={['ADMIN']}>
                <AdminDashboard />
              </ProtectedRoute>
            } 
          />
          </Routes>
          </Router>
        </ReportFormProvider>
      </ToastProvider>
    </AuthProvider>
  );
}

export default App;
