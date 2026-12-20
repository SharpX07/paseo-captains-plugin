import { useRpc } from "@getpaseo/plugin/client";
import { useQuery } from "@tanstack/react-query";
import { useCallback, useMemo, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { type Overview, type UsageView, usageHistoryRpc } from "../shared/rpc";
import { CaptainAvatar, type Look, lookFor } from "./character";
import { type Colors, Empty, Meter, Panel, Segment, stylesFor, Tile } from "./kit";
import { errorText, shortName } from "./overview";

const RANGES = [
  { id: "1", label: "Hoy" },
  { id: "7", label: "7 días" },
  { id: "30", label: "30 días" },
] as const;
type RangeId = (typeof RANGES)[number]["id"];

const METRICS = [
  { id: "usd", label: "US$" },
  { id: "tokens", label: "Tokens" },
  { id: "runs", label: "Turnos" },
] as const;
type Metric = (typeof METRICS)[number]["id"];

const ROLE_LABELS: Record<string, string> = {
  capitan: "Capitanes",
  marinero: "Marineros",
  practico: "Práctico",
  inspector: "Inspector",
};

const CHART_HEIGHT = 140;

const local = StyleSheet.create({
  toolbar: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 10 },
  spacer: { flex: 1 },
  chart: { height: CHART_HEIGHT, flexDirection: "row", alignItems: "flex-end", gap: 2 },
  column: { flex: 1, height: CHART_HEIGHT, justifyContent: "flex-end" },
  bar: { borderTopLeftRadius: 4, borderTopRightRadius: 4, minHeight: 2 },
  axis: { flexDirection: "row", justifyContent: "space-between", paddingTop: 6 },
  readout: { minHeight: 18 },
  breakdownRow: { flexDirection: "row", alignItems: "center", gap: 10 },
  breakdownName: { width: 110 },
  breakdownBar: { flex: 1 },
  breakdownValue: { width: 96, alignItems: "flex-end" },
  columns: { flexDirection: "row", flexWrap: "wrap", gap: 16 },
  column2: { flexGrow: 1, flexBasis: 320 },
});

function formatTokens(tokens: number) {
  if (tokens >= 1_000_000) return `${(tokens / 1_000_000).toFixed(1)} M`;
  if (tokens >= 1_000) return `${Math.round(tokens / 1_000)} k`;
  return String(tokens);
}

function measure(metric: Metric, rows: readonly UsageView[]) {
  if (metric === "usd") return rows.reduce((sum, row) => sum + row.costUsd, 0);
  if (metric === "runs") return rows.reduce((sum, row) => sum + row.turns, 0);
  return rows.reduce((sum, row) => sum + row.inputTokens + row.outputTokens, 0);
}

function format(metric: Metric, value: number) {
  if (metric === "usd") return `US$ ${value.toFixed(2)}`;
  if (metric === "runs") return `${value} turnos`;
  return `${formatTokens(value)} tokens`;
}

function dayLabel(day: string, long?: boolean) {
  const date = new Date(`${day}T12:00:00`);
  return date.toLocaleDateString(
    [],
    long
      ? { weekday: "short", day: "numeric", month: "short" }
      : { day: "numeric", month: "short" },
  );
}

function groupBy<T>(rows: readonly T[], key: (row: T) => string) {
  const groups = new Map<string, T[]>();
  for (const row of rows) {
    const name = key(row);
    groups.set(name, (groups.get(name) ?? []).concat(row));
  }
  return groups;
}

const heights = new Map<string, { height: number; backgroundColor: string }>();
function barStyle(height: number, color: string) {
  const key = `${height}:${color}`;
  let style = heights.get(key);
  if (!style) {
    style = { height, backgroundColor: color };
    heights.set(key, style);
  }
  return style;
}

function Bar({
  index,
  height,
  color,
  label,
  onFocus,
}: {
  index: number;
  height: number;
  color: string;
  label: string;
  onFocus: (index: number | null) => void;
}) {
  const focus = useCallback(() => onFocus(index), [onFocus, index]);
  const blur = useCallback(() => onFocus(null), [onFocus]);
  return (
    <View style={local.column} onPointerEnter={focus} onPointerLeave={blur}>
      <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={focus}>
        <View style={StyleSheet.compose(local.bar, barStyle(height, color))} />
      </Pressable>
    </View>
  );
}

