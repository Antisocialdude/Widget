package com.moviecountdown.widget.widget

import android.app.AlarmManager
import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.graphics.BitmapFactory
import android.os.Build
import android.os.PowerManager
import android.os.SystemClock
import android.widget.RemoteViews
import com.moviecountdown.widget.MainActivity
import com.moviecountdown.widget.R
import org.json.JSONArray
import java.io.File
import java.net.HttpURLConnection
import java.net.URL
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.concurrent.TimeUnit

class CountdownWidget : AppWidgetProvider() {

    companion object {
        const val ACTION_UPDATE_WIDGET = "com.moviecountdown.widget.ACTION_UPDATE_WIDGET"
        private const val PREFS_NAME = "CapacitorStorage"
        private const val KEY_WIDGETS = "countdown_widgets_v2"
        private const val DAY_MS = 86_400_000L

        @JvmStatic
        fun updateAllWidgets(context: Context) {
            val manager = AppWidgetManager.getInstance(context)
            val ids = manager.getAppWidgetIds(ComponentName(context, CountdownWidget::class.java))
            if (ids.isNotEmpty()) {
                val intent = Intent(context, CountdownWidget::class.java).apply {
                    action = AppWidgetManager.ACTION_APPWIDGET_UPDATE
                    putExtra(AppWidgetManager.EXTRA_APPWIDGET_IDS, ids)
                }
                context.sendBroadcast(intent)
            }
        }

        private fun getUpdatePendingIntent(context: Context): PendingIntent {
            val intent = Intent(context, CountdownWidget::class.java).apply {
                action = ACTION_UPDATE_WIDGET
                `package` = context.packageName
            }
            return PendingIntent.getBroadcast(
                context, 0, intent,
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
            )
        }

        private fun canUseExactAlarms(manager: AlarmManager): Boolean {
            return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                manager.canScheduleExactAlarms()
            } else {
                true
            }
        }

        private fun isCountdownActive(widget: WidgetData, now: Long = System.currentTimeMillis()): Boolean {
            return when (widget) {
                is MovieWidgetData -> {
                    val target = countdownTarget(widget.releaseDate)
                    target != null && target > now
                }
                is TvWidgetData -> widget.episodes.any { ep ->
                    ep.airDate?.let { (parseDate(it)?.time ?: 0L) > now } == true
                }
            }
        }

        @JvmStatic
        fun ensureRunning(context: Context) {
            val appContext = context.applicationContext
            val widgetManager = AppWidgetManager.getInstance(appContext)
            val ids = widgetManager.getAppWidgetIds(ComponentName(appContext, CountdownWidget::class.java))
            if (ids.isEmpty()) {
                cancelUpdates(appContext)
                CountdownTickerService.stop(appContext)
                return
            }

            val widgets = loadWidgets(appContext)
            val hasActive = widgets.firstOrNull()?.let { isCountdownActive(it) } == true
            if (!hasActive) {
                cancelUpdates(appContext)
                CountdownTickerService.stop(appContext)
                return
            }

            if (CountdownTickerService.isRunning || CountdownTickerService.start(appContext)) {
                cancelUpdates(appContext)
            } else {
                scheduleUpdates(appContext)
            }
        }

        @JvmStatic
        fun scheduleUpdates(context: Context) {
            val appContext = context.applicationContext
            val widgetManager = AppWidgetManager.getInstance(appContext)
            val ids = widgetManager.getAppWidgetIds(ComponentName(appContext, CountdownWidget::class.java))
            if (ids.isEmpty()) {
                cancelUpdates(appContext)
                return
            }

            val widgets = loadWidgets(appContext)
            val hasActive = widgets.firstOrNull()?.let { isCountdownActive(it) } == true
            if (!hasActive) {
                cancelUpdates(appContext)
                return
            }

            if (CountdownTickerService.isRunning) {
                cancelUpdates(appContext)
                return
            }

            val manager = appContext.getSystemService(Context.ALARM_SERVICE) as AlarmManager
            val powerManager = appContext.getSystemService(Context.POWER_SERVICE) as? PowerManager
            val isScreenOn = powerManager?.isInteractive ?: true
            val pending = getUpdatePendingIntent(appContext)

            val now = System.currentTimeMillis()
            val delayMs = if (isScreenOn) {
                // Fallback when foreground service cannot be started from background.
                (1_000L - (now % 1_000L)).coerceIn(200L, 1_000L)
            } else {
                (60_000L - (now % 60_000L)).coerceIn(1_000L, 60_000L)
            }
            val triggerAt = SystemClock.elapsedRealtime() + delayMs

            try {
                if (canUseExactAlarms(manager)) {
                    manager.setExact(AlarmManager.ELAPSED_REALTIME, triggerAt, pending)
                } else {
                    manager.setWindow(AlarmManager.ELAPSED_REALTIME, triggerAt, 1_000L, pending)
                }
            } catch (_: SecurityException) {
                manager.set(AlarmManager.ELAPSED_REALTIME, triggerAt, pending)
            }
        }

