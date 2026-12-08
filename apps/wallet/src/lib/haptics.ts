import { Platform, Vibration } from 'react-native';
import * as Haptics from 'expo-haptics';
import { usePreferencesStore } from '../store/preferences.store';

type ImpactStyle = 'light' | 'medium' | 'heavy' | 'rigid' | 'soft';
type NotificationType = 'success' | 'warning' | 'error';

const IMPACT_STYLES: Record<ImpactStyle, Haptics.ImpactFeedbackStyle> = {
  light: Haptics.ImpactFeedbackStyle.Light,
  medium: Haptics.ImpactFeedbackStyle.Medium,
  heavy: Haptics.ImpactFeedbackStyle.Heavy,
  rigid: Haptics.ImpactFeedbackStyle.Rigid,
  soft: Haptics.ImpactFeedbackStyle.Soft
};

const NOTIFICATION_TYPES: Record<NotificationType, Haptics.NotificationFeedbackType> = {
  success: Haptics.NotificationFeedbackType.Success,
  warning: Haptics.NotificationFeedbackType.Warning,
  error: Haptics.NotificationFeedbackType.Error
};

const ANDROID_VIBRATE_MS: Record<ImpactStyle, number> = {
  light: 10,
  soft: 10,
  medium: 16,
  rigid: 18,
  heavy: 25
};

let failures = 0;
let nativeResolved = false;

const describe = (err: unknown): string =>
  err instanceof Error ? `${err.name}: ${err.message}` : String(err);

const succeeded = (action: string) => {
  if (nativeResolved) return;
  nativeResolved = true;
  console.log(`[Haptics] native call resolved (${action})`);
};

const failed = (action: string, err: unknown) => {
  failures += 1;
  if (failures > 5) return;
  console.warn(`[Haptics] ${action} failed (attempt ${failures}) — ${describe(err)}`);
  if (failures === 1) {
    console.warn('[Haptics] if this says UnavailabilityError, the native module is not in this build');
  }
};

const androidPulse = (ms: number | number[]) => {
  if (Platform.OS !== 'android') return;
  try {
    Vibration.vibrate(ms);
  } catch {
    // ignore if VIBRATE permission unavailable
  }
};

/**
 * Cross-platform tactile haptics.
 *
 * On Android, `Haptics.selectionAsync()` maps to `CLOCK_TICK` which is often
 * imperceptible or suppressed by OEM touch-feedback settings. Using
 * `performAndroidHapticsAsync` / `impactAsync` with a short Vibration fallback
 * ensures crisp, consistent tactile feedback on every button press.
 */
const isHapticsEnabled = () => usePreferencesStore.getState().hapticsEnabled;

export const haptics = {
  tap: () => {
    if (Platform.OS === 'web' || !isHapticsEnabled()) return Promise.resolve();
    if (Platform.OS === 'android') {
      const fn = (Haptics as any).performAndroidHapticsAsync;
      const constant = (Haptics as any).AndroidHaptics?.Context_Click ?? (Haptics as any).AndroidHaptics?.Virtual_Key;
      if (typeof fn === 'function' && constant) {
        return fn(constant).then(
          () => succeeded('tap:android'),
          () => {
            androidPulse(10);
          }
        );
      }
      return Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).then(
        () => succeeded('tap:impact'),
        (err) => {
          failed('tap', err);
          androidPulse(10);
        }
      );
    }
    return Haptics.selectionAsync().then(
      () => succeeded('tap'),
      (err) => failed('tap', err)
    );
  },
  impact: (style: ImpactStyle = 'light') => {
    if (Platform.OS === 'web' || !isHapticsEnabled()) return Promise.resolve();
    return Haptics.impactAsync(IMPACT_STYLES[style]).then(
      () => succeeded(`impact:${style}`),
      (err) => {
        failed(`impact:${style}`, err);
        androidPulse(ANDROID_VIBRATE_MS[style]);
      }
    );
  },
  notify: (type: NotificationType = 'success') => {
    if (Platform.OS === 'web' || !isHapticsEnabled()) return Promise.resolve();
    return Haptics.notificationAsync(NOTIFICATION_TYPES[type]).then(
      () => succeeded(`notify:${type}`),
      (err) => {
        failed(`notify:${type}`, err);
        androidPulse(type === 'error' ? [0, 22, 40, 22] : 18);
      }
    );
  }
};

export const hapticsDiagnostics = async () => {
  const expoHaptics = (Haptics as unknown as Record<string, unknown>);
  console.log('[Haptics] module surface:', Object.keys(expoHaptics).join(', ') || 'none');
  try {
    await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    console.log('[Haptics] diagnostic vibration dispatched — if you felt nothing, check system vibration settings');
  } catch (err) {
    console.warn(`[Haptics] diagnostic failed — ${describe(err)}`);
  }
};
