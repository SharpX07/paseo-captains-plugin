import type { PluginOpenScreenInput } from "@getpaseo/plugin/client";
import { useRpc } from "@getpaseo/plugin/client";
import { useToast } from "@getpaseo/plugin/client/ui";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useCallback, useMemo, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { AVATAR_COLORS, AVATAR_SHAPES, type Avatar, avatarFor } from "../shared/avatar";
import { createCaptainRpc, type Overview } from "../shared/rpc";
import { plainPreview } from "./chat-model";
import { CaptainAvatar, type Look, lookFor, lookLabel } from "./character";
import {
  Badge,
  Button,
  Chip,
  type Colors,
  Field,
  IconButton,
  Panel,
  SectionTitle,
  stylesFor,
  type Tone,
} from "./kit";
import {
  type CaptainOverview,
  CLOSED_TICKET_STATUSES,
  errorText,
  isUnread,
  OVERVIEW_KEY,
  pendingAsks,
  relativeTime,
  shortName,
} from "./overview";

export type OpenScreen = (input: PluginOpenScreenInput) => void;

const MOOD_TONES: Record<string, Tone> = {
  working: "accent",
  listening: "accent",
  alert: "warning",
  notify: "accent",
  sad: "danger",
  idle: "success",
  sleeping: "neutral",
};

// A Capitán that waits on Miguel gets the attention tone, even when its status says it works.
export function lookTone(look: Look): Tone {
  return look.waiting ? "warning" : (MOOD_TONES[look.state] ?? "neutral");
}

const local = StyleSheet.create({
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingVertical: 12,
    paddingHorizontal: 16,
  },
  rowDivided: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingVertical: 12,
    paddingHorizontal: 16,
    borderTopWidth: 1,
  },
  pressable: { flex: 1, flexDirection: "row", alignItems: "center", gap: 12, minWidth: 0 },
  nameRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  unread: { width: 8, height: 8, borderRadius: 4 },
  actions: { flexDirection: "row", alignItems: "center", gap: 2 },
});

const tints = new Map<string, object>();
function tint(key: string, style: object) {
  let cached = tints.get(key);
  if (!cached) {
    cached = style;
    tints.set(key, cached);
  }
  return cached;
}

function captainLine(captain: CaptainOverview) {
  const last = captain.lastMessage;
  if (!last) return `Dominio ${captain.domain}`;
  return `${last.from === "miguel" ? "Tú: " : ""}${plainPreview(last.text)}`;
}

