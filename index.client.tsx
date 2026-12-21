import type { PluginClientContext, PluginOpenScreenInput } from "@getpaseo/plugin/client";
import { bridgeScreen } from "./client/bridge-screen";
import { captainScreen } from "./client/captain-screen";
import { chatScreen } from "./client/chat-screen";
import { SettingsScreen } from "./client/settings-screen";
import { stopSpeaking } from "./client/speech";
import { provideWorkspaceLayouts } from "./client/use-file-links";
import { CaptainsSidebarItem } from "./client/sidebar";

export default function contribute(client: PluginClientContext) {
  const openScreen = (input: PluginOpenScreenInput) => client.openScreen(input);
  const openSettings = () => client.openSettings("settings");
  provideWorkspaceLayouts((workspaceId) => client.workspaceLayout(workspaceId));
  client.addScreen({
    id: "status",
    title: "Puente",
    Component: bridgeScreen(openScreen, openSettings),
  });
  client.addScreen({ id: "captain", title: "Capitán", Component: captainScreen(openScreen) });
  client.addScreen({ id: "chat", title: "Chat", Component: chatScreen(openScreen) });
  client.addCommandCenterItem({
    id: "open-bridge",
    title: "Capitanes: abrir el Puente",
    icon: "Anchor",
    keywords: ["capitanes", "puente", "capitán"],
    context: "global",
    onSelect: ({ openScreen: open }) => open({ screenId: "status" }),
  });
  client.addCommandCenterItem({
    id: "stop-reading",
    title: "Capitanes: detener la lectura en voz alta",
    icon: "VolumeX",
    keywords: ["voz", "leer", "callar", "capitanes"],
    context: "global",
    onSelect: stopSpeaking,
  });
  client.addSidebarHeaderItem({ id: "status", title: "Capitanes", Component: CaptainsSidebarItem });
  client.addSettingsScreen({
    id: "settings",
    title: "Capitanes",
    icon: "Anchor",
    Component: SettingsScreen,
  });
  return () => provideWorkspaceLayouts(null);
}
