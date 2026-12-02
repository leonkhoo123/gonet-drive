import { useState, useEffect, useCallback, Suspense, useRef } from 'react';
import { Outlet, useNavigate } from 'react-router-dom';
import { checkAuthStatus } from '@/api/api-auth';
import { VerificationScreen } from './VerificationScreen';

export function AuthGate() {
  const [status, setStatus] = useState<'verifying' | 'authenticated'>('verifying');
  const [splashDone, setSplashDone] = useState(false);
  const navigate = useNavigate();
  const navigatingRef = useRef(false);
  const handleSplashReady = useCallback(() => { setSplashDone(true); }, []);

  useEffect(() => {
    let cancelled = false;
    navigatingRef.current = false;

    void checkAuthStatus()
      .then(() => {
        if (!cancelled) setStatus('authenticated');
      })
      .catch(() => {
        if (!cancelled && !navigatingRef.current) {
          navigatingRef.current = true;
          void navigate('/login', { replace: true });
        }
      });

    return () => { cancelled = true; };
  }, [navigate]);

  if (status === 'verifying' || !splashDone) {
    return <VerificationScreen onReady={handleSplashReady} />;
  }

  return (
    <Suspense fallback={<VerificationScreen subtitle="Loading..." />}>
      <Outlet />
    </Suspense>
  );
}