        @JvmStatic
        fun cancelUpdates(context: Context) {
            val manager = context.getSystemService(Context.ALARM_SERVICE) as AlarmManager
            manager.cancel(getUpdatePendingIntent(context))
        }

        internal fun resolveTarget(widget: WidgetData, now: Long): Triple<Long?, String, Int> {
            return when (widget) {
                is MovieWidgetData -> Triple(countdownTarget(widget.releaseDate), widget.releaseDate, 0)
                is TvWidgetData -> {
                    val next = widget.episodes
                        .filter { ep -> ep.airDate?.let { (parseDate(it)?.time ?: 0L) > now } == true }
                        .minByOrNull { parseDate(it.airDate!!)?.time ?: Long.MAX_VALUE }
                    if (next == null) {
                        Triple(null, "complete", widget.seasonNumber)
                    } else {
                        val date = next.airDate ?: ""
                        Triple(countdownTarget(date), date, next.episodeNumber)
                    }
                }
            }
        }

        internal fun loadWidgets(context: Context): List<WidgetData> {
            val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            val raw = prefs.getString(KEY_WIDGETS, null) ?: return emptyList()
            return try {
                val arr = JSONArray(raw)
                buildList {
                    for (i in 0 until arr.length()) {
                        val obj = arr.getJSONObject(i)
                        if (obj.optString("kind") == "tv") {
                            val eps = mutableListOf<EpisodeData>()
                            val epArray = obj.optJSONArray("episodes") ?: JSONArray()
                            for (j in 0 until epArray.length()) {
                                val ep = epArray.getJSONObject(j)
                                eps.add(EpisodeData(
                                    seasonNumber = ep.optInt("season_number", 1),
                                    episodeNumber = ep.optInt("episode_number", 0),
                                    name = ep.optString("name", ""),
                                    airDate = ep.optString("air_date").takeIf { it != "null" && it.isNotBlank() }
                                ))
                            }
                            add(TvWidgetData(
                                id = obj.optLong("id", 0),
                                title = obj.optString("title", ""),
                                backdropUrl = obj.optString("backdropUrl", ""),
                                logoUrl = obj.optString("logoUrl").takeIf { it != "null" && it.isNotBlank() },
                                flipBackdrop = obj.optBoolean("flipBackdrop", false),
                                seasonNumber = obj.optInt("seasonNumber", 1),
                                episodes = eps
                            ))
                        } else {
                            add(MovieWidgetData(
                                id = obj.optLong("id", 0),
                                title = obj.optString("title", ""),
                                backdropUrl = obj.optString("backdropUrl", ""),
                                logoUrl = obj.optString("logoUrl").takeIf { it != "null" && it.isNotBlank() },
                                flipBackdrop = obj.optBoolean("flipBackdrop", false),
                                releaseDate = obj.optString("releaseDate", "")
                            ))
                        }
                    }
                }
            } catch (_: Exception) { emptyList() }
        }

        private fun parseDate(date: String): Date? = try {
            SimpleDateFormat("yyyy-MM-dd", Locale.US).apply { isLenient = false }.parse(date)
        } catch (_: Exception) { null }

        private fun formatDate(date: String): String =
            parseDate(date)?.let { SimpleDateFormat("MMMM d, yyyy", Locale.US).format(it) } ?: date

