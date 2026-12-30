// One window, two views: the simple screen and Advanced. Switching animates in place.
import { useCallback, useEffect, useRef, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import App from "./App";
import { api } from "./api/client";
import { SimpleApp } from "./simple/SimpleApp";
import "./mode.css";

type Mode = "simple" | "advanced";

export function Root() {
  const [mode, setMode] = useState<Mode>("simple");
  const [leaving, setLeaving] = useState(false);
  const modeRef = useRef<Mode>("simple");
  const busy = useRef(false);
  const timer = useRef<number | null>(null);

  const switchTo = useCallback((next: Mode, instant = false) => {
    if (modeRef.current === next && !busy.current) return;
    if (timer.current !== null) {
      window.clearTimeout(timer.current);
      timer.current = null;
    }
    const apply = () => {
      modeRef.current = next;
      setMode(next);
      setLeaving(false);
      busy.current = false;
      void api.setWindowMode(next).catch(() => {
        // The view still changes even if the resize is not possible.
      });
    };
    if (instant) {
      apply();
      return;
    }
    if (modeRef.current === next) return;
    busy.current = true;
    setLeaving(true);
    timer.current = window.setTimeout(apply, 180);
  }, []);

  useEffect(() => {
    const unlisteners: (() => void)[] = [];
    let cancelled = false;
    void listen("window://quick", () => switchTo("simple", true)).then((fn) => {
      if (cancelled) fn();
      else unlisteners.push(fn);
    });
    void listen("window://normal", () => switchTo("simple", true)).then((fn) => {
      if (cancelled) fn();
      else unlisteners.push(fn);
    });
    return () => {
      cancelled = true;
      unlisteners.forEach((fn) => fn());
      if (timer.current !== null) window.clearTimeout(timer.current);
    };
  }, [switchTo]);

  const stageClass = leaving
    ? mode === "simple"
      ? "mode-exit-left"
      : "mode-exit-right"
    : mode === "advanced"
      ? "mode-enter-right"
      : "mode-enter-left";

  return (
    <div className={`mode-stage ${stageClass}`} key={mode}>
      {mode === "simple" ? (
        <SimpleApp onOpenAdvanced={() => switchTo("advanced")} />
      ) : (
        <App onBackToSimple={() => switchTo("simple")} />
      )}
    </div>
  );
}
