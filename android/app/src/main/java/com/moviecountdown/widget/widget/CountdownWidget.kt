package com.moviecountdown.widget.widget

import android.app.AlarmManager
import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.SharedPreferences
import android.os.SystemClock
import android.widget.RemoteViews
import com.moviecountdown.widget.MainActivity
import com.moviecountdown.widget.R
import org.json.JSONArray
import org.json.JSONObject
import java.text.SimpleDateFormat
import java.util.*
import java.util.concurrent.TimeUnit

class CountdownWidget : AppWidgetProvider() {

    companion object {
        const val ACTION_UPDATE_WIDGET = "com.moviecountdown.widget.ACTION_UPDATE_WIDGET"
        const val PREFS_NAME = "CapacitorStorage"
        const val KEY_WIDGETS = "countdown_widgets_v2"

        fun updateAllWidgets(context: Context) {
            val manager = AppWidgetManager.getInstance(context)
            val ids = manager.getAppWidgetIds(
                ComponentName(context, CountdownWidget::class.java)
            )
            if (ids.isNotEmpty()) {
                val intent = Intent(context, CountdownWidget::class.java).apply {
                    action = AppWidgetManager.ACTION_APPWIDGET_UPDATE
                    putExtra(AppWidgetManager.EXTRA_APPWIDGET_IDS, ids)
                }
                context.sendBroadcast(intent)
            }
        }

        fun scheduleUpdates(context: Context) {
            val alarmManager = context.getSystemService(Context.ALARM_SERVICE) as AlarmManager
            val intent = Intent(context, CountdownWidget::class.java).apply {
                action = ACTION_UPDATE_WIDGET
            }
            val pendingIntent = PendingIntent.getBroadcast(
                context, 0, intent,
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
            )
            // Update every 10 seconds
            alarmManager.setRepeating(
                AlarmManager.ELAPSED_REALTIME,
                SystemClock.elapsedRealtime() + 10_000,
                10_000,
                pendingIntent
            )
        }

        fun cancelUpdates(context: Context) {
            val alarmManager = context.getSystemService(Context.ALARM_SERVICE) as AlarmManager
            val intent = Intent(context, CountdownWidget::class.java).apply {
                action = ACTION_UPDATE_WIDGET
            }
            val pendingIntent = PendingIntent.getBroadcast(
                context, 0, intent,
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
            )
            alarmManager.cancel(pendingIntent)
        }

        // ── Load widgets saved by the web app via Capacitor Preferences ──
        fun loadWidgets(context: Context): List<WidgetData> {
            val prefs: SharedPreferences = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            val raw = prefs.getString(KEY_WIDGETS, null) ?: return emptyList()
            return try {
                val arr = JSONArray(raw)
                val list = mutableListOf<WidgetData>()
                for (i in 0 until arr.length()) {
                    val obj = arr.getJSONObject(i)
                    when (obj.optString("kind")) {
                        "tv" -> {
                            val episodes = mutableListOf<EpisodeData>()
                            val epArr = obj.optJSONArray("episodes") ?: JSONArray()
                            for (j in 0 until epArr.length()) {
                                val ep = epArr.getJSONObject(j)
                                episodes.add(
                                    EpisodeData(
                                        seasonNumber = ep.optInt("season_number", 1),
                                        episodeNumber = ep.optInt("episode_number", 0),
                                        name = ep.optString("name", ""),
                                        airDate = ep.optString("air_date", null)
                                    )
                                )
                            }
                            list.add(
                                TvWidgetData(
                                    id = obj.optLong("id", 0),
                                    title = obj.optString("title", ""),
                                    backdropUrl = obj.optString("backdropUrl", ""),
                                    logoUrl = obj.optString("logoUrl", null),
                                    seasonNumber = obj.optInt("seasonNumber", 1),
                                    episodes = episodes
                                )
                            )
                        }
                        else -> {
                            list.add(
                                MovieWidgetData(
                                    id = obj.optLong("id", 0),
                                    title = obj.optString("title", ""),
                                    backdropUrl = obj.optString("backdropUrl", ""),
                                    logoUrl = obj.optString("logoUrl", null),
                                    releaseDate = obj.optString("releaseDate", "")
                                )
                            )
                        }
                    }
                }
                list
            } catch (e: Exception) {
                emptyList()
            }
        }

        // ── Find the next upcoming episode for a TV widget ──
        fun getNextEpisode(episodes: List<EpisodeData>): EpisodeData? {
            val now = Date()
            val fmt = SimpleDateFormat("yyyy-MM-dd", Locale.US)
            return episodes
                .filter { ep ->
                    ep.airDate != null && try {
                        fmt.parse(ep.airDate)?.after(now) == true
                    } catch (e: Exception) { false }
                }
                .minByOrNull { ep ->
                    try { fmt.parse(ep.airDate!!)?.time ?: Long.MAX_VALUE }
                    catch (e: Exception) { Long.MAX_VALUE }
                }
        }

        // ── Build countdown string from a date string "yyyy-MM-dd" ──
        fun getCountdownParts(dateStr: String): CountdownParts {
            return try {
                val fmt = SimpleDateFormat("yyyy-MM-dd", Locale.US)
                val target = fmt.parse(dateStr) ?: return CountdownParts(0, 0, 0, 0, true)
                val diffMs = target.time - System.currentTimeMillis()
                if (diffMs <= 0) return CountdownParts(0, 0, 0, 0, true)
                val days = TimeUnit.MILLISECONDS.toDays(diffMs)
                val rem = diffMs - TimeUnit.DAYS.toMillis(days)
                val hours = TimeUnit.MILLISECONDS.toHours(rem)
                val rem2 = rem - TimeUnit.HOURS.toMillis(hours)
                val mins = TimeUnit.MILLISECONDS.toMinutes(rem2)
                val rem3 = rem2 - TimeUnit.MINUTES.toMillis(mins)
                val secs = TimeUnit.MILLISECONDS.toSeconds(rem3)
                CountdownParts(days, hours, mins, secs, false)
            } catch (e: Exception) {
                CountdownParts(0, 0, 0, 0, true)
            }
        }

        fun formatDate(dateStr: String): String {
            return try {
                val inFmt = SimpleDateFormat("yyyy-MM-dd", Locale.US)
                val outFmt = SimpleDateFormat("MMMM d, yyyy", Locale.US)
                val d = inFmt.parse(dateStr) ?: return dateStr
                outFmt.format(d)
            } catch (e: Exception) { dateStr }
        }

        fun pad(n: Long) = n.toString().padStart(2, '0')
    }

