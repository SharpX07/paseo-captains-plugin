// Types for the vendored grokbot.js: only the API this plugin uses.

export type GrokBotState =
  | "idle"
  | "typing"
  | "working"
  | "done"
  | "alert"
  | "notify"
  | "sleeping"
  | "sad"
  | "listening";

export interface GrokBotOptions {
  shape?: string;
  color?: string;
  size?: number;
  state?: GrokBotState;
  followPointer?: boolean;
  autonomous?: boolean;
  /** Half-size of the viewBox. Larger leaves room for the orbit trails of `working`. */
  extent?: number;
  still?: boolean;
}

declare class GrokBot {
  /** `host` is a DOM element; typed as unknown because the plugin builds without the DOM library. */
  constructor(host: unknown, options?: GrokBotOptions);
  setState(state: GrokBotState): this;
  setShape(shape: string): this;
  setColor(color: string): this;
  setSize(px: number): this;
  bounce(power?: number): this;
  spin(dir?: number): this;
  destroy(): void;

  static readonly PICKER_SHAPES: readonly string[];
  static readonly PICKER_COLORS: readonly string[];
  static readonly COLORS: Readonly<Record<string, string>>;
  static toSVG(shape?: string, color?: string, size?: number): string;
}

export default GrokBot;
