import { copyText, Icon, useToast } from "@getpaseo/plugin/client/ui";
import { type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import { Pressable, StyleSheet, type StyleProp, View, type ViewStyle } from "react-native";
import type { Colors } from "./kit";
import { errorText } from "./overview";
import { hasFinePointer } from "./web";

const COPIED_MS = 1_500;
const SLOT = 28;

const sheets = new WeakMap<Colors, ReturnType<typeof buildStyles>>();
function copyStyles(colors: Colors) {
  let sheet = sheets.get(colors);
  if (!sheet) {
    sheet = buildStyles(colors);
    sheets.set(colors, sheet);
  }
  return sheet;
}

function buildStyles(c: Colors) {
  return StyleSheet.create({
    // A fixed slot, so showing the button never moves the bubble or the hover target (docs/hover.md).
    slot: { width: SLOT, height: SLOT, alignSelf: "center" },
    hidden: { opacity: 0, pointerEvents: "none" },
    button: {
      width: SLOT,
      height: SLOT,
      borderRadius: SLOT / 2,
      alignItems: "center",
      justifyContent: "center",
    },
    icon: { color: c.foregroundMuted },
  });
}

function CopyButton({ colors, text, shown }: { colors: Colors; text: string; shown: boolean }) {
  const styles = copyStyles(colors);
  const toast = useToast();
  const [copied, setCopied] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );
  const copy = useCallback(async () => {
    try {
      await copyText(text);
    } catch (caught) {
      toast.error(`No se pudo copiar: ${errorText(caught)}`);
      return;
    }
    setCopied(true);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setCopied(false), COPIED_MS);
  }, [text, toast]);
  return (
    <View style={shown ? styles.slot : StyleSheet.compose(styles.slot, styles.hidden)}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={copied ? "Copiado" : "Copiar mensaje"}
        onPress={copy}
        style={styles.button}
      >
        <Icon
          name={copied ? "Check" : "Copy"}
          size={14}
          color={copied ? colors.accent : colors.foregroundMuted}
        />
      </Pressable>
    </View>
  );
}

// A message row with its copy button beside the bubble, on the side facing the open space (left of
// Miguel's right-aligned bubbles, right of the Capitán's). The row
// is a plain View that tracks the pointer and the button is a separate Pressable inside it, so the
// button stays under the hover target (docs/hover.md). Touch screens cannot hover: the button
// stays visible there.
export function CopyableRow({
  colors,
  text,
  mine,
  style,
  children,
}: {
  colors: Colors;
  text: string;
  mine: boolean;
  style: StyleProp<ViewStyle>;
  children: ReactNode;
}) {
  const [hovered, setHovered] = useState(false);
  const [alwaysShown] = useState(() => !hasFinePointer());
  const enter = useCallback(() => setHovered(true), []);
  const leave = useCallback(() => setHovered(false), []);
  const button = <CopyButton colors={colors} text={text} shown={hovered || alwaysShown} />;
  return (
    <View style={style} onPointerEnter={enter} onPointerLeave={leave}>
      {mine ? button : null}
      {children}
      {mine ? null : button}
    </View>
  );
}
