import { useCallback, useEffect, useState } from 'react';
import { authenticateBiometric, isBiometricAvailable } from '../lib/localAuthentication';
import { useAuthStore } from '../store/auth.store';

/**
 * Biometric-gated confirmation for send/transfer flows.
 *
 * The transaction PIN is stored locally in SecureStore (see auth.store) and is
 * still verified server-side; biometrics only gate access to it. Whenever the
 * device has biometrics available/enrolled and a 4-digit local PIN exists,
 * `bioReady` is true and `authorize()` runs the native fingerprint/face prompt,
 * returning the stored PIN on success. Otherwise (or on cancel/failure) it
 * returns `null` so the caller can fall back to the PIN pad.
 */
export function useSendAuth() {
  const pin = useAuthStore((s) => s.pin);
  const [deviceAvailable, setDeviceAvailable] = useState(false);

  useEffect(() => {
    let alive = true;
    void isBiometricAvailable().then((ok) => {
      if (alive) setDeviceAvailable(ok);
    });
    return () => {
      alive = false;
    };
  }, []);

  const bioReady = deviceAvailable && pin.length === 4;

  const authorize = useCallback(
    async (promptMessage: string): Promise<string | null> => {
      if (!(deviceAvailable && pin.length === 4)) return null;
      const success = await authenticateBiometric(promptMessage);
      return success ? pin : null;
    },
    [deviceAvailable, pin]
  );

  return { bioReady, deviceAvailable, authorize };
}
