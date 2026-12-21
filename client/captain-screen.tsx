import type { PluginScreenProps } from "@getpaseo/plugin/client";
import { useRpc } from "@getpaseo/plugin/client";
import { Icon, useToast } from "@getpaseo/plugin/client/ui";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useCallback, useMemo, useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { type Avatar, avatarFor } from "../shared/avatar";
import { type Overview, retireCaptainRpc, updateCaptainAvatarRpc } from "../shared/rpc";
import { Buzon } from "./buzon";
import { canSpeak, useCaptainVoice, useVoices } from "./speech";
import { type AgentOption, useAgentControls } from "./chat-controls";
import { AvatarPicker, lookTone, type OpenScreen } from "./captains";
import { CaptainAvatar, lookFor, lookLabel } from "./character";
import { Button, Chip, type Colors, Empty, Panel, Segment, stylesFor, Tile } from "./kit";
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
import { MarineroRow, type Navigation, newestFirst, TicketList } from "./tickets";

const TABS = [
  { id: "resumen", label: "Resumen" },
  { id: "ajustes", label: "Ajustes" },
] as const;
type TabId = (typeof TABS)[number]["id"];

const local = StyleSheet.create({
  hero: { flexDirection: "row", alignItems: "center", gap: 20, flexWrap: "wrap" },
  avatar: { width: 96, height: 96, alignItems: "center", justifyContent: "center" },
  option: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 10,
    paddingVertical: 8,
    paddingHorizontal: 10,
    borderRadius: 8,
  },
  optionCheck: { width: 16, paddingTop: 2 },
  options: { gap: 2 },
  danger: { gap: 10 },
  columns: { flexDirection: "row", flexWrap: "wrap", gap: 16, alignItems: "flex-start" },
  column: { flexGrow: 1, flexBasis: 320, gap: 16 },
});

const selectedBackgrounds = new Map<string, { backgroundColor: string }>();
function selected(color: string) {
  let style = selectedBackgrounds.get(color);
  if (!style) {
    style = { backgroundColor: color };
    selectedBackgrounds.set(color, style);
  }
  return style;
}

function isTab(value: string | undefined): value is TabId {
  return TABS.some((tab) => tab.id === value);
}

function Hero({
  colors,
  captain,
  data,
  openScreen,
}: {
  colors: Colors;
  captain: CaptainOverview;
  data: Overview;
  openScreen: OpenScreen;
}) {
  const styles = stylesFor(colors);
  const look = lookFor(captain, data.asks);
  const openChat = useCallback(
    () => openScreen({ screenId: "chat", params: { id: captain.id } }),
    [openScreen, captain.id],
  );
  return (
    <View style={local.hero}>
      <View style={local.avatar}>
        <CaptainAvatar {...look} size={88} />
      </View>
      <View style={styles.grow}>
        <Text style={styles.heading}>{shortName(captain.id)}</Text>
        <Text style={styles.muted}>
          Dominio {captain.domain}
          {captain.wokenAt ? ` · despertó ${relativeTime(captain.wokenAt)}` : ""}
        </Text>
        <View style={styles.rowWrap}>
          <Chip colors={colors} label={lookLabel(look)} tone={lookTone(look)} />
        </View>
      </View>
      <Button colors={colors} label="Abrir chat" primary onPress={openChat} />
    </View>
  );
}

