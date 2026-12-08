import {
  Text,
  type StyleProp,
  type TextProps,
  type TextStyle,
} from "react-native";

import { parseEmphasis } from "@/lib/paywall";

interface EmphasisTextProps extends TextProps {
  /** Copy with `*accent*` markup, from the offering or a built-in default. */
  text: string;
  /** Style for the accented runs, layered on the outer style. */
  emphasisStyle: StyleProp<TextStyle>;
}

/**
 * A headline whose `*marked*` words take the accent style (the serif
 * italic), so the dashboard can move the accent without an app release.
 * Renders one Text, so screen readers read it as one line.
 */
export function EmphasisText({
  text,
  emphasisStyle,
  ...textProps
}: EmphasisTextProps) {
  return (
    <Text {...textProps}>
      {parseEmphasis(text).map((segment, index) =>
        segment.emphasis ? (
          <Text key={index} style={emphasisStyle}>
            {segment.text}
          </Text>
        ) : (
          segment.text
        ),
      )}
    </Text>
  );
}
