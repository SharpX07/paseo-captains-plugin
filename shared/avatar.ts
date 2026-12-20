// The characters a Capitán can wear: the picker shapes and colors of the vendored
// client/vendor/grokbot.js. Shared so the daemon validates what the app sends.
export const AVATAR_SHAPES = [
  "circle",
  "cloud",
  "diamond",
  "sparkle",
  "clover",
  "pebble",
  "flower",
  "drop",
  "pill",
  "triangle",
  "pentagon",
  "gear",
  "hexagon",
] as const;

export const AVATAR_COLORS = [
  "black",
  "brown",
  "red",
  "tangerine",
  "orange",
  "green",
  "teal",
  "blue",
  "purple",
  "pink",
  "gray",
] as const;

export type AvatarShape = (typeof AVATAR_SHAPES)[number];
export type AvatarColor = (typeof AVATAR_COLORS)[number];

export interface Avatar {
  shape: AvatarShape;
  color: AvatarColor;
}

function isShape(value: string | null | undefined): value is AvatarShape {
  return AVATAR_SHAPES.some((shape) => shape === value);
}

function isColor(value: string | null | undefined): value is AvatarColor {
  return AVATAR_COLORS.some((color) => color === value);
}

// A Capitán without a chosen character gets one derived from its id, so it never changes.
export function avatarFor(captain: {
  id: string;
  avatarShape?: string | null;
  avatarColor?: string | null;
}): Avatar {
  let hash = 0;
  for (const char of captain.id) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  return {
    shape: isShape(captain.avatarShape)
      ? captain.avatarShape
      : AVATAR_SHAPES[hash % AVATAR_SHAPES.length],
    color: isColor(captain.avatarColor)
      ? captain.avatarColor
      : AVATAR_COLORS[(hash >>> 8) % AVATAR_COLORS.length],
  };
}