    override fun onReceive(context: Context, intent: Intent) {
        super.onReceive(context, intent)
        if (intent.action == ACTION_UPDATE_WIDGET) {
            updateAllWidgets(context)
        }
    }

    override fun onUpdate(
        context: Context,
        appWidgetManager: AppWidgetManager,
        appWidgetIds: IntArray
    ) {
        val widgets = loadWidgets(context)
        for (appWidgetId in appWidgetIds) {
            renderWidget(context, appWidgetManager, appWidgetId, widgets)
        }
    }

    override fun onEnabled(context: Context) {
        super.onEnabled(context)
        scheduleUpdates(context)
    }

    override fun onDisabled(context: Context) {
        super.onDisabled(context)
        cancelUpdates(context)
    }

    private fun renderWidget(
        context: Context,
        appWidgetManager: AppWidgetManager,
        appWidgetId: Int,
        widgets: List<WidgetData>
    ) {
        val views = RemoteViews(context.packageName, R.layout.countdown_widget)

        // Tap opens the app
        val launchIntent = Intent(context, MainActivity::class.java)
        val pendingLaunch = PendingIntent.getActivity(
            context, 0, launchIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
        views.setOnClickPendingIntent(R.id.widget_root, pendingLaunch)

        if (widgets.isEmpty()) {
            views.setTextViewText(R.id.widget_title, "Movie Countdown")
            views.setTextViewText(R.id.widget_subtitle, "Open app to create a widget")
            views.setTextViewText(R.id.widget_days, "--")
            views.setTextViewText(R.id.widget_hours, "--")
            views.setTextViewText(R.id.widget_mins, "--")
            views.setTextViewText(R.id.widget_secs, "--")
            views.setTextViewText(R.id.widget_date, "")
            views.setTextViewText(R.id.widget_episode, "")
            appWidgetManager.updateAppWidget(appWidgetId, views)
            return
        }

        // Show the first widget (most recently created)
        val w = widgets[0]
        views.setTextViewText(R.id.widget_title, w.title)

        when (w) {
            is MovieWidgetData -> renderMovie(views, w)
            is TvWidgetData -> renderTv(views, w)
        }

        appWidgetManager.updateAppWidget(appWidgetId, views)
    }

    private fun renderMovie(views: RemoteViews, w: MovieWidgetData) {
        val parts = getCountdownParts(w.releaseDate)
        views.setTextViewText(R.id.widget_subtitle, "In Theaters")
        views.setTextViewText(R.id.widget_date, formatDate(w.releaseDate))
        views.setTextViewText(R.id.widget_episode, "")

        if (parts.isPast) {
            views.setTextViewText(R.id.widget_days, "✓")
            views.setTextViewText(R.id.widget_hours, "")
            views.setTextViewText(R.id.widget_mins, "")
            views.setTextViewText(R.id.widget_secs, "")
        } else {
            views.setTextViewText(R.id.widget_days, pad(parts.days))
            views.setTextViewText(R.id.widget_hours, pad(parts.hours))
            views.setTextViewText(R.id.widget_mins, pad(parts.mins))
            views.setTextViewText(R.id.widget_secs, pad(parts.secs))
        }
    }

    private fun renderTv(views: RemoteViews, w: TvWidgetData) {
        val nextEp = getNextEpisode(w.episodes)

        if (nextEp == null) {
            views.setTextViewText(R.id.widget_subtitle, "Season ${w.seasonNumber} Complete")
            views.setTextViewText(R.id.widget_date, "All episodes aired")
            views.setTextViewText(R.id.widget_episode, "")
            views.setTextViewText(R.id.widget_days, "✓")
            views.setTextViewText(R.id.widget_hours, "")
            views.setTextViewText(R.id.widget_mins, "")
            views.setTextViewText(R.id.widget_secs, "")
            return
        }

        val parts = getCountdownParts(nextEp.airDate!!)
        views.setTextViewText(R.id.widget_date, formatDate(nextEp.airDate))
        views.setTextViewText(
            R.id.widget_episode,
            "S${w.seasonNumber} E${nextEp.episodeNumber}: ${nextEp.name}"
        )

        if (parts.isPast) {
            views.setTextViewText(R.id.widget_subtitle, "Now Airing")
            views.setTextViewText(R.id.widget_days, "✓")
            views.setTextViewText(R.id.widget_hours, "")
            views.setTextViewText(R.id.widget_mins, "")
            views.setTextViewText(R.id.widget_secs, "")
        } else {
            views.setTextViewText(R.id.widget_subtitle, "")
            views.setTextViewText(R.id.widget_days, pad(parts.days))
            views.setTextViewText(R.id.widget_hours, pad(parts.hours))
            views.setTextViewText(R.id.widget_mins, pad(parts.mins))
            views.setTextViewText(R.id.widget_secs, pad(parts.secs))
        }
    }
}
