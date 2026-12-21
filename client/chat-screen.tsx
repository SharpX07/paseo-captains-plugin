import type { PluginScreenProps } from "@getpaseo/plugin/client";
import { Icon, Markdown, TextInput, useToast } from "@getpaseo/plugin/client/ui";
import { useQueryClient } from "@tanstack/react-query";
import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  type LayoutChangeEvent,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  type TextInput as NativeTextInput,
  type TextInputKeyPressEventData,
  type TextInputSelectionChangeEventData,
  View,
} from "react-native";
import type { Overview } from "../shared/rpc";
import { type Waiting, waitingOn } from "../shared/waiting";
import { splitAttachmentPaths, withPathLines } from "../shared/attachments";
import { PendingAttachments, SentAttachments } from "./attachment-chips";
import { CaptainPanel } from "./captain-panel";
import type { OpenScreen } from "./captains";
import { CommandMenu } from "./command-menu";
import { CardView } from "./card-view";
import { ChatControls } from "./chat-controls";
import type { ContextUsage } from "./context-model";
import { ContextMeter } from "./context-meter";
import { CrewTrack } from "./crew-track";
import { FindBar } from "./find-bar";
import { findNeedle, type Bookmark } from "../shared/bookmarks";
import { listenForFindKey } from "./find-keys";
import { useFileLinks } from "./use-file-links";
import { type ChatRow, clockTime } from "./chat-model";
import { CaptainAvatar, headerStatus, type Look, lookFor } from "./character";
import { usePublishGestures } from "./character-gestures";
import type { Colors } from "./kit";
import { BookmarksPanel } from "./bookmarks-panel";
import { CopyableRow, MessageActionsContext } from "./message-copy";
import { useBookmarks } from "./use-bookmarks";
import { useCaptainVoice } from "./speech";
import { composerShortcut, runComposerShortcut } from "./composer-keys";
import {
  type CaptainOverview,
  errorText,
  OVERVIEW_KEY,
  shortName,
  useMarkRead,
  useOverview,
} from "./overview";
import { PermissionCard } from "./permission-card";
import type { ChatPermission, PermissionResponse } from "./permission-types";
import { QuestionCard } from "./question-card";
import { restoredMessage, restoreIntoDraft } from "./queue-model";
import { QueueTray } from "./queue-tray";
import { composerHint, resolveSendBehavior, type SendBehavior, sendLabel } from "./send-behavior";
import { TaskPill } from "./task-pill";
import type { TaskRow } from "./task-model";
import { useAttachments } from "./use-attachments";
import { type SentImage, useChat } from "./use-chat";
import { useChatWatch } from "./use-chat-watch";
import { useCommandMenu } from "./use-command-menu";
import { useDraft } from "./use-draft";
import { useFind } from "./use-find";
import { useKeyboardPane } from "./use-keyboard-inset";
import { canAttachFiles, listenForFiles } from "./web";

const AVATAR = 30;
const COLUMN = 760;
const PANEL_WIDTH = 340;
// Paseo's red-600, the colour of its own stop button.
const STOP_RED = "#dc2626";

const sheets = new WeakMap<Colors, ReturnType<typeof buildStyles>>();
function chatStyles(colors: Colors) {
  let sheet = sheets.get(colors);
  if (!sheet) {
    sheet = buildStyles(colors);
    sheets.set(colors, sheet);
  }
  return sheet;
}

function bubble(background: string, side: "left" | "right", first: boolean, last: boolean) {
  const near = side === "right" ? "Right" : "Left";
  return {
    backgroundColor: background,
    borderRadius: 20,
    [`borderTop${near}Radius`]: first ? 20 : 6,
    [`borderBottom${near}Radius`]: last ? 4 : 6,
    paddingVertical: 9,
    paddingHorizontal: 14,
    maxWidth: "78%" as const,
  };
}

// react-native-web draws these through CSS, which the native style types do not list.
const WEB_NO_OUTLINE = { outlineStyle: "none", outlineWidth: 0 } as object;

