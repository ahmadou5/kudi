import { Platform } from 'react-native';
import * as LocalAuth from 'expo-local-authentication';

export interface BiometricAvailability {
  hasHardware: boolean;
  enrolled: boolean;
  available: boolean;
}

export interface BiometricAuthResult {
  success: boolean;
  error?: string;
}

export const getBiometricAvailability = async (): Promise<BiometricAvailability> => {
  if (Platform.OS === 'web') {
    return { hasHardware: false, enrolled: false, available: false };
  }
  try {
    const [hasHardware, enrolled] = await Promise.all([
      LocalAuth.hasHardwareAsync(),
      LocalAuth.isEnrolledAsync()
    ]);
    return { hasHardware, enrolled, available: hasHardware && enrolled };
  } catch (err) {
    console.warn('[LocalAuth] Failed to check biometric availability:', err);
    return { hasHardware: false, enrolled: false, available: false };
  }
};

export const isBiometricAvailable = async (): Promise<boolean> => {
  const { available } = await getBiometricAvailability();
  return available;
};

/**
 * NOTE: On Android, BiometricPrompt throws IllegalArgumentException if
 * `cancelLabel` is provided alongside `disableDeviceFallback: false`.
 * Always pass `disableDeviceFallback: true` when using `cancelLabel` so
 * Android's native biometric sheet opens reliably and tapping "Use PIN"
 * falls back cleanly to Kudi's 4-digit PIN screen.
 */
export const authenticateBiometricDetailed = async (
  promptMessage = 'Unlock Kudi Wallet'
): Promise<BiometricAuthResult> => {
  if (Platform.OS === 'web') return { success: false, error: 'unsupported_platform' };
  try {
    const result = await LocalAuth.authenticateAsync({
      promptMessage,
      cancelLabel: 'Use PIN',
      fallbackLabel: 'Use PIN',
      disableDeviceFallback: true
    });
    if (result.success) {
      return { success: true };
    }
    return { success: false, error: result.error };
  } catch (err: any) {
    console.warn('[LocalAuth] Biometric prompt failed:', err);
    return { success: false, error: err?.message || 'biometric_error' };
  }
};

export const authenticateBiometric = async (promptMessage = 'Unlock Kudi Wallet'): Promise<boolean> => {
  const res = await authenticateBiometricDetailed(promptMessage);
  return res.success;
};
