import type { PluginSidebarItemProps } from "@getpaseo/plugin/client";
import { openExternalUrl } from "@getpaseo/plugin/client";
import { SidebarRow } from "@getpaseo/plugin/client/ui";
import { useCallback, useEffect, useMemo } from "react";
import { captainIcon, type Look, lookFor, publishLooks } from "./character";
import { Badge, type Colors } from "./kit";
import { type CaptainOverview, pendingAsks, shortName, useOverview } from "./overview";

function AsksBadge({ colors, count, urgent }: { colors: Colors; count: number; urgent: boolean }) {
  return <Badge colors={colors} count={count} urgent={urgent} />;
}

function useAsksBadge(colors: Colors, count: number, urgent: boolean) {
  return useMemo(
    () => (count > 0 ? <AsksBadge colors={colors} count={count} urgent={urgent} /> : null),
    [colors, count, urgent],
  );
}

// A Capitán's row opens its chat: the plugin creates it as a background agent, so it has no tab
// until something opens it by id. The sidebar item has no navigation prop; an internal link does it.
function CaptainRow({
  colors,
  hostId,
  captain,
  asks,
  urgent,
  openScreen,
}: {
  colors: Colors;
  hostId: string;
  captain: CaptainOverview;
  asks: number;
  urgent: boolean;
  openScreen: PluginSidebarItemProps["openScreen"];
}) {
  const agentId = captain.agentId;
  const press = useCallback(() => {
    if (!agentId) {
      openScreen({ screenId: "captain", params: { id: captain.id } });
      return;
    }
    void openExternalUrl(
      `paseo://h/${encodeURIComponent(hostId)}/agent/${encodeURIComponent(agentId)}`,
    );
  }, [agentId, hostId, captain.id, openScreen]);
  const trailing = useAsksBadge(colors, asks, urgent);
  return (
    <SidebarRow
      id={captain.id}
      icon={captainIcon(captain.id)}
      label={`Capitán ${shortName(captain.id)}`}
      onPress={press}
      trailing={trailing}
    />
  );
}

export function CaptainsSidebarItem({
  theme,
  host,
  currentScreen,
  openScreen,
}: PluginSidebarItemProps) {
  const { colors } = theme;
  const { data } = useOverview();
  const captains = data?.captains;
  const asks = data?.asks;
  useEffect(() => {
    if (!captains || !asks) return;
    publishLooks(
      new Map<string, Look>(captains.map((captain) => [captain.id, lookFor(captain, asks)])),
    );
  }, [captains, asks]);
  const open = asks ? pendingAsks(asks) : [];
  const openBridge = useCallback(() => openScreen({ screenId: "status" }), [openScreen]);
  const trailing = useAsksBadge(
    colors,
    open.length,
    open.some((ask) => ask.urgent),
  );
  return (
    <>
      <SidebarRow
        id="puente"
        icon="Anchor"
        label="Capitanes"
        active={currentScreen?.screenId === "status"}
        onPress={openBridge}
        trailing={trailing}
      />
      {captains?.map((captain) => {
        const mine = open.filter((ask) => ask.captainId === captain.id);
        return (
          <CaptainRow
            key={captain.id}
            colors={colors}
            hostId={host.id}
            captain={captain}
            asks={mine.length}
            urgent={mine.some((ask) => ask.urgent)}
            openScreen={openScreen}
          />
        );
      })}
    </>
  );
}
