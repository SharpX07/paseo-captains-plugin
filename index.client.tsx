import type { PluginClientContext } from "@getpaseo/plugin/client";
import { bridgeScreen } from "./client/bridge-screen";
import { CaptainScreen } from "./client/captain-screen";
import { SettingsScreen } from "./client/settings-screen";
import { CaptainsSidebarItem } from "./client/sidebar";

export default function contribute(client: PluginClientContext) {
  const Bridge = bridgeScreen((input) => client.openScreen(input));
  client.addScreen({ id: "status", title: "Capitanes", Component: Bridge });
  client.addScreen({ id: "captain", title: "Capitán", Component: CaptainScreen });
  client.addSidebarHeaderItem({ id: "status", title: "Capitanes", Component: CaptainsSidebarItem });
  client.addSettingsScreen({
    id: "settings",
    title: "Capitanes",
    icon: "Anchor",
    Component: SettingsScreen,
  });
  return () => {};
}
