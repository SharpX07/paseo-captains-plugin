import { useRpc } from "@getpaseo/plugin/client";
import { Icon } from "@getpaseo/plugin/client/ui";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Image,
  Pressable,
  ScrollView,
  type StyleProp,
  StyleSheet,
  Text,
  View,
  type ViewStyle,
} from "react-native";
import { imageTypeOf, shortAttachmentName } from "../shared/attachments";
import { readAttachmentRpc } from "../shared/rpc";
import { ImageViewer } from "./image-viewer";
import type { Colors } from "./kit";
import type { PendingAttachment } from "./use-attachments";

const THUMB = 64;
const THUMB_IN_BUBBLE = 112;

const sheets = new WeakMap<Colors, ReturnType<typeof buildStyles>>();
type Styles = ReturnType<typeof buildStyles>;

function chipStyles(colors: Colors) {
  let sheet = sheets.get(colors);
  if (!sheet) {
    sheet = buildStyles(colors);
    sheets.set(colors, sheet);
  }
  return sheet;
}

function buildStyles(c: Colors) {
  return StyleSheet.create({
    tray: { flexGrow: 0, marginBottom: 4 },
    trayContent: { gap: 8, paddingRight: 6, paddingTop: 6 },
    wrap: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
    thumb: {
      width: THUMB,
      height: THUMB,
      borderRadius: 12,
      overflow: "hidden",
      backgroundColor: c.surface2,
      borderWidth: 1,
      borderColor: c.border,
    },
    thumbBubble: {
      width: THUMB_IN_BUBBLE,
      height: THUMB_IN_BUBBLE,
      borderRadius: 12,
      overflow: "hidden",
      backgroundColor: c.surface2,
    },
    image: { width: "100%", height: "100%" },
    pill: {
      flexDirection: "row",
      alignItems: "center",
      gap: 6,
      maxWidth: 220,
      height: 36,
      paddingLeft: 10,
      paddingRight: 10,
      borderRadius: 12,
      backgroundColor: c.surface2,
      borderWidth: 1,
      borderColor: c.border,
    },
    pillInBubble: {
      flexDirection: "row",
      alignItems: "center",
      gap: 6,
      maxWidth: 220,
      paddingVertical: 5,
      paddingHorizontal: 9,
      borderRadius: 10,
      backgroundColor: c.surface1,
    },
    pillName: { color: c.foreground, fontSize: 13, flexShrink: 1 },
    remove: {
      position: "absolute",
      top: -6,
      right: -6,
      width: 20,
      height: 20,
      borderRadius: 10,
      alignItems: "center",
      justifyContent: "center",
      backgroundColor: c.surface1,
      borderWidth: 1,
      borderColor: c.border,
    },
  });
}

// Previews already read this session, so a bubble that scrolls back into view does not ask again.
const previews = new Map<string, Promise<string>>();

type ReadAttachment = (input: { path: string }) => Promise<{ mimeType: string; data: string }>;

function loadPreview(read: ReadAttachment, path: string) {
  let preview = previews.get(path);
  if (!preview) {
    preview = read({ path }).then((file) => `data:${file.mimeType};base64,${file.data}`);
    previews.set(path, preview);
    // A failure is not remembered: the next view tries again.
    preview.catch(() => previews.delete(path));
  }
  return preview;
}

function usePreview(path: string, enabled: boolean) {
  const read = useRpc(readAttachmentRpc);
  const [uri, setUri] = useState<string | null>(null);
  useEffect(() => {
    if (!enabled) return undefined;
    let alive = true;
    loadPreview(read, path).then(
      (value) => alive && setUri(value),
      () => undefined,
    );
    return () => {
      alive = false;
    };
  }, [read, path, enabled]);
  return uri;
}

