import type { PluginScreenProps } from "@getpaseo/plugin/client";
import { TextInput } from "@getpaseo/plugin/client/ui";
import { type ReactNode, useCallback } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";

export type Colors = PluginScreenProps["theme"]["colors"];

// Styles depend on the theme only. One sheet per palette, built on first use.
const sheets = new WeakMap<Colors, ReturnType<typeof buildStyles>>();

export function stylesFor(colors: Colors) {
  let sheet = sheets.get(colors);
  if (!sheet) {
    sheet = buildStyles(colors);
    sheets.set(colors, sheet);
  }
  return sheet;
}

function buildStyles(c: Colors) {
  return StyleSheet.create({
    screen: { flex: 1, backgroundColor: c.surface0 },
    content: { padding: 24, gap: 20, maxWidth: 1080, width: "100%", alignSelf: "center" },
    contentCompact: { padding: 16, gap: 16 },
    stack: { gap: 12 },
    stackTight: { gap: 6 },
    row: { flexDirection: "row", alignItems: "center", gap: 8 },
    rowWrap: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 8 },
    rowBetween: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      gap: 12,
    },
    grow: { flex: 1, minWidth: 0 },
    grid: { flexDirection: "row", flexWrap: "wrap", gap: 12 },

    heading: { color: c.foreground, fontSize: 22, fontWeight: "700" },
    title: { color: c.foreground, fontSize: 15, fontWeight: "600" },
    body: { color: c.foreground, fontSize: 14, lineHeight: 20 },
    muted: { color: c.foregroundMuted, fontSize: 12 },
    mono: { color: c.foregroundMuted, fontSize: 12, fontFamily: "monospace" },
    sectionTitle: {
      color: c.foregroundMuted,
      fontSize: 11,
      fontWeight: "600",
      letterSpacing: 0.8,
      textTransform: "uppercase",
    },
    danger: { color: c.statusDanger, fontSize: 13 },
    link: { color: c.accent, fontSize: 13 },

    card: {
      padding: 16,
      borderRadius: 12,
      backgroundColor: c.surface1,
      borderWidth: 1,
      borderColor: c.border,
      gap: 10,
    },
    cardUrgent: {
      padding: 16,
      borderRadius: 12,
      backgroundColor: c.surface1,
      borderWidth: 1,
      borderColor: c.statusWarning,
      gap: 10,
    },
    callout: {
      padding: 10,
      borderRadius: 8,
      backgroundColor: c.surface2,
      gap: 4,
    },
    empty: {
      padding: 24,
      borderRadius: 12,
      borderWidth: 1,
      borderStyle: "dashed",
      borderColor: c.border,
      alignItems: "center",
      gap: 6,
    },

    button: {
      paddingVertical: 7,
      paddingHorizontal: 12,
      borderRadius: 8,
      backgroundColor: c.surface2,
      borderWidth: 1,
      borderColor: c.border,
    },
    buttonPrimary: {
      paddingVertical: 7,
      paddingHorizontal: 12,
      borderRadius: 8,
      backgroundColor: c.accent,
      borderWidth: 1,
      borderColor: c.accent,
    },
    buttonDisabled: { opacity: 0.5 },
    buttonText: { color: c.foreground, fontSize: 13, fontWeight: "500" },
    buttonTextPrimary: { color: c.accentForeground, fontSize: 13, fontWeight: "600" },

    segments: {
      flexDirection: "row",
      flexWrap: "wrap",
      alignSelf: "flex-start",
      padding: 3,
      gap: 2,
      borderRadius: 10,
      backgroundColor: c.surface1,
      borderWidth: 1,
      borderColor: c.border,
    },
    segment: {
      flexDirection: "row",
      alignItems: "center",
      gap: 6,
      paddingVertical: 6,
      paddingHorizontal: 12,
      borderRadius: 7,
    },
    segmentActive: {
      flexDirection: "row",
      alignItems: "center",
      gap: 6,
      paddingVertical: 6,
      paddingHorizontal: 12,
      borderRadius: 7,
      backgroundColor: c.surface2,
    },
    segmentText: { color: c.foregroundMuted, fontSize: 13, fontWeight: "500" },
    segmentTextActive: { color: c.foreground, fontSize: 13, fontWeight: "600" },

    badge: {
      minWidth: 18,
      height: 18,
      paddingHorizontal: 5,
      borderRadius: 9,
      backgroundColor: c.accent,
      alignItems: "center",
      justifyContent: "center",
    },
    badgeUrgent: {
      minWidth: 18,
      height: 18,
      paddingHorizontal: 5,
      borderRadius: 9,
      backgroundColor: c.statusWarning,
      alignItems: "center",
      justifyContent: "center",
    },
    badgeText: { color: c.accentForeground, fontSize: 11, fontWeight: "700" },

    chip: {
      flexDirection: "row",
      alignItems: "center",
      gap: 5,
      paddingVertical: 2,
      paddingHorizontal: 8,
      borderRadius: 999,
      backgroundColor: c.surface2,
    },
    chipText: { color: c.foregroundMuted, fontSize: 11, fontWeight: "500" },
    dot: { width: 7, height: 7, borderRadius: 4 },

    field: { gap: 4 },
    input: {
      color: c.foreground,
      backgroundColor: c.surface0,
      borderColor: c.border,
      borderWidth: 1,
      borderRadius: 8,
      paddingVertical: 8,
      paddingHorizontal: 10,
      fontSize: 14,
    },
    inputMultiline: {
      color: c.foreground,
      backgroundColor: c.surface0,
      borderColor: c.border,
      borderWidth: 1,
      borderRadius: 8,
      paddingVertical: 8,
      paddingHorizontal: 10,
      fontSize: 14,
      minHeight: 96,
      textAlignVertical: "top",
    },

    swatch: { padding: 4, borderRadius: 10, borderWidth: 2, borderColor: "transparent" },
    swatchActive: { padding: 4, borderRadius: 10, borderWidth: 2, borderColor: c.accent },
  });
}

