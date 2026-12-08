import { type ReactNode, useCallback, useRef } from "react";
import {
  type LayoutChangeEvent,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  ScrollView,
  type StyleProp,
  StyleSheet,
  View,
  type ViewStyle,
} from "react-native";
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";
import Svg, { Defs, LinearGradient, Rect, Stop } from "react-native-svg";

import { PAYWALL_COLORS } from "./tokens";

/** Content within this many points of the bottom counts as fully scrolled. */
const END_TOLERANCE = 4;
const FADE_HEIGHT = 28;

interface PaywallScrollProps {
  children: ReactNode;
  contentContainerStyle?: StyleProp<ViewStyle>;
}

/**
 * The paywall's scrolling upper section. While more content sits below the
 * fold, a soft fade and a hairline mark the edge above the fixed footer, so
 * it's clear the section scrolls even when a row happens to end right at
 * the cut. Both disappear once the person reaches the end.
 */
export function PaywallScroll({
  children,
  contentContainerStyle,
}: PaywallScrollProps) {
  const scrollRef = useRef<ScrollView>(null);
  const viewportHeight = useRef(0);
  const contentHeight = useRef(0);
  const offsetY = useRef(0);
  const moreBelow = useRef(false);
  const flashed = useRef(false);
  const cueOpacity = useSharedValue(0);

  // Show the cue only while content remains below the visible area.
  const updateCue = useCallback(() => {
    if (viewportHeight.current === 0 || contentHeight.current === 0) return;
    const remaining =
      contentHeight.current - viewportHeight.current - offsetY.current;
    const next = remaining > END_TOLERANCE;
    if (next === moreBelow.current) return;
    moreBelow.current = next;
    cueOpacity.value = withTiming(next ? 1 : 0, { duration: 180 });
    // Flash the system scroll bar once, the first time we know it scrolls.
    if (next && !flashed.current) {
      flashed.current = true;
      scrollRef.current?.flashScrollIndicators();
    }
  }, [cueOpacity]);

  const handleLayout = useCallback(
    (event: LayoutChangeEvent) => {
      viewportHeight.current = event.nativeEvent.layout.height;
      updateCue();
    },
    [updateCue],
  );

  const handleContentSizeChange = useCallback(
    (_width: number, height: number) => {
      contentHeight.current = height;
      updateCue();
    },
    [updateCue],
  );

  const handleScroll = useCallback(
    (event: NativeSyntheticEvent<NativeScrollEvent>) => {
      offsetY.current = event.nativeEvent.contentOffset.y;
      updateCue();
    },
    [updateCue],
  );

  const cueStyle = useAnimatedStyle(() => ({ opacity: cueOpacity.value }));

  return (
    <View style={styles.container}>
      <ScrollView
        ref={scrollRef}
        style={styles.scroll}
        contentContainerStyle={contentContainerStyle}
        onLayout={handleLayout}
        onContentSizeChange={handleContentSizeChange}
        onScroll={handleScroll}
        scrollEventThrottle={32}
      >
        {children}
      </ScrollView>

      <Animated.View
        pointerEvents="none"
        style={[styles.cue, cueStyle]}
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
      >
        <Svg width="100%" height={FADE_HEIGHT}>
          <Defs>
            <LinearGradient id="paywallScrollFade" x1="0" y1="0" x2="0" y2="1">
              <Stop offset="0" stopColor={PAYWALL_COLORS.bg} stopOpacity={0} />
              <Stop offset="1" stopColor={PAYWALL_COLORS.bg} stopOpacity={1} />
            </LinearGradient>
          </Defs>
          <Rect
            width="100%"
            height={FADE_HEIGHT}
            fill="url(#paywallScrollFade)"
          />
        </Svg>
        <View style={styles.hairline} />
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  scroll: {
    flex: 1,
  },
  cue: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
  },
  hairline: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: PAYWALL_COLORS.hairline,
  },
});