function Remove({
  colors,
  id,
  name,
  onRemove,
}: {
  colors: Colors;
  id: number;
  name: string;
  onRemove: (id: number) => void;
}) {
  const press = useCallback(() => onRemove(id), [onRemove, id]);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Quitar ${name}`}
      onPress={press}
      style={chipStyles(colors).remove}
    >
      <Icon name="X" size={12} color={colors.foregroundMuted} />
    </Pressable>
  );
}

function Picture({ styles, uri, label }: { styles: Styles; uri: string | null; label: string }) {
  const source = useMemo(() => (uri ? { uri } : null), [uri]);
  if (!source) return null;
  return (
    <Image accessibilityLabel={label} source={source} style={styles.image} resizeMode="cover" />
  );
}

/** A thumbnail that opens the picture large over the chat when pressed. */
function ThumbButton({
  colors,
  uri,
  name,
  style,
}: {
  colors: Colors;
  uri: string | null;
  name: string;
  style: StyleProp<ViewStyle>;
}) {
  const [open, setOpen] = useState(false);
  const show = useCallback(() => setOpen(true), []);
  const hide = useCallback(() => setOpen(false), []);
  const image = useMemo(() => (open && uri ? { uri, label: name } : null), [open, uri, name]);
  return (
    <>
      <Pressable
        accessibilityRole="imagebutton"
        accessibilityLabel={`Abrir ${name}`}
        disabled={!uri}
        onPress={show}
        style={style}
      >
        <Picture styles={chipStyles(colors)} uri={uri} label={name} />
      </Pressable>
      <ImageViewer image={image} onClose={hide} />
    </>
  );
}

function PendingChip({
  colors,
  item,
  onRemove,
}: {
  colors: Colors;
  item: PendingAttachment;
  onRemove: (id: number) => void;
}) {
  const styles = chipStyles(colors);
  const uri = item.image ? `data:${item.image.mimeType};base64,${item.image.data}` : null;
  return (
    <View>
      {uri ? (
        <ThumbButton colors={colors} uri={uri} name={item.name} style={styles.thumb} />
      ) : (
        <View style={styles.pill}>
          <Icon name="FileText" size={16} color={colors.foregroundMuted} />
          <Text style={styles.pillName} numberOfLines={1}>
            {item.name}
          </Text>
        </View>
      )}
      <Remove colors={colors} id={item.id} name={item.name} onRemove={onRemove} />
    </View>
  );
}

/** The files waiting to go out, above the input: a thumbnail per image, a name for the rest. */
export function PendingAttachments({
  colors,
  items,
  onRemove,
}: {
  colors: Colors;
  items: readonly PendingAttachment[];
  onRemove: (id: number) => void;
}) {
  const styles = chipStyles(colors);
  if (items.length === 0) return null;
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      style={styles.tray}
      contentContainerStyle={styles.trayContent}
    >
      {items.map((item) => (
        <PendingChip key={item.id} colors={colors} item={item} onRemove={onRemove} />
      ))}
    </ScrollView>
  );
}

function SentChip({ colors, path }: { colors: Colors; path: string }) {
  const styles = chipStyles(colors);
  const name = shortAttachmentName(path);
  const isImage = imageTypeOf(name) !== null;
  const uri = usePreview(path, isImage);
  if (isImage) {
    return <ThumbButton colors={colors} uri={uri} name={name} style={styles.thumbBubble} />;
  }
  return (
    <View style={styles.pillInBubble}>
      <Icon name="FileText" size={14} color={colors.foregroundMuted} />
      <Text style={styles.pillName} numberOfLines={1}>
        {name}
      </Text>
    </View>
  );
}

/** The attachments a sent message names, as chips and thumbnails in its bubble. */
export function SentAttachments({ colors, paths }: { colors: Colors; paths: readonly string[] }) {
  if (paths.length === 0) return null;
  return (
    <View style={chipStyles(colors).wrap}>
      {paths.map((path) => (
        <SentChip key={path} colors={colors} path={path} />
      ))}
    </View>
  );
}