function buildStyles(c: Colors) {
  return StyleSheet.create({
    screen: { flex: 1, backgroundColor: c.surface0 },
    split: { flex: 1, flexDirection: "row", backgroundColor: c.surface0 },
    chatPane: { flex: 1, minWidth: 0 },
    sidePane: {
      width: PANEL_WIDTH,
      borderLeftWidth: StyleSheet.hairlineWidth,
      borderLeftColor: c.border,
      backgroundColor: c.surface0,
    },
    iconButtonActive: {
      width: 34,
      height: 34,
      borderRadius: 17,
      alignItems: "center",
      justifyContent: "center",
      backgroundColor: c.surface2,
    },
    crew: {
      flexDirection: "row",
      alignItems: "center",
      gap: 10,
      marginLeft: AVATAR + 8,
      marginVertical: 6,
      paddingVertical: 8,
      paddingHorizontal: 12,
      borderRadius: 14,
      borderWidth: 1,
      borderColor: c.border,
      backgroundColor: c.surface1,
      maxWidth: 560,
    },
    crewWarning: {
      flexDirection: "row",
      alignItems: "center",
      gap: 10,
      marginLeft: AVATAR + 8,
      marginVertical: 6,
      paddingVertical: 8,
      paddingHorizontal: 12,
      borderRadius: 14,
      borderWidth: 1,
      borderColor: c.statusWarning,
      backgroundColor: c.surface1,
      maxWidth: 560,
    },
    crewText: { flex: 1, minWidth: 0, gap: 2 },
    crewTitle: { color: c.foreground, fontSize: 13, fontWeight: "600" },
    crewDetail: { color: c.foregroundMuted, fontSize: 12, lineHeight: 17 },
    crewOpen: {
      paddingVertical: 5,
      paddingHorizontal: 10,
      borderRadius: 12,
      backgroundColor: c.surface2,
    },
    crewOpenText: { color: c.foreground, fontSize: 12, fontWeight: "500" },
    header: {
      flexDirection: "row",
      alignItems: "center",
      gap: 12,
      paddingHorizontal: 20,
      paddingVertical: 12,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: c.border,
    },
    headerText: { flex: 1, minWidth: 0 },
    name: { color: c.foreground, fontSize: 16, fontWeight: "700" },
    status: { color: c.foregroundMuted, fontSize: 12 },
    statusLive: { color: c.accent, fontSize: 12, fontWeight: "500" },
    iconButton: {
      width: 34,
      height: 34,
      borderRadius: 17,
      alignItems: "center",
      justifyContent: "center",
    },
    scroll: { flex: 1 },
    found: { borderRadius: 12, backgroundColor: c.surface1 },
    column: {
      width: "100%",
      maxWidth: COLUMN,
      alignSelf: "center",
      paddingHorizontal: 16,
      paddingTop: 20,
      paddingBottom: 12,
    },
    rowRight: { flexDirection: "row", justifyContent: "flex-end", marginTop: 2 },
    rowLeft: { flexDirection: "row", alignItems: "flex-end", gap: 8, marginTop: 2 },
    runStart: { height: 10 },
    avatarSlot: { width: AVATAR, height: AVATAR },
    textMine: { color: c.accentForeground, fontSize: 15, lineHeight: 21 },
    textTheirs: { color: c.foreground, fontSize: 15, lineHeight: 21 },
    pending: { opacity: 0.6 },
    time: {
      color: c.foregroundMuted,
      fontSize: 11,
      fontWeight: "500",
      textAlign: "center",
      marginTop: 18,
      marginBottom: 8,
    },
    event: {
      alignSelf: "center",
      maxWidth: "86%",
      marginVertical: 8,
      paddingVertical: 6,
      paddingHorizontal: 12,
      borderRadius: 14,
      backgroundColor: c.surface1,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: c.border,
    },
    eventTag: { color: c.foreground, fontSize: 12, fontWeight: "600" },
    eventText: { color: c.foregroundMuted, fontSize: 12, lineHeight: 17 },
    tools: {
      flexDirection: "row",
      alignItems: "center",
      gap: 6,
      marginLeft: AVATAR + 8,
      marginVertical: 4,
      paddingVertical: 2,
    },
    toolsText: { color: c.foregroundMuted, fontSize: 12 },
    toolsList: { marginLeft: AVATAR + 8 + 18, marginBottom: 6, gap: 2 },
    error: { color: c.statusDanger, fontSize: 12, textAlign: "center", marginVertical: 8 },
    typing: { flexDirection: "row", alignItems: "center", gap: 10, marginTop: 12 },
    typingText: { color: c.foregroundMuted, fontSize: 12 },
    empty: { alignItems: "center", gap: 10, paddingVertical: 64 },
    emptyName: { color: c.foreground, fontSize: 20, fontWeight: "700" },
    emptyHint: { color: c.foregroundMuted, fontSize: 13, textAlign: "center" },
    composerBar: {
      paddingHorizontal: 16,
      paddingTop: 8,
      paddingBottom: 16,
    },
    queueSlot: { width: "100%", maxWidth: COLUMN, alignSelf: "center" },
    composer: {
      width: "100%",
      maxWidth: COLUMN,
      alignSelf: "center",
      gap: 4,
      paddingTop: 8,
      paddingLeft: 14,
      paddingRight: 8,
      paddingBottom: 8,
      borderRadius: 22,
      backgroundColor: c.surface1,
      borderWidth: 1,
      borderColor: c.border,
    },
    composerHint: { color: c.foregroundMuted, fontSize: 12, lineHeight: 16 },
    composerWarning: { color: c.statusWarning, fontSize: 12, lineHeight: 16 },
    queueButton: {
      height: 32,
      paddingHorizontal: 12,
      borderRadius: 16,
      borderWidth: 1,
      borderColor: c.border,
      alignItems: "center",
      justifyContent: "center",
    },
    queueText: { color: c.foreground, fontSize: 13, fontWeight: "600" },
    composerFooter: { flexDirection: "row", alignItems: "center", gap: 8, marginLeft: -6 },
    input: {
      color: c.foreground,
      fontSize: 15,
      lineHeight: 20,
      minHeight: 36,
      maxHeight: 160,
      paddingVertical: 8,
      borderWidth: 0,
      backgroundColor: "transparent",
      // The browser's own focus and hover outline (yellow in Electron) drew over the composer's border.
      ...(Platform.OS === "web" ? WEB_NO_OUTLINE : null),
    },
    attach: {
      width: 32,
      height: 32,
      borderRadius: 16,
      alignItems: "center",
      justifyContent: "center",
    },
    send: {
      width: 36,
      height: 36,
      borderRadius: 18,
      backgroundColor: c.accent,
      alignItems: "center",
      justifyContent: "center",
    },
    stop: {
      width: 36,
      height: 36,
      borderRadius: 18,
      backgroundColor: STOP_RED,
      alignItems: "center",
      justifyContent: "center",
    },
    stopSquare: { width: 12, height: 12, borderRadius: 2, backgroundColor: "#ffffff" },
    sendDisabled: {
      width: 36,
      height: 36,
      borderRadius: 18,
      backgroundColor: c.surface2,
      alignItems: "center",
      justifyContent: "center",
    },
    mineFirstLast: bubble(c.accent, "right", true, true),
    mineFirst: bubble(c.accent, "right", true, false),
    mineMiddle: bubble(c.accent, "right", false, false),
    mineLast: bubble(c.accent, "right", false, true),
    theirsFirstLast: bubble(c.surface2, "left", true, true),
    theirsFirst: bubble(c.surface2, "left", true, false),
    theirsMiddle: bubble(c.surface2, "left", false, false),
    theirsLast: bubble(c.surface2, "left", false, true),
  });
}