function CaptainSummary({
  colors,
  captain,
  data,
  navigation,
}: {
  colors: Colors;
  captain: CaptainOverview;
  data: Overview;
  navigation: Navigation;
}) {
  const styles = stylesFor(colors);
  const tickets = data.tickets.filter((ticket) => ticket.captainId === captain.id);
  const open = tickets
    .filter((ticket) => !CLOSED_TICKET_STATUSES.has(ticket.status))
    .sort(newestFirst);
  const done = tickets.filter((ticket) => CLOSED_TICKET_STATUSES.has(ticket.status)).length;
  const asks = pendingAsks(data.asks, captain.id);
  const crew = data.marineros.filter(
    (marinero) => marinero.captainId === captain.id && !marinero.archivedAt,
  );
  const working = crew.filter((marinero) => marinero.status === "trabajando").length;
  const today = data.usageToday.filter((row) => row.captainId === captain.id);
  const cost = today.reduce((sum, row) => sum + row.costUsd, 0);
  const turns = today.reduce((sum, row) => sum + row.turns, 0);
  return (
    <View style={styles.stack}>
      <View style={styles.tiles}>
        <Tile
          colors={colors}
          label="Buzón"
          value={String(asks.length)}
          icon="Inbox"
          tone={asks.some((ask) => ask.urgent) ? "warning" : undefined}
          hint={asks.length > 0 ? "Esperan tu decisión" : "Al día"}
        />
        <Tile
          colors={colors}
          label="Tickets en curso"
          value={String(open.length)}
          icon="Ticket"
          hint={`${done} cerrados`}
        />
        <Tile
          colors={colors}
          label="Marineros"
          value={String(working)}
          icon="Bot"
          hint={`trabajando · ${crew.length - working} en espera`}
        />
        <Tile
          colors={colors}
          label="Hoy"
          value={`US$ ${cost.toFixed(2)}`}
          icon="Activity"
          hint={`${turns} turnos`}
        />
      </View>
      {asks.length > 0 ? (
        <Panel colors={colors} title="Buzón">
          <Buzon colors={colors} data={data} captainId={captain.id} />
        </Panel>
      ) : null}
      <Panel colors={colors} title="Tickets en curso" flush>
        {open.length === 0 ? (
          <View style={styles.panelBody}>
            <Text style={styles.muted}>Ningún ticket en curso.</Text>
          </View>
        ) : (
          <TicketList
            colors={colors}
            tickets={open}
            data={data}
            navigation={navigation}
            showCaptain={false}
          />
        )}
      </Panel>
      <Panel colors={colors} title={`Tripulación · ${crew.length}`}>
        {crew.length === 0 ? (
          <Text style={styles.muted}>Sin Marineros. Los lanza el Capitán cuando los necesita.</Text>
        ) : (
          crew.map((marinero) => (
            <MarineroRow
              key={marinero.agentId}
              colors={colors}
              marinero={marinero}
              navigation={navigation}
            />
          ))
        )}
      </Panel>
    </View>
  );
}

function OptionRow({
  colors,
  option,
  active,
  onChoose,
}: {
  colors: Colors;
  option: AgentOption;
  active: boolean;
  onChoose: (value: string) => void;
}) {
  const styles = stylesFor(colors);
  const press = useCallback(() => onChoose(option.value), [onChoose, option.value]);
  return (
    <Pressable
      accessibilityRole="radio"
      accessibilityState={active ? CHECKED : UNCHECKED}
      accessibilityLabel={option.label}
      onPress={press}
      style={active ? StyleSheet.compose(local.option, selected(colors.surface2)) : local.option}
    >
      <View style={local.optionCheck}>
        {active ? <Icon name="Check" size={14} color={colors.accent} /> : null}
      </View>
      <View style={styles.grow}>
        <Text style={styles.body}>{option.label}</Text>
        {option.description ? (
          <Text style={styles.muted} numberOfLines={2}>
            {option.description}
          </Text>
        ) : null}
      </View>
    </Pressable>
  );
}

const CHECKED = { checked: true };
const UNCHECKED = { checked: false };

function OptionGroup({
  colors,
  title,
  hint,
  value,
  options,
  onChange,
}: {
  colors: Colors;
  title: string;
  hint: string;
  value: string | null;
  options: readonly AgentOption[];
  onChange: (value: string) => Promise<void>;
}) {
  const styles = stylesFor(colors);
  const toast = useToast();
  const choose = useCallback(
    (next: string) => {
      if (next === value) return;
      onChange(next).then(
        () => toast.show(`${title}: guardado`, { variant: "success" }),
        (error: unknown) => toast.show(errorText(error), { variant: "error" }),
      );
    },
    [onChange, toast, title, value],
  );
  return (
    <Panel colors={colors} title={title}>
      <Text style={styles.muted}>{hint}</Text>
      {options.length === 0 ? (
        <Text style={styles.muted}>Este modelo no ofrece opciones.</Text>
      ) : (
        <View style={local.options}>
          {options.map((option) => (
            <OptionRow
              key={option.value}
              colors={colors}
              option={option}
              active={option.value === value}
              onChoose={choose}
            />
          ))}
        </View>
      )}
    </Panel>
  );
}

