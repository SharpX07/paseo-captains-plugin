import type { PluginScreenProps } from "@getpaseo/plugin/client";
import { useCallback, useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import type { AskView, Overview } from "../shared/rpc";
import { Buzon } from "./buzon";
import { CaptainRow, NewCaptain, type OpenScreen } from "./captains";
import { CaptainAvatar, lookFor } from "./character";
import { Consumption } from "./consumption";
import { Chip, type Colors, Empty, Panel, Segment, stylesFor, Tile } from "./kit";
import {
  CLOSED_TICKET_STATUSES,
  errorText,
  isUnread,
  pendingAsks,
  relativeTime,
  shortName,
  useOverview,
} from "./overview";
import { SystemChecks } from "./system-checks";
import { MarineroRow, type Navigation, newestFirst, TicketList, Tickets } from "./tickets";

const TABS = [
  { id: "resumen", label: "Resumen" },
  { id: "buzon", label: "Buzón" },
  { id: "tickets", label: "Tickets" },
  { id: "consumo", label: "Consumo" },
  { id: "sistema", label: "Sistema" },
] as const;
type TabId = (typeof TABS)[number]["id"];

const RECENT_TICKETS = 6;

const local = StyleSheet.create({
  columns: { flexDirection: "row", flexWrap: "wrap", gap: 16, alignItems: "flex-start" },
  main: { flexGrow: 3, flexBasis: 420, gap: 16 },
  side: { flexGrow: 2, flexBasis: 300, gap: 16 },
  ask: { flexDirection: "row", alignItems: "flex-start", gap: 10, paddingVertical: 4 },
});

function isTab(value: string | undefined): value is TabId {
  return TABS.some((tab) => tab.id === value);
}

function today() {
  const text = new Date().toLocaleDateString([], {
    weekday: "long",
    day: "numeric",
    month: "long",
  });
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function Tiles({ colors, data }: { colors: Colors; data: Overview }) {
  const styles = stylesFor(colors);
  const asks = pendingAsks(data.asks);
  const urgent = asks.filter((ask) => ask.urgent).length;
  const open = data.tickets.filter((ticket) => !CLOSED_TICKET_STATUSES.has(ticket.status));
  const blocked = open.filter((ticket) => ticket.status === "bloqueado").length;
  const alive = data.marineros.filter((marinero) => !marinero.archivedAt);
  const working = alive.filter((marinero) => marinero.status === "trabajando").length;
  const busy = data.captains.filter((captain) => captain.agentStatus === "running").length;
  const unread = data.captains.filter(isUnread).length;
  const cost = data.usageToday.reduce((sum, row) => sum + row.costUsd, 0);
  const turns = data.usageToday.reduce((sum, row) => sum + row.turns, 0);
  let buzonHint = "Al día";
  if (urgent > 0) buzonHint = `${urgent} urgentes`;
  else if (asks.length > 0) buzonHint = "Esperan tu decisión";
  return (
    <View style={styles.tiles}>
      <Tile
        colors={colors}
        label="Capitanes"
        value={String(data.captains.length)}
        icon="Anchor"
        hint={`${busy} en un turno${unread > 0 ? ` · ${unread} sin leer` : ""}`}
      />
      <Tile
        colors={colors}
        label="Buzón"
        value={String(asks.length)}
        icon="Inbox"
        tone={urgent > 0 ? "warning" : undefined}
        hint={buzonHint}
      />
      <Tile
        colors={colors}
        label="Tickets en curso"
        value={String(open.length)}
        icon="Ticket"
        tone={blocked > 0 ? "warning" : undefined}
        hint={blocked > 0 ? `${blocked} bloqueados` : "Ninguno bloqueado"}
      />
      <Tile
        colors={colors}
        label="Marineros"
        value={String(working)}
        icon="Bot"
        hint={`trabajando · ${alive.length - working} en espera`}
      />
      <Tile
        colors={colors}
        label="Hoy"
        value={`US$ ${cost.toFixed(2)}`}
        icon="Activity"
        hint={`${turns} turnos`}
      />
    </View>
  );
}

function AskLine({
  colors,
  ask,
  data,
  onOpen,
}: {
  colors: Colors;
  ask: AskView;
  data: Overview;
  onOpen: () => void;
}) {
  const styles = stylesFor(colors);
  const captain = data.captains.find((item) => item.id === ask.captainId);
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={ask.question} onPress={onOpen}>
      <View style={local.ask}>
        {captain ? <CaptainAvatar {...lookFor(captain, data.asks)} size={28} /> : null}
        <View style={styles.grow}>
          <Text style={styles.body} numberOfLines={2}>
            {ask.question}
          </Text>
          <Text style={styles.muted}>
            {captain ? shortName(captain.id) : "Harness"} · {relativeTime(ask.createdAt)}
          </Text>
        </View>
        {ask.urgent ? <Chip colors={colors} label="Urgente" tone="warning" /> : null}
      </View>
    </Pressable>
  );
}

function Waiting({
  colors,
  data,
  onOpenBuzon,
}: {
  colors: Colors;
  data: Overview;
  onOpenBuzon: () => void;
}) {
  const styles = stylesFor(colors);
  const asks = pendingAsks(data.asks).sort(
    (a, b) => Number(b.urgent) - Number(a.urgent) || a.createdAt.localeCompare(b.createdAt),
  );
  return (
    <Panel
      colors={colors}
      title="Te esperan"
      actionLabel={asks.length > 0 ? "Responder" : undefined}
      onAction={onOpenBuzon}
    >
      {asks.length === 0 ? (
        <Text style={styles.muted}>
          Nada pendiente. Cuando un Capitán necesite una decisión, aparece aquí.
        </Text>
      ) : (
        asks
          .slice(0, 5)
          .map((ask) => (
            <AskLine key={ask.id} colors={colors} ask={ask} data={data} onOpen={onOpenBuzon} />
          ))
      )}
    </Panel>
  );
}

function Working({
  colors,
  data,
  navigation,
}: {
  colors: Colors;
  data: Overview;
  navigation: Navigation;
}) {
  const styles = stylesFor(colors);
  const working = data.marineros.filter(
    (marinero) => marinero.status === "trabajando" && !marinero.archivedAt,
  );
  return (
    <Panel colors={colors} title={`Marineros trabajando · ${working.length}`}>
      {working.length === 0 ? (
        <Text style={styles.muted}>Ninguno ahora. Los lanza cada Capitán cuando los necesita.</Text>
      ) : (
        working.map((marinero) => (
          <MarineroRow
            key={marinero.agentId}
            colors={colors}
            marinero={marinero}
            navigation={navigation}
          />
        ))
      )}
    </Panel>
  );
}

function Summary({
  colors,
  data,
  navigation,
  openScreen,
  onTab,
}: {
  colors: Colors;
  data: Overview;
  navigation: Navigation;
  openScreen: OpenScreen;
  onTab: (tab: TabId) => void;
}) {
  const styles = stylesFor(colors);
  const [composing, setComposing] = useState(data.captains.length === 0);
  const compose = useCallback(() => setComposing(true), []);
  const close = useCallback(() => setComposing(false), []);
  const openBuzon = useCallback(() => onTab("buzon"), [onTab]);
  const openTickets = useCallback(() => onTab("tickets"), [onTab]);
  const open = data.tickets
    .filter((ticket) => !CLOSED_TICKET_STATUSES.has(ticket.status))
    .sort(newestFirst);
  return (
    <View style={styles.stack}>
      <Tiles colors={colors} data={data} />
      <View style={local.columns}>
        <View style={local.main}>
          {composing ? <NewCaptain colors={colors} onDone={close} /> : null}
          <Panel
            colors={colors}
            title="Capitanes"
            actionLabel={composing ? undefined : "Nuevo Capitán"}
            onAction={compose}
            flush
          >
            {data.captains.length === 0 ? (
              <View style={styles.panelBody}>
                <Text style={styles.muted}>Todavía no hay Capitanes. Da de alta el primero.</Text>
              </View>
            ) : (
              data.captains.map((captain, index) => (
                <CaptainRow
                  key={captain.id}
                  colors={colors}
                  captain={captain}
                  data={data}
                  openScreen={openScreen}
                  first={index === 0}
                />
              ))
            )}
          </Panel>
          <Panel
            colors={colors}
            title="Tickets en curso"
            actionLabel={open.length > RECENT_TICKETS ? `Ver los ${open.length}` : undefined}
            onAction={openTickets}
            flush
          >
            {open.length === 0 ? (
              <View style={styles.panelBody}>
                <Text style={styles.muted}>Ningún ticket en curso.</Text>
              </View>
            ) : (
              <TicketList
                colors={colors}
                tickets={open.slice(0, RECENT_TICKETS)}
                data={data}
                navigation={navigation}
              />
            )}
          </Panel>
        </View>
        <View style={local.side}>
          <Waiting colors={colors} data={data} onOpenBuzon={openBuzon} />
          <Working colors={colors} data={data} navigation={navigation} />
        </View>
      </View>
    </View>
  );
}

function Body({
  colors,
  tab,
  data,
  navigation,
  openScreen,
  onTab,
}: {
  colors: Colors;
  tab: TabId;
  data: Overview;
  navigation: Navigation;
  openScreen: OpenScreen;
  onTab: (tab: TabId) => void;
}) {
  switch (tab) {
    case "resumen":
      return (
        <Summary
          colors={colors}
          data={data}
          navigation={navigation}
          openScreen={openScreen}
          onTab={onTab}
        />
      );
    case "buzon":
      return <Buzon colors={colors} data={data} />;
    case "tickets":
      return <Tickets colors={colors} data={data} navigation={navigation} />;
    case "consumo":
      return <Consumption colors={colors} data={data} />;
    default:
      return null;
  }
}

export function BridgeScreen({
  theme,
  layout,
  params,
  navigation,
  openScreen,
  openSettings,
}: PluginScreenProps & { openScreen: OpenScreen; openSettings: () => void }) {
  const { colors } = theme;
  const styles = stylesFor(colors);
  const overview = useOverview();
  const [tab, setTab] = useState<TabId>(isTab(params.tab) ? params.tab : "resumen");
  const data = overview.data;
  const asks = data ? pendingAsks(data.asks) : [];
  return (
    <ScrollView
      style={styles.screen}
      contentContainerStyle={layout.compact ? styles.contentCompact : styles.content}
    >
      <View style={styles.grow}>
        <Text style={styles.heading}>Puente</Text>
        <Text style={styles.muted}>{today()}</Text>
      </View>
      <View accessibilityRole="tablist" style={styles.segments}>
        {TABS.map((item) => (
          <Segment
            key={item.id}
            colors={colors}
            label={item.label}
            value={item.id}
            active={item.id === tab}
            count={item.id === "buzon" ? asks.length : 0}
            urgent={asks.some((ask) => ask.urgent)}
            onChoose={setTab}
          />
        ))}
      </View>
      {overview.error ? <Text style={styles.danger}>{errorText(overview.error)}</Text> : null}
      {!data && !overview.error && tab !== "sistema" ? (
        <Empty colors={colors} title="Cargando el Puente…" />
      ) : null}
      {tab === "sistema" ? <SystemChecks colors={colors} onOpenSettings={openSettings} /> : null}
      {tab !== "sistema" && data ? (
        <Body
          colors={colors}
          tab={tab}
          data={data}
          navigation={navigation}
          openScreen={openScreen}
          onTab={setTab}
        />
      ) : null}
    </ScrollView>
  );
}

// Screen props carry no openScreen or openSettings; the bridge uses the client's.
export function bridgeScreen(openScreen: OpenScreen, openSettings: () => void) {
  return function Bridge(props: PluginScreenProps) {
    return <BridgeScreen {...props} openScreen={openScreen} openSettings={openSettings} />;
  };
}