type Styles = ReturnType<typeof chatStyles>;

function bubbleStyle(styles: Styles, mine: boolean, first: boolean, last: boolean) {
  if (mine) {
    if (first && last) return styles.mineFirstLast;
    if (first) return styles.mineFirst;
    return last ? styles.mineLast : styles.mineMiddle;
  }
  if (first && last) return styles.theirsFirstLast;
  if (first) return styles.theirsFirst;
  return last ? styles.theirsLast : styles.theirsMiddle;
}

function Message({
  styles,
  colors,
  row,
  look,
}: {
  styles: Styles;
  colors: Colors;
  row: Extract<ChatRow, { kind: "message" }>;
  look: Look;
}) {
  const mine = row.from === "miguel";
  // Attachment `Path:` lines show as chips and thumbnails, not as text.
  const sent = useMemo(() => splitAttachmentPaths(row.text), [row.text]);
  const shape = bubbleStyle(styles, mine, row.first, row.last);
  const message = useMemo(
    () => ({ rowKey: row.key, at: row.at, from: row.from, text: row.text }),
    [row.key, row.at, row.from, row.text],
  );
  if (mine) {
    return (
      <>
        {row.first ? <View style={styles.runStart} /> : null}
        <CopyableRow colors={colors} message={message} style={styles.rowRight}>
          <View style={row.pending ? StyleSheet.compose(shape, styles.pending) : shape}>
            {sent.text ? (
              <Text selectable style={styles.textMine}>
                {sent.text}
              </Text>
            ) : null}
            <SentAttachments colors={colors} paths={sent.paths} />
          </View>
        </CopyableRow>
      </>
    );
  }
  return (
    <>
      {row.first ? <View style={styles.runStart} /> : null}
      <CopyableRow colors={colors} message={message} style={styles.rowLeft}>
        <View style={styles.avatarSlot}>
          {row.last ? (
            <CaptainAvatar shape={look.shape} color={look.color} state="idle" size={AVATAR} />
          ) : null}
        </View>
        <View style={shape}>
          <Markdown>{row.text}</Markdown>
        </View>
      </CopyableRow>
    </>
  );
}

function EventMarker({
  styles,
  row,
}: {
  styles: Styles;
  row: Extract<ChatRow, { kind: "event" }>;
}) {
  const [open, setOpen] = useState(false);
  const toggle = useCallback(() => setOpen((value) => !value), []);
  return (
    <Pressable accessibilityRole="button" onPress={toggle} style={styles.event}>
      <Text style={styles.eventText} numberOfLines={open ? undefined : 2}>
        <Text style={styles.eventTag}>{row.tag} · </Text>
        {row.text}
      </Text>
    </Pressable>
  );
}

function ToolsLine({
  styles,
  colors,
  row,
}: {
  styles: Styles;
  colors: Colors;
  row: Extract<ChatRow, { kind: "tools" }>;
}) {
  const [open, setOpen] = useState(false);
  const toggle = useCallback(() => setOpen((value) => !value), []);
  const count = row.calls.length;
  const label = row.running
    ? `Trabajando · ${row.calls.at(-1)?.name ?? ""}`
    : `${count} ${count === 1 ? "acción" : "acciones"}`;
  return (
    <>
      <Pressable accessibilityRole="button" onPress={toggle} style={styles.tools}>
        <Icon
          name={open ? "ChevronDown" : "ChevronRight"}
          size={12}
          color={colors.foregroundMuted}
        />
        <Text style={styles.toolsText}>{label}</Text>
      </Pressable>
      {open ? (
        <View style={styles.toolsList}>
          {row.calls.map((call) => (
            <Text key={call.key} style={styles.toolsText}>
              {call.name}
            </Text>
          ))}
        </View>
      ) : null}
    </>
  );
}