        private fun imageFile(context: Context, imageUrl: String): File? {
            if (!imageUrl.startsWith("https://") && !imageUrl.startsWith("http://")) return null
            val file = File(context.cacheDir, "widget_${imageUrl.hashCode()}.img")
            if (file.exists() && file.length() > 0) return file
            var connection: HttpURLConnection? = null
            return try {
                connection = (URL(imageUrl).openConnection() as HttpURLConnection).apply {
                    connectTimeout = 10_000
                    readTimeout = 10_000
                    doInput = true
                    instanceFollowRedirects = true
                }
                connection.connect()
                if (connection.responseCode !in 200..299) return null
                val temp = File(context.cacheDir, file.name + ".tmp")
                connection.inputStream.use { input -> temp.outputStream().use { input.copyTo(it) } }
                if (temp.length() > 0 && temp.renameTo(file)) file else null
            } catch (_: Exception) {
                null
            } finally {
                connection?.disconnect()
            }
        }

        private fun loadBitmap(context: Context, imageUrl: String?): android.graphics.Bitmap? {
            if (imageUrl.isNullOrBlank()) return null
            val source = imageFile(context, imageUrl) ?: return null

            // Keep the bitmap sent through RemoteViews small. Full-size TMDB
            // backdrops can exceed Binder's transaction limit and appear black
            // in launcher widgets even though the download succeeded.
            val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
            BitmapFactory.decodeFile(source.absolutePath, bounds)
            if (bounds.outWidth <= 0 || bounds.outHeight <= 0) return null

            val maxWidth = 600
            val maxHeight = 338
            var sample = 1
            while (bounds.outWidth / sample > maxWidth * 2 ||
                bounds.outHeight / sample > maxHeight * 2) {
                sample *= 2
            }

            val options = BitmapFactory.Options().apply { inSampleSize = sample }
            val decoded = BitmapFactory.decodeFile(source.absolutePath, options) ?: return null
            val ratio = minOf(
                1.0,
                maxWidth.toDouble() / decoded.width.toDouble(),
                maxHeight.toDouble() / decoded.height.toDouble()
            )
            val bitmap = if (ratio < 1.0) {
                android.graphics.Bitmap.createScaledBitmap(
                    decoded,
                    (decoded.width * ratio).toInt().coerceAtLeast(1),
                    (decoded.height * ratio).toInt().coerceAtLeast(1),
                    true
                ).also { if (it !== decoded) decoded.recycle() }
            } else decoded

            // A compressed, launcher-sized bitmap stays well below Binder's
            // per-transaction limit when passed to RemoteViews.
            return bitmap
        }

        private fun countdownTarget(date: String): Long? = parseDate(date)?.time

        private fun setCountdown(views: RemoteViews, date: String) {
            val target = countdownTarget(date)
            val now = System.currentTimeMillis()
            if (target == null || target <= now) {
                setTimeParts(views, 0L)
                return
            }
            setTimeParts(views, target - now)
        }

        internal fun setTimeParts(views: RemoteViews, millis: Long) {
            val totalSeconds = TimeUnit.MILLISECONDS.toSeconds(millis.coerceAtLeast(0L))
            val days = totalSeconds / 86_400L
            val hours = (totalSeconds % 86_400L) / 3_600L
            val minutes = (totalSeconds % 3_600L) / 60L
            val seconds = totalSeconds % 60L

            views.setTextViewText(R.id.widget_days, days.toString().padStart(2, '0'))
            views.setTextViewText(R.id.widget_hours, hours.toString().padStart(2, '0'))
            views.setTextViewText(R.id.widget_minutes, minutes.toString().padStart(2, '0'))
            views.setTextViewText(R.id.widget_seconds, seconds.toString().padStart(2, '0'))
        }

