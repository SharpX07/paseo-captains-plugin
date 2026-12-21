// Adaptado de paseo-bots (MIT): client/chat/Bookmarks.tsx
import { Icon, TextInput } from "@getpaseo/plugin/client/ui";
import { useCallback, useMemo, useState } from "react";
import { Platform, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { type Bookmark, bookmarkKey, searchBookmarks } from "../shared/bookmarks";
import type { Colors } from "./kit";

const sheets = new WeakMap<Colors, ReturnType<typeof buildStyles>>();
function panelStyles(colors: Colors) {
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
    panel: {
      maxHeight: 320,
      paddingHorizontal: 16,
      paddingVertical: 8,
      gap: 6,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: c.border,
    },
    top: { flexDirection: "row", alignItems: "center", gap: 6 },
    input: {
      flex: 1,
      minWidth: 0,
      height: 34,
      paddingHorizontal: 12,
      fontSize: 14,
      color: c.foreground,
      borderRadius: 18,
      borderWidth: 1,
      borderColor: c.border,
      backgroundColor: c.surface1,
      ...(Platform.OS === "web" ? WEB_NO_OUTLINE : null),
    },
    button: { width: 30, height: 30, alignItems: "center", justifyContent: "center" },
    row: { flexDirection: "row", alignItems: "center", gap: 6 },
    open: { flex: 1, minWidth: 0, paddingVertical: 6 },
    excerpt: { color: c.foreground, fontSize: 13 },
    meta: { color: c.foregroundMuted, fontSize: 11, marginTop: 2 },
    empty: { color: c.foregroundMuted, fontSize: 13, paddingVertical: 6 },
  });
}

function SavedRow({
  colors,
  bookmark,
  onOpen,
  onRemove,
}: {
  colors: Colors;
  bookmark: Bookmark;
  onOpen: (bookmark: Bookmark) => void;
  onRemove: (bookmark: Bookmark) => void;
}) {
  const styles = panelStyles(colors);
  const open = useCallback(() => onOpen(bookmark), [onOpen, bookmark]);
  const remove = useCallback(() => onRemove(bookmark), [onRemove, bookmark]);
  return (
    <View style={styles.row}>
      <Pressable accessibilityRole="button" onPress={open} style={styles.open}>
        <Text style={styles.excerpt} numberOfLines={2}>
          {bookmark.excerpt.replace(/\s+/g, " ")}
        </Text>
        <Text style={styles.meta}>
          {bookmark.from === "miguel" ? "Tú" : "El Capitán"} ·{" "}
          {new Date(bookmark.at).toLocaleString()}
        </Text>
      </Pressable>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Quitar de guardados"
        onPress={remove}
        style={styles.button}
      >
        <Icon name="X" size={14} color={colors.foregroundMuted} />
      </Pressable>
    </View>
  );
}

/** The Capitán's saved messages, newest first, with a search. Opening one finds it in the chat. */
export function BookmarksPanel({
  colors,
  captainId,
  entries,
  ready,
  onOpen,
  onRemove,
  onClose,
}: {
  colors: Colors;
  captainId: string;
  entries: readonly Bookmark[];
  ready: boolean;
  onOpen: (bookmark: Bookmark) => void;
  onRemove: (bookmark: Bookmark) => void;
  onClose: () => void;
}) {
  const styles = panelStyles(colors);
  const [query, setQuery] = useState("");
  const shown = useMemo(
    () => searchBookmarks(entries, captainId, query),
    [entries, captainId, query],
  );
  let note: string | null = null;
  if (!ready) note = "Cargando…";
  else if (shown.length === 0)
    note = query.trim()
      ? "Ningún guardado contiene ese texto."
      : "Sin mensajes guardados: guárdalos con el marcador del mensaje.";
  return (
    <View style={styles.panel}>
      <View style={styles.top}>
        <TextInput
          value={query}
          onChangeText={setQuery}
          placeholder="Buscar en guardados"
          accessibilityLabel="Buscar en guardados"
          style={styles.input}
        />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Cerrar guardados"
          onPress={onClose}
          style={styles.button}
        >
          <Icon name="X" size={16} color={colors.foregroundMuted} />
        </Pressable>
      </View>
      {note ? <Text style={styles.empty}>{note}</Text> : null}
      <ScrollView>
        {shown.map((bookmark) => (
          <SavedRow
            key={bookmarkKey(bookmark)}
            colors={colors}
            bookmark={bookmark}
            onOpen={onOpen}
            onRemove={onRemove}
          />
        ))}
      </ScrollView>
    </View>
  );
}
