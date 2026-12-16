import React from 'react';
import { AlertCircle, CheckCircle, Info, AlertTriangle } from 'lucide-react';

export interface AlertProps extends React.HTMLAttributes<HTMLDivElement> {
  variant?: 'info' | 'success' | 'warning' | 'danger';
}

export const Alert = React.forwardRef<HTMLDivElement, AlertProps>(
  ({ className = '', variant = 'info', children, ...props }, ref) => {
    
    const variants = {
      info: 'bg-info-bg border-info text-info',
      success: 'bg-success-bg border-success text-success',
      warning: 'bg-warning-bg border-warning text-warning',
      danger: 'bg-danger-bg border-danger text-danger',
    };
    
    const icons = {
      info: <Info className="h-5 w-5" />,
      success: <CheckCircle className="h-5 w-5" />,
      warning: <AlertTriangle className="h-5 w-5" />,
      danger: <AlertCircle className="h-5 w-5" />,
    };

    return (
      <div
        ref={ref}
        role="alert"
        className={`relative w-full rounded-lg border p-4 flex items-start gap-3 ${variants[variant]} ${className}`}
        {...props}
      >
        <div className="shrink-0">{icons[variant]}</div>
        <div className="flex-1 text-sm">{children}</div>
      </div>
    );
  }
);
Alert.displayName = 'Alert';

export const AlertTitle = React.forwardRef<HTMLHeadingElement, React.HTMLAttributes<HTMLHeadingElement>>(
  ({ className = '', ...props }, ref) => (
    <h5
      ref={ref}
      className={`mb-1 font-medium leading-none tracking-tight ${className}`}
      {...props}
    />
  )
);
AlertTitle.displayName = 'AlertTitle';

export const AlertDescription = React.forwardRef<HTMLParagraphElement, React.HTMLAttributes<HTMLParagraphElement>>(
  ({ className = '', ...props }, ref) => (
    <div
      ref={ref}
      className={`text-sm [&_p]:leading-relaxed opacity-90 ${className}`}
      {...props}
    />
  )
);
AlertDescription.displayName = 'AlertDescription';
