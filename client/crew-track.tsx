// Adaptado de paseo-bots (MIT): client/chat/SubagentsTrack.tsx
import { useRpc } from "@getpaseo/plugin/client";
import { Icon, useToast } from "@getpaseo/plugin/client/ui";
import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useMemo, useState } from "react";
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from "react-native";
import { crewSummary, crewTone, liveState } from "../shared/crew-state";
import { type CrewMember, stopMarineroRpc } from "../shared/rpc";
import { useCrew } from "./captain-panel";
import { type Colors, toneColor } from "./kit";
import { errorText } from "./overview";

const sheets = new WeakMap<Colors, ReturnType<typeof buildStyles>>();
function trackStyles(colors: Colors) {
  let sheet = sheets.get(colors);
  if (!sheet) {
    sheet = buildStyles(colors);
    sheets.set(colors, sheet);
  }
  return sheet;
}

const DOT = { width: 8, height: 8, borderRadius: 4 };

function buildStyles(c: Colors) {
  return StyleSheet.create({
    track: {
      marginBottom: 6,
      borderRadius: 14,
      borderWidth: 1,
      borderColor: c.border,
      backgroundColor: c.surface1,
      overflow: "hidden",
    },
    header: {
      flexDirection: "row",
      alignItems: "center",
      gap: 8,
      paddingVertical: 7,
      paddingHorizontal: 12,
    },
    summary: { flex: 1, minWidth: 0, color: c.foreground, fontSize: 12, fontWeight: "500" },
    row: {
      flexDirection: "row",
      alignItems: "center",
      gap: 8,
      paddingVertical: 6,
      paddingHorizontal: 12,
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: c.border,
    },
    rowText: { flex: 1, minWidth: 0 },
    title: { color: c.foreground, fontSize: 13 },
    label: { color: c.foregroundMuted, fontSize: 11 },
    action: {
      height: 26,
      paddingHorizontal: 10,
      borderRadius: 13,
      alignItems: "center",
      justifyContent: "center",
      backgroundColor: c.surface2,
    },
    actionText: { color: c.foreground, fontSize: 12, fontWeight: "500" },
    stop: {
      width: 26,
      height: 26,
      borderRadius: 13,
      alignItems: "center",
      justifyContent: "center",
      backgroundColor: "#dc2626",
    },
    stopSquare: { width: 9, height: 9, borderRadius: 2, backgroundColor: "#ffffff" },
    neutral: { ...DOT, backgroundColor: toneColor(c, "neutral") },
    accent: { ...DOT, backgroundColor: toneColor(c, "accent") },
    success: { ...DOT, backgroundColor: toneColor(c, "success") },
    warning: { ...DOT, backgroundColor: toneColor(c, "warning") },
    danger: { ...DOT, backgroundColor: toneColor(c, "danger") },
  });
}

type OpenAgent = (agentId: string, serverId: string | null) => void;

function CrewRow({
  colors,
  marinero,
  onOpen,
}: {
  colors: Colors;
  marinero: CrewMember;
  onOpen: OpenAgent | null;
}) {
  const styles = trackStyles(colors);
  const toast = useToast();
  const queryClient = useQueryClient();
  const stopRemote = useRpc(stopMarineroRpc);
  const [stopping, setStopping] = useState(false);
  const state = liveState(marinero);
  const { agentId, captainId } = marinero;
  const serverId = marinero.serverId ?? null;
  const name = marinero.title ?? `Marinero ${agentId.slice(0, 8)}`;
  const open = useCallback(() => onOpen?.(agentId, serverId), [onOpen, agentId, serverId]);
  const stop = useCallback(() => {
    setStopping(true);
    stopRemote({ agentId })
      .then(() => queryClient.invalidateQueries({ queryKey: ["captains", "crew", captainId] }))
      .catch((error: unknown) => toast.show(errorText(error), { variant: "error" }))
      .finally(() => setStopping(false));
  }, [stopRemote, agentId, captainId, queryClient, toast]);
  return (
    <View style={styles.row}>
      <View style={styles[state.tone]} />
      <View style={styles.rowText}>
        <Text style={styles.title} numberOfLines={1}>
          {name}
        </Text>
        <Text style={styles.label} numberOfLines={1}>
          {state.label}
          {marinero.ticketId ? ` · ${marinero.ticketId}` : ""}
        </Text>
      </View>
      {onOpen ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Abrir ${name}`}
          onPress={open}
          style={styles.action}
        >
          <Text style={styles.actionText}>Abrir</Text>
        </Pressable>
      ) : null}
      {state.active ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={stopping ? `Deteniendo a ${name}` : `Detener a ${name}`}
          disabled={stopping}
          onPress={stop}
          style={styles.stop}
        >
          {stopping ? (
            <ActivityIndicator size="small" color="#ffffff" />
          ) : (
            <View style={styles.stopSquare} />
          )}
        </Pressable>
      ) : null}
    </View>
  );
}

// The Capitán's live Marineros above the composer: one line with counts by state, most urgent
// first, that opens into a row per Marinero with Abrir and Stop.
export function CrewTrack({
  colors,
  captainId,
  onOpen,
}: {
  colors: Colors;
  captainId: string;
  onOpen: OpenAgent | null;
}) {
  const styles = trackStyles(colors);
  const crew = useCrew(captainId);
  const [expanded, setExpanded] = useState(false);
  const toggle = useCallback(() => setExpanded((value) => !value), []);
  const alive = useMemo(
    () => (crew.data?.marineros ?? []).filter((marinero) => !marinero.archivedAt),
    [crew.data],
  );
  if (alive.length === 0) return null;
  const summary = crewSummary(alive);
  return (
    <View style={styles.track}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={summary}
        accessibilityState={expanded ? EXPANDED : COLLAPSED}
        onPress={toggle}
        style={styles.header}
      >
        <View style={styles[crewTone(alive)]} />
        <Text style={styles.summary} numberOfLines={1}>
          {summary}
        </Text>
        <Icon
          name={expanded ? "ChevronDown" : "ChevronUp"}
          size={14}
          color={colors.foregroundMuted}
        />
      </Pressable>
      {expanded
        ? alive.map((marinero) => (
            <CrewRow key={marinero.agentId} colors={colors} marinero={marinero} onOpen={onOpen} />
          ))
        : null}
    </View>
  );
}

const EXPANDED = { expanded: true };
const COLLAPSED = { expanded: false };
