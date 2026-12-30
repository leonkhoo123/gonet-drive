import { CircleCheck, CircleX, Info, TriangleAlert } from 'lucide-react';
import { Toaster, type ToasterProps } from 'sonner';
import { useTheme } from '@/components/theme-provider';

const SuccessIcon = () => (
    <div className="text-primary flex items-center justify-center">
        <CircleCheck size={22} />
    </div>
);

const ErrorIcon = () => (
    <div className="text-destructive flex items-center justify-center">
        <CircleX size={22} />
    </div>
);

const InfoIcon = () => (
    <div className="text-primary flex items-center justify-center">
        <Info size={22} />
    </div>
);

const WarningIcon = () => (
    <div className="text-amber-500 flex items-center justify-center">
        <TriangleAlert size={22} />
    </div>
);

const toastClassName =
  'sonner-toast-custom group toast p-4 rounded-3xl md:rounded-xl shadow-lg ring-1 ring-border/50 w-80 text-base flex items-center bg-gradient-to-r from-background via-background to-primary/[0.02]';

export const SonnerToastCustom = (props: ToasterProps) => {
  const { theme } = useTheme();
  const { className, ...rest } = props;

  return (
    <Toaster
      position="bottom-center"
      offset={100}
      mobileOffset={{ bottom: 'calc(1rem + env(safe-area-inset-bottom))' }}
      duration={2500}
      theme={theme}
      icons={{
        success: <SuccessIcon />,
        error: <ErrorIcon />,
        info: <InfoIcon />,
        warning: <WarningIcon />,
      }}
      toastOptions={{
        className: toastClassName,
        classNames: {
          icon: 'mr-4',
          content: 'ml-1',
        },
        style: {
          gap: '16px',
          padding: '16px',
        },
      }}
      {...rest}
      className={['sonner-toaster-custom', className].filter(Boolean).join(' ')}
    />
  );
};
