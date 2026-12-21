import { copyText, Icon, useToast } from "@getpaseo/plugin/client/ui";
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
import { Pressable, StyleSheet, type StyleProp, View, type ViewStyle } from "react-native";
import type { Colors } from "./kit";
import { errorText } from "./overview";
import { canSpeak, speak, stopSpeaking, useSpeaking } from "./speech";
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
    actions: { flexDirection: "row", alignSelf: "center" },
  });
}

/** A message the row's buttons act on. */
export interface RowMessage {
  rowKey: string;
  at: string;
  from: "miguel" | "captain";
  text: string;
}

/** Saving, quoting and reading aloud, for the open chat. Without it a row only copies. */
export interface MessageActions {
  /** The device voice the Capitán's replies are read with; null for the system's. */
  voice: string | null;
  isSaved(message: RowMessage): boolean;
  toggleSaved(message: RowMessage): void;
  quote(message: RowMessage): void;
}
export const MessageActionsContext = createContext<MessageActions | null>(null);

function ActionButton({
  colors,
  label,
  icon,
  active = false,
  shown,
  onPress,
}: {
  colors: Colors;
  label: string;
  icon: string;
  active?: boolean;
  shown: boolean;
  onPress: () => void;
}) {
  const styles = copyStyles(colors);
  return (
    <View style={shown ? styles.slot : StyleSheet.compose(styles.slot, styles.hidden)}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={label}
        onPress={onPress}
        style={styles.button}
      >
        <Icon name={icon} size={14} color={active ? colors.accent : colors.foregroundMuted} />
      </Pressable>
    </View>
  );
}

function CopyButton({ colors, text, shown }: { colors: Colors; text: string; shown: boolean }) {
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
    <ActionButton
      colors={colors}
      label={copied ? "Copiado" : "Copiar mensaje"}
      icon={copied ? "Check" : "Copy"}
      active={copied}
      shown={shown}
      onPress={copy}
    />
  );
}

function ReadButton({
  colors,
  message,
  voice,
  shown,
}: {
  colors: Colors;
  message: RowMessage;
  voice: string | null;
  shown: boolean;
}) {
  const speaking = useSpeaking(message.rowKey);
  const read = useCallback(() => {
    if (speaking) stopSpeaking();
    else speak(message.rowKey, message.text, voice);
  }, [speaking, message, voice]);
  return (
    <ActionButton
      colors={colors}
      label={speaking ? "Detener la lectura" : "Leer en voz alta"}
      icon={speaking ? "Square" : "Volume2"}
      active={speaking}
      shown={shown || speaking}
      onPress={read}
    />
  );
}

// A message row with its buttons beside the bubble, on the side facing the open space (left of
// Miguel's right-aligned bubbles, right of the Capitán's): copy, save and quote. The row is a plain
// View that tracks the pointer and each button is a separate Pressable inside it, so the buttons
// stay under the hover target (docs/hover.md). Touch screens cannot hover: there a «…» button shows
// them. A saved message keeps its bookmark visible.
export function CopyableRow({
  colors,
  message,
  style,
  children,
}: {
  colors: Colors;
  message: RowMessage;
  style: StyleProp<ViewStyle>;
  children: ReactNode;
}) {
  const styles = copyStyles(colors);
  const actions = useContext(MessageActionsContext);
  const [hovered, setHovered] = useState(false);
  const [touch] = useState(() => !hasFinePointer());
  const [expanded, setExpanded] = useState(false);
  const enter = useCallback(() => setHovered(true), []);
  const leave = useCallback(() => setHovered(false), []);
  const expand = useCallback(() => setExpanded((value) => !value), []);
  const toggleSaved = useCallback(() => actions?.toggleSaved(message), [actions, message]);
  const quote = useCallback(() => {
    actions?.quote(message);
    setExpanded(false);
  }, [actions, message]);
  // On a touch screen, hidden buttons would still take their room beside the bubble.
  const folded = touch && !expanded && actions !== null;
  const shown = touch || hovered;
  const saved = actions?.isSaved(message) ?? false;
  const savedButton = actions ? (
    <ActionButton
      colors={colors}
      label={saved ? "Quitar de guardados" : "Guardar mensaje"}
      icon={saved ? "BookmarkCheck" : "Bookmark"}
      active={saved}
      shown={shown || saved}
      onPress={toggleSaved}
    />
  ) : null;
  const buttons = (
    <View style={styles.actions}>
      {touch && actions ? (
        <ActionButton
          colors={colors}
          label="Acciones del mensaje"
          icon="Ellipsis"
          shown
          onPress={expand}
        />
      ) : null}
      {folded ? (
        saved && savedButton
      ) : (
        <>
          <CopyButton colors={colors} text={message.text} shown={shown} />
          {savedButton}
          {actions ? (
            <ActionButton
              colors={colors}
              label="Citar"
              icon="Quote"
              shown={shown}
              onPress={quote}
            />
          ) : null}
          {canSpeak && actions && message.from === "captain" ? (
            <ReadButton colors={colors} message={message} voice={actions.voice} shown={shown} />
          ) : null}
        </>
      )}
    </View>
  );
  const mine = message.from === "miguel";
  return (
    <View style={style} onPointerEnter={enter} onPointerLeave={leave}>
      {mine ? buttons : null}
      {children}
      {mine ? null : buttons}
    </View>
  );
}
