import type { PluginScreenProps } from "@getpaseo/plugin/client";
import { useRpc } from "@getpaseo/plugin/client";
import { useQuery } from "@tanstack/react-query";
import { ScrollView, Text, View } from "react-native";
import { statusRpc } from "../shared/status";

export const STATUS_QUERY_KEY = ["captains", "status"] as const;

export function useStatus() {
  const fetchStatus = useRpc(statusRpc);
  return useQuery({
    queryKey: STATUS_QUERY_KEY,
    queryFn: () => fetchStatus({}),
    refetchInterval: 15_000,
  });
}

type Colors = PluginScreenProps["theme"]["colors"];

function Check({
  colors,
  title,
  ok,
  path,
  detail,
}: {
  colors: Colors;
  title: string;
  ok: boolean;
  path: string;
  detail: string;
}) {
  return (
    <View
      style={{
        padding: 12,
        borderRadius: 8,
        backgroundColor: colors.surface1,
        gap: 4,
      }}
    >
      <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
        <View
          style={{
            width: 8,
            height: 8,
            borderRadius: 4,
            backgroundColor: ok ? colors.statusSuccess : colors.statusDanger,
          }}
        />
        <Text style={{ color: colors.foreground, fontWeight: "600" }}>{title}</Text>
      </View>
      <Text style={{ color: colors.foregroundMuted, fontFamily: "monospace", fontSize: 12 }}>
        {path}
      </Text>
      <Text style={{ color: ok ? colors.foregroundMuted : colors.statusDanger }}>{detail}</Text>
    </View>
  );
}

export function StatusScreen({ theme, layout }: PluginScreenProps) {
  const { colors } = theme;
  const status = useStatus();
  const data = status.data;
  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: colors.surface0 }}
      contentContainerStyle={{ padding: layout.compact ? 16 : 24, gap: 12 }}
    >
      {status.error ? (
        <Text style={{ color: colors.statusDanger }}>{String(status.error)}</Text>
      ) : null}
      {data ? (
        <>
          <Text style={{ color: colors.foregroundMuted }}>Raíz: {data.root}</Text>
          <Check colors={colors} title="Bitácora" {...data.bitacora} />
          <Check colors={colors} title="Bodega" {...data.bodega} />
          <Check
            colors={colors}
            title={`Estado · esquema v${data.state.schemaVersion}`}
            ok={data.state.ok}
            path={data.state.path}
            detail={
              data.state.ok
                ? Object.entries(data.state.counts)
                    .map(([table, count]) => `${table}: ${count}`)
                    .join(" · ")
                : data.state.detail
            }
          />
        </>
      ) : (
        <Text style={{ color: colors.foregroundMuted }}>Cargando…</Text>
      )}
    </ScrollView>
  );
}
