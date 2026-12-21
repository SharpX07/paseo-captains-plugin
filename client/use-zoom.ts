import { useCallback, useMemo, useRef } from "react";
import { Animated, PanResponder, type GestureResponderEvent } from "react-native";
import {
  beginSession,
  FIT,
  moveSession,
  type Point,
  resolveTap,
  type Room,
  type Session,
  type Tap,
  toggleZoom,
  type Transform,
  wheelScale,
  zoomAt,
} from "./zoom-geometry";

function pointsOf(event: GestureResponderEvent): Point[] {
  return event.nativeEvent.touches.map((touch) => ({ x: touch.pageX, y: touch.pageY }));
}

/** Zoom and pan for the viewer's picture with react-native's PanResponder and Animated only: one
 * finger drags, two pinch, a double tap or click zooms, a tap outside the unzoomed picture calls
 * `onClose`. The maths is in zoom-geometry.ts; this keeps the gesture state and the animated
 * values. `onWheel` is for the web, where the mouse wheel zooms. */
export function useZoom(room: Room | null, onClose: () => void) {
  const values = useRef({
    scale: new Animated.Value(1),
    x: new Animated.Value(0),
    y: new Animated.Value(0),
  }).current;
  const live = useRef({ room, onClose });
  live.current = { room, onClose };
  const transform = useRef<Transform>(FIT);
  const session = useRef<Session | null>(null);
  const last = useRef<Point>({ x: 0, y: 0 });
  const lastTap = useRef<Tap | null>(null);

  const apply = useCallback(
    (next: Transform) => {
      transform.current = next;
      values.scale.setValue(next.scale);
      values.x.setValue(next.x);
      values.y.setValue(next.y);
    },
    [values],
  );

  const release = useCallback(() => {
    const ended = session.current;
    session.current = null;
    const current = live.current;
    if (!ended || ended.moved || !current.room) return;
    const tap = { at: Date.now(), point: last.current };
    const action = resolveTap(lastTap.current, tap, transform.current, current.room);
    lastTap.current = action === "wait" ? tap : null;
    if (action === "toggle") apply(toggleZoom(transform.current, tap.point, current.room));
    if (action === "close") current.onClose();
  }, [apply]);

  const panResponder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: () => true,
        onPanResponderGrant: (event) => {
          const points = pointsOf(event);
          last.current = points[0] ?? last.current;
          session.current = beginSession(points, transform.current);
        },
        onPanResponderMove: (event) => {
          const { room: current } = live.current;
          const points = pointsOf(event);
          last.current = points[0] ?? last.current;
          if (!session.current || !current) return;
          const step = moveSession(session.current, points, transform.current, current);
          session.current = step.session;
          if (step.transform !== transform.current) apply(step.transform);
        },
        onPanResponderRelease: release,
        onPanResponderTerminate: () => {
          session.current = null;
        },
      }),
    [apply, release],
  );

  const onWheel = useCallback(
    (wheel: { deltaY: number; x: number; y: number }) => {
      const current = live.current.room;
      if (!current) return;
      const scale = wheelScale(transform.current, wheel.deltaY);
      apply(zoomAt(transform.current, scale, { x: wheel.x, y: wheel.y }, current));
    },
    [apply],
  );

  const style = useMemo(
    () => ({
      transform: [{ translateX: values.x }, { translateY: values.y }, { scale: values.scale }],
    }),
    [values],
  );
  return { panHandlers: panResponder.panHandlers, style, onWheel };
}
