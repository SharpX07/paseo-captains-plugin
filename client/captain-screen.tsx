import type { PluginScreenProps } from "@getpaseo/plugin/client";
import { useRpc } from "@getpaseo/plugin/client";
import { useToast } from "@getpaseo/plugin/client/ui";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useCallback, useState } from "react";
import { ScrollView, StyleSheet, Text, View } from "react-native";
import { type Avatar, avatarFor } from "../shared/avatar";
import { type Overview, updateCaptainAvatarRpc } from "../shared/rpc";
import { Buzon } from "./buzon";
import { AvatarPicker, type OpenScreen } from "./captains";
import { CaptainAvatar, lookFor, MOOD_LABELS } from "./character";
import { Button, Card, Chip, type Colors, Empty, SectionTitle, stylesFor } from "./kit";
import {
  type CaptainOverview,
  CLOSED_TICKET_STATUSES,
  errorText,
  OVERVIEW_KEY,
  pendingAsks,
  relativeTime,
  shortName,
  useOverview,
} from "./overview";
import { MarineroRow, TicketCard } from "./tickets";

const local = StyleSheet.create({
  hero: { flexDirection: "row", alignItems: "center", gap: 20, flexWrap: "wrap" },
  heroCompact: { flexDirection: "column", alignItems: "flex-start", gap: 12 },
  avatar: { width: 112, height: 112, alignItems: "center", justifyContent: "center" },
});

function AvatarEditor({
  colors,
  captain,
  onDone,
}: {
  colors: Colors;
  captain: CaptainOverview;
  onDone: () => void;
}) {
  const styles = stylesFor(colors);
  const update = useRpc(updateCaptainAvatarRpc);
  const queryClient = useQueryClient();
  const toast = useToast();
  const [avatar, setAvatar] = useState<Avatar>(() => avatarFor(captain));
  const { mutate, isPending } = useMutation({
    mutationFn: () => update({ id: captain.id, shape: avatar.shape, color: avatar.color }),
    onSuccess: () => {
      onDone();
      return queryClient.invalidateQueries({ queryKey: OVERVIEW_KEY });
    },
    onError: (error) => toast.show(errorText(error), { variant: "error" }),
  });
  const save = useCallback(() => mutate(), [mutate]);
  return (
    <Card colors={colors}>
      <View style={styles.row}>
        <CaptainAvatar shape={avatar.shape} color={avatar.color} state="done" size={48} />
        <Text style={styles.title}>Personaje de {shortName(captain.id)}</Text>
      </View>
      <AvatarPicker colors={colors} value={avatar} onChange={setAvatar} />
      <View style={styles.row}>
        <Button colors={colors} label="Guardar" primary disabled={isPending} onPress={save} />
        <Button colors={colors} label="Cancelar" onPress={onDone} />
      </View>
    </Card>
  );
}

function CaptainHero({
  colors,
  captain,
  data,
  openScreen,
  compact,
}: {
  colors: Colors;
  captain: CaptainOverview;
  data: Overview;
  openScreen: OpenScreen;
  compact: boolean;
}) {
  const styles = stylesFor(colors);
  const [editing, setEditing] = useState(false);
  const edit = useCallback(() => setEditing(true), []);
  const done = useCallback(() => setEditing(false), []);
  const look = lookFor(captain, data.asks);
  const openChat = useCallback(
    () => openScreen({ screenId: "chat", params: { id: captain.id } }),
    [openScreen, captain.id],
  );
  return (
    <View style={styles.stack}>
      <View style={compact ? local.heroCompact : local.hero}>
        <View style={local.avatar}>
          <CaptainAvatar {...look} size={96} />
        </View>
        <View style={styles.grow}>
          <Text style={styles.heading}>{captain.id}</Text>
          <Text style={styles.muted}>Dominio {captain.domain}</Text>
          <Text style={styles.mono} numberOfLines={1}>
            {captain.repo}
          </Text>
          <View style={styles.rowWrap}>
            <Chip colors={colors} label={MOOD_LABELS[look.state]} tone="accent" />
            {captain.wokenAt ? (
              <Text style={styles.muted}>despertó {relativeTime(captain.wokenAt)}</Text>
            ) : null}
          </View>
        </View>
        <View style={styles.row}>
          <Button colors={colors} label="Abrir chat" primary onPress={openChat} />
          <Button colors={colors} label="Cambiar personaje" onPress={edit} />
        </View>
      </View>
      {editing ? <AvatarEditor colors={colors} captain={captain} onDone={done} /> : null}
    </View>
  );
}

export function CaptainScreen({
  theme,
  layout,
  params,
  navigation,
  openScreen,
}: PluginScreenProps & { openScreen: OpenScreen }) {
  const { colors } = theme;
  const styles = stylesFor(colors);
  const overview = useOverview();
  const data = overview.data;
  const captain = data?.captains.find((item) => item.id === params.id);
  const tickets = data?.tickets.filter((ticket) => ticket.captainId === params.id) ?? [];
  const active = tickets.filter((ticket) => !CLOSED_TICKET_STATUSES.has(ticket.status));
  const asks = data && captain ? pendingAsks(data.asks, captain.id) : [];
  const crew =
    data?.marineros.filter(
      (marinero) => marinero.captainId === params.id && !marinero.archivedAt,
    ) ?? [];
  return (
    <ScrollView
      style={styles.screen}
      contentContainerStyle={layout.compact ? styles.contentCompact : styles.content}
    >
      {overview.error ? <Text style={styles.danger}>{errorText(overview.error)}</Text> : null}
      {!data ? <Text style={styles.muted}>Cargando…</Text> : null}
      {data && !captain ? (
        <Empty colors={colors} title="No existe ese Capitán" hint={params.id} />
      ) : null}
      {data && captain ? (
        <>
          <CaptainHero
            colors={colors}
            captain={captain}
            data={data}
            openScreen={openScreen}
            compact={layout.compact}
          />
          <SectionTitle colors={colors}>Buzón · {asks.length}</SectionTitle>
          <Buzon colors={colors} data={data} captainId={captain.id} />
          <SectionTitle colors={colors}>Tickets en curso · {active.length}</SectionTitle>
          {active.length === 0 ? <Empty colors={colors} title="Ningún ticket en curso" /> : null}
          {active.map((ticket) => (
            <TicketCard
              key={ticket.id}
              colors={colors}
              ticket={ticket}
              data={data}
              navigation={navigation}
            />
          ))}
          <SectionTitle colors={colors}>Tripulación · {crew.length}</SectionTitle>
          {crew.length === 0 ? (
            <Empty
              colors={colors}
              title="Sin Marineros"
              hint="Los lanza el Capitán cuando los necesita."
            />
          ) : (
            <Card colors={colors}>
              {crew.map((marinero) => (
                <MarineroRow
                  key={marinero.agentId}
                  colors={colors}
                  marinero={marinero}
                  navigation={navigation}
                />
              ))}
            </Card>
          )}
        </>
      ) : null}
    </ScrollView>
  );
}

export function captainScreen(openScreen: OpenScreen) {
  return function Captain(props: PluginScreenProps) {
    return <CaptainScreen {...props} openScreen={openScreen} />;
  };
}
