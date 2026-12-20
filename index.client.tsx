import type { PluginClientContext, PluginSidebarItemProps } from "@getpaseo/plugin/client";
import { SidebarRow } from "@getpaseo/plugin/client/ui";
import { SettingsScreen } from "./client/settings-screen";
import { StatusScreen } from "./client/status-screen";

function CaptainsItem({ currentScreen, openScreen }: PluginSidebarItemProps) {
  return (
    <SidebarRow
      icon="Anchor"
      active={currentScreen?.screenId === "status"}
      onPress={() => openScreen({ screenId: "status" })}
    />
  );
}

export default function contribute(client: PluginClientContext) {
  client.addScreen({ id: "status", title: "Capitanes", Component: StatusScreen });
  client.addSidebarHeaderItem({ id: "status", title: "Capitanes", Component: CaptainsItem });
  client.addSettingsScreen({
    id: "settings",
    title: "Capitanes",
    icon: "Anchor",
    Component: SettingsScreen,
  });
  return () => {};
}
