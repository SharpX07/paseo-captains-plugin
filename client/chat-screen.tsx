import type { PluginScreenProps } from "@getpaseo/plugin/client";
import { Icon, Markdown, TextInput, useToast } from "@getpaseo/plugin/client/ui";
import { useCallback, useMemo, useRef, useState } from "react";
import {
  KeyboardAvoidingView,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  type TextInputKeyPressEventData,
  View,
} from "react-native";
import type { OpenScreen } from "./captains";
import { ChatControls } from "./chat-controls";
import { type ChatRow, clockTime } from "./chat-model";
import { CaptainAvatar, type Look, lookFor, MOOD_LABELS } from "./character";
import type { Colors } from "./kit";
import { type CaptainOverview, errorText, shortName, useMarkRead, useOverview } from "./overview";
import { type ChatPermission, useChat } from "./use-chat";

const AVATAR = 30;
const COLUMN = 760;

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

function buildStyles(c: Colors) {
  return StyleSheet.create({
    screen: { flex: 1, backgroundColor: c.surface0 },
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
    composerFooter: { flexDirection: "row", alignItems: "center", gap: 8, marginLeft: -6 },
    permission: {
      marginTop: 14,
      marginLeft: AVATAR + 8,
      padding: 14,
      gap: 8,
      borderRadius: 16,
      borderWidth: 1,
      borderColor: c.statusWarning,
      backgroundColor: c.surface1,
      maxWidth: 520,
    },
    permissionTitle: { color: c.foreground, fontSize: 14, fontWeight: "600" },
    permissionText: { color: c.foregroundMuted, fontSize: 13, lineHeight: 18 },
    permissionActions: { flexDirection: "row", gap: 8, marginTop: 2 },
    allow: {
      paddingVertical: 7,
      paddingHorizontal: 14,
      borderRadius: 16,
      backgroundColor: c.accent,
    },
    allowText: { color: c.accentForeground, fontSize: 13, fontWeight: "600" },
    deny: {
      paddingVertical: 7,
      paddingHorizontal: 14,
      borderRadius: 16,
      backgroundColor: c.surface2,
    },
    denyText: { color: c.foreground, fontSize: 13, fontWeight: "500" },
    input: {
      color: c.foreground,
      fontSize: 15,
      lineHeight: 20,
      minHeight: 36,
      maxHeight: 160,
      paddingVertical: 8,
      borderWidth: 0,
      backgroundColor: "transparent",
    },
    send: {
      width: 36,
      height: 36,
      borderRadius: 18,
      backgroundColor: c.accent,
      alignItems: "center",
      justifyContent: "center",
    },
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
  row,
  look,
}: {
  styles: Styles;
  row: Extract<ChatRow, { kind: "message" }>;
  look: Look;
}) {
  const mine = row.from === "miguel";
  const shape = bubbleStyle(styles, mine, row.first, row.last);
  if (mine) {
    return (
      <>
        {row.first ? <View style={styles.runStart} /> : null}
        <View style={styles.rowRight}>
          <View style={row.pending ? StyleSheet.compose(shape, styles.pending) : shape}>
            <Text selectable style={styles.textMine}>
              {row.text}
            </Text>
          </View>
        </View>
      </>
    );
  }
  return (
    <>
      {row.first ? <View style={styles.runStart} /> : null}
      <View style={styles.rowLeft}>
        <View style={styles.avatarSlot}>
          {row.last ? (
            <CaptainAvatar shape={look.shape} color={look.color} state="idle" size={AVATAR} />
          ) : null}
        </View>
        <View style={shape}>
          <Markdown>{row.text}</Markdown>
        </View>
      </View>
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

function ChatRowView({
  styles,
  colors,
  row,
  look,
}: {
  styles: Styles;
  colors: Colors;
  row: ChatRow;
  look: Look;
}) {
  switch (row.kind) {
    case "message":
      return <Message styles={styles} row={row} look={look} />;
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
  running,
  onDetail,
  onSettings,
  onRaw,
}: {
  styles: Styles;
  colors: Colors;
  captain: CaptainOverview;
  look: Look;
  running: boolean;
  onDetail: () => void;
  onSettings: () => void;
  onRaw: (() => void) | null;
}) {
  const state = running && look.state === "idle" ? "working" : look.state;
  return (
    <View style={styles.header}>
      <CaptainAvatar shape={look.shape} color={look.color} state={state} size={40} />
      <View style={styles.headerText}>
        <Text style={styles.name} numberOfLines={1}>
          {shortName(captain.id)}
        </Text>
        <Text style={running ? styles.statusLive : styles.status} numberOfLines={1}>
          {running ? "Trabajando…" : `${MOOD_LABELS[state]} · dominio ${captain.domain}`}
        </Text>
      </View>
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
    </View>
  );
}

function Composer({
  styles,
  colors,
  name,
  agentId,
  onSend,
}: {
  styles: Styles;
  colors: Colors;
  name: string;
  agentId: string | null;
  onSend: (text: string) => Promise<void>;
}) {
  const toast = useToast();
  const [draft, setDraft] = useState("");
  const ready = draft.trim().length > 0;
  const submit = useCallback(() => {
    const text = draft.trim();
    if (!text) return;
    setDraft("");
    onSend(text).catch((error: unknown) => {
      setDraft(text);
      toast.show(errorText(error), { variant: "error" });
    });
  }, [draft, onSend, toast]);
  // Enter sends on a keyboard; Shift+Enter keeps the newline.
  const onKeyPress = useCallback(
    (event: NativeSyntheticEvent<TextInputKeyPressEventData>) => {
      const native = event.nativeEvent as TextInputKeyPressEventData & { shiftKey?: boolean };
      if (Platform.OS !== "web" || native.key !== "Enter" || native.shiftKey) return;
      event.preventDefault();
      submit();
    },
    [submit],
  );
  return (
    <View style={styles.composerBar}>
      <View style={styles.composer}>
        <TextInput
          accessibilityLabel={`Mensaje para ${name}`}
          value={draft}
          onChangeText={setDraft}
          onKeyPress={onKeyPress}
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
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Enviar"
            disabled={!ready}
            onPress={submit}
            style={ready ? styles.send : styles.sendDisabled}
          >
            <Icon
              name="ArrowUp"
              size={18}
              color={ready ? colors.accentForeground : colors.foregroundMuted}
            />
          </Pressable>
        </View>
      </View>
    </View>
  );
}

function PermissionCard({
  styles,
  permission,
  onRespond,
}: {
  styles: Styles;
  permission: ChatPermission;
  onRespond: (id: string, allow: boolean) => void;
}) {
  const allow = useCallback(() => onRespond(permission.id, true), [onRespond, permission.id]);
  const deny = useCallback(() => onRespond(permission.id, false), [onRespond, permission.id]);
  return (
    <View style={styles.permission}>
      <Text style={styles.permissionTitle}>
        {permission.title ?? `Quiere usar ${permission.name}`}
      </Text>
      {permission.description ? (
        <Text style={styles.permissionText} numberOfLines={6}>
          {permission.description}
        </Text>
      ) : null}
      <View style={styles.permissionActions}>
        <Pressable accessibilityRole="button" onPress={allow} style={styles.allow}>
          <Text style={styles.allowText}>Permitir</Text>
        </Pressable>
        <Pressable accessibilityRole="button" onPress={deny} style={styles.deny}>
          <Text style={styles.denyText}>Rechazar</Text>
        </Pressable>
      </View>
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
}: {
  styles: Styles;
  colors: Colors;
  captain: CaptainOverview;
  look: Look;
  rows: ChatRow[];
  loaded: boolean;
  running: boolean;
  permissions: readonly ChatPermission[];
  onRespond: (id: string, allow: boolean) => void;
}) {
  const scroll = useRef<ScrollView>(null);
  const pinned = useRef(true);
  const onScroll = useCallback((event: NativeSyntheticEvent<NativeScrollEvent>) => {
    const { contentOffset, contentSize, layoutMeasurement } = event.nativeEvent;
    pinned.current = contentSize.height - contentOffset.y - layoutMeasurement.height < NEAR_BOTTOM;
  }, []);
  const follow = useCallback(() => {
    if (pinned.current) scroll.current?.scrollToEnd({ animated: false });
  }, []);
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
        <ChatRowView key={row.key} styles={styles} colors={colors} row={row} look={look} />
      ))}
      {permissions.map((permission) => (
        <PermissionCard
          key={permission.id}
          styles={styles}
          permission={permission}
          onRespond={onRespond}
        />
      ))}
      {typing && permissions.length === 0 ? (
        <View style={styles.typing}>
          <CaptainAvatar shape={look.shape} color={look.color} state="typing" size={AVATAR} />
          <Text style={styles.typingText}>escribiendo…</Text>
        </View>
      ) : null}
    </ScrollView>
  );
}

