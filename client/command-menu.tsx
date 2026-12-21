import { Icon } from "@getpaseo/plugin/client/ui";
import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  type LayoutChangeEvent,
  Pressable,
  type PressableStateCallbackType,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import type { MenuEntry } from "./command-model";
import type { TokenTrigger } from "./prompt-token";
import type { Colors } from "./kit";
import type { CommandMenu as Menu, MenuStatus } from "./use-command-menu";

// The `/` command list and the `@` file list above the composer. Replicates Paseo's `Autocomplete`
// (packages/app/src/components/ui/autocomplete.tsx). It sits in the flow over the input, so it
// needs no popover or portal.

const ROW_HEIGHT = 36;
const PADDING = 4;
const MAX_HEIGHT = 220;

const STATUS_TEXT = {
  "/": {
    loading: "Cargando comandos…",
    empty: "Sin comandos que coincidan",
    error: "No se pudieron cargar los comandos",
  },
  "@": {
    loading: "Buscando archivos…",
    empty: "Sin archivos que coincidan",
    error: "No se pudo buscar archivos",
  },
} as const;

type Styles = ReturnType<typeof buildStyles>;

function buildStyles(c: Colors) {
  return StyleSheet.create({
    box: {
      width: "100%",
      marginBottom: 8,
      borderRadius: 12,
      borderWidth: 1,
      borderColor: c.border,
      backgroundColor: c.surface1,
      overflow: "hidden",
    },
    list: { flexGrow: 0, maxHeight: MAX_HEIGHT },
    rows: { paddingVertical: PADDING },
    row: {
      flexDirection: "row",
      alignItems: "center",
      gap: 8,
      height: ROW_HEIGHT,
      paddingHorizontal: 12,
    },
    rowActive: { backgroundColor: c.surface2 },
    name: { color: c.foreground, fontSize: 14, flexShrink: 0, maxWidth: "60%" },
    path: { color: c.foreground, fontSize: 14, flex: 1, minWidth: 0 },
    hint: { color: c.foregroundMuted, fontSize: 12, fontFamily: "monospace", maxWidth: "30%" },
    description: { color: c.foregroundMuted, fontSize: 13, flex: 1, minWidth: 0 },
    tag: { color: c.foregroundMuted, fontSize: 11 },
    status: { flexDirection: "row", alignItems: "center", gap: 8, minHeight: 40, padding: 12 },
    statusText: { color: c.foregroundMuted, fontSize: 13, flexShrink: 1, flex: 1 },
    more: { color: c.foregroundMuted, fontSize: 12, paddingHorizontal: 12, paddingTop: 8 },
    retry: { color: c.accent, fontSize: 13 },
  });
}

interface RowProps {
  styles: Styles;
  colors: Colors;
  entry: MenuEntry;
  active: boolean;
  onPick: (entry: MenuEntry) => void;
}

const EntryRow = memo(function EntryRow({ styles, colors, entry, active, onPick }: RowProps) {
  const press = useCallback(() => onPick(entry), [onPick, entry]);
  const style = useCallback(
    ({ hovered = false, pressed }: PressableStateCallbackType & { hovered?: boolean }) => [
      styles.row,
      (hovered || pressed || active) && styles.rowActive,
    ],
    [styles, active],
  );
  return (
    <Pressable accessibilityRole="button" onPress={press} style={style}>
      <Icon name={entry.icon} size={14} color={colors.foregroundMuted} />
      <Text style={entry.description ? styles.name : styles.path} numberOfLines={1}>
        {entry.label}
      </Text>
      {entry.hint ? (
        <Text style={styles.hint} numberOfLines={1}>
          {entry.hint}
        </Text>
      ) : null}
      {entry.description ? (
        <Text style={styles.description} numberOfLines={1}>
          {entry.description}
        </Text>
      ) : null}
      {entry.tag ? <Text style={styles.tag}>{entry.tag}</Text> : null}
    </Pressable>
  );
});

function StatusRow({
  styles,
  trigger,
  status,
  onRetry,
}: {
  styles: Styles;
  trigger: TokenTrigger;
  status: MenuStatus;
  onRetry: () => void;
}) {
  return (
    <View style={styles.status}>
      <Text style={styles.statusText} numberOfLines={2}>
        {STATUS_TEXT[trigger][status]}
      </Text>
      {status === "error" ? (
        <Pressable accessibilityRole="button" onPress={onRetry}>
          <Text style={styles.retry}>Reintentar</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

// The selected row centred in the window; the best match (last) rests against the composer.
// A target past either end is clamped by the scroll view.
function scrollTarget(selected: number, count: number, view: number): number {
  if (selected === count - 1) return count * ROW_HEIGHT + 2 * PADDING;
  return Math.max(0, PADDING + (selected + 0.5) * ROW_HEIGHT - view / 2);
}

function RowList({
  styles,
  colors,
  rows,
  selected,
  onPick,
}: Omit<RowProps, "entry" | "active"> & { rows: readonly MenuEntry[]; selected: number }) {
  const list = useRef<ScrollView>(null);
  const [view, setView] = useState(0);
  const onLayout = useCallback(
    (event: LayoutChangeEvent) => setView(event.nativeEvent.layout.height),
    [],
  );
  useEffect(() => {
    if (view === 0 || selected < 0) return;
    list.current?.scrollTo({ y: scrollTarget(selected, rows.length, view), animated: false });
  }, [rows.length, selected, view]);
  return (
    <ScrollView
      ref={list}
      style={styles.list}
      contentContainerStyle={styles.rows}
      keyboardShouldPersistTaps="always"
      onLayout={onLayout}
    >
      {rows.map((entry, index) => (
        <EntryRow
          key={entry.id}
          styles={styles}
          colors={colors}
          entry={entry}
          active={index === selected}
          onPick={onPick}
        />
      ))}
    </ScrollView>
  );
}

export function CommandMenu({ colors, menu }: { colors: Colors; menu: Menu }) {
  const styles = useMemo(() => buildStyles(colors), [colors]);
  const { open, trigger, rows, hidden, selected, status } = menu;
  if (!open) return null;
  return (
    <View style={styles.box}>
      {hidden > 0 ? (
        <Text style={styles.more}>{`y ${hidden} más, sigue escribiendo para filtrar`}</Text>
      ) : null}
      {status && rows.length === 0 ? (
        <StatusRow styles={styles} trigger={trigger} status={status} onRetry={menu.retry} />
      ) : (
        <RowList
          styles={styles}
          colors={colors}
          rows={rows}
          selected={selected}
          onPick={menu.pick}
        />
      )}
    </View>
  );
}
