// Adaptado de paseo-bots (MIT): client/chat/FindBar.tsx
import { Icon, TextInput } from "@getpaseo/plugin/client/ui";
import { useCallback, useEffect, useRef } from "react";
import {
  ActivityIndicator,
  type NativeSyntheticEvent,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  type TextInput as NativeTextInput,
  type TextInputKeyPressEventData,
  View,
} from "react-native";
import type { Colors } from "./kit";

const sheets = new WeakMap<Colors, ReturnType<typeof buildStyles>>();
function barStyles(colors: Colors) {
  let sheet = sheets.get(colors);
  if (!sheet) {
    sheet = buildStyles(colors);
    sheets.set(colors, sheet);
  }
  return sheet;
}

// react-native-web draws these through CSS, which the native style types do not list.
const WEB_NO_OUTLINE = { outlineStyle: "none", outlineWidth: 0 } as object;

function buildStyles(c: Colors) {
  return StyleSheet.create({
    bar: {
      paddingHorizontal: 16,
      paddingVertical: 8,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: c.border,
    },
    field: {
      flexDirection: "row",
      alignItems: "center",
      gap: 6,
      paddingLeft: 12,
      paddingRight: 4,
      borderRadius: 18,
      borderWidth: 1,
      borderColor: c.border,
      backgroundColor: c.surface1,
    },
    input: {
      flex: 1,
      minWidth: 0,
      height: 34,
      fontSize: 14,
      color: c.foreground,
      borderWidth: 0,
      backgroundColor: "transparent",
      ...(Platform.OS === "web" ? WEB_NO_OUTLINE : null),
    },
    position: { color: c.foregroundMuted, fontSize: 12 },
    button: { width: 30, height: 30, alignItems: "center", justifyContent: "center" },
  });
}

/**
 * Find in the Capitán's chat, like a browser's find bar. It starts at the newest match: Enter and
 * ↑ go to older ones (reading earlier pages when needed), Shift+Enter and ↓ to newer, Esc closes.
 */
export function FindBar({
  colors,
  query,
  position,
  busy,
  onQuery,
  onOlder,
  onNewer,
  onClose,
}: {
  colors: Colors;
  query: string;
  position: string;
  busy: boolean;
  onQuery: (text: string) => void;
  onOlder: () => void;
  onNewer: () => void;
  onClose: () => void;
}) {
  const styles = barStyles(colors);
  const input = useRef<NativeTextInput>(null);
  useEffect(() => input.current?.focus(), []);
  const onKeyPress = useCallback(
    (event: NativeSyntheticEvent<TextInputKeyPressEventData>) => {
      const native = event.nativeEvent as TextInputKeyPressEventData & { shiftKey?: boolean };
      if (native.key === "Escape") onClose();
      else if (native.key === "Enter") {
        event.preventDefault();
        if (native.shiftKey) onNewer();
        else onOlder();
      }
    },
    [onClose, onNewer, onOlder],
  );
  return (
    <View style={styles.bar}>
      <View style={styles.field}>
        <Icon name="Search" size={14} color={colors.foregroundMuted} />
        <TextInput
          ref={input}
          accessibilityLabel="Buscar en el chat"
          value={query}
          onChangeText={onQuery}
          onKeyPress={Platform.OS === "web" ? onKeyPress : undefined}
          onSubmitEditing={Platform.OS === "web" ? undefined : onOlder}
          blurOnSubmit={false}
          placeholder="Buscar en el chat"
          placeholderTextColor={colors.foregroundMuted}
          autoCapitalize="none"
          autoCorrect={false}
          returnKeyType="search"
          style={styles.input}
        />
        {busy ? <ActivityIndicator size="small" color={colors.foregroundMuted} /> : null}
        {!busy && position ? <Text style={styles.position}>{position}</Text> : null}
        <FindButton colors={colors} icon="ChevronUp" label="Anterior" onPress={onOlder} />
        <FindButton colors={colors} icon="ChevronDown" label="Siguiente" onPress={onNewer} />
        <FindButton colors={colors} icon="X" label="Cerrar la búsqueda" onPress={onClose} />
      </View>
    </View>
  );
}

function FindButton(props: { colors: Colors; icon: string; label: string; onPress: () => void }) {
  const { colors, icon, label, onPress } = props;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={barStyles(colors).button}
    >
      <Icon name={icon} size={16} color={colors.foregroundMuted} />
    </Pressable>
  );
}
