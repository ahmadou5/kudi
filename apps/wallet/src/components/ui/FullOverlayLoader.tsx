import React, { useEffect, useRef } from 'react';
import {
  Modal,
  StyleSheet,
  View,
  Animated,
  Platform
} from 'react-native';
import { BlurView } from 'expo-blur';
import { useAppPalette, hexToRgba } from '../../lib/theme';
import { useLoaderStore } from '../../store/loader.store';
import { KudiLogo } from './KudiLogo';

interface FullOverlayLoaderProps {
  visible?: boolean;
  message?: string;
  title?: string;
}

export function FullOverlayLoader({
  visible: propVisible
}: FullOverlayLoaderProps) {
  const palette = useAppPalette();
  const isDark = palette.scheme === 'dark';

  // Global store fallback if props not directly passed
  const storeVisible = useLoaderStore((s) => s.visible);
  const isVisible = propVisible !== undefined ? propVisible : storeVisible;

  const fadeAnim = useRef(new Animated.Value(0)).current;
  const logoScale = useRef(new Animated.Value(0.9)).current;

  useEffect(() => {
    if (isVisible) {
      fadeAnim.setValue(0);
      logoScale.setValue(0.9);
      Animated.parallel([
        Animated.timing(fadeAnim, {
          toValue: 1,
          duration: 180,
          useNativeDriver: true
        }),
        Animated.spring(logoScale, {
          toValue: 1,
          friction: 6,
          tension: 140,
          useNativeDriver: true
        })
      ]).start();
    } else {
      Animated.timing(fadeAnim, {
        toValue: 0,
        duration: 160,
        useNativeDriver: true
      }).start();
    }
  }, [isVisible, fadeAnim, logoScale]);

  if (!isVisible) return null;

  return (
    <Modal
      transparent
      animationType="none"
      visible={isVisible}
      statusBarTranslucent
      navigationBarTranslucent
      onRequestClose={() => {}}
    >
      <Animated.View style={[styles.overlayContainer, { opacity: fadeAnim }]}>
        {/* Full-screen frosted blur backdrop */}
        {Platform.OS === 'ios' ? (
          <BlurView
            intensity={isDark ? 25 : 30}
            tint={isDark ? 'dark' : 'light'}
            style={StyleSheet.absoluteFill}
          />
        ) : null}

        {/* Full-screen translucent scrim */}
        <View
          style={[
            StyleSheet.absoluteFill,
            {
              backgroundColor: isDark
                ? hexToRgba(palette.bg, 0.55)
                : hexToRgba(palette.bg, 0.58)
            }
          ]}
        />

        {/* Pure animated Concept 1 Flowing Arcs logo — no card box, no text */}
        <Animated.View style={{ transform: [{ scale: logoScale }] }}>
          <KudiLogo size={108} mode="loader" />
        </Animated.View>
      </Animated.View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlayContainer: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center'
  }
});