// One bar per day. Hovering or pressing a bar reads its value above the chart.
function DailyChart({
  colors,
  metric,
  days,
  rows,
}: {
  colors: Colors;
  metric: Metric;
  days: readonly string[];
  rows: readonly (UsageView & { day: string })[];
}) {
  const styles = stylesFor(colors);
  const [focused, setFocused] = useState<number | null>(null);
  const byDay = groupBy(rows, (row) => row.day);
  const values = days.map((day) => measure(metric, byDay.get(day) ?? []));
  const max = Math.max(...values, 0);
  const total = values.reduce((sum, value) => sum + value, 0);
  const shown = focused ?? values.length - 1;
  return (
    <View style={styles.stackTight}>
      <View style={local.readout}>
        <Text style={styles.muted}>
          {dayLabel(days[shown], true)} · {format(metric, values[shown] ?? 0)}
          {focused === null ? ` · total ${format(metric, total)}` : ""}
        </Text>
      </View>
      <View style={local.chart}>
        {values.map((value, index) => (
          <Bar
            key={days[index]}
            index={index}
            height={max > 0 ? Math.max(2, Math.round((value / max) * CHART_HEIGHT)) : 2}
            color={index === shown ? colors.accent : colors.foregroundMuted}
            label={`${dayLabel(days[index])}: ${format(metric, value)}`}
            onFocus={setFocused}
          />
        ))}
      </View>
      <View style={local.axis}>
        <Text style={styles.muted}>{dayLabel(days[0])}</Text>
        <Text style={styles.muted}>{dayLabel(days[days.length - 1])}</Text>
      </View>
    </View>
  );
}

function BreakdownRow({
  colors,
  name,
  look,
  value,
  max,
  metric,
  hint,
}: {
  colors: Colors;
  name: string;
  look?: Look;
  value: number;
  max: number;
  metric: Metric;
  hint: string;
}) {
  const styles = stylesFor(colors);
  return (
    <View style={local.breakdownRow}>
      <View style={StyleSheet.compose(styles.row, local.breakdownName)}>
        {look ? <CaptainAvatar {...look} size={22} /> : null}
        <Text style={styles.body} numberOfLines={1}>
          {name}
        </Text>
      </View>
      <View style={local.breakdownBar}>
        <Meter colors={colors} ratio={max > 0 ? value / max : 0} />
      </View>
      <View style={local.breakdownValue}>
        <Text style={styles.body}>{format(metric, value)}</Text>
        <Text style={styles.muted}>{hint}</Text>
      </View>
    </View>
  );
}

function ByCaptain({
  colors,
  data,
  metric,
  rows,
}: {
  colors: Colors;
  data: Overview;
  metric: Metric;
  rows: readonly UsageView[];
}) {
  const styles = stylesFor(colors);
  const groups = [...groupBy(rows, (row) => row.captainId ?? "").entries()]
    .map(([captainId, group]) => ({ captainId, value: measure(metric, group), group }))
    .sort((a, b) => b.value - a.value);
  const max = Math.max(...groups.map((item) => item.value), 0);
  if (groups.length === 0) return <Text style={styles.muted}>Sin turnos en este rango.</Text>;
  return (
    <View style={styles.stack}>
      {groups.map(({ captainId, value, group }) => {
        const captain = data.captains.find((item) => item.id === captainId);
        const wakes = group
          .filter((row) => row.role === "capitan")
          .reduce((sum, row) => sum + row.turns, 0);
        return (
          <BreakdownRow
            key={captainId || "none"}
            colors={colors}
            name={captain ? shortName(captain.id) : captainId || "Sin Capitán"}
            look={captain ? lookFor(captain, data.asks) : undefined}
            value={value}
            max={max}
            metric={metric}
            hint={`${wakes} despertares`}
          />
        );
      })}
    </View>
  );
}

function ByRole({
  colors,
  metric,
  rows,
}: {
  colors: Colors;
  metric: Metric;
  rows: readonly UsageView[];
}) {
  const styles = stylesFor(colors);
  const groups = [...groupBy(rows, (row) => row.role).entries()]
    .map(([role, group]) => ({ role, value: measure(metric, group), group }))
    .sort((a, b) => b.value - a.value);
  const max = Math.max(...groups.map((item) => item.value), 0);
  if (groups.length === 0) return <Text style={styles.muted}>Sin turnos en este rango.</Text>;
  return (
    <View style={styles.stack}>
      {groups.map(({ role, value, group }) => (
        <BreakdownRow
          key={role}
          colors={colors}
          name={ROLE_LABELS[role] ?? role}
          value={value}
          max={max}
          metric={metric}
          hint={`${group.reduce((sum, row) => sum + row.turns, 0)} turnos`}
        />
      ))}
    </View>
  );
}

