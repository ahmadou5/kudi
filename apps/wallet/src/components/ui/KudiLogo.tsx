import React, { useEffect, useRef } from 'react';
import { Animated, Easing, StyleSheet, View, ViewStyle } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { useReducedMotion } from 'react-native-reanimated';
import { useAppPalette, isLight } from '../../lib/theme';

/**
 * Exact Concept 01 — Flowing Arcs SVG paths (512×512 grid).
 * 3 identical 112° rounded-cap circular arcs in 120° rotational equilibrium.
 */
const ARC_EMERALD =
  'M 217.292 46.753 A 160 160 0 0 1 414.443 224.268 A 30 30 0 0 1 355.027 215.917 A 100 100 0 0 0 231.808 104.97 A 30 30 0 0 1 217.292 46.753 Z';
const ARC_AMBER =
  'M 456.567 327.102 A 160 160 0 0 1 204.26 409.082 A 30 30 0 0 1 241.199 361.801 A 100 100 0 0 0 398.892 310.564 A 30 30 0 0 1 456.567 327.102 Z';
const ARC_PRIMARY =
  'M 94.14 394.145 A 160 160 0 0 1 149.298 134.651 A 30 30 0 0 1 171.774 190.282 A 100 100 0 0 0 137.301 352.466 A 30 30 0 0 1 94.14 394.145 Z';

export type KudiLogoMode = 'static' | 'assemble' | 'loader';

export interface KudiLogoProps {
  /** Width and height in dp. Default: 48. */
  size?: number;
  /**
   * - `static`: Crisp flat vector emblem.
   * - `assemble`: Plays the launch-video 3-arc geometric assembly once on mount.
   * - `loader`: Loops the 3-arc assembly → settle → kinetic rotational pulse (for FullOverlayLoader & splash).
   */
  mode?: KudiLogoMode;
  /** Optional theme override for the third arc (`#FFFFFF` on dark, `#0B132B` on light). */
  surface?: 'auto' | 'dark' | 'light';
  style?: ViewStyle;
}

const EASE_OUT_EXPO = Easing.bezier(0.22, 1, 0.36, 1);

/**
 * Official KUDI Symbol (Concept 01 — Flowing Arcs).
 * Uses 3 layered native-driver Animated.Views so each arc independently slides,
 * rotates, and snaps into rotational equilibrium at 60fps on iOS, Android, and Web.
 */
