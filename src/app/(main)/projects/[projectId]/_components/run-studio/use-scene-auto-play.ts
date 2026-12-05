"use client";

import { useEffect, useState } from "react";

type PlaybackStatus = "started" | "done";
const scenes = new Map<string, PlaybackStatus>();

function playbackStatus(key: string): PlaybackStatus | null {
  try {
    if (typeof window !== "undefined") {
      const stored = window.sessionStorage.getItem(`run-scene-playback:${key}`);
      if (stored === "started" || stored === "done") return stored;
    }
  } catch {
    // In-memory tracking still works when browser storage is unavailable.
  }
  return scenes.get(key) ?? null;
}

function rememberPlayback(key: string, status: PlaybackStatus) {
  scenes.set(key, status);
  try {
    window.sessionStorage.setItem(`run-scene-playback:${key}`, status);
  } catch {
    // Playback must also work in browsers that block storage.
  }
}

export function useSceneAutoPlay(
  key: string,
  active: boolean,
  ready: boolean,
  reducedMotion: boolean,
  finished = false,
) {
  const [claimedKey, setClaimedKey] = useState<string | null>(() =>
    active && !reducedMotion && playbackStatus(key) === null ? key : null,
  );
  const status = playbackStatus(key);
  const allowed =
    active && ready && !reducedMotion && !finished && status !== "done" && (claimedKey === key || status === null);

  useEffect(() => {
    if (!ready) return;
    rememberPlayback(key, finished || !allowed ? "done" : "started");
    if (allowed) setClaimedKey(key);
  }, [allowed, finished, key, ready]);

  return allowed;
}
