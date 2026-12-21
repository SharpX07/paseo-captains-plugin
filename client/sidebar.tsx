import type { PluginSidebarItemProps } from "@getpaseo/plugin/client";
import { SidebarRow } from "@getpaseo/plugin/client/ui";
import { useCallback, useMemo, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import type { AskView } from "../shared/rpc";
import { plainPreview } from "./chat-model";
import { CaptainAvatar, type Look, lookFor, lookLabel } from "./character";
import { usePublishGestures } from "./character-gestures";
import { Badge, type Colors } from "./kit";
import { type CaptainOverview, isUnread, pendingAsks, shortName, useOverview } from "./overview";

const AVATAR = 38;

const sheets = new WeakMap<Colors, ReturnType<typeof buildStyles>>();
function rowStyles(colors: Colors) {
  let sheet = sheets.get(colors);
  if (!sheet) {
    sheet = buildStyles(colors);
    sheets.set(colors, sheet);
  }
  return sheet;
}

function buildStyles(c: Colors) {
  const row = {
    flexDirection: "row" as const,
    alignItems: "center" as const,
    gap: 10,
    paddingVertical: 7,
    paddingHorizontal: 8,
    borderRadius: 10,
  };
  return StyleSheet.create({
    list: { gap: 2, paddingTop: 4, paddingBottom: 8 },
    row,
    rowHover: { ...row, backgroundColor: c.surface1 },
    rowActive: { ...row, backgroundColor: c.surface2 },
    text: { flex: 1, minWidth: 0, gap: 2 },
    top: { flexDirection: "row", alignItems: "center", gap: 6 },
    name: { flex: 1, color: c.foreground, fontSize: 14, fontWeight: "600" },
    nameUnread: { flex: 1, color: c.foreground, fontSize: 14, fontWeight: "800" },
    time: { color: c.foregroundMuted, fontSize: 11 },
    timeUnread: { color: c.accent, fontSize: 11, fontWeight: "700" },
    previewUnread: { flex: 1, color: c.foreground, fontSize: 12, fontWeight: "600" },
    unreadDot: { width: 10, height: 10, borderRadius: 5, backgroundColor: c.accent },
    bottom: { flexDirection: "row", alignItems: "center", gap: 6 },
    preview: { flex: 1, color: c.foregroundMuted, fontSize: 12 },
    previewLive: { flex: 1, color: c.accent, fontSize: 12, fontWeight: "500" },
  });
}

function shortTime(iso: string) {
  const date = new Date(iso);
  const now = new Date();
  if (date.toDateString() === now.toDateString()) {
    return date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  }
  return date.toLocaleDateString([], { day: "numeric", month: "short" });
}

function preview(captain: CaptainOverview, look: Look) {
  if (look.state === "working") return { text: "Trabajando…", live: true };
  // "notify" covers an ask in the Buzón and a request the Capitán waits on. When both hold, the
  // request wins the label (lookLabel): it stops the Capitán now, while the ask can wait. The
  // Buzón ask still shows in the badge on the row.
  if (look.state === "alert" || look.state === "notify") {
    return { text: lookLabel(look), live: true };
  }
  const last = captain.lastMessage;
  if (!last) return { text: `Dominio ${captain.domain}`, live: false };
  const prefix = last.from === "miguel" ? "Tú: " : "";
  return { text: `${prefix}${plainPreview(last.text)}`, live: false };
}

// A Capitán's row, drawn like a chat list entry: its character, name, last message and asks.
// The press opens the plugin's chat with it.
function CaptainRow({
  colors,
  captain,
  allAsks,
  asks,
  urgent,
  active,
  openScreen,
}: {
  colors: Colors;
  captain: CaptainOverview;
  allAsks: readonly AskView[];
  asks: number;
  urgent: boolean;
  active: boolean;
  openScreen: PluginSidebarItemProps["openScreen"];
}) {
  const styles = rowStyles(colors);
  const [hovered, setHovered] = useState(false);
  const enter = useCallback(() => setHovered(true), []);
  const leave = useCallback(() => setHovered(false), []);
  const press = useCallback(
    () => openScreen({ screenId: "chat", params: { id: captain.id } }),
    [openScreen, captain.id],
  );
  const look = lookFor(captain, allAsks);
  const line = preview(captain, look);
  // The open chat marks itself read; until the overview refetches, it shows no dot.
  const unread = !active && isUnread(captain);
  let previewStyle = styles.preview;
  if (line.live) previewStyle = styles.previewLive;
  else if (unread) previewStyle = styles.previewUnread;
  let rowStyle = styles.row;
  if (active) rowStyle = styles.rowActive;
  else if (hovered) rowStyle = styles.rowHover;
  return (
    <View onPointerEnter={enter} onPointerLeave={leave}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Chat con ${captain.id}${unread ? ", mensaje sin leer" : ""}`}
        onPress={press}
        style={rowStyle}
      >
        <CaptainAvatar
          shape={look.shape}
          color={look.color}
          state={look.state}
          size={AVATAR}
          captainId={captain.id}
        />
        <View style={styles.text}>
          <View style={styles.top}>
            <Text style={unread ? styles.nameUnread : styles.name} numberOfLines={1}>
              {shortName(captain.id)}
            </Text>
            {captain.lastMessage ? (
              <Text style={unread ? styles.timeUnread : styles.time}>
                {shortTime(captain.lastMessage.at)}
              </Text>
            ) : null}
          </View>
          <View style={styles.bottom}>
            <Text style={previewStyle} numberOfLines={1}>
              {line.text}
            </Text>
            <Badge colors={colors} count={asks} urgent={urgent} />
            {unread && asks === 0 ? <View style={styles.unreadDot} /> : null}
          </View>
        </View>
      </Pressable>
    </View>
  );
}

function AsksBadge({ colors, count, urgent }: { colors: Colors; count: number; urgent: boolean }) {
  return <Badge colors={colors} count={count} urgent={urgent} />;
}

export function CaptainsSidebarItem({ theme, currentScreen, openScreen }: PluginSidebarItemProps) {
  const { colors } = theme;
  const styles = rowStyles(colors);
  const { data } = useOverview();
  usePublishGestures(data);
  const open = data ? pendingAsks(data.asks) : [];
  const urgent = open.some((ask) => ask.urgent);
  const openBridge = useCallback(() => openScreen({ screenId: "status" }), [openScreen]);
  const trailing = useMemo(
    () =>
      open.length > 0 ? <AsksBadge colors={colors} count={open.length} urgent={urgent} /> : null,
    [colors, open.length, urgent],
  );
  const activeId = currentScreen?.screenId === "chat" ? currentScreen.params.id : null;
  return (
    <>
      <SidebarRow
        id="puente"
        icon="Anchor"
        label="Puente"
        active={currentScreen?.screenId === "status"}
        onPress={openBridge}
        trailing={trailing}
      />
      {data && data.captains.length > 0 ? (
        <View style={styles.list}>
          {data.captains.map((captain) => {
            const mine = open.filter((ask) => ask.captainId === captain.id);
            return (
              <CaptainRow
                key={captain.id}
                colors={colors}
                captain={captain}
                allAsks={data.asks}
                asks={mine.length}
                urgent={mine.some((ask) => ask.urgent)}
                active={activeId === captain.id}
                openScreen={openScreen}
              />
            );
          })}
        </View>
      ) : null}
    </>
  );
}
