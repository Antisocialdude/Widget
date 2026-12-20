import { Capacitor, registerPlugin } from "@capacitor/core";

interface WidgetRefreshPlugin {
  refresh(): Promise<void>;
}

// Only register on native Android — no-op on web
const WidgetRefresh = registerPlugin<WidgetRefreshPlugin>("WidgetRefresh", {
  web: {
    // Silently does nothing on web/PWA
    refresh: async () => {},
  },
});

/**
 * Call this whenever widgets are saved/changed in the app.
 * On Android it tells the native widget provider to re-read SharedPreferences
 * and redraw the home screen widget immediately.
 */
export async function notifyWidgetRefresh(): Promise<void> {
  if (!Capacitor.isNativePlatform()) return;
  try {
    await WidgetRefresh.refresh();
  } catch (e) {
    // Non-fatal — widget will refresh on its own schedule anyway
    console.warn("Widget refresh failed:", e);
  }
}