function AgentSettings({ colors, agentId }: { colors: Colors; agentId: string }) {
  const styles = stylesFor(colors);
  const controls = useAgentControls(agentId);
  if (!controls.ready) return <Text style={styles.muted}>Cargando el agente…</Text>;
  return (
    <>
      <OptionGroup
        colors={colors}
        title="Modelo"
        hint="Con qué modelo piensa el Capitán. Aplica desde su próximo turno."
        value={controls.model}
        options={controls.modelOptions}
        onChange={controls.setModel}
      />
      <OptionGroup
        colors={colors}
        title="Razonamiento"
        hint="Cuánto piensa antes de responder. Más razonamiento tarda y gasta más."
        value={controls.thinking}
        options={controls.thinkingOptions}
        onChange={controls.setThinking}
      />
      <OptionGroup
        colors={colors}
        title="Modo"
        hint="Qué puede hacer sin pedirte permiso."
        value={controls.mode}
        options={controls.modeOptions}
        onChange={controls.setMode}
      />
    </>
  );
}

// Which of this device's voices reads the Capitán's replies aloud. Kept on this device: another
// one may not have the same voices.
function VoiceSettings({ colors, captainId }: { colors: Colors; captainId: string }) {
  const voices = useVoices();
  const { voice, setVoice } = useCaptainVoice(captainId);
  const options = useMemo(
    () => [
      { value: "", label: "La del sistema" },
      ...voices.map((entry) => ({ value: entry.name, label: entry.name, description: entry.lang })),
    ],
    [voices],
  );
  return (
    <OptionGroup
      colors={colors}
      title="Voz"
      hint="Con qué voz de este dispositivo se leen sus respuestas en voz alta."
      value={voice ?? ""}
      options={options}
      onChange={setVoice}
    />
  );
}

function CharacterSettings({ colors, captain }: { colors: Colors; captain: CaptainOverview }) {
  const styles = stylesFor(colors);
  const update = useRpc(updateCaptainAvatarRpc);
  const queryClient = useQueryClient();
  const toast = useToast();
  const current = avatarFor(captain);
  const [avatar, setAvatar] = useState<Avatar>(current);
  const changed = avatar.shape !== current.shape || avatar.color !== current.color;
  const { mutate, isPending } = useMutation({
    mutationFn: () => update({ id: captain.id, shape: avatar.shape, color: avatar.color }),
    onSuccess: () => {
      toast.show("Personaje guardado", { variant: "success" });
      return queryClient.invalidateQueries({ queryKey: OVERVIEW_KEY });
    },
    onError: (error) => toast.show(errorText(error), { variant: "error" }),
  });
  const save = useCallback(() => mutate(), [mutate]);
  const reset = useCallback(() => setAvatar(current), [current]);
  return (
    <Panel colors={colors} title="Personaje">
      <View style={styles.row}>
        <CaptainAvatar
          shape={avatar.shape}
          color={avatar.color}
          state={changed ? "done" : "idle"}
          size={64}
        />
        <Text style={StyleSheet.compose(styles.muted, styles.grow)}>
          Cómo se ve en la barra lateral, el Puente y su chat.
        </Text>
      </View>
      <AvatarPicker colors={colors} value={avatar} onChange={setAvatar} />
      {changed ? (
        <View style={styles.row}>
          <Button colors={colors} label="Guardar" primary disabled={isPending} onPress={save} />
          <Button colors={colors} label="Descartar" onPress={reset} />
        </View>
      ) : null}
    </Panel>
  );
}

function Facts({ colors, captain }: { colors: Colors; captain: CaptainOverview }) {
  const styles = stylesFor(colors);
  return (
    <Panel colors={colors} title="Identidad">
      <View style={styles.stackTight}>
        <Text style={styles.muted}>Nombre</Text>
        <Text style={styles.mono}>{captain.id}</Text>
      </View>
      <View style={styles.stackTight}>
        <Text style={styles.muted}>Dominio</Text>
        <Text style={styles.body}>{captain.domain}</Text>
      </View>
      <View style={styles.stackTight}>
        <Text style={styles.muted}>Repo</Text>
        <Text style={styles.mono}>{captain.repo}</Text>
      </View>
      <Text style={styles.muted}>
        El dominio y el repo fijan su resumen en la Bitácora y a qué tickets lo envía el Práctico.
        Para cambiarlos, da de alta otro Capitán y da de baja este.
      </Text>
    </Panel>
  );
}

