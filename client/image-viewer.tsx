import { Icon } from "@getpaseo/plugin/client/ui";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Animated,
  Image,
  type ImageLoadEventData,
  Modal,
  type NativeSyntheticEvent,
  Platform,
  Pressable,
  StatusBar,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from "react-native";
import { listenForEscape, listenForWheel } from "./web";
import { useZoom } from "./use-zoom";
import { fitContent, naturalSizeOf, type Room, type Size } from "./zoom-geometry";

// Same role as Paseo's AttachmentLightbox (packages/app/src/components/attachment-lightbox.tsx):
// the picture over a dark backdrop with zoom (Paseo's ZoomableImage), closed by Esc, back, a tap
// outside the unzoomed picture or the X. Paseo's version leans on app-only modules (overlay
// registry, gesture handler, reanimated), so this one is react-native only. The back gesture
// arrives as onRequestClose; Esc on web is caught by `listenForEscape`.
const PADDING = 16;
const BACKDROP = "rgba(0,0,0,0.9)";

interface ViewerImage {
  uri: string;
  label: string;
}

interface Margins {
  top: number;
  side: number;
}

// The plugin SDK does not expose the safe area (Paseo's lightbox reads it with useSafeAreaInsets),
// so the margins are fixed guesses per platform. iOS is sized for the worst common case, a Dynamic
// Island iPhone: ~59 pt at the top, the home indicator at the bottom and the notch side in
// landscape. Older iPhones just get a little extra margin. Android reads the status bar height.
// The picture is centred in the window, so top and bottom share the larger of the two.
function viewerMargins(landscape: boolean): Margins {
  if (Platform.OS === "ios") return { top: 60, side: landscape ? 48 : PADDING };
  if (Platform.OS === "android") return { top: (StatusBar.currentHeight ?? 24) + 8, side: PADDING };
  return { top: PADDING, side: PADDING };
}

// React Native pins an iPhone modal to portrait unless told otherwise.
const ORIENTATIONS: ("portrait" | "portrait-upside-down" | "landscape-left" | "landscape-right")[] =
  ["portrait", "portrait-upside-down", "landscape-left", "landscape-right"];

function Picture({
  image,
  viewport,
  margins,
  onClose,
}: {
  image: ViewerImage;
  viewport: Size;
  margins: Margins;
  onClose: () => void;
}) {
  const [natural, setNatural] = useState<Size | null>(null);
  const [failed, setFailed] = useState(false);
  const canvas = useRef<View>(null);
  const source = useMemo(() => ({ uri: image.uri }), [image.uri]);
  const available = useMemo(
    () => ({
      width: viewport.width - margins.side * 2,
      height: viewport.height - margins.top * 2,
    }),
    [viewport, margins],
  );
  const fitted = useMemo(
    () => (natural ? fitContent(natural, available) : null),
    [natural, available],
  );
  const room = useMemo<Room | null>(
    () => (fitted ? { viewport, fitted } : null),
    [fitted, viewport],
  );
  const zoom = useZoom(room, onClose);
  useEffect(() => listenForWheel(canvas.current, zoom.onWheel), [zoom.onWheel]);
  // An image that reports no size is fitted as if it filled the room: `contain` still draws it right.
  const handleLoad = useCallback(
    (event: NativeSyntheticEvent<ImageLoadEventData>) =>
      setNatural(naturalSizeOf(event.nativeEvent) ?? available),
    [available],
  );
  const handleError = useCallback(() => setFailed(true), []);
  // Until the size is known the image is laid out hidden at the full room, only to load.
  const frame = useMemo(
    () => [styles.frame, fitted ?? available, zoom.style, fitted ? null : styles.hidden],
    [fitted, available, zoom.style],
  );
  return (
    <View ref={canvas} style={styles.canvas} {...zoom.panHandlers}>
      {failed ? (
        <Text style={styles.error}>No se pudo abrir</Text>
      ) : (
        <Animated.View style={frame}>
          <Image
            accessibilityLabel={image.label}
            source={source}
            style={styles.image}
            resizeMode="contain"
            onLoad={handleLoad}
            onError={handleError}
          />
        </Animated.View>
      )}
    </View>
  );
}

/** Opens `image` large over the chat; `null` keeps it closed. */
export function ImageViewer({
  image,
  onClose,
}: {
  image: ViewerImage | null;
  onClose: () => void;
}) {
  const window = useWindowDimensions();
  const margins = useMemo(() => viewerMargins(window.width > window.height), [window]);
  const viewport = useMemo(() => ({ width: window.width, height: window.height }), [window]);
  // Android lays a modal out below the system bars first; size it to the window from frame one.
  const rootStyle = useMemo(
    () => [styles.root, Platform.OS === "android" ? viewport : null],
    [viewport],
  );
  const closeStyle = useMemo(
    () => [styles.close, { top: margins.top - 4, right: margins.side }],
    [margins],
  );
  useEffect(() => (image ? listenForEscape(onClose) : undefined), [image, onClose]);
  if (!image) return null;
  return (
    <Modal
      transparent
      animationType="fade"
      statusBarTranslucent
      visible
      onRequestClose={onClose}
      supportedOrientations={ORIENTATIONS}
    >
      <View style={rootStyle}>
        <Picture image={image} viewport={viewport} margins={margins} onClose={onClose} />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Cerrar"
          onPress={onClose}
          style={closeStyle}
        >
          <Icon name="X" size={20} color="#ffffff" />
        </Pressable>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: BACKDROP },
  canvas: { ...StyleSheet.absoluteFillObject, alignItems: "center", justifyContent: "center" },
  frame: { flexShrink: 0 },
  hidden: { opacity: 0 },
  image: { width: "100%", height: "100%" },
  error: { fontSize: 14, color: "#ffffff" },
  close: {
    position: "absolute",
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(255,255,255,0.18)",
  },
});
