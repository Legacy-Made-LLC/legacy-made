export const PAYWALL_COLORS = {
  bg: "#FAF9F7",
  cream: "#F5F4F2",
  surface: "#FFFFFF",
  textPrimary: "#1A1A1A",
  textSecondary: "#6B6B6B",
  textTertiary: "#9B9B9B",
  textQuaternary: "rgba(26,26,26,0.28)",
  sage: "#8A9785",
  sagePressed: "#7D8A79",
  sageInk: "#4E594C",
  sageTint: "#EEF2EC",
  sageWash: "rgba(232,240,230,0.5)",
  surfaceQuiet: "#F0EEEB",
  grabber: "#D8D3CC",
  hairline: "#C9C5BF",
  line: "#E8E6E3",
  white: "#FFFFFF",
  error: "#A63D40",
} as const;

/**
 * Largest text scale in the paywall's fixed footer. It doesn't scroll, so
 * uncapped accessibility sizes would push Restore and Terms off small screens.
 */
export const FOOTER_MAX_FONT_SCALE = 1.3;
