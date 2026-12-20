import type { PluginScreenProps } from "@getpaseo/plugin/client";
import { useState } from "react";
import { ScrollView, Text, View } from "react-native";
import type { Overview } from "../shared/rpc";
import { Buzon } from "./buzon";
import { Captains, type OpenScreen } from "./captains";
import { CaptainAvatar, lookFor } from "./character";
import { Consumption } from "./consumption";
import { type Colors, Segment, stylesFor } from "./kit";
import { CLOSED_TICKET_STATUSES, errorText, pendingAsks, useOverview } from "./overview";
import { SystemChecks } from "./system-checks";
import { Tickets } from "./tickets";

const TABS = [
  { id: "buzon", label: "Buzón" },
  { id: "capitanes", label: "Capitanes" },
  { id: "tickets", label: "Tickets" },
  { id: "consumo", label: "Consumo" },
  { id: "sistema", label: "Sistema" },
] as const;
type TabId = (typeof TABS)[number]["id"];

function isTab(value: string | undefined): value is TabId {
  return TABS.some((tab) => tab.id === value);
}

function summary(data: Overview) {
  const asks = pendingAsks(data.asks).length;
  const tickets = data.tickets.filter(
    (ticket) => !CLOSED_TICKET_STATUSES.has(ticket.status),
  ).length;
  const working = data.marineros.filter(
    (marinero) => marinero.status === "trabajando" && !marinero.archivedAt,
  ).length;
  return [
    `${data.captains.length} ${data.captains.length === 1 ? "Capitán" : "Capitanes"}`,
    `${tickets} tickets en curso`,
    `${working} Marineros trabajando`,
    asks > 0 ? `${asks} en el Buzón` : "Buzón al día",
  ].join(" · ");
}

function Header({ colors, data }: { colors: Colors; data: Overview | undefined }) {
  const styles = stylesFor(colors);
  return (
    <View style={styles.rowBetween}>
      <View style={styles.grow}>
        <Text style={styles.heading}>Puente</Text>
        <Text style={styles.muted}>{data ? summary(data) : "Cargando…"}</Text>
      </View>
      {data ? (
        <View style={styles.row}>
          {data.captains.map((captain) => (
            <CaptainAvatar key={captain.id} {...lookFor(captain, data.asks)} size={32} />
          ))}
        </View>
      ) : null}
    </View>
  );
}

function Body({
  colors,
  tab,
  data,
  navigation,
  openScreen,
}: {
  colors: Colors;
  tab: TabId;
  data: Overview;
  navigation: PluginScreenProps["navigation"];
  openScreen: OpenScreen;
}) {
  switch (tab) {
    case "buzon":
      return <Buzon colors={colors} data={data} />;
    case "capitanes":
      return (
        <Captains colors={colors} data={data} navigation={navigation} openScreen={openScreen} />
      );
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
}: PluginScreenProps & { openScreen: OpenScreen }) {
  const { colors } = theme;
  const styles = stylesFor(colors);
  const overview = useOverview();
  const [tab, setTab] = useState<TabId>(isTab(params.tab) ? params.tab : "buzon");
  const data = overview.data;
  const asks = data ? pendingAsks(data.asks) : [];
  return (
    <ScrollView
      style={styles.screen}
      contentContainerStyle={layout.compact ? styles.contentCompact : styles.content}
    >
      <Header colors={colors} data={data} />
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
      {tab === "sistema" ? <SystemChecks colors={colors} /> : null}
      {tab !== "sistema" && data ? (
        <Body
          colors={colors}
          tab={tab}
          data={data}
          navigation={navigation}
          openScreen={openScreen}
        />
      ) : null}
    </ScrollView>
  );
}

// Screen props carry no openScreen; the bridge opens a Capitán's screen through the client's.
export function bridgeScreen(openScreen: OpenScreen) {
  return function Bridge(props: PluginScreenProps) {
    return <BridgeScreen {...props} openScreen={openScreen} />;
  };
}
