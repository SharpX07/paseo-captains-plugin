// Adaptado de paseo-bots (MIT): client/speech.ts
import { useSettings } from "@getpaseo/plugin/client";
import { useCallback, useSyncExternalStore } from "react";
import { Platform } from "react-native";
import { speechChunks, voiceSettings } from "../shared/speech";

// Replies read aloud with the device's own voices (the web's speech
// synthesis), one reading at a time: starting another stops the last.
// This plugin typechecks without the DOM library, so declare what's used.

export interface DeviceVoice {
  name: string;
  lang: string;
}
interface Utterance {
  voice: DeviceVoice | null;
  lang: string;
  addEventListener(type: "end" | "error", listener: () => void): void;
}
interface Synthesis {
  getVoices(): DeviceVoice[];
  speak(utterance: Utterance): void;
  cancel(): void;
  addEventListener(type: "voiceschanged", listener: () => void): void;
  removeEventListener(type: "voiceschanged", listener: () => void): void;
}
declare const SpeechSynthesisUtterance: new (text: string) => Utterance;

const synth = (globalThis as { speechSynthesis?: Synthesis }).speechSynthesis;

/** Paseo's desktop app can read aloud; its phone apps can't from a plugin. */
export const canSpeak = Platform.OS === "web" && !!synth;

let speaking: string | null = null;
const listeners = new Set<() => void>();
const changed = () => listeners.forEach((listener) => listener());
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};

/** Reads `text` with the named voice (the default one when it isn't on this device). `key` identifies the reading for useSpeaking. */
export function speak(key: string, text: string, voiceName: string | null): void {
  if (!synth) return;
  synth.cancel();
  const voice = voiceName ? synth.getVoices().find((entry) => entry.name === voiceName) : undefined;
  const chunks = speechChunks(text);
  if (chunks.length === 0) return;
  const done = () => {
    if (speaking !== key) return;
    speaking = null;
    changed();
  };
  speaking = key;
  changed();
  chunks.forEach((chunk, index) => {
    const utterance = new SpeechSynthesisUtterance(chunk);
    if (voice) {
      utterance.voice = voice;
      utterance.lang = voice.lang;
    }
    utterance.addEventListener("error", done);
    if (index === chunks.length - 1) utterance.addEventListener("end", done);
    synth.speak(utterance);
  });
}

export function stopSpeaking(): void {
  synth?.cancel();
  speaking = null;
  changed();
}

/** Whether the reading `key` is going on. */
export function useSpeaking(key: string): boolean {
  return useSyncExternalStore(subscribe, () => speaking === key);
}

// Voices load late in some browsers; the cached list only changes when they arrive.
const noVoices: DeviceVoice[] = [];
let voicesCache: DeviceVoice[] = noVoices;
const readVoices = () => {
  const voices = synth?.getVoices() ?? [];
  if (voices.length && voices.length !== voicesCache.length) voicesCache = voices;
  return voicesCache;
};
const subscribeVoices = (listener: () => void) => {
  synth?.addEventListener("voiceschanged", listener);
  return () => synth?.removeEventListener("voiceschanged", listener);
};

/** This device's voices in the languages the user reads, or all of them when none match. */
export function useVoices(): DeviceVoice[] {
  const all = useSyncExternalStore(subscribeVoices, readVoices);
  const languages = new Set(
    (
      (globalThis as { navigator?: { languages?: readonly string[] } }).navigator?.languages ?? []
    ).map((language) => language.split("-")[0]!.toLowerCase()),
  );
  const preferred = all.filter((voice) =>
    languages.has(voice.lang.split(/[-_]/)[0]!.toLowerCase()),
  );
  return (preferred.length ? preferred : all).slice().sort((a, b) => a.name.localeCompare(b.name));
}

/** The voice this device reads a Capitán with (null: the system's), and how to change it. */
export function useCaptainVoice(captainId: string) {
  const settings = useSettings(voiceSettings);
  const voice = settings.status === "ready" ? (settings.values.voices[captainId] ?? null) : null;
  const setVoice = useCallback(
    async (name: string) => {
      if (settings.status !== "ready") return;
      const others = Object.entries(settings.values.voices).filter(([id]) => id !== captainId);
      const voices = Object.fromEntries(name ? [...others, [captainId, name]] : others);
      if (!(await settings.save({ voices }, settings.revision))) {
        throw new Error(settings.saveError ?? "No se pudo guardar la voz");
      }
    },
    [settings, captainId],
  );
  return { voice, setVoice };
}