function Retire({
  colors,
  captain,
  data,
  openScreen,
}: {
  colors: Colors;
  captain: CaptainOverview;
  data: Overview;
  openScreen: OpenScreen;
}) {
  const styles = stylesFor(colors);
  const retire = useRpc(retireCaptainRpc);
  const queryClient = useQueryClient();
  const toast = useToast();
  const [confirming, setConfirming] = useState(false);
  const ask = useCallback(() => setConfirming(true), []);
  const cancel = useCallback(() => setConfirming(false), []);
  const open = data.tickets.filter(
    (ticket) => ticket.captainId === captain.id && !CLOSED_TICKET_STATUSES.has(ticket.status),
  ).length;
  const { mutate, isPending } = useMutation({
    mutationFn: () => retire({ id: captain.id }),
    onSuccess: async () => {
      toast.show(`${shortName(captain.id)} dado de baja`, { variant: "success" });
      await queryClient.invalidateQueries({ queryKey: OVERVIEW_KEY });
      openScreen({ screenId: "status" });
    },
    onError: (error) => {
      setConfirming(false);
      toast.show(errorText(error), { variant: "error" });
    },
  });
  const confirm = useCallback(() => mutate(), [mutate]);
  return (
    <Panel colors={colors} title="Dar de baja">
      <View style={local.danger}>
        <Text style={styles.body}>
          Archiva su agente y lo quita de la barra lateral y del Puente. Sus tickets cerrados y su
          consumo se conservan.
        </Text>
        {open > 0 ? (
          <Text style={styles.danger}>
            Tiene {open} tickets abiertos: ciérralos o reasígnalos primero.
          </Text>
        ) : null}
        {confirming ? (
          <View style={styles.row}>
            <Button
              colors={colors}
              label={`Sí, dar de baja a ${shortName(captain.id)}`}
              primary
              disabled={isPending}
              onPress={confirm}
            />
            <Button colors={colors} label="Cancelar" onPress={cancel} />
          </View>
        ) : (
          <View style={styles.row}>
            <Button colors={colors} label="Dar de baja" disabled={open > 0} onPress={ask} />
          </View>
        )}
      </View>
    </Panel>
  );
}

function Settings({
  colors,
  captain,
  data,
  openScreen,
}: {
  colors: Colors;
  captain: CaptainOverview;
  data: Overview;
  openScreen: OpenScreen;
}) {
  const styles = stylesFor(colors);
  return (
    <View style={local.columns}>
      <View style={local.column}>
        {captain.agentId ? (
          <AgentSettings colors={colors} agentId={captain.agentId} />
        ) : (
          <Text style={styles.muted}>Este Capitán no tiene agente.</Text>
        )}
      </View>
      <View style={local.column}>
        <CharacterSettings
          key={`${captain.avatarShape}-${captain.avatarColor}`}
          colors={colors}
          captain={captain}
        />
        {canSpeak ? <VoiceSettings colors={colors} captainId={captain.id} /> : null}
        <Facts colors={colors} captain={captain} />
        <Retire colors={colors} captain={captain} data={data} openScreen={openScreen} />
      </View>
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
  const [tab, setTab] = useState<TabId>(isTab(params.tab) ? params.tab : "resumen");
  const data = overview.data;
  const captain = data?.captains.find((item) => item.id === params.id);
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
          <Hero colors={colors} captain={captain} data={data} openScreen={openScreen} />
          <View accessibilityRole="tablist" style={styles.segments}>
            {TABS.map((item) => (
              <Segment
                key={item.id}
                colors={colors}
                label={item.label}
                value={item.id}
                active={item.id === tab}
                onChoose={setTab}
              />
            ))}
          </View>
          {tab === "resumen" ? (
            <CaptainSummary colors={colors} captain={captain} data={data} navigation={navigation} />
          ) : (
            <Settings colors={colors} captain={captain} data={data} openScreen={openScreen} />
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
