package com.moviecountdown.widget.widget

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.appwidget.AppWidgetManager
import android.content.BroadcastReceiver
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.Handler
import android.os.HandlerThread
import android.os.IBinder
import android.os.PowerManager
import android.widget.RemoteViews
import com.moviecountdown.widget.MainActivity
import com.moviecountdown.widget.R

/**
 * Lightweight foreground ticker that updates the home screen widget every exact
 * second while the screen is interactive, bypassing Android 12+ AlarmManager's
 * 5-second minimum coalescing window. Pauses automatically when the screen turns
 * off and stops itself when no active countdown widgets remain.
 */
class CountdownTickerService : Service() {

    companion object {
        private const val CHANNEL_ID = "countdown_live_ticker"
        private const val NOTIFICATION_ID = 4107

        @Volatile
        var isRunning: Boolean = false
            private set

        @JvmStatic
        fun start(context: Context): Boolean {
            val appContext = context.applicationContext
            val intent = Intent(appContext, CountdownTickerService::class.java)
            return try {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                    appContext.startForegroundService(intent)
                } else {
                    appContext.startService(intent)
                }
                true
            } catch (_: Exception) {
                false
            }
        }

        @JvmStatic
        fun stop(context: Context) {
            val appContext = context.applicationContext
            try {
                appContext.stopService(Intent(appContext, CountdownTickerService::class.java))
            } catch (_: Exception) {
                // Ignore if already stopped
            }
        }
    }

    private var tickerThread: HandlerThread? = null
    private var handler: Handler? = null
    private var screenInteractive: Boolean = true
    private var lastStateKey: String? = null
    private var receiverRegistered: Boolean = false

    private val screenReceiver = object : BroadcastReceiver() {
        override fun onReceive(context: Context, intent: Intent) {
            when (intent.action) {
                Intent.ACTION_SCREEN_OFF -> {
                    screenInteractive = false
                    stopTicking()
                }
                Intent.ACTION_SCREEN_ON,
                Intent.ACTION_USER_PRESENT -> {
                    screenInteractive = true
                    startTickingImmediate()
                }
            }
        }
    }

    private val tickRunnable = object : Runnable {
        override fun run() {
            if (!screenInteractive) return
            val keepGoing = performTick()
            if (!keepGoing) {
                stopSelf()
                return
            }
            scheduleNextSecond()
        }
    }

    override fun onCreate() {
        super.onCreate()
        isRunning = true

        val powerManager = getSystemService(Context.POWER_SERVICE) as? PowerManager
        screenInteractive = powerManager?.isInteractive ?: true

        tickerThread = HandlerThread("CountdownTickerThread").apply { start() }
        handler = Handler(tickerThread!!.looper)

        val filter = IntentFilter().apply {
            addAction(Intent.ACTION_SCREEN_OFF)
            addAction(Intent.ACTION_SCREEN_ON)
            addAction(Intent.ACTION_USER_PRESENT)
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            registerReceiver(screenReceiver, filter, Context.RECEIVER_NOT_EXPORTED)
        } else {
            registerReceiver(screenReceiver, filter)
        }
        receiverRegistered = true

        promoteToForeground()
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        CountdownWidget.cancelUpdates(this)
        val powerManager = getSystemService(Context.POWER_SERVICE) as? PowerManager
        screenInteractive = powerManager?.isInteractive ?: true
        if (screenInteractive) {
            startTickingImmediate()
        }
        return START_STICKY
    }

    override fun onDestroy() {
        stopTicking()
        if (receiverRegistered) {
            try {
                unregisterReceiver(screenReceiver)
            } catch (_: Exception) {
                // Already unregistered
            }
            receiverRegistered = false
        }
        tickerThread?.quitSafely()
        tickerThread = null
        handler = null
        isRunning = false
        super.onDestroy()
    }

    override fun onBind(intent: Intent?): IBinder? = null

    private fun promoteToForeground() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val manager = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
            val existing = manager.getNotificationChannel(CHANNEL_ID)
            if (existing == null) {
                val channel = NotificationChannel(
                    CHANNEL_ID,
                    "Live Countdown",
                    NotificationManager.IMPORTANCE_MIN
                ).apply {
                    description = "Keeps the home screen countdown ticking every second while the screen is on."
                    setShowBadge(false)
                    setSound(null, null)
                    enableVibration(false)
                }
                manager.createNotificationChannel(channel)
            }
        }

        val launch = PendingIntent.getActivity(
            this,
            0,
            Intent(this, MainActivity::class.java),
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )

        val builder = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            Notification.Builder(this, CHANNEL_ID)
        } else {
            @Suppress("DEPRECATION")
            Notification.Builder(this)
        }

        val notification = builder
            .setContentTitle("Countdown Widget")
            .setContentText("Updating home screen countdown live")
            .setSmallIcon(android.R.drawable.ic_lock_idle_alarm)
            .setContentIntent(launch)
            .setOngoing(true)
            .setShowWhen(false)
            .build()

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
            startForeground(
                NOTIFICATION_ID,
                notification,
                ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE
            )
        } else {
            startForeground(NOTIFICATION_ID, notification)
        }
    }

    private fun startTickingImmediate() {
        val h = handler ?: return
        h.removeCallbacks(tickRunnable)
        h.post(tickRunnable)
    }

    private fun stopTicking() {
        handler?.removeCallbacks(tickRunnable)
    }

    private fun scheduleNextSecond() {
        val h = handler ?: return
        val now = System.currentTimeMillis()
        // Target ~20ms after each whole second boundary so we never render the same second twice.
        val rawDelay = 1_020L - (now % 1_000L)
        val delayMs = if (rawDelay < 50L) rawDelay + 1_000L else rawDelay
        h.postDelayed(tickRunnable, delayMs)
    }

    private fun performTick(): Boolean {
        val appWidgetManager = AppWidgetManager.getInstance(this)
        val ids = appWidgetManager.getAppWidgetIds(ComponentName(this, CountdownWidget::class.java))
        if (ids.isEmpty()) return false

        val widgets = CountdownWidget.loadWidgets(this)
        val widget = widgets.firstOrNull() ?: return false

        val now = System.currentTimeMillis()
        val targetInfo = CountdownWidget.resolveTarget(widget, now)
        val currentKey = "${widget.id}|${targetInfo.first}|${targetInfo.second}|${targetInfo.third}"

        if (currentKey != lastStateKey) {
            lastStateKey = currentKey
            val views = RemoteViews(packageName, R.layout.countdown_widget)
            CountdownWidget.applyWidgetState(views, widget)
            ids.forEach { id -> appWidgetManager.partiallyUpdateAppWidget(id, views) }
        } else {
            val targetMs = targetInfo.first
            if (targetMs != null && targetMs > now) {
                val views = RemoteViews(packageName, R.layout.countdown_widget)
                CountdownWidget.setTimeParts(views, targetMs - now)
                ids.forEach { id -> appWidgetManager.partiallyUpdateAppWidget(id, views) }
            }
        }

        return targetInfo.first?.let { it > now } == true
    }
}