type CrewRow = Extract<ChatRow, { kind: "crew" }>;

const CREW_ICONS: Record<CrewRow["action"], string> = {
  launching: "Loader",
  launched: "Rocket",
  failed: "TriangleAlert",
  assigned: "Send",
  finished: "CircleCheck",
};

function crewHeadline(row: CrewRow, name: string) {
  switch (row.action) {
    case "launching":
      return `Lanzando un Marinero · ${name}`;
    case "launched":
      return `Lanzó un Marinero · ${name}`;
    case "failed":
      return row.title ? `No pudo lanzar a ${name}` : `No pudo escribirle a ${name}`;
    case "assigned":
      return `Le encargó trabajo a ${name}`;
    default:
      return `${name} terminó`;
  }
}

function crewColor(colors: Colors, action: CrewRow["action"]) {
  if (action === "failed") return colors.statusWarning;
  if (action === "finished") return colors.statusSuccess;
  return colors.accent;
}

// A Marinero moment in the chat: launched, refused, given work or finished. It opens the Marinero.
function CrewMarker({
  styles,
  colors,
  row,
  name,
  onOpenAgent,
}: {
  styles: Styles;
  colors: Colors;
  row: CrewRow;
  name: string;
  onOpenAgent: ((agentId: string) => void) | null;
}) {
  const [open, setOpen] = useState(false);
  const toggle = useCallback(() => setOpen((value) => !value), []);
  const { agentId } = row;
  const openAgent = useCallback(() => {
    if (agentId) onOpenAgent?.(agentId);
  }, [onOpenAgent, agentId]);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={crewHeadline(row, name)}
      onPress={toggle}
      style={row.action === "failed" ? styles.crewWarning : styles.crew}
    >
      <Icon name={CREW_ICONS[row.action]} size={16} color={crewColor(colors, row.action)} />
      <View style={styles.crewText}>
        <Text style={styles.crewTitle} numberOfLines={open ? undefined : 1}>
          {crewHeadline(row, name)}
        </Text>
        {row.detail ? (
          <Text style={styles.crewDetail} numberOfLines={open ? undefined : 2}>
            {row.detail}
          </Text>
        ) : null}
      </View>
      {agentId && onOpenAgent ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Abrir ${name}`}
          onPress={openAgent}
          style={styles.crewOpen}
        >
          <Text style={styles.crewOpenText}>Abrir</Text>
        </Pressable>
      ) : null}
    </Pressable>
  );
}

function ChatRowView({
  styles,
  colors,
  row,
  look,
  names,
  onOpenAgent,
}: {
  styles: Styles;
  colors: Colors;
  row: ChatRow;
  look: Look;
  names: ReadonlyMap<string, string>;
  onOpenAgent: ((agentId: string) => void) | null;
}) {
  switch (row.kind) {
    case "crew":
      return (
        <CrewMarker
          styles={styles}
          colors={colors}
          row={row}
          name={row.title || (row.agentId ? names.get(row.agentId) : undefined) || "un Marinero"}
          onOpenAgent={onOpenAgent}
        />
      );
    case "card":
      return <CardView colors={colors} cardId={row.cardId} />;
    case "message":
      return <Message styles={styles} colors={colors} row={row} look={look} />;
    case "event":
      return <EventMarker styles={styles} row={row} />;
    case "tools":
      return <ToolsLine styles={styles} colors={colors} row={row} />;
    case "time":
      return <Text style={styles.time}>{clockTime(row.at)}</Text>;
    case "error":
      return <Text style={styles.error}>{row.text}</Text>;
    default:
      return null;
  }
}

function Header({
  styles,
  colors,
  captain,
  look,
  waiting,
  running,
  onDetail,
  onSettings,
  onRaw,
  working,
  panelOpen,
  onTogglePanel,
  onFind,
  onSaved,
}: {
  onFind: () => void;
  onSaved: () => void;
  styles: Styles;
  colors: Colors;
  captain: CaptainOverview;
  look: Look;
  waiting: Waiting | null;
  running: boolean;
  onDetail: () => void;
  onSettings: () => void;
  onRaw: (() => void) | null;
  working: number;
  panelOpen: boolean;
  onTogglePanel: () => void;
}) {
  const crewNote =
    working > 0 ? ` · ${working} ${working === 1 ? "Marinero" : "Marineros"} trabajando` : "";
  const { text, live, state } = headerStatus(look, waiting, running, crewNote, captain.domain);
  return (
    <View style={styles.header}>
      <CaptainAvatar
        shape={look.shape}
        color={look.color}
        state={state}
        size={40}
        captainId={captain.id}
        introOnOpen
      />
      <View style={styles.headerText}>
        <Text style={styles.name} numberOfLines={1}>
          {shortName(captain.id)}
        </Text>
        <Text style={live ? styles.statusLive : styles.status} numberOfLines={1}>
          {text}
        </Text>
      </View>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Buscar en el chat"
        onPress={onFind}
        style={styles.iconButton}
      >
        <Icon name="Search" size={18} color={colors.foregroundMuted} />
      </Pressable>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Mensajes guardados"
        onPress={onSaved}
        style={styles.iconButton}
      >
        <Icon name="Bookmark" size={18} color={colors.foregroundMuted} />
      </Pressable>
      {onRaw ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Ver el agente completo"
          onPress={onRaw}
          style={styles.iconButton}
        >
          <Icon name="SquareTerminal" size={18} color={colors.foregroundMuted} />
        </Pressable>
      ) : null}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Detalle del Capitán"
        onPress={onDetail}
        style={styles.iconButton}
      >
        <Icon name="Info" size={18} color={colors.foregroundMuted} />
      </Pressable>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Configurar el Capitán"
        onPress={onSettings}
        style={styles.iconButton}
      >
        <Icon name="Settings2" size={18} color={colors.foregroundMuted} />
      </Pressable>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={panelOpen ? "Ocultar detalles" : "Ver detalles y Marineros"}
        accessibilityState={panelOpen ? SELECTED : UNSELECTED}
        onPress={onTogglePanel}
        style={panelOpen ? styles.iconButtonActive : styles.iconButton}
      >
        <Icon
          name="PanelRight"
          size={18}
          color={panelOpen ? colors.foreground : colors.foregroundMuted}
        />
      </Pressable>
    </View>
  );
}

const SELECTED = { selected: true };
const UNSELECTED = { selected: false };

function Composer({
  styles,
  colors,
  name,
  captainId,
  agentId,
  running,
  permissionCount,
  tasks,
  usage,
  onOpenCrew,
  onSend,
  onStop,
}: {
  styles: Styles;
  colors: Colors;
  name: string;
  captainId: string;
  agentId: string | null;
  running: boolean;
  permissionCount: number;
  tasks: readonly TaskRow[];
  usage: ContextUsage | null;
  onOpenCrew: ((agentId: string, serverId: string | null) => void) | null;
  onSend: (text: string, behavior: SendBehavior, images?: SentImage[]) => Promise<void>;
  onStop: () => Promise<void>;
}) {
  const toast = useToast();
  const [stopping, setStopping] = useState(false);
  const stop = useCallback(() => {
    if (stopping) return;
    setStopping(true);
    onStop()
      .catch((error: unknown) => toast.show(errorText(error), { variant: "error" }))
      .finally(() => setStopping(false));
  }, [stopping, onStop, toast]);
  const [draft, setDraft] = useDraft(captainId);
  const showError = useCallback(
    (message: string) => toast.show(message, { variant: "error" }),
    [toast],
  );
  const attachments = useAttachments(captainId, showError);
  const { busy, items, attach, take, putBack, restore: restoreFiles } = attachments;
  const bar = useRef<View>(null);
  const input = useRef<NativeTextInput>(null);
  // After a pick the input takes focus with its caret behind the inserted token. The text applies
  // on the next render, so the caret is set after it.
  const focusInput = useCallback((caret: number) => {
    input.current?.focus();
    setTimeout(() => input.current?.setSelection(caret, caret), 0);
  }, []);
  const menu = useCommandMenu({
    captainId,
    agentId,
    text: draft,
    setText: setDraft,
    onPicked: focusInput,
  });
  const { onSelectionChange: reportCursor } = menu;
  const onSelectionChange = useCallback(
    (event: NativeSyntheticEvent<TextInputSelectionChangeEventData>) =>
      reportCursor(event.nativeEvent.selection.start),
    [reportCursor],
  );
  // Files pasted or dropped anywhere on the composer attach, on web and Electron.
  useEffect(() => listenForFiles(bar.current, attach), [attach]);
  const ready = (draft.trim().length > 0 || items.length > 0) && busy === 0;
  const submit = useCallback(
    (alternate: boolean) => {
      const typed = draft.trim();
      if ((!typed && items.length === 0) || busy > 0) return;
      const sent = take();
      setDraft("");
      const text = withPathLines(
        typed,
        sent.map((item) => item.path),
      );
      const images = sent.flatMap((item) => item.image ?? []);
      onSend(text, resolveSendBehavior(running, alternate), images).catch((error: unknown) => {
        setDraft(typed);
        putBack(sent);
        toast.show(errorText(error), { variant: "error" });
      });
    },
    [draft, items, busy, running, onSend, take, putBack, toast, setDraft],
  );
  const send = useCallback(() => submit(false), [submit]);
  // A withdrawn queued message comes back: its text to the draft, ahead of what Miguel has typed
  // since, and its files as chips.
  const restore = useCallback(
    (message: string) => {
      const { text, paths } = restoredMessage(message);
      setDraft((current) => restoreIntoDraft(current, text));
      if (paths.length > 0) void restoreFiles(paths);
    },
    [setDraft, restoreFiles],
  );
  const queue = useCallback(() => submit(true), [submit]);
  // With the `/` menu open its keys come first; otherwise Enter sends on a keyboard, Shift+Enter
  // keeps the newline and Ctrl/Cmd+Enter queues.
  const onKeyPress = useCallback(
    (event: NativeSyntheticEvent<TextInputKeyPressEventData>) => {
      const native = event.nativeEvent as TextInputKeyPressEventData & {
        shiftKey?: boolean;
        ctrlKey?: boolean;
        metaKey?: boolean;
      };
      if (menu.onKey(native.key, () => event.preventDefault())) return;
      const mod = Boolean(native.ctrlKey || native.metaKey);
      const shortcut =
        Platform.OS === "web" && composerShortcut(native.key, Boolean(native.shiftKey), mod);
      if (shortcut && agentId) {
        event.preventDefault();
        runComposerShortcut(agentId, shortcut);
        return;
      }
      if (Platform.OS !== "web" || native.key !== "Enter" || native.shiftKey) return;
      event.preventDefault();
      submit(mod);
    },
    [submit, menu, agentId],
  );
  const hint = composerHint(running, permissionCount);
  return (
    <View ref={bar} style={styles.composerBar}>
      <View style={styles.queueSlot}>
        <CrewTrack colors={colors} captainId={captainId} onOpen={onOpenCrew} />
        <TaskPill colors={colors} tasks={tasks} />
        <QueueTray colors={colors} agentId={agentId} onRestore={restore} />
        <CommandMenu colors={colors} menu={menu} />
      </View>
      <View style={styles.composer}>
        {busy > 0 ? <Text style={styles.composerHint}>Subiendo adjuntos…</Text> : null}
        {hint ? (
          <Text style={permissionCount > 0 ? styles.composerWarning : styles.composerHint}>
            {hint}
          </Text>
        ) : null}
        <PendingAttachments colors={colors} items={items} onRemove={attachments.remove} />
        <TextInput
          ref={input}
          accessibilityLabel={`Mensaje para ${name}`}
          value={draft}
          onChangeText={setDraft}
          onKeyPress={onKeyPress}
          onSelectionChange={onSelectionChange}
          multiline
          placeholder={`Mensaje para ${name}`}
          placeholderTextColor={colors.foregroundMuted}
          style={styles.input}
        />
        <View style={styles.composerFooter}>
          {agentId ? (
            <ChatControls colors={colors} agentId={agentId} />
          ) : (
            <View style={styles.scroll} />
          )}
          <ContextMeter colors={colors} usage={usage} />
          {canAttachFiles ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Adjuntar archivos"
              onPress={attachments.choose}
              style={styles.attach}
            >
              <Icon name="Paperclip" size={18} color={colors.foregroundMuted} />
            </Pressable>
          ) : null}
          {running && ready ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Encolar"
              onPress={queue}
              style={styles.queueButton}
            >
              <Text style={styles.queueText}>Encolar</Text>
            </Pressable>
          ) : null}
          {running && !ready ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={stopping ? "Deteniendo al Capitán" : "Detener al Capitán"}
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
          ) : (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={sendLabel(running)}
              disabled={!ready}
              onPress={send}
              onLongPress={running ? queue : undefined}
              style={ready ? styles.send : styles.sendDisabled}
            >
              <Icon
                name="ArrowUp"
                size={18}
                color={ready ? colors.accentForeground : colors.foregroundMuted}
              />
            </Pressable>
          )}
        </View>
      </View>
    </View>
  );
}

// A row that reports where it sits in the transcript, so find can scroll to it.
function RowFrame({
  rowKey,
  found,
  style,
  onRowLayout,
  children,
}: {
  rowKey: string;
  found: boolean;
  style: object;
  onRowLayout: (key: string, y: number) => void;
  children: ReactNode;
}) {
  const onLayout = useCallback(
    (event: LayoutChangeEvent) => onRowLayout(rowKey, event.nativeEvent.layout.y),
    [onRowLayout, rowKey],
  );
  return (
    <View onLayout={onLayout} style={found ? style : undefined}>
      {children}
    </View>
  );
}

const NEAR_BOTTOM = 160;

function Transcript({
  styles,
  colors,
  captain,
  look,
  rows,
  loaded,
  running,
  permissions,
  onRespond,
  names,
  onOpenAgent,
  foundKey,
}: {
  foundKey: string | null;
  styles: Styles;
  colors: Colors;
  captain: CaptainOverview;
  look: Look;
  names: ReadonlyMap<string, string>;
  onOpenAgent: ((agentId: string) => void) | null;
  rows: ChatRow[];
  loaded: boolean;
  running: boolean;
  permissions: readonly ChatPermission[];
  onRespond: (id: string, response: PermissionResponse) => Promise<void>;
}) {
  const scroll = useRef<ScrollView>(null);
  const pinned = useRef(true);
  const offsets = useRef(new Map<string, number>());
  const onRowLayout = useCallback((key: string, y: number) => {
    offsets.current.set(key, y);
  }, []);
  // Find moves the transcript to its current match.
  useEffect(() => {
    if (!foundKey) return;
    const y = offsets.current.get(foundKey);
    if (y === undefined) return;
    pinned.current = false;
    scroll.current?.scrollTo({ y: Math.max(0, y - 80), animated: true });
  }, [foundKey, rows]);
  const onScroll = useCallback((event: NativeSyntheticEvent<NativeScrollEvent>) => {
    const { contentOffset, contentSize, layoutMeasurement } = event.nativeEvent;
    pinned.current = contentSize.height - contentOffset.y - layoutMeasurement.height < NEAR_BOTTOM;
  }, []);
  const follow = useCallback(() => {
    if (pinned.current) scroll.current?.scrollToEnd({ animated: false });
  }, []);
  // Only phones resize the list for the keyboard; web and desktop keep following content growth alone.
  const followOnLayout = Platform.OS === "web" ? undefined : follow;
  const lastRow = rows.at(-1);
  const typing = running && !(lastRow?.kind === "message" && lastRow.from === "captain");
  return (
    <ScrollView
      ref={scroll}
      style={styles.scroll}
      contentContainerStyle={styles.column}
      onScroll={onScroll}
      scrollEventThrottle={64}
      onContentSizeChange={follow}
      onLayout={followOnLayout}
    >
      {loaded && rows.length === 0 ? (
        <View style={styles.empty}>
          <CaptainAvatar shape={look.shape} color={look.color} state="listening" size={96} />
          <Text style={styles.emptyName}>{shortName(captain.id)}</Text>
          <Text style={styles.emptyHint}>
            Gobierna el dominio {captain.domain}. Escríbele para empezar.
          </Text>
        </View>
      ) : null}
      {rows.map((row) => (
        <RowFrame
          key={row.key}
          rowKey={row.key}
          found={row.key === foundKey}
          style={styles.found}
          onRowLayout={onRowLayout}
        >
          <ChatRowView
            styles={styles}
            colors={colors}
            row={row}
            look={look}
            names={names}
            onOpenAgent={onOpenAgent}
          />
        </RowFrame>
      ))}
      {permissions.map((permission) =>
        permission.kind === "question" ? (
          <QuestionCard
            key={permission.id}
            colors={colors}
            permission={permission}
            onRespond={onRespond}
          />
        ) : (
          <PermissionCard
            key={permission.id}
            colors={colors}
            permission={permission}
            onRespond={onRespond}
          />
        ),
      )}
      {typing && permissions.length === 0 ? (
        <View style={styles.typing}>
          <CaptainAvatar shape={look.shape} color={look.color} state="typing" size={AVATAR} />
          <Text style={styles.typingText}>escribiendo…</Text>
        </View>
      ) : null}
    </ScrollView>
  );
}

// When the chat shows a new Marinero moment, the side panel and the overview read again at once
// instead of on their next poll.
function useCrewRefresh(captainId: string, rows: readonly ChatRow[]) {
  const queryClient = useQueryClient();
  const crewRows = rows.filter((row) => row.kind === "crew").length;
  const seen = useRef(crewRows);
  useEffect(() => {
    if (crewRows === seen.current) return;
    seen.current = crewRows;
    queryClient.invalidateQueries({ queryKey: ["captains", "crew", captainId] }).catch(() => {});
    queryClient.invalidateQueries({ queryKey: OVERVIEW_KEY }).catch(() => {});
  }, [crewRows, captainId, queryClient]);
}

function CaptainChat({
  colors,
  captain,
  data,
  look,
  compact,
  navigation,
  openScreen,
  bookmarks,
}: {
  bookmarks: ReturnType<typeof useBookmarks>;
  colors: Colors;
  captain: CaptainOverview;
  data: Overview;
  look: Look;
  compact: boolean;
  navigation: PluginScreenProps["navigation"];
  openScreen: OpenScreen;
}) {
  const styles = chatStyles(colors);
  const chat = useChat(captain.agentId);
  useMarkRead(captain, chat.lastCaptainAt);
  useChatWatch(captain.id);
  const find = useFind(chat.rows, chat.loadOlder, chat.canLoadOlder);
  const showFind = find.show;
  useEffect(() => listenForFindKey(showFind), [showFind]);
  const [savedOpen, setSavedOpen] = useState(false);
  const toggleSaved = useCallback(() => setSavedOpen((value) => !value), []);
  const closeSaved = useCallback(() => setSavedOpen(false), []);
  const setFindQuery = find.setQuery;
  // A saved message is found like any text, so one further back reads earlier pages.
  const openBookmark = useCallback(
    (bookmark: Bookmark) => {
      setSavedOpen(false);
      showFind();
      setFindQuery(findNeedle(bookmark.excerpt));
    },
    [showFind, setFindQuery],
  );
  useCrewRefresh(captain.id, chat.rows);
  // Open by default where there is room for it; on a phone it replaces the chat when opened.
  const [panelOpen, setPanelOpen] = useState(!compact);
  const togglePanel = useCallback(() => setPanelOpen((value) => !value), []);
  const closePanel = useCallback(() => setPanelOpen(false), []);
  const keyboard = useKeyboardPane(styles.chatPane, !(compact && panelOpen));
  useFileLinks(captain.id, keyboard.ref, navigation);
  const agentId = captain.agentId;
  const onDetail = useCallback(
    () => openScreen({ screenId: "captain", params: { id: captain.id } }),
    [openScreen, captain.id],
  );
  const onSettings = useCallback(
    () => openScreen({ screenId: "captain", params: { id: captain.id, tab: "ajustes" } }),
    [openScreen, captain.id],
  );
  const onRaw = useMemo(
    () => (navigation && agentId ? () => navigation.openAgent({ agentId }) : null),
    [navigation, agentId],
  );
  const onOpenAgent = useMemo(
    () => (navigation ? (id: string) => navigation.openAgent({ agentId: id }) : null),
    [navigation],
  );
  const onOpenCrew = useMemo(
    () =>
      navigation
        ? (id: string, serverId: string | null) =>
            navigation.openAgent({ agentId: id, ...(serverId ? { serverId } : {}) })
        : null,
    [navigation],
  );
  const mine = useMemo(
    () => data.marineros.filter((marinero) => marinero.captainId === captain.id),
    [data.marineros, captain.id],
  );
  const names = useMemo(
    () =>
      new Map(
        mine.map((marinero) => [
          marinero.agentId,
          marinero.title ?? `Marinero ${marinero.agentId.slice(0, 8)}`,
        ]),
      ),
    [mine],
  );
  const working = mine.filter(
    (marinero) => marinero.status === "trabajando" && !marinero.archivedAt,
  ).length;
  const panel = (
    <CaptainPanel
      colors={colors}
      captain={captain}
      data={data}
      navigation={navigation}
      openScreen={openScreen}
      onClose={closePanel}
    />
  );
  if (compact && panelOpen) return <View style={styles.screen}>{panel}</View>;
  return (
    <View style={styles.split}>
      <View ref={keyboard.ref} style={keyboard.style} onLayout={keyboard.onLayout}>
        <Header
          styles={styles}
          colors={colors}
          captain={captain}
          look={look}
          waiting={chat.loaded ? waitingOn(chat.permissions) : look.waiting}
          running={chat.running}
          onDetail={onDetail}
          onSettings={onSettings}
          onRaw={onRaw}
          working={working}
          panelOpen={panelOpen}
          onTogglePanel={togglePanel}
          onFind={find.show}
          onSaved={toggleSaved}
        />
        {find.open ? (
          <FindBar
            colors={colors}
            query={find.query}
            position={find.position}
            busy={find.busy}
            onQuery={find.setQuery}
            onOlder={find.older}
            onNewer={find.newer}
            onClose={find.close}
          />
        ) : null}
        {savedOpen ? (
          <BookmarksPanel
            colors={colors}
            captainId={captain.id}
            entries={bookmarks.entries}
            ready={bookmarks.ready}
            onOpen={openBookmark}
            onRemove={bookmarks.remove}
            onClose={closeSaved}
          />
        ) : null}
        <Transcript
          styles={styles}
          colors={colors}
          captain={captain}
          look={look}
          names={names}
          onOpenAgent={onOpenAgent}
          foundKey={find.activeKey}
          rows={chat.rows}
          loaded={chat.loaded}
          running={chat.running}
          permissions={chat.permissions}
          onRespond={chat.respond}
        />
        {chat.error ? <Text style={styles.error}>{chat.error}</Text> : null}
        <Composer
          styles={styles}
          colors={colors}
          name={shortName(captain.id)}
          captainId={captain.id}
          agentId={agentId}
          running={chat.running}
          permissionCount={chat.permissions.length}
          tasks={chat.tasks}
          usage={chat.usage}
          onOpenCrew={onOpenCrew}
          onSend={chat.send}
          onStop={chat.stop}
        />
      </View>
      {panelOpen ? <View style={styles.sidePane}>{panel}</View> : null}
    </View>
  );
}

export function ChatScreen({
  theme,
  layout,
  params,
  navigation,
  openScreen,
}: PluginScreenProps & { openScreen: OpenScreen }) {
  const { colors } = theme;
  const styles = chatStyles(colors);
  const { data, error } = useOverview();
  usePublishGestures(data);
  const bookmarks = useBookmarks(params.id ?? "");
  const { voice } = useCaptainVoice(params.id ?? "");
  const actions = useMemo(() => ({ ...bookmarks.actions, voice }), [bookmarks.actions, voice]);
  const captain = data?.captains.find((item) => item.id === params.id);
  const look = useMemo(
    () => (captain && data ? lookFor(captain, data.asks) : null),
    [captain, data],
  );
  if (error) return <Text style={styles.error}>{errorText(error)}</Text>;
  if (!data) return <View style={styles.screen} />;
  if (!captain || !look) {
    return (
      <View style={styles.empty}>
        <Text style={styles.emptyName}>No existe ese Capitán</Text>
        <Text style={styles.emptyHint}>{params.id}</Text>
      </View>
    );
  }
  return (
    <MessageActionsContext.Provider value={actions}>
      <CaptainChat
        key={captain.id}
        bookmarks={bookmarks}
        colors={colors}
        captain={captain}
        data={data}
        look={look}
        compact={layout.compact}
        navigation={navigation}
        openScreen={openScreen}
      />
    </MessageActionsContext.Provider>
  );
}

export function chatScreen(openScreen: OpenScreen) {
  return function Chat(props: PluginScreenProps) {
    return <ChatScreen {...props} openScreen={openScreen} />;
  };
}
