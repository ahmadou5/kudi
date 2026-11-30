import React, { useRef, useEffect, useCallback } from 'react';
import {
    StyleSheet,
    View,
    TouchableOpacity,
    Text,
    ViewStyle,
    Platform,
    LayoutChangeEvent
} from 'react-native';
import Animated, {
    useSharedValue,
    useAnimatedStyle,
    withSpring,
    withTiming,
    useReducedMotion
} from 'react-native-reanimated';
import { Home, CreditCard, Clock, LucideIcon, Settings, BarChart3 } from 'lucide-react-native';
// npx expo install expo-glass-effect — official Expo wrapper around iOS 26's Liquid Glass
// (UIVisualEffectView). GlassView renders the real native glass on iOS 26+ and quietly
// falls back to a plain View everywhere else (older iOS, Android, web) — no Platform
// branching needed on our end.
import { GlassView, isLiquidGlassAvailable } from 'expo-glass-effect';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAppPalette, hexToRgba } from '../lib/theme';
import { Typography } from '../constants/typography';
import { haptics } from '../lib/haptics';

interface TabItemConfig {
    name: string;
    label: string;
    Icon: LucideIcon;
}

/**
 * Default tab configuration for the 3 main routes: Home, History, Settings.
 * Easily modify icons, labels, or add/remove routes here!
 * The bar shows only for routes listed here, so the pill slot mapping and the
 * visible buttons always stay in sync with this array.
 */
//To do { name: 'card', label: 'Card', Icon: CreditCard },
const DEFAULT_TABS: TabItemConfig[] = [
    { name: 'index', label: 'Home', Icon: Home },
    { name: 'history', label: 'History', Icon: Clock },
    { name: 'insights', label: 'Insights', Icon: BarChart3 },

];

// Tint laid over the real glass on iOS 26+ — kept light so the native blur still does the
// work of obscuring what's underneath. Derived from the active accent at render time.

// How strongly the active icon's shape gets washed with color while its outline stays crisp.
// Lower (~0.15) for a barely-there wash, higher (~0.4) for a bolder duotone look.
const ACTIVE_ICON_FILL_OPACITY = 0.28;

// ── True two-edge liquid pill tuning ─────────────────────────────────────────
// The leading edge springs quickly to the target tab while the trailing edge
// follows slightly behind, naturally stretching the pill like liquid between
// slots without distorting its rounded endcaps or causing Android scale seams.
const PILL_HORIZONTAL_INSET = 6;
const LEAD_SPRING = { damping: 21, stiffness: 320, mass: 0.7 } as const;
const TRAIL_SPRING = { damping: 23, stiffness: 175, mass: 0.95 } as const;
const PRESS_IN_SPRING = { damping: 22, stiffness: 420, mass: 0.6 } as const;
const PRESS_OUT_SPRING = { damping: 18, stiffness: 300, mass: 0.7 } as const;

interface FloatingTabBarProps {
    state?: any;
    descriptors?: any;
    navigation?: any;
    tabs?: TabItemConfig[];
    width?: `${number}%` | number;
    showLabels?: boolean;
    iconSize?: number;
    containerStyle?: ViewStyle;
}

// ── TabItem subcomponent ─────────────────────────────────────────────────────
// Owns its own press-scale hook (hooks must not be called in a loop in the parent).
interface TabItemProps {
    tab: TabItemConfig;
    isFocused: boolean;
    activeColor: string;
    inactiveColor: string;
    iconSize: number;
    showLabels: boolean;
    onPress: () => void;
}

function TabItem({
    tab,
    isFocused,
    activeColor,
    inactiveColor,
    iconSize,
    showLabels,
    onPress
}: TabItemProps) {
    const scale = useSharedValue(1);
    const TabIcon = tab.Icon;

    const animatedStyle = useAnimatedStyle(() => ({
        transform: [{ scale: scale.value }]
    }));

    const handlePressIn = () => {
        scale.value = withSpring(0.92, PRESS_IN_SPRING);
        if (!isFocused) {
            haptics.tap();
        }
    };

    const handlePressOut = () => {
        scale.value = withSpring(1, PRESS_OUT_SPRING);
    };

    const iconColor = isFocused ? activeColor : inactiveColor;

    return (
        <Animated.View style={[styles.tabItemWrap, animatedStyle]}>
            <TouchableOpacity
                onPress={onPress}
                onPressIn={handlePressIn}
                onPressOut={handlePressOut}
                activeOpacity={1}
                style={styles.tabItem}
                accessibilityRole="button"
                accessibilityLabel={tab.label}
                accessibilityState={{ selected: isFocused }}
            >
                <TabIcon
                    size={iconSize}
                    color={iconColor}
                    fill={isFocused ? activeColor : 'transparent'}
                    fillOpacity={isFocused ? ACTIVE_ICON_FILL_OPACITY : 1}
                    strokeWidth={isFocused ? 2 : 1.65}
                />

                {showLabels && (
                    <Text
                        style={[
                            Typography.footnote,
                            {
                                color: iconColor,
                                fontWeight: isFocused ? '700' : '400',
                                letterSpacing: isFocused ? 0.1 : 0,
                                marginTop: 1
                            }
                        ]}
                    >
                        {tab.label}
                    </Text>
                )}
            </TouchableOpacity>
        </Animated.View>
    );
}

