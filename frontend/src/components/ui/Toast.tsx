import React, { useState, useEffect, createContext, useContext, useCallback } from 'react';
import { X, CheckCircle, AlertTriangle, Info, AlertCircle } from 'lucide-react';

export type ToastVariant = 'info' | 'success' | 'warning' | 'error';

export interface ToastMessage {
  id: string;
  title?: string;
  message: string;
  variant?: ToastVariant;
  duration?: number;
}

interface ToastContextType {
  toast: (options: Omit<ToastMessage, 'id'>) => void;
}

const ToastContext = createContext<ToastContextType | undefined>(undefined);

export const useToast = () => {
  const context = useContext(ToastContext);
  if (!context) throw new Error('useToast must be used within ToastProvider');
  return context;
};

export const ToastProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  const toast = useCallback((options: Omit<ToastMessage, 'id'>) => {
    const id = Math.random().toString(36).substr(2, 9);
    setToasts((prev) => [...prev, { ...options, id }]);
  }, []);

  const removeToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  return (
    <ToastContext.Provider value={{ toast }}>
      {children}
      <div className="fixed bottom-4 right-4 z-50 flex flex-col gap-2 max-w-md w-full sm:w-auto p-4 sm:p-0 pointer-events-none">
        {toasts.map((t) => (
          <ToastItem key={t.id} toast={t} onRemove={removeToast} />
        ))}
      </div>
    </ToastContext.Provider>
  );
};

const ToastItem: React.FC<{ toast: ToastMessage; onRemove: (id: string) => void }> = ({ toast, onRemove }) => {
  const { id, title, message, variant = 'info', duration = 5000 } = toast;
  
  useEffect(() => {
    if (duration > 0) {
      const timer = setTimeout(() => onRemove(id), duration);
      return () => clearTimeout(timer);
    }
  }, [id, duration, onRemove]);

  const variants = {
    info: 'bg-surface border-border',
    success: 'bg-success-bg border-success text-success-800',
    warning: 'bg-warning-bg border-warning text-warning-800',
    error: 'bg-danger-bg border-danger text-danger-800',
  };

  const icons = {
    info: <Info className="h-5 w-5 text-info" />,
    success: <CheckCircle className="h-5 w-5 text-success" />,
    warning: <AlertTriangle className="h-5 w-5 text-warning" />,
    error: <AlertCircle className="h-5 w-5 text-danger" />,
  };

  return (
    <div className={`pointer-events-auto flex items-start gap-3 p-4 rounded-lg shadow-lg border ${variants[variant]} animate-in slide-in-from-bottom-5 fade-in duration-300`}>
      <div className="shrink-0 mt-0.5">{icons[variant]}</div>
      <div className="flex-1">
        {title && <h5 className="text-sm font-semibold mb-1 text-text-primary">{title}</h5>}
        <p className={`text-sm ${title ? 'text-text-secondary' : 'text-text-primary'}`}>{message}</p>
      </div>
      <button 
        onClick={() => onRemove(id)}
        className="shrink-0 rounded-md p-1 opacity-70 hover:opacity-100 hover:bg-black/5 focus:outline-none"
      >
        <X className="h-4 w-4" />
      </button>
    </div>
  );
};
