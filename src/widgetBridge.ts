import { Capacitor, registerPlugin } from "@capacitor/core";
import { Preferences } from "@capacitor/preferences";

interface WidgetRefreshPlugin {
  refresh(): Promise<void>;
}

const WidgetRefresh = registerPlugin<WidgetRefreshPlugin>("WidgetRefresh", {
  web: {
    refresh: async () => {},
  },
});

/**
 * Writes widget data to BOTH localStorage (for the web UI) and
 * Capacitor Preferences / Android SharedPreferences (for the native widget).
 * Then tells the Kotlin widget provider to redraw.
 */
export async function syncWidgetsToNative(widgets: any[]): Promise<void> {
  const json = JSON.stringify(widgets);

  // Always save to localStorage for the web UI
  localStorage.setItem("countdown_widgets_v2", json);

  // On native Android, also write to SharedPreferences so the Kotlin widget can read it
  try {
    await Preferences.set({
      key: "countdown_widgets_v2",
      value: json,
    });
  } catch (e) {
    console.warn("Preferences.set failed:", e);
  }

  // Tell the native widget to re-read and redraw
  if (Capacitor.isNativePlatform()) {
    try {
      await WidgetRefresh.refresh();
    } catch (e) {
      console.warn("Widget refresh failed:", e);
    }
  }
}