function CaptainChat({
  colors,
  captain,
  look,
  navigation,
  openScreen,
}: {
  colors: Colors;
  captain: CaptainOverview;
  look: Look;
  navigation: PluginScreenProps["navigation"];
  openScreen: OpenScreen;
}) {
  const styles = chatStyles(colors);
  const chat = useChat(captain.agentId);
  useMarkRead(captain, chat.lastCaptainAt);
  const agentId = captain.agentId;
  const onDetail = useCallback(
    () => openScreen({ screenId: "captain", params: { id: captain.id } }),
    [openScreen, captain.id],
  );
  const onSettings = useCallback(
    () => openScreen({ screenId: "captain", params: { id: captain.id, tab: "ajustes" } }),
    [openScreen, captain.id],
  );
  const toast = useToast();
  const { respond: respondTo } = chat;
  const respond = useCallback(
    (id: string, allow: boolean) => {
      respondTo(id, allow).catch((error: unknown) =>
        toast.show(errorText(error), { variant: "error" }),
      );
    },
    [respondTo, toast],
  );
  const onRaw = useMemo(
    () => (navigation && agentId ? () => navigation.openAgent({ agentId }) : null),
    [navigation, agentId],
  );
  return (
    <KeyboardAvoidingView
      style={styles.screen}
      behavior={Platform.OS === "ios" ? "padding" : undefined}
    >
      <Header
        styles={styles}
        colors={colors}
        captain={captain}
        look={look}
        running={chat.running}
        onDetail={onDetail}
        onSettings={onSettings}
        onRaw={onRaw}
      />
      <Transcript
        styles={styles}
        colors={colors}
        captain={captain}
        look={look}
        rows={chat.rows}
        loaded={chat.loaded}
        running={chat.running}
        permissions={chat.permissions}
        onRespond={respond}
      />
      {chat.error ? <Text style={styles.error}>{chat.error}</Text> : null}
      <Composer
        styles={styles}
        colors={colors}
        name={shortName(captain.id)}
        agentId={agentId}
        onSend={chat.send}
      />
    </KeyboardAvoidingView>
  );
}

export function ChatScreen({
  theme,
  params,
  navigation,
  openScreen,
}: PluginScreenProps & { openScreen: OpenScreen }) {
  const { colors } = theme;
  const styles = chatStyles(colors);
  const { data, error } = useOverview();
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
    <CaptainChat
      key={captain.id}
      colors={colors}
      captain={captain}
      look={look}
      navigation={navigation}
      openScreen={openScreen}
    />
  );
}

export function chatScreen(openScreen: OpenScreen) {
  return function Chat(props: PluginScreenProps) {
    return <ChatScreen {...props} openScreen={openScreen} />;
  };
}
