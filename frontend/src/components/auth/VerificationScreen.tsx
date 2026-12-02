import { useState, useEffect } from 'react';
import { Loader2 } from 'lucide-react';
import { Logo } from '@/components/Logo';
import { useAppHealthContext } from '@/context/AppHealthContext';

interface VerificationScreenProps {
  subtitle?: string;
  /** Called once the logo and server name have been shown for the brand hold. */
  onReady?: () => void;
}

// How long the loaded logo + server name are shown before entering the app.
const BRAND_HOLD_MS = 500;

let hasAnimated = false;

export function VerificationScreen({
  subtitle = "Verifying your session...",
  onReady,
}: VerificationScreenProps) {
  const { healthData, isHealthLoading } = useAppHealthContext();
  const [logoLoaded, setLogoLoaded] = useState(false);
  const [shouldAnimate] = useState(() => {
    if (hasAnimated) return false;
    hasAnimated = true;
    return true;
  });

  const isReady = logoLoaded && !isHealthLoading;

  // Safety net: never keep the spinner forever if the logo cannot load.
  useEffect(() => {
    if (logoLoaded) return;
    const timer = setTimeout(() => { setLogoLoaded(true); }, 3000);
    return () => { clearTimeout(timer); };
  }, [logoLoaded]);

  useEffect(() => {
    if (!isReady || !onReady) return;
    const timer = setTimeout(onReady, BRAND_HOLD_MS);
    return () => { clearTimeout(timer); };
  }, [isReady, onReady]);

  if (!isReady) {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-gradient-to-br from-primary/5 via-background to-primary/10">
        <Loader2 className="h-10 w-10 animate-spin text-primary" aria-label="Loading" />
        {/* Preload the logo so it is ready the moment the brand is shown. */}
        <div className="hidden" aria-hidden="true">
          <Logo
            onLoad={() => { setLogoLoaded(true); }}
            onError={() => { setLogoLoaded(true); }}
          />
        </div>
      </div>
    );
  }

  const logoAnim = shouldAnimate ? 'animate-in fade-in zoom-in duration-500' : '';
  const titleAnim = shouldAnimate ? 'animate-in fade-in slide-in-from-bottom-2 duration-500' : '';
  const subtitleAnim = shouldAnimate ? 'animate-in fade-in slide-in-from-bottom-4 duration-700' : '';

  return (
    <div className="flex min-h-dvh bg-gradient-to-br from-primary/5 via-background to-primary/10">
      <div className="absolute inset-0 overflow-hidden pointer-events-none">
        <div className="absolute top-0 right-0 w-96 h-96 bg-primary/10 rounded-full blur-3xl translate-x-1/2 -translate-y-1/2" />
        <div className="absolute bottom-0 left-0 w-72 h-72 bg-primary/10 rounded-full blur-3xl -translate-x-1/2 translate-y-1/2" />
        <div className="absolute top-1/3 left-1/2 -translate-x-1/2 w-64 h-64 bg-primary/5 rounded-full blur-3xl" />
      </div>

      <div className="relative z-10 flex-1 flex flex-col items-center justify-center p-4">
        <div className="text-center max-w-md">
          <div className={`inline-flex items-center justify-center w-20 h-20 rounded-2xl bg-primary/10 ring-1 ring-primary/20 mb-8 ${logoAnim}`}>
            <Logo className="w-12 h-12 object-contain" />
          </div>

          <h1 className={`text-3xl sm:text-4xl font-bold tracking-tight text-foreground mb-6 ${titleAnim}`}>
            {healthData?.service_name ?? 'GoNet Drive'}
          </h1>

          <div className={`flex items-center justify-center gap-3 text-muted-foreground ${subtitleAnim}`}>
            <Loader2 className="h-5 w-5 animate-spin text-primary" />
            <span className="text-lg">{subtitle}</span>
          </div>
        </div>
      </div>
    </div>
  );
}