        internal fun applyWidgetState(views: RemoteViews, widget: WidgetData) {
            val now = System.currentTimeMillis()
            views.setViewVisibility(R.id.widget_subtitle, android.view.View.GONE)

            when (widget) {
                is MovieWidgetData -> {
                    val target = countdownTarget(widget.releaseDate)
                    views.setTextViewText(R.id.widget_date, formatDate(widget.releaseDate))
                    views.setViewVisibility(R.id.widget_date, android.view.View.VISIBLE)
                    views.setTextViewText(R.id.widget_episode, "")
                    views.setViewVisibility(R.id.widget_episode, android.view.View.GONE)

                    if (target == null || target <= now) {
                        views.setViewVisibility(R.id.widget_countdown_row, android.view.View.GONE)
                        views.setTextViewText(R.id.widget_status_text, "Available Now")
                        views.setViewVisibility(R.id.widget_status_row, android.view.View.VISIBLE)
                    } else {
                        views.setViewVisibility(R.id.widget_status_row, android.view.View.GONE)
                        views.setViewVisibility(R.id.widget_countdown_row, android.view.View.VISIBLE)
                        setTimeParts(views, target - now)
                    }
                }
                is TvWidgetData -> {
                    val next = widget.episodes
                        .filter { ep -> ep.airDate?.let { (parseDate(it)?.time ?: 0L) > now } == true }
                        .minByOrNull { parseDate(it.airDate!!)?.time ?: Long.MAX_VALUE }

                    if (next == null) {
                        val last = widget.episodes
                            .filter { ep -> ep.airDate?.let { (parseDate(it)?.time ?: Long.MAX_VALUE) <= now } == true }
                            .maxByOrNull { parseDate(it.airDate!!)?.time ?: 0L }
                        val label = if (last != null) {
                            val suffix = if (last.name.isNotBlank()) ": ${last.name}" else ""
                            "S${widget.seasonNumber} E${last.episodeNumber}$suffix"
                        } else {
                            "Season ${widget.seasonNumber}"
                        }

                        views.setViewVisibility(R.id.widget_date, android.view.View.GONE)
                        views.setViewVisibility(R.id.widget_countdown_row, android.view.View.GONE)
                        views.setTextViewText(R.id.widget_status_text, "Season Complete")
                        views.setViewVisibility(R.id.widget_status_row, android.view.View.VISIBLE)
                        views.setTextViewText(R.id.widget_episode, label)
                        views.setTextColor(R.id.widget_episode, 0x59FFFFFF.toInt())
                        views.setViewVisibility(R.id.widget_episode, android.view.View.VISIBLE)
                    } else {
                        val nextAirDate = next.airDate ?: return
                        val suffix = if (next.name.isNotBlank()) ": ${next.name}" else ""
                        views.setTextViewText(R.id.widget_date, formatDate(nextAirDate))
                        views.setViewVisibility(R.id.widget_date, android.view.View.VISIBLE)
                        views.setViewVisibility(R.id.widget_status_row, android.view.View.GONE)
                        views.setViewVisibility(R.id.widget_countdown_row, android.view.View.VISIBLE)
                        views.setTextViewText(
                            R.id.widget_episode,
                            "S${widget.seasonNumber} E${next.episodeNumber}$suffix"
                        )
                        views.setTextColor(R.id.widget_episode, 0xD4A78BFA.toInt())
                        views.setViewVisibility(R.id.widget_episode, android.view.View.VISIBLE)
                        setCountdown(views, nextAirDate)
                    }
                }
            }
        }
    }

    override fun onReceive(context: Context, intent: Intent) {
        when (intent.action) {
            AppWidgetManager.ACTION_APPWIDGET_UPDATE,
            ACTION_UPDATE_WIDGET,
            Intent.ACTION_TIME_CHANGED,
            Intent.ACTION_TIMEZONE_CHANGED,
            Intent.ACTION_DATE_CHANGED -> {
                val pending = goAsync()
                Thread {
                    try {
                        val manager = AppWidgetManager.getInstance(context)
                        val ids = intent.getIntArrayExtra(AppWidgetManager.EXTRA_APPWIDGET_IDS)
                            ?: manager.getAppWidgetIds(ComponentName(context, CountdownWidget::class.java))
                        val widgets = loadWidgets(context)
                        if (intent.action == ACTION_UPDATE_WIDGET) {
                            ids.forEach { id -> refreshCountdown(context, manager, id, widgets) }
                        } else {
                            ids.forEach { id -> renderWidget(context, manager, id, widgets) }
                        }
                        ensureRunning(context)
                    } finally {
                        pending.finish()
                    }
                }.start()
            }
            else -> super.onReceive(context, intent)
        }
    }

    override fun onUpdate(
        context: Context,
        appWidgetManager: AppWidgetManager,
        appWidgetIds: IntArray
    ) {
        ensureRunning(context)
    }

    override fun onEnabled(context: Context) {
        super.onEnabled(context)
        ensureRunning(context)
    }

    override fun onDisabled(context: Context) {
        super.onDisabled(context)
        cancelUpdates(context)
        CountdownTickerService.stop(context)
    }

    private fun refreshCountdown(
        context: Context,
        manager: AppWidgetManager,
        appWidgetId: Int,
        widgets: List<WidgetData>
    ) {
        val widget = widgets.firstOrNull() ?: return
        val views = RemoteViews(context.packageName, R.layout.countdown_widget)
        applyWidgetState(views, widget)
        manager.partiallyUpdateAppWidget(appWidgetId, views)
    }

    private fun renderWidget(
        context: Context,
        manager: AppWidgetManager,
        appWidgetId: Int,
        widgets: List<WidgetData>
    ) {
        val views = RemoteViews(context.packageName, R.layout.countdown_widget)
        val launch = PendingIntent.getActivity(
            context, 0, Intent(context, MainActivity::class.java),
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
        views.setOnClickPendingIntent(R.id.widget_root, launch)

        if (widgets.isEmpty()) {
            views.setImageViewResource(R.id.widget_backdrop, 0)
            views.setImageViewResource(R.id.widget_logo, 0)
            views.setViewVisibility(R.id.widget_logo, android.view.View.GONE)
            views.setTextViewText(R.id.widget_title, "Movie Countdown")
            views.setViewVisibility(R.id.widget_title, android.view.View.VISIBLE)
            views.setTextViewText(R.id.widget_subtitle, "Open app to create a widget")
            views.setViewVisibility(R.id.widget_subtitle, android.view.View.VISIBLE)
            views.setTextViewText(R.id.widget_date, "")
            views.setViewVisibility(R.id.widget_date, android.view.View.GONE)
            views.setViewVisibility(R.id.widget_status_row, android.view.View.GONE)
            views.setViewVisibility(R.id.widget_countdown_row, android.view.View.GONE)
            views.setTextViewText(R.id.widget_episode, "")
            views.setViewVisibility(R.id.widget_episode, android.view.View.GONE)
            manager.updateAppWidget(appWidgetId, views)
            return
        }

        val widget = widgets[0]
        views.setTextViewText(R.id.widget_title, widget.title)
        val rawBackdrop = loadBitmap(context, widget.backdropUrl)
        val backdrop = if (rawBackdrop != null && widget.flipBackdrop) {
            val matrix = android.graphics.Matrix().apply { postScale(-1f, 1f) }
            android.graphics.Bitmap.createBitmap(
                rawBackdrop,
                0,
                0,
                rawBackdrop.width,
                rawBackdrop.height,
                matrix,
                true
            ).also { if (it !== rawBackdrop) rawBackdrop.recycle() }
        } else {
            rawBackdrop
        }
        if (backdrop != null) {
            views.setImageViewBitmap(R.id.widget_backdrop, backdrop)
        } else {
            views.setImageViewResource(R.id.widget_backdrop, 0)
        }
        val logo = loadBitmap(context, widget.logoUrl)
        if (logo != null) {
            views.setImageViewBitmap(R.id.widget_logo, logo)
            views.setViewVisibility(R.id.widget_logo, android.view.View.VISIBLE)
            views.setViewVisibility(R.id.widget_title, android.view.View.GONE)
        } else {
            views.setImageViewResource(R.id.widget_logo, 0)
            views.setViewVisibility(R.id.widget_logo, android.view.View.GONE)
            views.setViewVisibility(R.id.widget_title, android.view.View.VISIBLE)
        }

        applyWidgetState(views, widget)
        manager.updateAppWidget(appWidgetId, views)
    }
}