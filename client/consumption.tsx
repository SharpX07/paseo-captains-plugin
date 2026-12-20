import { useMemo } from "react";
import { StyleSheet, Text, View } from "react-native";
import type { Overview } from "../shared/rpc";
import { CaptainAvatar, lookFor } from "./character";
import { Card, type Colors, Empty, stylesFor } from "./kit";
import { shortName } from "./overview";

function formatTokens(tokens: number) {
  if (tokens >= 1_000_000) return `${(tokens / 1_000_000).toFixed(1)} M`;
  if (tokens >= 1_000) return `${Math.round(tokens / 1_000)} k`;
  return String(tokens);
}

const ROLE_LABELS: Record<string, string> = {
  capitan: "Capitán",
  marinero: "Marineros",
  practico: "Práctico",
  inspector: "Inspector",
};

const local = StyleSheet.create({
  track: { height: 6, borderRadius: 3, overflow: "hidden" },
  fill: { height: 6, borderRadius: 3 },
});

// How much of the day's budget this Capitán used. Absent when there is no limit.
function BudgetBar({ colors, used, limit }: { colors: Colors; used: number; limit: number }) {
  const ratio = Math.min(1, used / limit);
  const track = useMemo(
    () => StyleSheet.compose(local.track, { backgroundColor: colors.surface2 }),
    [colors.surface2],
  );
  const fill = useMemo(
    () =>
      StyleSheet.compose(local.fill, {
        width: `${Math.round(ratio * 100)}%` as const,
        backgroundColor: ratio >= 0.9 ? colors.statusWarning : colors.accent,
      }),
    [ratio, colors.statusWarning, colors.accent],
  );
  return (
    <View style={track}>
      <View style={fill} />
    </View>
  );
}

function usedAgainst(mode: string, rows: Overview["usageToday"]) {
  if (mode === "usd") return rows.reduce((sum, row) => sum + row.costUsd, 0);
  if (mode === "runs") return rows.reduce((sum, row) => sum + row.turns, 0);
  return rows.reduce((sum, row) => sum + row.inputTokens + row.outputTokens, 0);
}

export function Consumption({ colors, data }: { colors: Colors; data: Overview }) {
  const styles = stylesFor(colors);
  const byCaptain = new Map<string, Overview["usageToday"]>();
  for (const row of data.usageToday) {
    const key = row.captainId ?? "sin Capitán";
    byCaptain.set(key, (byCaptain.get(key) ?? []).concat(row));
  }
  const limit = data.budget.perCaptainPerDay;
  return (
    <View style={styles.stack}>
      <Text style={styles.muted}>
        Hoy. Presupuesto en {data.budget.mode}: {limit ?? "sin límite"} por Capitán,{" "}
        {data.budget.perDay ?? "sin límite"} en total.
      </Text>
      {byCaptain.size === 0 ? <Empty colors={colors} title="Sin turnos hoy" /> : null}
      {[...byCaptain.entries()].map(([captainId, rows]) => {
        const captain = data.captains.find((item) => item.id === captainId);
        const wakes = rows.find((row) => row.role === "capitan")?.turns ?? 0;
        const cost = rows.reduce((sum, row) => sum + row.costUsd, 0);
        const tokens = rows.reduce((sum, row) => sum + row.inputTokens + row.outputTokens, 0);
        return (
          <Card key={captainId} colors={colors}>
            <View style={styles.row}>
              {captain ? <CaptainAvatar {...lookFor(captain, data.asks)} size={32} /> : null}
              <View style={styles.grow}>
                <Text style={styles.title}>{captain ? shortName(captainId) : captainId}</Text>
                <Text style={styles.muted}>
                  {wakes} despertares · {formatTokens(tokens)} tokens · US$ {cost.toFixed(2)}
                </Text>
              </View>
            </View>
            {limit && captain ? (
              <BudgetBar colors={colors} used={usedAgainst(data.budget.mode, rows)} limit={limit} />
            ) : null}
            {rows.map((row) => (
              <View key={row.role} style={styles.rowBetween}>
                <Text style={styles.body}>{ROLE_LABELS[row.role] ?? row.role}</Text>
                <Text style={styles.muted}>
                  {row.turns} turnos · {formatTokens(row.inputTokens)} entrada ·{" "}
                  {formatTokens(row.outputTokens)} salida · US$ {row.costUsd.toFixed(2)}
                </Text>
              </View>
            ))}
          </Card>
        );
      })}
    </View>
  );
}