// One Capitán in the Puente's roster: who it is, what it is doing, its last word. The row opens
// its chat; the gear opens its settings.
export function CaptainRow({
  colors,
  captain,
  data,
  openScreen,
  first,
}: {
  colors: Colors;
  captain: CaptainOverview;
  data: Overview;
  openScreen: OpenScreen;
  first: boolean;
}) {
  const styles = stylesFor(colors);
  const [hovered, setHovered] = useState(false);
  const enter = useCallback(() => setHovered(true), []);
  const leave = useCallback(() => setHovered(false), []);
  const look = lookFor(captain, data.asks);
  const asks = pendingAsks(data.asks, captain.id);
  const tickets = data.tickets.filter(
    (ticket) => ticket.captainId === captain.id && !CLOSED_TICKET_STATUSES.has(ticket.status),
  ).length;
  const working = data.marineros.filter(
    (marinero) =>
      marinero.captainId === captain.id && marinero.status === "trabajando" && !marinero.archivedAt,
  ).length;
  const unread = isUnread(captain);
  const openChat = useCallback(
    () => openScreen({ screenId: "chat", params: { id: captain.id } }),
    [openScreen, captain.id],
  );
  const openSettings = useCallback(
    () => openScreen({ screenId: "captain", params: { id: captain.id, tab: "ajustes" } }),
    [openScreen, captain.id],
  );
  const base = first
    ? local.row
    : StyleSheet.compose(
        local.rowDivided,
        tint(`b${colors.border}`, { borderTopColor: colors.border }),
      );
  const rowStyle = hovered
    ? StyleSheet.compose(base, tint(`h${colors.surface2}`, { backgroundColor: colors.surface2 }))
    : base;
  const facts = [
    tickets > 0 ? `${tickets} tickets` : null,
    working > 0 ? `${working} Marineros trabajando` : null,
    captain.wokenAt ? `despertó ${relativeTime(captain.wokenAt)}` : null,
  ].filter(Boolean);
  return (
    <View style={rowStyle} onPointerEnter={enter} onPointerLeave={leave}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Chat con ${captain.id}${unread ? ", mensaje sin leer" : ""}`}
        onPress={openChat}
        style={local.pressable}
      >
        <CaptainAvatar {...look} size={44} />
        <View style={styles.grow}>
          <View style={local.nameRow}>
            <Text style={styles.title} numberOfLines={1}>
              {shortName(captain.id)}
            </Text>
            <Chip colors={colors} label={lookLabel(look)} tone={lookTone(look)} />
            {unread ? (
              <View
                style={StyleSheet.compose(
                  local.unread,
                  tint(`u${colors.accent}`, { backgroundColor: colors.accent }),
                )}
              />
            ) : null}
          </View>
          <Text style={unread ? styles.body : styles.muted} numberOfLines={1}>
            {captainLine(captain)}
          </Text>
          {facts.length > 0 ? (
            <Text style={styles.muted} numberOfLines={1}>
              {facts.join(" · ")}
            </Text>
          ) : null}
        </View>
      </Pressable>
      <Badge colors={colors} count={asks.length} urgent={asks.some((ask) => ask.urgent)} />
      <View style={local.actions}>
        <IconButton
          colors={colors}
          icon="MessageCircle"
          label={`Chat con ${captain.id}`}
          onPress={openChat}
        />
        <IconButton
          colors={colors}
          icon="Settings2"
          label={`Configurar ${captain.id}`}
          onPress={openSettings}
        />
      </View>
    </View>
  );
}

function Swatch({
  colors,
  avatar,
  active,
  onChoose,
  label,
}: {
  colors: Colors;
  avatar: Avatar;
  active: boolean;
  onChoose: (avatar: Avatar) => void;
  label: string;
}) {
  const styles = stylesFor(colors);
  const press = useCallback(() => onChoose(avatar), [onChoose, avatar]);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={press}
      style={active ? styles.swatchActive : styles.swatch}
    >
      <CaptainAvatar shape={avatar.shape} color={avatar.color} state="idle" size={28} />
    </Pressable>
  );
}

// Shapes in the chosen color, then colors in the chosen shape.
export function AvatarPicker({
  colors,
  value,
  onChange,
}: {
  colors: Colors;
  value: Avatar;
  onChange: (avatar: Avatar) => void;
}) {
  const styles = stylesFor(colors);
  const shapes = useMemo(
    () => AVATAR_SHAPES.map((shape) => ({ shape, color: value.color })),
    [value.color],
  );
  const palette = useMemo(
    () => AVATAR_COLORS.map((color) => ({ shape: value.shape, color })),
    [value.shape],
  );
  return (
    <View style={styles.stackTight}>
      <SectionTitle colors={colors}>Forma</SectionTitle>
      <View style={styles.rowWrap}>
        {shapes.map((avatar) => (
          <Swatch
            key={avatar.shape}
            colors={colors}
            avatar={avatar}
            active={avatar.shape === value.shape}
            onChoose={onChange}
            label={`Forma ${avatar.shape}`}
          />
        ))}
      </View>
      <SectionTitle colors={colors}>Color</SectionTitle>
      <View style={styles.rowWrap}>
        {palette.map((avatar) => (
          <Swatch
            key={avatar.color}
            colors={colors}
            avatar={avatar}
            active={avatar.color === value.color}
            onChoose={onChange}
            label={`Color ${avatar.color}`}
          />
        ))}
      </View>
    </View>
  );
}

export function NewCaptain({ colors, onDone }: { colors: Colors; onDone: () => void }) {
  const styles = stylesFor(colors);
  const create = useRpc(createCaptainRpc);
  const queryClient = useQueryClient();
  const toast = useToast();
  const [id, setId] = useState("");
  const [domain, setDomain] = useState("");
  const [repo, setRepo] = useState("");
  const [avatar, setAvatar] = useState<Avatar | null>(null);
  // Until Miguel picks one, the preview follows the name: the character it would get anyway.
  const shown = avatar ?? avatarFor({ id: id.trim() || "capitan" });
  const { mutate, isPending } = useMutation({
    mutationFn: () =>
      create({
        id,
        domain,
        repo,
        ...(avatar ? { avatarShape: avatar.shape, avatarColor: avatar.color } : {}),
      }),
    onSuccess: (captain) => {
      toast.show(`Capitán ${captain.id} listo`, { variant: "success" });
      onDone();
      return queryClient.invalidateQueries({ queryKey: OVERVIEW_KEY });
    },
    onError: (error) => toast.show(errorText(error), { variant: "error" }),
  });
  const submit = useCallback(() => mutate(), [mutate]);
  return (
    <Panel colors={colors} title="Nuevo Capitán">
      <View style={styles.row}>
        <CaptainAvatar shape={shown.shape} color={shown.color} state="listening" size={56} />
        <Text style={StyleSheet.compose(styles.muted, styles.grow)}>
          Gobierna un dominio: recibe sus tickets, lanza Marineros y te consulta en el Buzón.
        </Text>
      </View>
      <Field
        colors={colors}
        label="Nombre"
        value={id}
        onChangeText={setId}
        placeholder="capitan-pagos"
      />
      <Field
        colors={colors}
        label="Dominio"
        value={domain}
        onChangeText={setDomain}
        placeholder="pagos"
      />
      <Field
        colors={colors}
        label="Repo"
        value={repo}
        onChangeText={setRepo}
        placeholder="/ruta/al/repo"
      />
      <AvatarPicker colors={colors} value={shown} onChange={setAvatar} />
      <View style={styles.row}>
        <Button
          colors={colors}
          label="Dar de alta"
          primary
          disabled={isPending || !id.trim() || !domain.trim() || !repo.trim()}
          onPress={submit}
        />
        <Button colors={colors} label="Cancelar" onPress={onDone} />
      </View>
    </Panel>
  );
}
