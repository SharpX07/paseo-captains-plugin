// Adaptado de paseo-bots (MIT): client/chat/composer/ContextMeter.tsx
import { useCallback, useMemo, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { type ContextUsage, meterLines, meterTone, ringRotations } from "./context-model";
import type { Colors } from "./kit";

const SIZE = 16;
const STROKE = 2;
// Paseo's amber-500, the meter's warning colour.
const AMBER_500 = "#f59e0b";

const local = StyleSheet.create({
  slot: { width: 28, height: 28, alignItems: "center", justifyContent: "center" },
  anchor: { position: "relative" },
  ring: { width: SIZE, height: SIZE },
  track: {
    position: "absolute",
    top: 0,
    left: 0,
    width: SIZE,
    height: SIZE,
    borderRadius: SIZE / 2,
    borderWidth: STROKE,
  },
  rightHalf: {
    position: "absolute",
    top: 0,
    left: SIZE / 2,
    width: SIZE / 2,
    height: SIZE,
    overflow: "hidden",
  },
  leftHalf: {
    position: "absolute",
    top: 0,
    left: 0,
    width: SIZE / 2,
    height: SIZE,
    overflow: "hidden",
  },
});

function arc(color: string, rotation: number, offset: number) {
  return {
    position: "absolute" as const,
    top: 0,
    left: offset,
    width: SIZE,
    height: SIZE,
    borderRadius: SIZE / 2,
    borderWidth: STROKE,
    borderTopColor: color,
    borderRightColor: color,
    borderBottomColor: "transparent",
    borderLeftColor: "transparent",
    transform: [{ rotate: `${rotation}deg` }],
  };
}

function Ring({ percent, track, progress }: { percent: number; track: string; progress: string }) {
  const { right, left } = ringRotations(percent);
  const trackStyle = useMemo(
    () => StyleSheet.compose(local.track, { borderColor: track }),
    [track],
  );
  const rightArc = useMemo(() => arc(progress, right, -SIZE / 2), [progress, right]);
  const leftArc = useMemo(() => (left === null ? null : arc(progress, left, 0)), [progress, left]);
  return (
    <View pointerEvents="none" style={local.ring}>
      <View style={trackStyle} />
      {percent > 0 ? (
        <View style={local.rightHalf}>
          <View style={rightArc} />
        </View>
      ) : null}
      {leftArc ? (
        <View style={local.leftHalf}>
          <View style={leftArc} />
        </View>
      ) : null}
    </View>
  );
}

const sheets = new WeakMap<Colors, ReturnType<typeof buildStyles>>();
function meterStyles(colors: Colors) {
  let sheet = sheets.get(colors);
  if (!sheet) {
    sheet = buildStyles(colors);
    sheets.set(colors, sheet);
  }
  return sheet;
}

function buildStyles(c: Colors) {
  return StyleSheet.create({
    popover: {
      position: "absolute",
      bottom: 34,
      right: 0,
      width: 210,
      gap: 2,
      padding: 10,
      borderRadius: 10,
      borderWidth: 1,
      borderColor: c.border,
      backgroundColor: c.surface1,
    },
    first: { color: c.foreground, fontSize: 12 },
    line: { color: c.foregroundMuted, fontSize: 12 },
  });
}

function progressColor(colors: Colors, percent: number) {
  const tone = meterTone(percent);
  if (tone === "danger") return colors.statusDanger;
  return tone === "warning" ? AMBER_500 : colors.foregroundMuted;
}

// The Capitán's context window as a ring next to the composer controls. Hovering (desktop) or
// pressing (phone) shows the percent, the tokens and the session cost above it.
export function ContextMeter({ colors, usage }: { colors: Colors; usage: ContextUsage | null }) {
  const [hovered, setHovered] = useState(false);
  const [pinned, setPinned] = useState(false);
  const toggle = useCallback(() => setPinned((value) => !value), []);
  const enter = useCallback(() => setHovered(true), []);
  const leave = useCallback(() => setHovered(false), []);
  if (!usage) return null;
  const styles = meterStyles(colors);
  const lines = meterLines(usage);
  const open = hovered || pinned;
  return (
    <View style={local.anchor}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={lines[0]}
        onPress={toggle}
        onHoverIn={enter}
        onHoverOut={leave}
        style={local.slot}
      >
        <Ring
          percent={usage.percent}
          track={colors.border}
          progress={progressColor(colors, usage.percent)}
        />
      </Pressable>
      {open ? (
        <View style={styles.popover}>
          {lines.map((line, index) => (
            <Text key={line} style={index === 0 ? styles.first : styles.line}>
              {line}
            </Text>
          ))}
        </View>
      ) : null}
    </View>
  );
}
