import type { PluginOpenScreenInput } from "@getpaseo/plugin/client";
import { useRpc } from "@getpaseo/plugin/client";
import { useToast } from "@getpaseo/plugin/client/ui";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useCallback, useMemo, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { AVATAR_COLORS, AVATAR_SHAPES, type Avatar, avatarFor } from "../shared/avatar";
import { createCaptainRpc, type Overview } from "../shared/rpc";
import { CaptainAvatar, lookFor, MOOD_LABELS } from "./character";
import {
  Badge,
  Button,
  Card,
  Chip,
  type Colors,
  Field,
  SectionTitle,
  stylesFor,
  type Tone,
} from "./kit";
import {
  type CaptainOverview,
  CLOSED_TICKET_STATUSES,
  errorText,
  OVERVIEW_KEY,
  pendingAsks,
  relativeTime,
  shortName,
} from "./overview";
import type { Navigation } from "./tickets";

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

const local = StyleSheet.create({
  captainCard: { flexGrow: 1, flexBasis: 300, maxWidth: 520 },
  hero: { alignItems: "center", justifyContent: "center", width: 64, height: 64 },
  stat: { gap: 2, minWidth: 64 },
  statValue: { fontSize: 18, fontWeight: "700" },
});

function Stat({ colors, label, value }: { colors: Colors; label: string; value: number }) {
  const styles = stylesFor(colors);
  const valueStyle = useMemo(
    () => StyleSheet.compose(local.statValue, { color: colors.foreground }),
    [colors.foreground],
  );
  return (
    <View style={local.stat}>
      <Text style={valueStyle}>{value}</Text>
      <Text style={styles.muted}>{label}</Text>
    </View>
  );
}

export function CaptainCard({
  colors,
  captain,
  data,
  navigation,
  openScreen,
}: {
  colors: Colors;
  captain: CaptainOverview;
  data: Overview;
  navigation: Navigation;
  openScreen: OpenScreen;
}) {
  const styles = stylesFor(colors);
  const look = lookFor(captain, data.asks);
  const asks = pendingAsks(data.asks, captain.id);
  const tickets = data.tickets.filter(
    (ticket) => ticket.captainId === captain.id && !CLOSED_TICKET_STATUSES.has(ticket.status),
  );
  const agentId = captain.agentId;
  const openChat = useCallback(() => {
    if (agentId) navigation?.openAgent({ agentId });
  }, [navigation, agentId]);
  const openDetail = useCallback(
    () => openScreen({ screenId: "captain", params: { id: captain.id } }),
    [openScreen, captain.id],
  );
  return (
    <View style={local.captainCard}>
      <Card colors={colors} urgent={asks.some((ask) => ask.urgent)}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Ver ${captain.id}`}
          onPress={openDetail}
        >
          <View style={styles.row}>
            <View style={local.hero}>
              <CaptainAvatar {...look} size={56} />
            </View>
            <View style={styles.grow}>
              <View style={styles.row}>
                <Text style={styles.heading} numberOfLines={1}>
                  {shortName(captain.id)}
                </Text>
                <Badge
                  colors={colors}
                  count={asks.length}
                  urgent={asks.some((ask) => ask.urgent)}
                />
              </View>
              <Text style={styles.muted} numberOfLines={1}>
                Dominio {captain.domain}
              </Text>
              <View style={styles.rowWrap}>
                <Chip
                  colors={colors}
                  label={MOOD_LABELS[look.state]}
                  tone={MOOD_TONES[look.state]}
                />
                {captain.wokenAt ? (
                  <Text style={styles.muted}>despertó {relativeTime(captain.wokenAt)}</Text>
                ) : null}
              </View>
            </View>
          </View>
        </Pressable>
        <View style={styles.row}>
          <Stat colors={colors} label="tickets" value={tickets.length} />
          <Stat colors={colors} label="Marineros" value={captain.marineros} />
          <Stat colors={colors} label="en el Buzón" value={asks.length} />
        </View>
        <View style={styles.row}>
          {navigation && agentId ? (
            <Button colors={colors} label="Abrir chat" primary onPress={openChat} />
          ) : null}
          <Button colors={colors} label="Detalle" onPress={openDetail} />
        </View>
      </Card>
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

function NewCaptain({ colors, onDone }: { colors: Colors; onDone: () => void }) {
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
    <Card colors={colors}>
      <View style={styles.row}>
        <CaptainAvatar shape={shown.shape} color={shown.color} state="listening" size={48} />
        <View style={styles.grow}>
          <Text style={styles.title}>Nuevo Capitán</Text>
          <Text style={styles.muted}>Gobierna un dominio y lanza a sus Marineros.</Text>
        </View>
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
    </Card>
  );
}

export function Captains({
  colors,
  data,
  navigation,
  openScreen,
}: {
  colors: Colors;
  data: Overview;
  navigation: Navigation;
  openScreen: OpenScreen;
}) {
  const styles = stylesFor(colors);
  const [composing, setComposing] = useState(data.captains.length === 0);
  const compose = useCallback(() => setComposing(true), []);
  const close = useCallback(() => setComposing(false), []);
  return (
    <View style={styles.stack}>
      <View style={styles.grid}>
        {data.captains.map((captain) => (
          <CaptainCard
            key={captain.id}
            colors={colors}
            captain={captain}
            data={data}
            navigation={navigation}
            openScreen={openScreen}
          />
        ))}
      </View>
      {composing ? (
        <NewCaptain colors={colors} onDone={close} />
      ) : (
        <View style={styles.row}>
          <Button colors={colors} label="Nuevo Capitán" onPress={compose} />
        </View>
      )}
    </View>
  );
}