/**
 * Floating pill tab bar with a liquid-glass morph indicator.
 *
 * The active pill is a single absolutely-positioned view that slides between
 * tab slots. On tab change it:
 *   1. Stretches horizontally (scaleX) proportional to travel distance — the
 *      "liquid pull" — while squashing vertically to preserve volume.
 *   2. Springs to the new position with a slight overshoot.
 *   3. Settles back to scale 1 with a bouncy spring.
 *
 * On iOS 26+, GlassView renders real Liquid Glass underneath. Everywhere else
 * it falls back to a tinted translucent view.
 */
export function FloatingTabBar({
    state,
    descriptors,
    navigation,
    tabs = DEFAULT_TABS,
    width = '58%',
    showLabels = false,
    iconSize = 20,
    containerStyle
}: FloatingTabBarProps) {
    const palette = useAppPalette();
    const insets = useSafeAreaInsets();
    const reducedMotion = useReducedMotion();

    // ── Deterministic two-edge liquid pill state ──────────────────────────────
    // Measure the single bar track width once instead of fragile per-tab
    // onLayout refs. Every flex:1 slot has width = innerWidth / tabs.length,
    // so the active pill never disappears when returning from hidden routes
    // (deposit / spend) or after layout updates.
    const [trackWidth, setTrackWidth] = React.useState(0);
    const leftEdge = useSharedValue(0);
    const rightEdge = useSharedValue(0);
    const pillOpacity = useSharedValue(0);

    const prevIndexRef = useRef<number>(-1);
    const hasSnappedRef = useRef(false);

    const activeRouteName = state?.routes?.[state.index]?.name;
    const activeTabIdx = tabs.findIndex((t) => t.name === activeRouteName);
    const isVisibleBar = Boolean(state && navigation && activeTabIdx >= 0);

    const innerWidth = Math.max(0, trackWidth - PILL_HORIZONTAL_INSET * 2);
    const slotWidth = tabs.length > 0 ? innerWidth / tabs.length : 0;

    // Reset snap flag whenever the bar unmounts (navigating to deposit/spend)
    // so returning to a tab cleanly snaps the pill into place immediately.
    useEffect(() => {
        if (!isVisibleBar) {
            hasSnappedRef.current = false;
            prevIndexRef.current = -1;
            pillOpacity.value = 0;
        }
    }, [isVisibleBar, pillOpacity]);

    useEffect(() => {
        if (!isVisibleBar || slotWidth <= 0 || activeTabIdx < 0) return;

        const targetLeft = PILL_HORIZONTAL_INSET + activeTabIdx * slotWidth;
        const targetRight = targetLeft + slotWidth;

        if (!hasSnappedRef.current) {
            // Initial paint or return from a hidden route — snap cleanly with no jump.
            leftEdge.value = targetLeft;
            rightEdge.value = targetRight;
            pillOpacity.value = withTiming(1, { duration: 140 });
            hasSnappedRef.current = true;
            prevIndexRef.current = activeTabIdx;
            return;
        }

        if (activeTabIdx === prevIndexRef.current) {
            // Same tab after resize/rotation — keep aligned without re-animating.
            leftEdge.value = targetLeft;
            rightEdge.value = targetRight;
            pillOpacity.value = 1;
            return;
        }

        if (reducedMotion) {
            leftEdge.value = targetLeft;
            rightEdge.value = targetRight;
            pillOpacity.value = 1;
            prevIndexRef.current = activeTabIdx;
            return;
        }

        // True liquid morph: leading edge shoots forward quickly, trailing edge
        // glides behind and catches up — stretching the pill organically.
        const movingRight = activeTabIdx > prevIndexRef.current;
        pillOpacity.value = 1;
        if (movingRight) {
            rightEdge.value = withSpring(targetRight, LEAD_SPRING);
            leftEdge.value = withSpring(targetLeft, TRAIL_SPRING);
        } else {
            leftEdge.value = withSpring(targetLeft, LEAD_SPRING);
            rightEdge.value = withSpring(targetRight, TRAIL_SPRING);
        }
        prevIndexRef.current = activeTabIdx;
    }, [isVisibleBar, activeTabIdx, slotWidth, reducedMotion, leftEdge, rightEdge, pillOpacity]);

    const handleTrackLayout = useCallback((e: LayoutChangeEvent) => {
        const w = e.nativeEvent.layout.width;
        if (w > 0 && Math.abs(w - trackWidth) > 0.5) {
            setTrackWidth(w);
        }
    }, [trackWidth]);

    const pillStyle = useAnimatedStyle(() => {
        const x = Math.min(leftEdge.value, rightEdge.value);
        const w = Math.max(slotWidth, Math.abs(rightEdge.value - leftEdge.value));
        const extra = Math.max(0, w - slotWidth);
        const squashY = slotWidth > 0 ? 1 - Math.min(extra / (slotWidth * 5), 0.14) : 1;

        return {
            opacity: pillOpacity.value,
            width: w,
            transform: [
                { translateX: x },
                { scaleY: squashY }
            ]
        };
    }, [slotWidth]);

    if (!isVisibleBar) return null;

    const isDark = palette.scheme === 'dark';

    // True only where the compiled app can actually render Liquid Glass (iOS 26+, right
    // Xcode/Info.plist). GlassView falls back to a plain View regardless — this just tells
    // us whether to skip painting an opaque fallback color over real glass.
    const hasNativeGlass = Platform.OS === 'ios' && isLiquidGlassAvailable();

    // Active accent follows the theme's text color
    const activeColor = palette.text;
    const inactiveColor = hexToRgba(palette.text, isDark ? 0.38 : 0.35);
    // Active pill background — visible frosted highlight
    const activePillBg = hexToRgba(palette.text, isDark ? 0.22 : 0.13);
    // Border: bright top edge = light catching glass
    const borderColor = hexToRgba(palette.text, isDark ? 0.18 : 0.09);
    // Outer shadow glow colour
    const shadowColor = isDark ? '#000' : '#1E293B';
    // Glass tint derives from the active accent so custom themes recolor the bar
    const glassTint = hexToRgba(palette.primary, isDark ? 0.18 : 0.12);

    const bottomOffset =
        Platform.OS === 'ios'
            ? Math.max(insets.bottom, 20)
            : Math.max(insets.bottom + 12, 20);

    return (
        <View style={[styles.floatingContainer, { bottom: bottomOffset }]}>
            {/* Shadow lives on its own wrapper — overflow:'hidden' on the glass surface below
                would otherwise clip its own shadow away on iOS */}
            <View
                style={[
                    styles.shadowWrapper,
                    {
                        width,
                        shadowColor,
                        backgroundColor: palette.card
                    }
                ]}
            >
                {/* Glass pill shell — real UIVisualEffectView glass on iOS 26+, the previous
                    tinted look as a graceful fallback everywhere else */}
                <GlassView
                    onLayout={handleTrackLayout}
                    glassEffectStyle="regular"
                    tintColor={hasNativeGlass ? glassTint : undefined}
                    style={[
                        styles.pillTabBar,
                        { borderColor },
                        !hasNativeGlass && {
                            backgroundColor: hexToRgba(palette.card, 0.86)
                        },
                        containerStyle
                    ]}
                >
                    {/* ── Active liquid pill — true two-edge stretch, zero seam artifacts ── */}
                    {slotWidth > 0 && (
                        <Animated.View
                            pointerEvents="none"
                            style={[
                                styles.liquidPill,
                                { backgroundColor: activePillBg },
                                pillStyle
                            ]}
                        />
                    )}

                    {tabs.map((tab) => {
                        const route = state.routes.find((r: any) => r.name === tab.name);
                        const routeIndex = state.routes.findIndex((r: any) => r.name === tab.name);
                        const isFocused = routeIndex !== -1 && state.index === routeIndex;

                        const onPress = () => {
                            if (route) {
                                const event = navigation.emit({
                                    type: 'tabPress',
                                    target: route.key,
                                    canPreventDefault: true
                                });
                                if (!isFocused && !event.defaultPrevented) {
                                    navigation.navigate(tab.name);
                                }
                            } else {
                                navigation.navigate(tab.name);
                            }
                        };

                        return (
                            <TabItem
                                key={tab.name}
                                tab={tab}
                                isFocused={isFocused}
                                activeColor={activeColor}
                                inactiveColor={inactiveColor}
                                iconSize={iconSize}
                                showLabels={showLabels}
                                onPress={onPress}
                            />
                        );
                    })}
                </GlassView>
            </View>
        </View>
    );
}

const styles = StyleSheet.create({
    floatingContainer: {
        position: 'absolute',
        left: 0,
        right: 0,
        alignItems: 'center',
        zIndex: 50,
        pointerEvents: 'box-none'
    },
    shadowWrapper: {
        maxWidth: 240,
        borderRadius: 40,
        shadowOffset: { width: 0, height: 8 },
        shadowOpacity: 0.28,
        shadowRadius: 24,
        elevation: 18
    },
    pillTabBar: {
        width: '100%',
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-around',
        paddingVertical: 6,
        paddingHorizontal: PILL_HORIZONTAL_INSET,
        borderRadius: 40,
        borderWidth: 1,
        overflow: 'hidden'
    },
    // The liquid pill — absolutely positioned behind the icons, animated by Reanimated.
    liquidPill: {
        position: 'absolute',
        left: 0,
        top: 6,
        bottom: 6,
        borderRadius: 30,
        zIndex: 0
    },
    tabItemWrap: {
        flex: 1,
        alignItems: 'center',
        justifyContent: 'center',
        zIndex: 2
    },
    tabItem: {
        width: '100%',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 3,
        paddingVertical: 10,
        paddingHorizontal: 8,
        borderRadius: 30
    },
});
