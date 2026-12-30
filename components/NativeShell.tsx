// Native-only lifecycle: status bar, splash hand-off, and Android back button.
// Renders nothing on web and never touches browser rendering.
"use client";

import { useEffect } from "react";
import { App } from "@capacitor/app";
import { Capacitor } from "@capacitor/core";
import { SplashScreen } from "@capacitor/splash-screen";
import { StatusBar, Style } from "@capacitor/status-bar";

const BRAND_BLUE = "#154ab8";

function closeTopLayer(): boolean {
  const dialog = document.querySelector<HTMLDialogElement>("dialog[open]");
  if (dialog) {
    dialog.dispatchEvent(new Event("cancel", { cancelable: true }));
    return true;
  }
  const popover = document.querySelector<HTMLElement>(":popover-open");
  try {
    popover?.hidePopover();
  } catch {
    // Older WebViews can fail to close a popover; the back press still stops here.
  }
  return Boolean(popover);
}

// Let in-app Escape handlers close targeting/inspection before the app exits.
function closeInAppSelection(): boolean {
  const escape = new KeyboardEvent("keydown", {
    key: "Escape",
    bubbles: true,
    cancelable: true,
  });
  document.dispatchEvent(escape);
  return escape.defaultPrevented;
}

export default function NativeShell() {
  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;
    let cancelled = false;
    let removeBack: (() => Promise<void>) | undefined;

    void (async () => {
      try {
        await StatusBar.setStyle({ style: Style.Dark });
      } catch {
        // Status bar configuration is cosmetic; never block launch.
      }
      try {
        await StatusBar.setOverlaysWebView({ overlay: true });
      } catch {
        // Not available on Android 15+; the edge-to-edge default already applies.
      }
      if (Capacitor.getPlatform() === "android") {
        try {
          await StatusBar.setBackgroundColor({ color: BRAND_BLUE });
        } catch {
          // Not available on Android 15+ or while overlaying the WebView.
        }
      }
      try {
        if (document.fonts?.ready) {
          await Promise.race([
            document.fonts.ready,
            new Promise((resolve) => setTimeout(resolve, 900)),
          ]);
        }
      } catch {
        // Font timing is best-effort.
      }
      if (cancelled) return;
      try {
        await SplashScreen.hide({ fadeOutDuration: 200 });
      } catch {
        // Auto-hide still covers us if the plugin call fails.
      }
    })();

    if (Capacitor.getPlatform() === "android") {
      void App.addListener("backButton", () => {
        if (closeTopLayer() || closeInAppSelection()) return;
        void App.exitApp();
      }).then((handle) => {
        if (cancelled) void handle.remove();
        else removeBack = () => handle.remove();
      });
    }

    return () => {
      cancelled = true;
      void removeBack?.();
    };
  }, []);

  return null;
}
