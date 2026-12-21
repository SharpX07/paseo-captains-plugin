// The viewer's zoom maths, as pure functions, after Paseo's zoomable viewport
// (packages/app/src/components/zoomable-viewport/geometry.ts). The picture is fitted to the room and
// centred in the viewport; `x`/`y` move it from the centre and `scale` grows it about the centre.
// Points are measured from the viewport's top-left corner.

export interface Size {
  width: number;
  height: number;
}

export interface Point {
  x: number;
  y: number;
}

export interface Transform {
  scale: number;
  x: number;
  y: number;
}

/** The viewport, and the fitted picture sitting in the middle of it at scale 1. */
export interface Room {
  viewport: Size;
  fitted: Size;
}

export const FIT: Transform = { scale: 1, x: 0, y: 0 };
const MAX_SCALE = 8;
const DOUBLE_TAP_SCALE = 2;
const ZOOMED = 1.01;
const TAP_SLOP = 8;
const DOUBLE_TAP_MS = 300;
const DOUBLE_TAP_DISTANCE = 32;
const ORIGIN: Point = { x: 0, y: 0 };

/** The picture's size from an Image `onLoad` event: native reports `source`, web a DOM event
 * whose target is the loaded <img>. Null when the event carries neither. */
export function naturalSizeOf(nativeEvent: unknown): Size | null {
  const event = nativeEvent as {
    source?: Partial<Size>;
    target?: { naturalWidth?: number; naturalHeight?: number };
  } | null;
  const width = event?.source?.width ?? event?.target?.naturalWidth ?? 0;
  const height = event?.source?.height ?? event?.target?.naturalHeight ?? 0;
  return width > 0 && height > 0 ? { width, height } : null;
}

/** The largest size with the picture's proportions that fits the room. */
export function fitContent(content: Size, room: Size): Size {
  const scale = Math.min(room.width / content.width, room.height / content.height);
  return { width: content.width * scale, height: content.height * scale };
}

function clamp(value: number, low: number, high: number) {
  return Math.min(high, Math.max(low, value));
}

/** The scale in 1..8 with the offsets held where the zoomed picture leaves no gap at an edge. */
function clampTransform(transform: Transform, { viewport, fitted }: Room): Transform {
  const scale = clamp(transform.scale, 1, MAX_SCALE);
  const limitX = Math.max(0, (fitted.width * scale - viewport.width) / 2);
  const limitY = Math.max(0, (fitted.height * scale - viewport.height) / 2);
  return { scale, x: clamp(transform.x, -limitX, limitX), y: clamp(transform.y, -limitY, limitY) };
}

/** Changes the scale keeping the picture point under `focal` where it is. */
export function zoomAt(transform: Transform, scale: number, focal: Point, room: Room): Transform {
  const next = clamp(scale, 1, MAX_SCALE);
  const fromCenterX = focal.x - room.viewport.width / 2;
  const fromCenterY = focal.y - room.viewport.height / 2;
  const ratio = next / transform.scale;
  return clampTransform(
    {
      scale: next,
      x: fromCenterX - (fromCenterX - transform.x) * ratio,
      y: fromCenterY - (fromCenterY - transform.y) * ratio,
    },
    room,
  );
}

function panBy(transform: Transform, delta: Point, room: Room): Transform {
  return clampTransform({ ...transform, x: transform.x + delta.x, y: transform.y + delta.y }, room);
}

function isInside(point: Point, transform: Transform, { viewport, fitted }: Room) {
  const dx = Math.abs(point.x - viewport.width / 2 - transform.x);
  const dy = Math.abs(point.y - viewport.height / 2 - transform.y);
  return dx <= (fitted.width * transform.scale) / 2 && dy <= (fitted.height * transform.scale) / 2;
}

/** A double tap or click: back to fit when zoomed, otherwise 2x on the point. */
export function toggleZoom(transform: Transform, point: Point, room: Room): Transform {
  return transform.scale > ZOOMED ? FIT : zoomAt(transform, DOUBLE_TAP_SCALE, point, room);
}

/** The scale after one wheel notch: scrolling up zooms in. */
export function wheelScale(transform: Transform, deltaY: number) {
  return transform.scale * clamp(Math.exp(-deltaY * 0.01), 0.8, 1.25);
}

export interface Tap {
  at: number;
  point: Point;
}

/** A second tap close to the first zooms; one outside the unzoomed picture closes. */
export function resolveTap(
  previous: Tap | null,
  tap: Tap,
  transform: Transform,
  room: Room,
): "toggle" | "close" | "wait" {
  const quick = previous !== null && tap.at - previous.at <= DOUBLE_TAP_MS;
  if (quick && distance([previous.point, tap.point]) <= DOUBLE_TAP_DISTANCE) return "toggle";
  const outside = transform.scale <= ZOOMED && !isInside(tap.point, transform, room);
  return outside ? "close" : "wait";
}

function distance(points: readonly Point[]) {
  return points.length < 2 ? 0 : Math.hypot(points[0].x - points[1].x, points[0].y - points[1].y);
}

function midpoint(points: readonly Point[]): Point {
  if (points.length < 2) return points[0] ?? ORIGIN;
  return { x: (points[0].x + points[1].x) / 2, y: (points[0].y + points[1].y) / 2 };
}

/** One touch gesture, from the first finger down to the last one up. */
export interface Session {
  fingers: 1 | 2;
  /** One finger: where it went down and the transform then. */
  anchor: Point;
  base: Transform;
  /** Two fingers: how far apart and where, at the last step. */
  spread: number;
  center: Point;
  /** The finger passed the tap slop or a second one joined: not a tap. */
  moved: boolean;
}

export function beginSession(points: readonly Point[], base: Transform, moved = false): Session {
  const fingers = points.length >= 2 ? 2 : 1;
  return {
    fingers,
    anchor: points[0] ?? ORIGIN,
    base,
    spread: distance(points),
    center: midpoint(points),
    moved: moved || fingers === 2,
  };
}

/** Moves the gesture to the fingers' new positions. A finger joining or leaving starts over from
 * where the picture is now, so nothing jumps. */
export function moveSession(
  session: Session,
  points: readonly Point[],
  transform: Transform,
  room: Room,
): { session: Session; transform: Transform } {
  if (points.length === 0) return { session, transform };
  if ((points.length >= 2 ? 2 : 1) !== session.fingers) {
    return { session: beginSession(points, transform, session.moved), transform };
  }
  if (session.fingers === 2) {
    const center = midpoint(points);
    const spread = distance(points);
    const delta = { x: center.x - session.center.x, y: center.y - session.center.y };
    const dragged = panBy(transform, delta, room);
    const scale = dragged.scale * (session.spread > 0 ? spread / session.spread : 1);
    return {
      session: { ...session, spread, center },
      transform: zoomAt(dragged, scale, center, room),
    };
  }
  const delta = { x: points[0].x - session.anchor.x, y: points[0].y - session.anchor.y };
  const moved = session.moved || Math.hypot(delta.x, delta.y) > TAP_SLOP;
  const next = moved ? panBy(session.base, delta, room) : transform;
  return { session: { ...session, moved }, transform: next };
}
