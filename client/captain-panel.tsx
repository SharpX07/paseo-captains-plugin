import type { PluginScreenProps } from "@getpaseo/plugin/client";
import { useRpc } from "@getpaseo/plugin/client";
import { ExternalLink, Icon, Markdown } from "@getpaseo/plugin/client/ui";
import { useQuery } from "@tanstack/react-query";
import { useCallback, useMemo, useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { captainCrewRpc, type CrewMember, type Overview } from "../shared/rpc";
import type { OpenScreen } from "./captains";
import { type AgentOption, useAgentControls } from "./chat-controls";
import { Button, Chip, type Colors, IconButton, Segment, stylesFor } from "./kit";
import {
  clockOf,
  crewGroups,
  extraTitle,
  marineroName,
  type Phase,
  phaseOf,
  prChip,
  summaryHeading,
} from "./crew-model";
import {
  type CaptainOverview,
  CLOSED_TICKET_STATUSES,
  errorText,
  pendingAsks,
  relativeTime,
} from "./overview";
import { newestFirst, TicketList } from "./tickets";

type Navigation = PluginScreenProps["navigation"];

const TABS = [
  { id: "marineros", label: "Marineros" },
  { id: "tickets", label: "Tickets" },
  { id: "capitan", label: "Capitán" },
] as const;
type TabId = (typeof TABS)[number]["id"];

// While the panel is open its Marineros refresh this often, so a new one shows up quickly.
const CREW_POLL_MS = 4_000;

const local = StyleSheet.create({
  root: { flex: 1 },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 16,
    paddingTop: 12,
    paddingBottom: 8,
  },
  tabs: { paddingHorizontal: 16, paddingBottom: 12 },
  body: { paddingHorizontal: 16, paddingBottom: 16, gap: 12 },
  group: { gap: 6 },
  groupHeader: { flexDirection: "row", alignItems: "center", gap: 6 },
  item: { borderRadius: 10, borderWidth: 1 },
  head: { paddingHorizontal: 10, paddingVertical: 8, gap: 4 },
  line: { flexDirection: "row", alignItems: "center", gap: 8 },
  name: { flex: 1, minWidth: 0 },
  detail: { paddingHorizontal: 10, paddingBottom: 10, gap: 8 },
  meta: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 6 },
  fact: { gap: 2 },
  factRow: { flexDirection: "row", justifyContent: "space-between", gap: 12 },
  factValue: { flexShrink: 1, textAlign: "right" },
  actions: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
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

function useCrew(captainId: string) {
  const fetchCrew = useRpc(captainCrewRpc);
  return useQuery({
    queryKey: ["captains", "crew", captainId],
    queryFn: () => fetchCrew({ id: captainId }),
    refetchInterval: CREW_POLL_MS,
  });
}

const EXPANDED = { expanded: true };
const COLLAPSED = { expanded: false };

function MarineroDetail({
  colors,
  marinero,
  phase,
  onOpen,
}: {
  colors: Colors;
  marinero: CrewMember;
  phase: Phase;
  onOpen: ((agentId: string, serverId: string | null) => void) | null;
}) {
  const styles = stylesFor(colors);
  const open = useCallback(
    () => onOpen?.(marinero.agentId, marinero.serverId ?? null),
    [onOpen, marinero.agentId, marinero.serverId],
  );
  const extra = extraTitle(marinero);
  const pr = marinero.pr;
  return (
    <View style={local.detail}>
      {extra ? <Text style={styles.body}>{extra}</Text> : null}
      {marinero.live?.error ? <Text style={styles.danger}>{marinero.live.error}</Text> : null}
      {marinero.summary ? (
        <View style={local.fact}>
          <Text style={styles.muted}>{summaryHeading(phase)}</Text>
          <Markdown>{marinero.summary}</Markdown>
        </View>
      ) : null}
      {marinero.branch ? <Text style={styles.mono}>{marinero.branch}</Text> : null}
      <View style={local.meta}>
        {pr ? (
          <ExternalLink href={pr.url}>
            <Text style={styles.link}>{prChip(pr).label}</Text>
          </ExternalLink>
        ) : null}
        {marinero.live?.model ? <Text style={styles.muted}>{marinero.live.model}</Text> : null}
        {onOpen ? <Button colors={colors} label="Abrir hilo" onPress={open} /> : null}
      </View>
    </View>
  );
}

// Folded: the ticket, a state chip, the PR with its CI and how long. Pressed: the rest.
function MarineroItem({
  colors,
  marinero,
  onOpen,
}: {
  colors: Colors;
  marinero: CrewMember;
  onOpen: ((agentId: string, serverId: string | null) => void) | null;
}) {
  const styles = stylesFor(colors);
  const [expanded, setExpanded] = useState(false);
  const toggle = useCallback(() => setExpanded((value) => !value), []);
  const phase = phaseOf(marinero);
  const pr = marinero.pr ? prChip(marinero.pr) : null;
  const border = tint(`b${phase.active ? colors.accent : colors.border}`, {
    borderColor: phase.active ? colors.accent : colors.border,
  });
  return (
    <View style={StyleSheet.compose(local.item, border)}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${marineroName(marinero)}: ${phase.label}`}
        accessibilityState={expanded ? EXPANDED : COLLAPSED}
        onPress={toggle}
        style={local.head}
      >
        <View style={local.line}>
          <Text style={StyleSheet.compose(styles.title, local.name)} numberOfLines={1}>
            {marineroName(marinero)}
          </Text>
          <Text style={styles.muted}>{relativeTime(clockOf(marinero, phase))}</Text>
          <Icon
            name={expanded ? "ChevronUp" : "ChevronDown"}
            size={14}
            color={colors.foregroundMuted}
          />
        </View>
        <View style={local.meta}>
          <Chip colors={colors} label={phase.label} tone={phase.tone} />
          {pr ? <Chip colors={colors} label={pr.label} tone={pr.tone} /> : null}
        </View>
      </Pressable>
      {expanded ? (
        <MarineroDetail colors={colors} marinero={marinero} phase={phase} onOpen={onOpen} />
      ) : null}
    </View>
  );
}

function Group({
  colors,
  title,
  marineros,
  onOpen,
}: {
  colors: Colors;
  title: string;
  marineros: readonly CrewMember[];
  onOpen: ((agentId: string, serverId: string | null) => void) | null;
}) {
  const styles = stylesFor(colors);
  if (marineros.length === 0) return null;
  return (
    <View style={local.group}>
      <Text style={styles.sectionTitle}>
        {title} · {marineros.length}
      </Text>
      {marineros.map((marinero) => (
        <MarineroItem key={marinero.agentId} colors={colors} marinero={marinero} onOpen={onOpen} />
      ))}
    </View>
  );
}

function Crew({
  colors,
  captainId,
  onOpen,
}: {
  colors: Colors;
  captainId: string;
  onOpen: ((agentId: string, serverId: string | null) => void) | null;
}) {
  const styles = stylesFor(colors);
  const crew = useCrew(captainId);
  const [showArchived, setShowArchived] = useState(false);
  const toggleArchived = useCallback(() => setShowArchived((value) => !value), []);
  const groups = useMemo(() => crewGroups(crew.data?.marineros ?? []), [crew.data]);
  if (crew.error || !crew.data) {
    return (
      <View style={local.body}>
        {crew.error ? (
          <Text style={styles.danger}>{errorText(crew.error)}</Text>
        ) : (
          <Text style={styles.muted}>Cargando…</Text>
        )}
      </View>
    );
  }
  const { alive, working, idle, archived } = groups;
  return (
    <View style={local.body}>
      {alive.length === 0 ? (
        <Text style={styles.muted}>
          Sin Marineros vivos. Cuando el Capitán lance uno, aparece aquí en unos segundos.
        </Text>
      ) : null}
      <Group colors={colors} title="Trabajando" marineros={working} onOpen={onOpen} />
      <Group colors={colors} title="Inactivos" marineros={idle} onOpen={onOpen} />
      {archived.length > 0 ? (
        <Pressable accessibilityRole="button" onPress={toggleArchived} style={local.groupHeader}>
          <Icon
            name={showArchived ? "ChevronDown" : "ChevronRight"}
            size={12}
            color={colors.foregroundMuted}
          />
          <Text style={styles.sectionTitle}>Archivados · {archived.length}</Text>
        </Pressable>
      ) : null}
      {showArchived ? (
        <Group colors={colors} title="Archivados" marineros={archived} onOpen={onOpen} />
      ) : null}
    </View>
  );
}

function Tickets({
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
  const mine = data.tickets.filter((ticket) => ticket.captainId === captain.id);
  const open = mine
    .filter((ticket) => !CLOSED_TICKET_STATUSES.has(ticket.status))
    .sort(newestFirst);
  const closed = mine.length - open.length;
  return (
    <View style={local.body}>
      {open.length === 0 ? (
        <Text style={styles.muted}>Ningún ticket en curso.</Text>
      ) : (
        <TicketList
          colors={colors}
          tickets={open}
          data={data}
          navigation={navigation}
          showCaptain={false}
          compact
        />
      )}
      {closed > 0 ? <Text style={styles.muted}>{closed} cerrados</Text> : null}
    </View>
  );
}

function labelOf(options: readonly AgentOption[], value: string | null) {
  return options.find((option) => option.value === value)?.label ?? value ?? "Por defecto";
}

function Fact({ colors, label, value }: { colors: Colors; label: string; value: string }) {
  const styles = stylesFor(colors);
  return (
    <View style={local.factRow}>
      <Text style={styles.muted}>{label}</Text>
      <Text style={StyleSheet.compose(styles.body, local.factValue)}>{value}</Text>
    </View>
  );
}

function AgentFacts({ colors, agentId }: { colors: Colors; agentId: string }) {
  const controls = useAgentControls(agentId);
  if (!controls.ready) return null;
  return (
    <>
      <Fact colors={colors} label="Modelo" value={labelOf(controls.modelOptions, controls.model)} />
      <Fact
        colors={colors}
        label="Razonamiento"
        value={labelOf(controls.thinkingOptions, controls.thinking)}
      />
      <Fact colors={colors} label="Modo" value={labelOf(controls.modeOptions, controls.mode)} />
    </>
  );
}

function CaptainFacts({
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
  const asks = pendingAsks(data.asks, captain.id);
  const today = data.usageToday.filter((row) => row.captainId === captain.id);
  const cost = today.reduce((sum, row) => sum + row.costUsd, 0);
  const turns = today.reduce((sum, row) => sum + row.turns, 0);
  const openSettings = useCallback(
    () => openScreen({ screenId: "captain", params: { id: captain.id, tab: "ajustes" } }),
    [openScreen, captain.id],
  );
  const openDetail = useCallback(
    () => openScreen({ screenId: "captain", params: { id: captain.id } }),
    [openScreen, captain.id],
  );
  const [more, setMore] = useState(false);
  const toggleMore = useCallback(() => setMore((value) => !value), []);
  const agentId = captain.agentId;
  const openAgent = useCallback(() => {
    if (agentId) navigation?.openAgent({ agentId });
  }, [navigation, agentId]);
  return (
    <View style={local.body}>
      <Fact colors={colors} label="Hoy" value={`${turns} turnos · US$ ${cost.toFixed(2)}`} />
      <Fact
        colors={colors}
        label="Buzón"
        value={asks.length > 0 ? `${asks.length} esperan tu decisión` : "Al día"}
      />
      {captain.wokenAt ? (
        <Fact
          colors={colors}
          label="Último despertar"
          value={relativeTime(captain.wokenAt) ?? ""}
        />
      ) : null}
      <Pressable
        accessibilityRole="button"
        accessibilityState={more ? EXPANDED : COLLAPSED}
        onPress={toggleMore}
        style={local.groupHeader}
      >
        <Icon
          name={more ? "ChevronDown" : "ChevronRight"}
          size={12}
          color={colors.foregroundMuted}
        />
        <Text style={styles.sectionTitle}>Modelo y repo</Text>
      </Pressable>
      {more ? (
        <>
          {agentId ? <AgentFacts colors={colors} agentId={agentId} /> : null}
          <Fact colors={colors} label="Repo" value={captain.repo} />
        </>
      ) : null}
      <View style={local.actions}>
        <Button colors={colors} label="Ajustes del Capitán" onPress={openSettings} />
        <Button
          colors={colors}
          label={asks.length > 0 ? "Responder el Buzón" : "Detalle y tripulación"}
          onPress={openDetail}
        />
        {agentId && navigation ? (
          <Button colors={colors} label="Vista completa del agente" onPress={openAgent} />
        ) : null}
      </View>
    </View>
  );
}

// The chat's right-hand panel: the Capitán's Marineros with their live state, its tickets and
// quick facts.
export function CaptainPanel({
  colors,
  captain,
  data,
  navigation,
  openScreen,
  onClose,
}: {
  colors: Colors;
  captain: CaptainOverview;
  data: Overview;
  navigation: Navigation;
  openScreen: OpenScreen;
  onClose: () => void;
}) {
  const styles = stylesFor(colors);
  const [tab, setTab] = useState<TabId>("marineros");
  const working = data.marineros.filter(
    (marinero) =>
      marinero.captainId === captain.id && marinero.status === "trabajando" && !marinero.archivedAt,
  ).length;
  const onOpen = useCallback(
    (agentId: string, serverId: string | null) =>
      navigation?.openAgent({ agentId, ...(serverId ? { serverId } : {}) }),
    [navigation],
  );
  return (
    <View style={local.root}>
      <View style={local.header}>
        <Text style={styles.title}>Detalles</Text>
        <IconButton colors={colors} icon="X" label="Cerrar detalles" onPress={onClose} />
      </View>
      <View style={local.tabs}>
        <View accessibilityRole="tablist" style={styles.segments}>
          {TABS.map((item) => (
            <Segment
              key={item.id}
              colors={colors}
              label={item.label}
              value={item.id}
              active={item.id === tab}
              count={item.id === "marineros" ? working : 0}
              onChoose={setTab}
            />
          ))}
        </View>
      </View>
      <ScrollView style={local.root}>
        {tab === "marineros" ? (
          <Crew colors={colors} captainId={captain.id} onOpen={navigation ? onOpen : null} />
        ) : null}
        {tab === "tickets" ? (
          <Tickets colors={colors} captain={captain} data={data} navigation={navigation} />
        ) : null}
        {tab === "capitan" ? (
          <CaptainFacts
            colors={colors}
            captain={captain}
            data={data}
            navigation={navigation}
            openScreen={openScreen}
          />
        ) : null}
      </ScrollView>
    </View>
  );
}