export function KudiLogo({
  size = 48,
  mode = 'static',
  surface = 'auto',
  style,
}: KudiLogoProps) {
  const palette = useAppPalette();
  const reducedMotion = useReducedMotion();
  const isLightSurface =
    surface === 'light' ? true : surface === 'dark' ? false : isLight(palette.bg);

  const primaryArcColor = isLightSurface ? '#0B132B' : '#FFFFFF';

  // Per-arc assembly progress (0 = exploded off-axis, 1 = locked in place)
  const arc1 = useRef(new Animated.Value(mode === 'static' ? 1 : 0)).current;
  const arc2 = useRef(new Animated.Value(mode === 'static' ? 1 : 0)).current;
  const arc3 = useRef(new Animated.Value(mode === 'static' ? 1 : 0)).current;
  // Whole-symbol rotation & spring settle scale
  const groupRotate = useRef(new Animated.Value(mode === 'static' ? 0 : -42)).current;
  const groupScale = useRef(new Animated.Value(1)).current;

  useEffect(() => {
    if (mode === 'static' || reducedMotion) {
      arc1.setValue(1);
      arc2.setValue(1);
      arc3.setValue(1);
      groupRotate.setValue(0);
      groupScale.setValue(1);
      return;
    }

    const runAssemble = () => {
      arc1.setValue(0);
      arc2.setValue(0);
      arc3.setValue(0);
      groupRotate.setValue(-42);
      groupScale.setValue(0.92);

      return Animated.parallel([
        // Staggered 3-arc entrance (65ms stagger matching the launch film)
        Animated.stagger(65, [
          Animated.timing(arc1, {
            toValue: 1,
            duration: 560,
            easing: EASE_OUT_EXPO,
            useNativeDriver: true,
          }),
          Animated.timing(arc2, {
            toValue: 1,
            duration: 560,
            easing: EASE_OUT_EXPO,
            useNativeDriver: true,
          }),
          Animated.timing(arc3, {
            toValue: 1,
            duration: 560,
            easing: EASE_OUT_EXPO,
            useNativeDriver: true,
          }),
        ]),
        // Rotational snap (-42deg → 0deg)
        Animated.timing(groupRotate, {
          toValue: 0,
          duration: 720,
          easing: EASE_OUT_EXPO,
          useNativeDriver: true,
        }),
        // Crisp 1.06 → 1.00 spring overshoot settle
        Animated.sequence([
          Animated.delay(380),
          Animated.timing(groupScale, {
            toValue: 1.06,
            duration: 180,
            easing: EASE_OUT_EXPO,
            useNativeDriver: true,
          }),
          Animated.spring(groupScale, {
            toValue: 1,
            friction: 6,
            tension: 140,
            useNativeDriver: true,
          }),
        ]),
      ]);
    };

    if (mode === 'assemble') {
      const anim = runAssemble();
      anim.start();
      return () => anim.stop();
    }

    // Loader mode: brisk staggered assembly → energetic 360° kinetic spin + pulse → repeat
    const runFastAssemble = () => {
      arc1.setValue(0);
      arc2.setValue(0);
      arc3.setValue(0);
      groupRotate.setValue(-42);
      groupScale.setValue(0.88);

      return Animated.parallel([
        Animated.stagger(50, [
          Animated.timing(arc1, {
            toValue: 1,
            duration: 400,
            easing: EASE_OUT_EXPO,
            useNativeDriver: true,
          }),
          Animated.timing(arc2, {
            toValue: 1,
            duration: 400,
            easing: EASE_OUT_EXPO,
            useNativeDriver: true,
          }),
          Animated.timing(arc3, {
            toValue: 1,
            duration: 400,
            easing: EASE_OUT_EXPO,
            useNativeDriver: true,
          }),
        ]),
        Animated.timing(groupRotate, {
          toValue: 0,
          duration: 500,
          easing: EASE_OUT_EXPO,
          useNativeDriver: true,
        }),
        Animated.sequence([
          Animated.delay(260),
          Animated.timing(groupScale, {
            toValue: 1.09,
            duration: 140,
            easing: EASE_OUT_EXPO,
            useNativeDriver: true,
          }),
          Animated.spring(groupScale, {
            toValue: 1,
            friction: 5,
            tension: 160,
            useNativeDriver: true,
          }),
        ]),
      ]);
    };

    const loaderLoop = Animated.loop(
      Animated.sequence([
        runFastAssemble(),
        Animated.delay(140),
        Animated.parallel([
          Animated.timing(groupRotate, {
            toValue: 360,
            duration: 880,
            easing: Easing.bezier(0.65, 0, 0.35, 1),
            useNativeDriver: true,
          }),
          Animated.sequence([
            Animated.timing(groupScale, {
              toValue: 0.85,
              duration: 280,
              easing: Easing.inOut(Easing.ease),
              useNativeDriver: true,
            }),
            Animated.timing(groupScale, {
              toValue: 1.12,
              duration: 340,
              easing: EASE_OUT_EXPO,
              useNativeDriver: true,
            }),
            Animated.timing(groupScale, {
              toValue: 1,
              duration: 260,
              easing: EASE_OUT_EXPO,
              useNativeDriver: true,
            }),
          ]),
        ]),
        Animated.delay(90),
      ])
    );

    loaderLoop.start();
    return () => loaderLoop.stop();
  }, [mode, reducedMotion, arc1, arc2, arc3, groupRotate, groupScale]);

  const offset = Math.max(14, size * 0.38);

  const rotateStr = groupRotate.interpolate({
    inputRange: [-42, 0, 360],
    outputRange: ['-42deg', '0deg', '360deg'],
  });

  // Arc 1 (Emerald, top-right): enters from upper-right
  const arc1Style = {
    opacity: arc1.interpolate({ inputRange: [0, 0.25, 1], outputRange: [0, 1, 1] }),
    transform: [
      { translateX: arc1.interpolate({ inputRange: [0, 1], outputRange: [offset * 0.72, 0] }) },
      { translateY: arc1.interpolate({ inputRange: [0, 1], outputRange: [-offset * 0.85, 0] }) },
      { scale: arc1.interpolate({ inputRange: [0, 1], outputRange: [0.76, 1] }) },
    ],
  };

  // Arc 2 (Amber, bottom): enters from lower-right
  const arc2Style = {
    opacity: arc2.interpolate({ inputRange: [0, 0.25, 1], outputRange: [0, 1, 1] }),
    transform: [
      { translateX: arc2.interpolate({ inputRange: [0, 1], outputRange: [offset * 0.55, 0] }) },
      { translateY: arc2.interpolate({ inputRange: [0, 1], outputRange: [offset * 0.92, 0] }) },
      { scale: arc2.interpolate({ inputRange: [0, 1], outputRange: [0.76, 1] }) },
    ],
  };

  // Arc 3 (Navy/White, left): enters from left
  const arc3Style = {
    opacity: arc3.interpolate({ inputRange: [0, 0.25, 1], outputRange: [0, 1, 1] }),
    transform: [
      { translateX: arc3.interpolate({ inputRange: [0, 1], outputRange: [-offset * 0.95, 0] }) },
      { translateY: arc3.interpolate({ inputRange: [0, 1], outputRange: [-offset * 0.15, 0] }) },
      { scale: arc3.interpolate({ inputRange: [0, 1], outputRange: [0.76, 1] }) },
    ],
  };

  return (
    <Animated.View
      style={[
        styles.container,
        {
          width: size,
          height: size,
          transform: [{ scale: groupScale }, { rotate: rotateStr }],
        },
        style,
      ]}
    >
      <Animated.View style={[StyleSheet.absoluteFill, arc1Style]}>
        <Svg width={size} height={size} viewBox="0 0 512 512">
          <Path d={ARC_EMERALD} fill="#00A86B" />
        </Svg>
      </Animated.View>

      <Animated.View style={[StyleSheet.absoluteFill, arc2Style]}>
        <Svg width={size} height={size} viewBox="0 0 512 512">
          <Path d={ARC_AMBER} fill="#F59E0B" />
        </Svg>
      </Animated.View>

      <Animated.View style={[StyleSheet.absoluteFill, arc3Style]}>
        <Svg width={size} height={size} viewBox="0 0 512 512">
          <Path d={ARC_PRIMARY} fill={primaryArcColor} />
        </Svg>
      </Animated.View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  container: {
    alignItems: 'center',
    justifyContent: 'center',
  },
});