function BudgetTile({ colors, data }: { colors: Colors; data: Overview }) {
  const styles = stylesFor(colors);
  const limit = data.budget.perDay;
  const mode = data.budget.mode as Metric;
  const used = measure(mode, data.usageToday);
  if (!limit) {
    return (
      <Tile
        colors={colors}
        label="Presupuesto de hoy"
        value="Sin límite"
        hint={
          data.budget.perCaptainPerDay
            ? `${format(mode, data.budget.perCaptainPerDay)} por Capitán`
            : "Configúralo en Ajustes"
        }
        icon="Wallet"
      />
    );
  }
  const ratio = used / limit;
  return (
    <View style={styles.tile}>
      <Text style={styles.tileLabel}>Presupuesto de hoy</Text>
      <Text style={styles.tileValue}>{Math.round(ratio * 100)}%</Text>
      <Meter colors={colors} ratio={ratio} tone={ratio >= 0.9 ? "warning" : "accent"} />
      <Text style={styles.tileHint}>
        {format(mode, used)} de {format(mode, limit)}
      </Text>
    </View>
  );
}

export function Consumption({ colors, data }: { colors: Colors; data: Overview }) {
  const styles = stylesFor(colors);
  const [range, setRange] = useState<RangeId>("7");
  const [metric, setMetric] = useState<Metric>(
    data.budget.mode === "runs" || data.budget.mode === "tokens" ? data.budget.mode : "usd",
  );
  const fetchHistory = useRpc(usageHistoryRpc);
  const history = useQuery({
    queryKey: ["captains", "usage", range],
    queryFn: () => fetchHistory({ days: Number(range) }),
    refetchInterval: 30_000,
  });
  const rows = useMemo(() => history.data?.rows ?? [], [history.data]);
  const cost = measure("usd", rows);
  const tokens = measure("tokens", rows);
  const turns = measure("runs", rows);
  const input = rows.reduce((sum, row) => sum + row.inputTokens, 0);
  const wakes = rows
    .filter((row) => row.role === "capitan")
    .reduce((sum, row) => sum + row.turns, 0);
  return (
    <View style={styles.stack}>
      <View style={local.toolbar}>
        <View accessibilityRole="tablist" style={styles.segments}>
          {RANGES.map((item) => (
            <Segment
              key={item.id}
              colors={colors}
              label={item.label}
              value={item.id}
              active={item.id === range}
              onChoose={setRange}
            />
          ))}
        </View>
        <View style={local.spacer} />
        <View accessibilityRole="tablist" style={styles.segments}>
          {METRICS.map((item) => (
            <Segment
              key={item.id}
              colors={colors}
              label={item.label}
              value={item.id}
              active={item.id === metric}
              onChoose={setMetric}
            />
          ))}
        </View>
      </View>
      {history.error ? <Text style={styles.danger}>{errorText(history.error)}</Text> : null}
      <View style={styles.tiles}>
        <Tile
          colors={colors}
          label="Gasto"
          value={`US$ ${cost.toFixed(2)}`}
          icon="DollarSign"
          hint={
            data.budget.mode === "usd" ? undefined : "Estimado: con suscripción no se cobra aparte"
          }
        />
        <Tile
          colors={colors}
          label="Tokens"
          value={formatTokens(tokens)}
          icon="Coins"
          hint={`${formatTokens(input)} entrada · ${formatTokens(tokens - input)} salida`}
        />
        <Tile
          colors={colors}
          label="Turnos"
          value={String(turns)}
          icon="Repeat"
          hint={`${wakes} despertares de Capitanes`}
        />
        <BudgetTile colors={colors} data={data} />
      </View>
      {history.data && rows.length === 0 ? (
        <Empty
          colors={colors}
          title="Sin turnos en este rango"
          hint="Cuando un Capitán o sus Marineros trabajen, su consumo aparece aquí."
        />
      ) : null}
      {history.data && rows.length > 0 && history.data.days.length > 1 ? (
        <Panel colors={colors} title="Por día">
          <DailyChart colors={colors} metric={metric} days={history.data.days} rows={rows} />
        </Panel>
      ) : null}
      {rows.length > 0 ? (
        <View style={local.columns}>
          <View style={local.column2}>
            <Panel colors={colors} title="Por Capitán">
              <ByCaptain colors={colors} data={data} metric={metric} rows={rows} />
            </Panel>
          </View>
          <View style={local.column2}>
            <Panel colors={colors} title="Por rol">
              <ByRole colors={colors} metric={metric} rows={rows} />
            </Panel>
          </View>
        </View>
      ) : null}
    </View>
  );
}
