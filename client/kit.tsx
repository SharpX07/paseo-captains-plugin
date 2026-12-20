import type { PluginScreenProps } from "@getpaseo/plugin/client";
import { Icon, TextInput } from "@getpaseo/plugin/client/ui";
import { type ReactNode, useCallback, useState } from "react";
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

    tiles: { flexDirection: "row", flexWrap: "wrap", gap: 12 },
    tile: {
      flexGrow: 1,
      flexBasis: 150,
      padding: 14,
      borderRadius: 12,
      backgroundColor: c.surface1,
      borderWidth: 1,
      borderColor: c.border,
      gap: 4,
    },
    tileTop: { flexDirection: "row", alignItems: "center", gap: 6 },
    tileLabel: { color: c.foregroundMuted, fontSize: 12, fontWeight: "500" },
    tileValue: { color: c.foreground, fontSize: 24, fontWeight: "700", letterSpacing: -0.3 },
    tileHint: { color: c.foregroundMuted, fontSize: 11 },

    meterTrack: { height: 6, borderRadius: 3, overflow: "hidden", backgroundColor: c.surface2 },
    meterFill: { height: 6, borderRadius: 3 },

    iconButton: {
      width: 32,
      height: 32,
      borderRadius: 8,
      alignItems: "center",
      justifyContent: "center",
    },
    iconButtonHover: {
      width: 32,
      height: 32,
      borderRadius: 8,
      alignItems: "center",
      justifyContent: "center",
      backgroundColor: c.surface2,
    },

    panel: {
      borderRadius: 12,
      backgroundColor: c.surface1,
      borderWidth: 1,
      borderColor: c.border,
      overflow: "hidden",
    },
    panelHeader: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      gap: 12,
      paddingVertical: 12,
      paddingHorizontal: 16,
      borderBottomWidth: 1,
      borderBottomColor: c.border,
    },
    panelBody: { padding: 16, gap: 12 },
    listRow: {
      flexDirection: "row",
      alignItems: "center",
      gap: 12,
      paddingVertical: 10,
      paddingHorizontal: 16,
      borderTopWidth: 1,
      borderTopColor: c.border,
    },
    listRowFirst: {
      flexDirection: "row",
      alignItems: "center",
      gap: 12,
      paddingVertical: 10,
      paddingHorizontal: 16,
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

// A headline number: the label on top, the value large, an optional hint below.
export function Tile({
  colors,
  label,
  value,
  hint,
  icon,
  tone,
}: {
  colors: Colors;
  label: string;
  value: string;
  hint?: string;
  icon?: string;
  tone?: Tone;
}) {
  const styles = stylesFor(colors);
  return (
    <View style={styles.tile}>
      <View style={styles.tileTop}>
        {icon ? (
          <Icon
            name={icon}
            size={14}
            color={tone ? toneColor(colors, tone) : colors.foregroundMuted}
          />
        ) : null}
        <Text style={styles.tileLabel} numberOfLines={1}>
          {label}
        </Text>
      </View>
      <Text style={styles.tileValue} numberOfLines={1}>
        {value}
      </Text>
      {hint ? (
        <Text style={styles.tileHint} numberOfLines={2}>
          {hint}
        </Text>
      ) : null}
    </View>
  );
}

const fillStyles = new Map<string, { width: `${number}%`; backgroundColor: string }>();
function fillFor(percent: number, color: string) {
  const key = `${percent}:${color}`;
  let style = fillStyles.get(key);
  if (!style) {
    style = { width: `${percent}%`, backgroundColor: color };
    fillStyles.set(key, style);
  }
  return style;
}

// A thin bar filled to `ratio` (0..1).
export function Meter({ colors, ratio, tone }: { colors: Colors; ratio: number; tone?: Tone }) {
  const styles = stylesFor(colors);
  const percent = Math.round(Math.max(0, Math.min(1, ratio)) * 100);
  const fill = StyleSheet.compose(
    styles.meterFill,
    fillFor(percent, toneColor(colors, tone ?? "accent")),
  );
  return (
    <View style={styles.meterTrack}>
      <View style={fill} />
    </View>
  );
}

export function IconButton({
  colors,
  icon,
  label,
  onPress,
}: {
  colors: Colors;
  icon: string;
  label: string;
  onPress: () => void;
}) {
  const styles = stylesFor(colors);
  const [hovered, setHovered] = useState(false);
  const enter = useCallback(() => setHovered(true), []);
  const leave = useCallback(() => setHovered(false), []);
  return (
    <View onPointerEnter={enter} onPointerLeave={leave}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={label}
        onPress={onPress}
        style={hovered ? styles.iconButtonHover : styles.iconButton}
      >
        <Icon name={icon} size={16} color={hovered ? colors.foreground : colors.foregroundMuted} />
      </Pressable>
    </View>
  );
}

// A bordered block with a title row and a body, for dashboard sections. The optional action is a
// plain button at the end of the title row.
export function Panel({
  colors,
  title,
  actionLabel,
  onAction,
  children,
  flush,
}: {
  colors: Colors;
  title: string;
  actionLabel?: string;
  onAction?: () => void;
  children: ReactNode;
  // True when the children are list rows that bring their own padding.
  flush?: boolean;
}) {
  const styles = stylesFor(colors);
  return (
    <View style={styles.panel}>
      <View style={styles.panelHeader}>
        <Text style={styles.title}>{title}</Text>
        {actionLabel && onAction ? (
          <Button colors={colors} label={actionLabel} onPress={onAction} />
        ) : null}
      </View>
      {flush ? children : <View style={styles.panelBody}>{children}</View>}
    </View>
  );
}
