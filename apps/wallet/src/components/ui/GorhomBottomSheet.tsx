import React, { useRef, useMemo, useCallback, useEffect } from 'react';
import {
  StyleSheet,
  Modal,
  StyleProp,
  ViewStyle,
  View,
  Pressable,
  ScrollView,
  Platform,
  useWindowDimensions
} from 'react-native';
import BottomSheet, {
  BottomSheetView,
  BottomSheetScrollView,
  BottomSheetBackdrop,
  BottomSheetBackdropProps
} from '@gorhom/bottom-sheet';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAppPalette, hexToRgba } from '../../lib/theme';
import { haptics } from '../../lib/haptics';
import { CardBackgroundPattern } from './CardBackgroundPattern';

interface GorhomBottomSheetProps {
  visible: boolean;
  onClose: () => void;
  children: React.ReactNode;
  /** Optional explicit snap points. Omit to auto-size dynamically to content height. */
  snapPoints?: string[];
  /** When false, pan-down and backdrop tap won't dismiss the sheet (forced flows). Default true. */
  dismissible?: boolean;
  /** Allow internal scrolling when content exceeds max height (90% of viewport). Default false. */
  scrollable?: boolean;
  /** Maximum height fraction of the viewport (0..1). Default 0.9. */
  maxHeightRatio?: number;
  contentContainerStyle?: StyleProp<ViewStyle>;
  keyboardBehavior?: 'extend' | 'fillParent' | 'interactive';
  keyboardBlurBehavior?: 'none' | 'restore';
  android_keyboardInputMode?: 'adjustPan' | 'adjustResize';
}

