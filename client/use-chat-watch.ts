// Adaptado de paseo-bots (MIT): client/useChatSeen.ts
import { useRpc } from "@getpaseo/plugin/client";
import { useEffect, useRef, useState } from "react";
import { AppState } from "react-native";
import { watchChatRpc } from "../shared/rpc";

/** Re-reported while the chat stays on screen, inside the daemon's 45 s window (WATCHED_MS). */
const HEARTBEAT_MS = 30_000;

const appActive = () => AppState.currentState == null || AppState.currentState === "active";

// Tells the daemon Miguel is reading this Capitán's chat, so a reply that lands meanwhile does not
// push. The app in the background (or the browser tab hidden) counts as not reading.
export function useChatWatch(captainId: string) {
  const report = useRpc(watchChatRpc);
  const reportRef = useRef(report);
  reportRef.current = report;
  const [active, setActive] = useState(appActive);

  useEffect(() => {
    const subscription = AppState.addEventListener("change", () => setActive(appActive()));
    return () => subscription.remove();
  }, []);

  useEffect(() => {
    if (!active) return undefined;
    const send = (visible: boolean) =>
      void reportRef.current({ id: captainId, visible }).catch(() => {});
    send(true);
    const timer = setInterval(() => send(true), HEARTBEAT_MS);
    return () => {
      clearInterval(timer);
      send(false);
    };
  }, [active, captainId]);
}