export type Tone = "neutral" | "accent" | "success" | "warning" | "danger";

export function toneColor(colors: Colors, tone: Tone) {
  switch (tone) {
    case "accent":
      return colors.accent;
    case "success":
      return colors.statusSuccess;
    case "warning":
      return colors.statusWarning;
    case "danger":
      return colors.statusDanger;
    default:
      return colors.foregroundMuted;
  }
}

const dotStyles = new Map<string, { backgroundColor: string }>();
function dotColor(color: string) {
  let style = dotStyles.get(color);
  if (!style) {
    style = { backgroundColor: color };
    dotStyles.set(color, style);
  }
  return style;
}

export function Chip({ colors, label, tone }: { colors: Colors; label: string; tone?: Tone }) {
  const styles = stylesFor(colors);
  return (
    <View style={styles.chip}>
      {tone ? (
        <View style={StyleSheet.compose(styles.dot, dotColor(toneColor(colors, tone)))} />
      ) : null}
      <Text style={styles.chipText}>{label}</Text>
    </View>
  );
}

export function Badge({
  colors,
  count,
  urgent,
}: {
  colors: Colors;
  count: number;
  urgent?: boolean;
}) {
  const styles = stylesFor(colors);
  if (count <= 0) return null;
  return (
    <View style={urgent ? styles.badgeUrgent : styles.badge}>
      <Text style={styles.badgeText}>{count}</Text>
    </View>
  );
}

export function Card({
  colors,
  urgent,
  children,
}: {
  colors: Colors;
  urgent?: boolean;
  children: ReactNode;
}) {
  const styles = stylesFor(colors);
  return <View style={urgent ? styles.cardUrgent : styles.card}>{children}</View>;
}

export function Button({
  colors,
  label,
  onPress,
  primary,
  disabled,
}: {
  colors: Colors;
  label: string;
  onPress: () => void;
  primary?: boolean;
  disabled?: boolean;
}) {
  const styles = stylesFor(colors);
  const base = primary ? styles.buttonPrimary : styles.button;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      disabled={disabled}
      onPress={onPress}
      style={disabled ? StyleSheet.compose(base, styles.buttonDisabled) : base}
    >
      <Text style={primary ? styles.buttonTextPrimary : styles.buttonText}>{label}</Text>
    </Pressable>
  );
}

// A button that hands its value back, so lists of choices need no closure per item.
export function Choice<Value extends string>({
  colors,
  label,
  value,
  onChoose,
  primary,
  disabled,
}: {
  colors: Colors;
  label: string;
  value: Value;
  onChoose: (value: Value) => void;
  primary?: boolean;
  disabled?: boolean;
}) {
  const press = useCallback(() => onChoose(value), [onChoose, value]);
  return (
    <Button colors={colors} label={label} onPress={press} primary={primary} disabled={disabled} />
  );
}

export function Segment<Value extends string>({
  colors,
  label,
  value,
  active,
  count,
  urgent,
  onChoose,
}: {
  colors: Colors;
  label: string;
  value: Value;
  active: boolean;
  count?: number;
  urgent?: boolean;
  onChoose: (value: Value) => void;
}) {
  const styles = stylesFor(colors);
  const press = useCallback(() => onChoose(value), [onChoose, value]);
  return (
    <Pressable
      accessibilityRole="tab"
      accessibilityLabel={label}
      accessibilityState={active ? SELECTED : UNSELECTED}
      onPress={press}
      style={active ? styles.segmentActive : styles.segment}
    >
      <Text style={active ? styles.segmentTextActive : styles.segmentText}>{label}</Text>
      <Badge colors={colors} count={count ?? 0} urgent={urgent} />
    </Pressable>
  );
}

const SELECTED = { selected: true };
const UNSELECTED = { selected: false };

export function Field({
  colors,
  label,
  value,
  onChangeText,
  multiline,
  placeholder,
}: {
  colors: Colors;
  label: string;
  value: string;
  onChangeText: (text: string) => void;
  multiline?: boolean;
  placeholder?: string;
}) {
  const styles = stylesFor(colors);
  return (
    <View style={styles.field}>
      <Text style={styles.muted}>{label}</Text>
      <TextInput
        accessibilityLabel={label}
        value={value}
        onChangeText={onChangeText}
        multiline={multiline}
        placeholder={placeholder}
        placeholderTextColor={colors.foregroundMuted}
        style={multiline ? styles.inputMultiline : styles.input}
      />
    </View>
  );
}

export function Empty({ colors, title, hint }: { colors: Colors; title: string; hint?: string }) {
  const styles = stylesFor(colors);
  return (
    <View style={styles.empty}>
      <Text style={styles.title}>{title}</Text>
      {hint ? <Text style={styles.muted}>{hint}</Text> : null}
    </View>
  );
}

export function SectionTitle({ colors, children }: { colors: Colors; children: ReactNode }) {
  return <Text style={stylesFor(colors).sectionTitle}>{children}</Text>;
}
