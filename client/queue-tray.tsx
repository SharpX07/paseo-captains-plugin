import { Icon, useToast } from "@getpaseo/plugin/client/ui";
import { useCallback } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import type { Colors } from "./kit";
import { errorText } from "./overview";
import type { QueueRowView } from "./queue-model";
import { useQueue } from "./use-queue";

// Rows past this scroll, so a long queue never pushes the composer off the screen.
const MAX_HEIGHT = 168;

const sheets = new WeakMap<Colors, ReturnType<typeof buildStyles>>();
type Styles = ReturnType<typeof buildStyles>;

function trayStyles(colors: Colors) {
  let sheet = sheets.get(colors);
  if (!sheet) {
    sheet = buildStyles(colors);
    sheets.set(colors, sheet);
  }
  return sheet;
}

function buildStyles(c: Colors) {
  return StyleSheet.create({
    tray: { width: "100%", gap: 6, marginBottom: 8 },
    scroll: { maxHeight: MAX_HEIGHT, flexGrow: 0 },
    rows: { gap: 6 },
    status: { flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 14 },
    statusText: { color: c.foregroundMuted, fontSize: 12, lineHeight: 16, flexShrink: 1 },
    retry: { color: c.accent, fontSize: 12 },
    row: {
      flexDirection: "row",
      alignItems: "center",
      gap: 6,
      paddingVertical: 6,
      paddingLeft: 14,
      paddingRight: 6,
      borderRadius: 14,
      backgroundColor: c.surface1,
      borderWidth: 1,
      borderColor: c.border,
    },
    body: { flex: 1, minWidth: 0, gap: 2 },
    meta: { flexDirection: "row", alignItems: "center", gap: 4 },
    metaText: { color: c.foregroundMuted, fontSize: 12, flexShrink: 1 },
    preview: { color: c.foreground, fontSize: 14, lineHeight: 19 },
    actions: { flexDirection: "row", alignItems: "center", gap: 2 },
    action: {
      width: 30,
      height: 30,
      borderRadius: 15,
      alignItems: "center",
      justifyContent: "center",
    },
    dimmed: { opacity: 0.4 },
  });
}

function Action({
  styles,
  colors,
  icon,
  label,
  disabled,
  onPress,
}: {
  styles: Styles;
  colors: Colors;
  icon: string;
  label: string;
  disabled: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      disabled={disabled}
      onPress={onPress}
      style={styles.action}
    >
      <View style={disabled ? styles.dimmed : undefined}>
        <Icon name={icon} size={16} color={colors.foregroundMuted} />
      </View>
    </Pressable>
  );
}

function Meta({
  styles,
  colors,
  icon,
  text,
}: {
  styles: Styles;
  colors: Colors;
  icon: string;
  text: string;
}) {
  return (
    <View style={styles.meta}>
      <Icon name={icon} size={12} color={colors.foregroundMuted} />
      <Text style={styles.metaText} numberOfLines={1}>
        {text}
      </Text>
    </View>
  );
}

function filesLabel(files: readonly string[]) {
  return files.length === 1 ? files[0] : `${files.length} adjuntos`;
}

function QueueRow({
  styles,
  colors,
  row,
  onEdit,
  onSendNow,
  onCancel,
}: {
  styles: Styles;
  colors: Colors;
  row: QueueRowView;
  onEdit: (id: string) => void;
  onSendNow: (id: string) => void;
  onCancel: (id: string) => void;
}) {
  const edit = useCallback(() => onEdit(row.id), [onEdit, row.id]);
  const sendNow = useCallback(() => onSendNow(row.id), [onSendNow, row.id]);
  const cancel = useCallback(() => onCancel(row.id), [onCancel, row.id]);
  return (
    <View style={styles.row}>
      <View style={styles.body}>
        {row.label ? <Meta styles={styles} colors={colors} icon="Bot" text={row.label} /> : null}
        {row.preview ? (
          <Text style={styles.preview} numberOfLines={2} ellipsizeMode="tail">
            {row.preview}
          </Text>
        ) : null}
        {row.files.length > 0 ? (
          <Meta styles={styles} colors={colors} icon="Paperclip" text={filesLabel(row.files)} />
        ) : null}
      </View>
      <View style={styles.actions}>
        {row.canEdit ? (
          <Action
            styles={styles}
            colors={colors}
            icon="Pencil"
            label="Editar mensaje en cola"
            disabled={row.disabled}
            onPress={edit}
          />
        ) : null}
        <Action
          styles={styles}
          colors={colors}
          icon="ArrowUp"
          label="Enviar ahora el mensaje en cola"
          disabled={row.disabled}
          onPress={sendNow}
        />
        <Action
          styles={styles}
          colors={colors}
          icon="X"
          label="Quitar mensaje de la cola"
          disabled={row.disabled}
          onPress={cancel}
        />
      </View>
    </View>
  );
}

// The messages queued for the Capitán, above the composer, in the order they will go out. Mirrors
// Paseo's ComposerQueueTrack (packages/app/src/composer/queue/track.tsx): edit takes the text back
// into the draft, send now steers the running turn with it, and the cross removes it.
export function QueueTray({
  colors,
  agentId,
  onRestore,
}: {
  colors: Colors;
  agentId: string | null;
  /** Puts a withdrawn message's text back into the draft. */
  onRestore: (text: string) => void;
}) {
  const styles = trayStyles(colors);
  const toast = useToast();
  const { view, failed, retry, withdraw, promote } = useQueue(agentId);
  const fail = useCallback(
    (error: unknown) => toast.show(errorText(error), { variant: "error" }),
    [toast],
  );
  const alreadySending = useCallback(
    () => toast.show("El mensaje ya se está enviando.", { variant: "default" }),
    [toast],
  );
  const edit = useCallback(
    (id: string) => {
      withdraw(id)
        .then((text) => (text === null ? alreadySending() : onRestore(text)))
        .catch(fail);
    },
    [withdraw, onRestore, alreadySending, fail],
  );
  const cancel = useCallback(
    (id: string) => {
      withdraw(id)
        .then((text) => (text === null ? alreadySending() : undefined))
        .catch(fail);
    },
    [withdraw, alreadySending, fail],
  );
  const sendNow = useCallback(
    (id: string) => {
      promote(id)
        .then((promoted) => (promoted ? undefined : alreadySending()))
        .catch(fail);
    },
    [promote, alreadySending, fail],
  );
  if (view.rows.length === 0 && !failed) return null;
  return (
    <View style={styles.tray}>
      {failed ? (
        <View style={styles.status}>
          <Text style={styles.statusText}>No se pudo leer la cola.</Text>
          <Pressable accessibilityRole="button" onPress={retry}>
            <Text style={styles.retry}>Reintentar</Text>
          </Pressable>
        </View>
      ) : null}
      {view.notice ? (
        <View style={styles.status}>
          <Icon name="Pause" size={12} color={colors.foregroundMuted} />
          <Text style={styles.statusText}>{view.notice}</Text>
        </View>
      ) : null}
      <ScrollView style={styles.scroll} keyboardShouldPersistTaps="handled" nestedScrollEnabled>
        <View style={styles.rows} accessibilityLabel="Mensajes en cola">
          {view.rows.map((row) => (
            <QueueRow
              key={row.id}
              styles={styles}
              colors={colors}
              row={row}
              onEdit={edit}
              onSendNow={sendNow}
              onCancel={cancel}
            />
          ))}
        </View>
      </ScrollView>
    </View>
  );
}
