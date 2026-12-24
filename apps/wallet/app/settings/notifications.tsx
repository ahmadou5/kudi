import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Linking,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  View
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router } from 'expo-router';
import { ArrowLeft, Bell, BellOff, Info } from 'lucide-react-native';
import * as Notifications from 'expo-notifications';
import { useAppPalette, hexToRgba } from '../../src/lib/theme';
import { Typography } from '../../src/constants/typography';
import { Spacing } from '../../src/constants/spacing';
import { registerPushToken } from '../../src/lib/notifications';
import { usePreferencesStore, PreferencesState } from '../../src/store/preferences.store';
import { AppModal, useAppModal } from '../../src/components/ui/AppModal';
import { EnterSection } from '../../src/lib/animations';
import { haptics } from '../../src/lib/haptics';

export default function NotificationsScreen() {
  const palette = useAppPalette();
  const modal = useAppModal();

  const pushNotificationsEnabled = usePreferencesStore(
    (s: PreferencesState) => s.pushNotificationsEnabled
  );
  const setPushNotificationsEnabled = usePreferencesStore(
    (s: PreferencesState) => s.setPushNotificationsEnabled
  );
  const txAlertsEnabled = usePreferencesStore((s: PreferencesState) => s.txAlertsEnabled);
  const setTxAlertsEnabled = usePreferencesStore((s: PreferencesState) => s.setTxAlertsEnabled);
  const securityAlertsEnabled = usePreferencesStore(
    (s: PreferencesState) => s.securityAlertsEnabled
  );
  const setSecurityAlertsEnabled = usePreferencesStore(
    (s: PreferencesState) => s.setSecurityAlertsEnabled
  );

  const [permissionStatus, setPermissionStatus] = useState<Notifications.PermissionStatus | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const perms = await Notifications.getPermissionsAsync();
        if (active) {
          setPermissionStatus(perms.status);
        }
      } catch (err) {
        // Native module not available (Expo Go) — show undetermined state
        console.warn('[Notifications] getPermissionsAsync unavailable (needs dev build):', err);
        if (active) setPermissionStatus(Notifications.PermissionStatus.UNDETERMINED);
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  const isGranted = permissionStatus === Notifications.PermissionStatus.GRANTED;
  const pushAlertsActive = pushNotificationsEnabled && isGranted;

  const handleTogglePush = async (value: boolean) => {
    haptics.tap();
    setLoading(true);
    try {
      if (value) {
        const result = await registerPushToken();
        if (result.success) {
          setPermissionStatus(Notifications.PermissionStatus.GRANTED);
          setPushNotificationsEnabled(true);
          modal.alert(
            'Notifications Enabled',
            'You will now receive real-time deposit & transaction alerts.',
            'success'
          );
        } else {
          setPushNotificationsEnabled(false);
          modal.show({
            title: 'Notifications Blocked',
            description:
              result.error || 'Notifications are disabled in system settings. Enable them to keep receiving alerts.',
            type: 'warning',
            primaryText: 'Open Settings',
            onPrimaryPress: () => {
              modal.hide();
              void Linking.openSettings().catch(() => {});
            },
            secondaryText: 'Not now',
            onSecondaryPress: () => modal.hide()
          });
        }
      } else {
        setPushNotificationsEnabled(false);
        modal.alert('Notifications Paused', 'You can re-enable push notifications at any time.', 'info');
      }
    } finally {
      setLoading(false);
    }
  };

  const tileTint = hexToRgba(palette.text, 0.07);
  const switchTrack = { false: hexToRgba(palette.text, 0.15), true: palette.success };

  return (
    <SafeAreaView style={[styles.safeArea, { backgroundColor: palette.bg }]}>
      {/* Header */}
      <View style={styles.header}>
        <Pressable
          onPress={() => {
            haptics.tap();
            router.back();
          }}
          accessibilityRole="button"
          accessibilityLabel="Go back"
          hitSlop={12}
          style={({ pressed }) => [
            styles.backButton,
            { backgroundColor: palette.card, borderColor: palette.border },
            pressed && { opacity: 0.6 }
          ]}
        >
          <ArrowLeft size={20} color={palette.text} />
        </Pressable>
        <Text style={[Typography.title1, { color: palette.text }]}>Notifications</Text>
      </View>

      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        {/* ── Status hero ── */}
        <EnterSection index={0}>
          <View style={[styles.heroCard, { backgroundColor: palette.card, borderColor: palette.border }]}>
            <View style={styles.heroTop}>
              <View
                style={[
                  styles.iconTile,
                  {
                    backgroundColor: hexToRgba(pushAlertsActive ? palette.success : palette.error, 0.14)
                  }
                ]}
              >
                {pushAlertsActive ? (
                  <Bell size={22} color={palette.success} strokeWidth={2} />
                ) : (
                  <BellOff size={22} color={palette.error} strokeWidth={2} />
                )}
              </View>
              <View
                style={[
                  styles.statusPill,
                  { backgroundColor: hexToRgba(pushAlertsActive ? palette.success : palette.error, 0.14) }
                ]}
              >
                <View
                  style={[styles.statusDot, { backgroundColor: pushAlertsActive ? palette.success : palette.error }]}
                />
                <Text
                  style={[
                    Typography.title3,
                    { color: pushAlertsActive ? palette.success : palette.error, fontSize: 10 }
                  ]}
                >
                  {pushAlertsActive ? 'Active' : isGranted ? 'Paused' : 'Disabled'}
                </Text>
              </View>
            </View>
            <Text style={[Typography.title3, { color: palette.text, marginTop: 14 }]}>
              Real-Time Push Alerts
            </Text>
            <Text style={[Typography.title3, { color: hexToRgba(palette.text, 0.55), marginTop: 4, lineHeight: 16, fontSize: 12 }]}>
              Get instant mobile alerts for incoming crypto deposits, bank payouts, virtual account updates, and identity verification.
            </Text>
          </View>
        </EnterSection>

        {/* ── Push toggle ── */}
        <EnterSection index={1}>
          <View style={styles.group}>
            <Text style={[styles.groupLabel, { color: hexToRgba(palette.text, 0.45) }]}>PUSH</Text>
            <View style={[styles.groupCard, { backgroundColor: palette.card, borderColor: palette.border }]}>
              <View style={styles.row}>
                <View style={[styles.rowIcon, { backgroundColor: tileTint }]}>
                  <Bell size={18} color={palette.textSecondary} strokeWidth={1.9} />
                </View>
                <View style={styles.rowCopy}>
                  <Text style={[Typography.currencySub, { color: palette.text }]}>Push Notifications</Text>
                  <Text style={[Typography.title3, { color: hexToRgba(palette.text, 0.5), fontSize: 11, lineHeight: 14 }]}>
                    Allow Kudi to send pop-up alerts on this device
                  </Text>
                </View>
                {loading ? (
                  <ActivityIndicator size="small" color={palette.success} />
                ) : (
                  <Switch
                    value={pushAlertsActive}
                    onValueChange={handleTogglePush}
                    trackColor={switchTrack}
                    thumbColor="#FFFFFF"
                  />
                )}
              </View>
            </View>
          </View>
        </EnterSection>

        {/* ── Alert types ── */}
        <EnterSection index={2}>
          <View style={styles.group}>
            <Text style={[styles.groupLabel, { color: hexToRgba(palette.text, 0.45) }]}>
              ALERT TYPES
            </Text>
            <View style={[styles.groupCard, { backgroundColor: palette.card, borderColor: palette.border }]}>
              <View style={styles.row}>
                <View style={styles.rowCopy}>
                  <Text style={[Typography.currencySub, { color: palette.text }]}>
                    Deposit & Payout Alerts
                  </Text>
                  <Text style={[Typography.title3, { color: hexToRgba(palette.text, 0.5), fontSize: 11, lineHeight: 14 }]}>
                    Alerts when deposits land or bank payouts settle
                  </Text>
                </View>
                <Switch
                  value={txAlertsEnabled}
                  onValueChange={(v) => {
                    haptics.tap();
                    setTxAlertsEnabled(v);
                  }}
                  trackColor={switchTrack}
                  thumbColor="#FFFFFF"
                />
              </View>

              <View style={[styles.divider, { backgroundColor: palette.border }]} />

              <View style={styles.row}>
                <View style={styles.rowCopy}>
                  <Text style={[Typography.currencySub, { color: palette.text }]}>Security & PIN Alerts</Text>
                  <Text style={[Typography.title3, { color: hexToRgba(palette.text, 0.5), fontSize: 11, lineHeight: 14 }]}>
                    Instant notifications on login attempts and PIN updates
                  </Text>
                </View>
                <Switch
                  value={securityAlertsEnabled}
                  onValueChange={(v) => {
                    haptics.tap();
                    setSecurityAlertsEnabled(v);
                  }}
                  trackColor={switchTrack}
                  thumbColor="#FFFFFF"
                />
              </View>
            </View>
          </View>
        </EnterSection>

        {/* ── System info ── */}
        <EnterSection index={3}>
          <View style={[styles.infoRow, { backgroundColor: palette.card, borderColor: palette.border }]}>
            <Info size={17} color={palette.textSecondary} strokeWidth={1.9} />
            <Text style={[Typography.footnote, { color: hexToRgba(palette.text, 0.55), flex: 1 }]}>
              Permission status: {permissionStatus || 'Checking permission state…'}
            </Text>
          </View>
        </EnterSection>

        <AppModal config={modal.config} onClose={modal.hide} />
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    paddingHorizontal: Spacing.md,
    paddingVertical: 12
  },
  backButton: {
    width: 40,
    height: 40,
    borderRadius: 14,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center'
  },
  content: {
    paddingHorizontal: Spacing.md,
    paddingTop: 6,
    paddingBottom: 40,
    gap: 20
  },
  heroCard: {
    padding: 20,
    borderRadius: 24,
    borderWidth: 1
  },
  heroTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between'
  },
  iconTile: {
    width: 46,
    height: 46,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center'
  },
  statusPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999
  },
  statusDot: {
    width: 7,
    height: 7,
    borderRadius: 4
  },
  group: { gap: 8 },
  groupLabel: {
    fontFamily: Typography.title3.fontFamily,
    fontSize: 11,
    letterSpacing: 1.6,
    textTransform: 'uppercase',
    paddingHorizontal: 4
  },
  groupCard: {
    borderRadius: 20,
    borderWidth: 1,
    overflow: 'hidden'
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 14,
    paddingVertical: 13
  },
  divider: {
    height: 1,
    marginLeft: 66
  },
  rowIcon: {
    width: 38,
    height: 38,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center'
  },
  rowCopy: { flex: 1 },
  infoRow: {
    flexDirection: 'row',
    padding: 14,
    borderRadius: 16,
    borderWidth: 1,
    gap: 10,
    alignItems: 'center'
  }
});