export const GorhomBottomSheet: React.FC<GorhomBottomSheetProps> = ({
  visible,
  onClose,
  children,
  snapPoints: customSnapPoints,
  dismissible = true,
  scrollable = false,
  maxHeightRatio = 0.9,
  contentContainerStyle,
  keyboardBehavior,
  keyboardBlurBehavior,
  android_keyboardInputMode
}) => {
  const palette = useAppPalette();
  const insets = useSafeAreaInsets();
  const { height: windowHeight } = useWindowDimensions();
  const isDark = palette.scheme === 'dark';
  const bottomSheetRef = useRef<BottomSheet>(null);
  const flattenedContentStyle = StyleSheet.flatten(contentContainerStyle) as ViewStyle | undefined;
  const basePaddingBottom =
    typeof flattenedContentStyle?.paddingBottom === 'number'
      ? flattenedContentStyle.paddingBottom
      : 24;
  const safePaddingBottom = Math.max(insets.bottom + 16, basePaddingBottom);
  const maxDynamicHeight = Math.round(windowHeight * maxHeightRatio);

  // Use dynamic content sizing by default; only use fixed snapPoints when explicitly provided
  const useDynamicSizing = !customSnapPoints || customSnapPoints.length === 0;
  const snapPoints = useMemo(() => customSnapPoints, [customSnapPoints]);

  useEffect(() => {
    if (Platform.OS === 'web') return;
    if (visible) {
      bottomSheetRef.current?.snapToIndex(0);
    } else {
      bottomSheetRef.current?.close();
    }
  }, [visible]);

  const handleSheetChanges = useCallback(
    (index: number) => {
      if (index === -1) {
        onClose();
      } else {
        haptics.tap();
      }
    },
    [onClose]
  );

  const renderBackdrop = useCallback(
    (props: BottomSheetBackdropProps) => (
      <BottomSheetBackdrop
        {...props}
        disappearsOnIndex={-1}
        appearsOnIndex={0}
        opacity={0.65}
        pressBehavior={dismissible ? 'close' : 'none'}
      />
    ),
    [dismissible]
  );

  if (!visible) return null;

  // Web: content-hugging bottom sheet that opens to the exact height of its children (capped at maxHeightRatio)
  if (Platform.OS === 'web') {
    const inner = scrollable ? (
      <ScrollView
        style={{ maxHeight: maxDynamicHeight - 36 }}
        contentContainerStyle={[
          styles.contentContainer,
          contentContainerStyle,
          { paddingBottom: safePaddingBottom }
        ]}
        showsVerticalScrollIndicator={false}
      >
        {children}
      </ScrollView>
    ) : (
      <View
        style={[
          styles.contentContainer,
          contentContainerStyle,
          { paddingBottom: safePaddingBottom }
        ]}
      >
        {children}
      </View>
    );

    return (
      <Modal
        visible={visible}
        transparent
        animationType="fade"
        onRequestClose={dismissible ? onClose : undefined}
        statusBarTranslucent
      >
        <View style={styles.webBackdrop}>
          <Pressable
            style={StyleSheet.absoluteFill}
            onPress={dismissible ? onClose : undefined}
          />
          <View
            style={[
              styles.webSheet,
              styles.backgroundStyle,
              {
                backgroundColor: palette.card,
                maxHeight: maxDynamicHeight
              }
            ]}
          >
            <CardBackgroundPattern
              glowColor={hexToRgba(palette.success, isDark ? 0.08 : 0.05)}
              isDarkOverride={isDark}
            />
            <View style={styles.webHandleWrap}>
              <View
                style={[
                  styles.indicatorStyle,
                  {
                    backgroundColor: isDark
                      ? hexToRgba(palette.text, 0.3)
                      : hexToRgba(palette.text, 0.25)
                  }
                ]}
              />
            </View>
            {inner}
          </View>
        </View>
      </Modal>
    );
  }

  return (
    <Modal
      visible={visible}
      transparent
      animationType="none"
      onRequestClose={dismissible ? onClose : undefined}
      statusBarTranslucent
    >
      <GestureHandlerRootView style={styles.modalRoot}>
        <BottomSheet
          ref={bottomSheetRef}
          index={0}
          enableDynamicSizing={useDynamicSizing}
          maxDynamicContentSize={maxDynamicHeight}
          snapPoints={useDynamicSizing ? undefined : snapPoints}
          enablePanDownToClose={dismissible}
          onChange={handleSheetChanges}
          backdropComponent={renderBackdrop}
          keyboardBehavior={keyboardBehavior}
          keyboardBlurBehavior={keyboardBlurBehavior}
          android_keyboardInputMode={android_keyboardInputMode}
          backgroundStyle={[
            styles.backgroundStyle,
            {
              backgroundColor: palette.card
            }
          ]}
          handleIndicatorStyle={[
            styles.indicatorStyle,
            { backgroundColor: isDark ? hexToRgba(palette.text, 0.3) : hexToRgba(palette.text, 0.25) }
          ]}
        >
          <CardBackgroundPattern
            glowColor={hexToRgba(palette.success, isDark ? 0.08 : 0.05)}
            isDarkOverride={isDark}
          />
          {scrollable ? (
            <BottomSheetScrollView
              contentContainerStyle={[
                styles.contentContainer,
                contentContainerStyle,
                { paddingBottom: safePaddingBottom }
              ]}
              showsVerticalScrollIndicator={false}
            >
              {children}
            </BottomSheetScrollView>
          ) : (
            <BottomSheetView
              style={[
                styles.contentContainer,
                contentContainerStyle,
                { paddingBottom: safePaddingBottom }
              ]}
            >
              {children}
            </BottomSheetView>
          )}
        </BottomSheet>
      </GestureHandlerRootView>
    </Modal>
  );
};

const styles = StyleSheet.create({
  modalRoot: {
    flex: 1
  },
  webBackdrop: {
    flex: 1,
    justifyContent: 'flex-end',
    backgroundColor: 'rgba(0,0,0,0.65)'
  },
  webSheet: {
    width: '100%',
    overflow: 'hidden'
  },
  webHandleWrap: {
    alignItems: 'center',
    paddingTop: 10,
    paddingBottom: 6
  },
  backgroundStyle: {
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    borderBottomWidth: 0,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: -8 },
    shadowOpacity: 0.3,
    shadowRadius: 20,
    elevation: 20
  },
  indicatorStyle: {
    width: 42,
    height: 5,
    borderRadius: 2.5
  },
  contentContainer: {
    paddingHorizontal: 20,
    paddingBottom: 24
  }
});
