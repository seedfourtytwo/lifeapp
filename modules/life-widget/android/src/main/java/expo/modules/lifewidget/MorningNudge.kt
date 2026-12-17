package expo.modules.lifewidget

import android.app.AlarmManager
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.content.Context
import android.os.Build
import java.time.LocalDateTime
import java.time.ZoneId

/** What the nudge needs to know about the day. */
data class NudgeDay(
  /** Minute of the day it is set for, or null when it is switched off. */
  val minute: Int?,
  /** Something is logged today, ticked off, or a timer is running. */
  val started: Boolean,
  /** Something is due today. */
  val due: Boolean,
)

/** Plain rules, no Android: see MorningNudgeTest. */
object NudgeRules {
  const val ENABLED_KEY = "morning_nudge_enabled"
  const val TIME_KEY = "morning_nudge_time"
  /** DEFAULT_MORNING_NUDGE_TIME in src/protocol/appSettings.ts. */
  const val DEFAULT_MINUTE = 9 * 60

  /** Past this it is not morning any more: a phone switched on at noon stays quiet. */
  const val LATE_MINUTES = 180

  /** The day's one look has come, and [handled] (the last day looked at) is not today. */
  fun isTime(minute: Int, now: LocalDateTime, handled: String?): Boolean {
    val late = now.hour * 60 + now.minute - minute
    return late in 0 until LATE_MINUTES && handled != now.toLocalDate().toString()
  }

  /**
   * The last day looked at, once the nudge is switched on or moved to [minute].
   * A time already past counts as looked at: the first one is tomorrow's, not
   * this instant. A time still to come is looked at today, whatever was before.
   */
  fun handledAfterSetting(minute: Int, now: LocalDateTime): String? =
    if (now.hour * 60 + now.minute >= minute) now.toLocalDate().toString() else null

  fun nextAt(minute: Int, now: LocalDateTime): LocalDateTime {
    val today = now.toLocalDate().atTime(minute / 60, minute % 60)
    return if (today.isAfter(now)) today else today.plusDays(1)
  }
}

/**
 * One silent notification in the morning, only if nothing has been started.
 *
 * Here rather than in the app because most ticks are made on the widget, with
 * the app closed: a notification scheduled from JS would fire all the same.
 * Run after every piece of widget work, so it also takes the notification back
 * once the day has begun.
 */
internal object MorningNudge {
  private const val CHANNEL_ID = "life_morning_nudge"
  private const val NOTIFICATION_ID = 7302
  private const val PREFS = "life_morning_nudge"
  private const val PREF_HANDLED = "handled"
  /** The minute the alarm was last set for; absent while switched off. */
  private const val PREF_MINUTE = "minute"
  private const val RETRY_MS = 15 * 60 * 1000L
  private const val GONE_AFTER_MS = 6 * 60 * 60 * 1000L

  /** Any process: whether the notification is up now. */
  fun isShowing(context: Context): Boolean =
    context.getSystemService(NotificationManager::class.java)
      ?.activeNotifications.orEmpty().any { it.id == NOTIFICATION_ID }

  private fun setAlarm(context: Context, at: Long) {
    // Inexact, so no permission is needed, but allowed through while the phone sleeps.
    context.getSystemService(AlarmManager::class.java)
      ?.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, WidgetActions.nudgePendingIntent(context))
  }

  /** On WidgetActions.executor only (reads the DB). */
  fun run(context: Context) {
    val manager = context.getSystemService(NotificationManager::class.java) ?: return
    val prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
    val day = WidgetDb.readNudgeDay(context)
    if (day == null) {
      // Not readable just now. The alarm that woke us is used up, so ask for another look.
      if (prefs.contains(PREF_MINUTE)) setAlarm(context, System.currentTimeMillis() + RETRY_MS)
      return
    }
    val minute = day.minute
    if (minute == null) {
      manager.cancel(NOTIFICATION_ID)
      context.getSystemService(AlarmManager::class.java)?.cancel(WidgetActions.nudgePendingIntent(context))
      prefs.edit().remove(PREF_MINUTE).apply()
      return
    }

    if (day.started) manager.cancel(NOTIFICATION_ID)
    val now = LocalDateTime.now()
    val known = if (prefs.contains(PREF_MINUTE)) prefs.getInt(PREF_MINUTE, 0) else null
    if (known != minute) {
      prefs.edit()
        .putInt(PREF_MINUTE, minute)
        .putString(PREF_HANDLED, NudgeRules.handledAfterSetting(minute, now))
        .apply()
    }
    if (NudgeRules.isTime(minute, now, prefs.getString(PREF_HANDLED, null))) {
      if (!day.started && day.due) manager.notify(NOTIFICATION_ID, notification(context, manager))
      prefs.edit().putString(PREF_HANDLED, now.toLocalDate().toString()).apply()
    }

    setAlarm(context, NudgeRules.nextAt(minute, now).atZone(ZoneId.systemDefault()).toInstant().toEpochMilli())
  }

  private fun notification(context: Context, manager: NotificationManager): Notification {
    val builder = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      // LOW: listed, never a sound or a pop-up.
      manager.createNotificationChannel(
        NotificationChannel(CHANNEL_ID, context.getString(R.string.life_widget_nudge_channel), NotificationManager.IMPORTANCE_LOW),
      )
      Notification.Builder(context, CHANNEL_ID)
    } else {
      @Suppress("DEPRECATION")
      Notification.Builder(context)
    }
    return builder
      .setSmallIcon(R.drawable.life_widget_ic_player)
      .setContentTitle(context.getString(R.string.life_widget_nudge_title))
      .setContentText(context.getString(R.string.life_widget_nudge_text))
      .setContentIntent(WidgetActions.openAppPendingIntent(context))
      .setAutoCancel(true)
      .setTimeoutAfter(GONE_AFTER_MS)
      .build()
  }
}
