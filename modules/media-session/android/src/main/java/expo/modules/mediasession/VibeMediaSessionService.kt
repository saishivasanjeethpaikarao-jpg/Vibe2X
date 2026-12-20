package expo.modules.mediasession

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import androidx.media3.common.util.UnstableApi
import androidx.media3.session.MediaSession
import androidx.media3.session.MediaSessionService

/**
 * The card Vibe2X owns.
 *
 * The session is built once and updated in place. That is the whole point: the
 * previous card was rebuilt repeatedly, which left stale sessions in the
 * service's list and a notification that could not be re-posted. Here the
 * notification is Media3's own, started as a foreground service by this
 * service, and there is exactly one session for the life of the process.
 */
@UnstableApi
class VibeMediaSessionService : MediaSessionService() {

  private var session: MediaSession? = null

  override fun onCreate() {
    super.onCreate()

    // First, before anything else: hold the foreground. Relying on Media3's
    // provider to do it meant that a paused first state could leave the
    // service without a notification, and the platform kills the process in
    // that case, not the service. This notification is silent and is replaced
    // by Media3's the moment the session becomes active.
    try {
      createChannel()
      startForeground(
        ONGOING_ID,
        ongoingNotification(),
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
          ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK
        } else {
          0
        }
      )
    } catch (error: Throwable) {
      // No foreground, no card. Stop quietly and let the old card run.
      stopSelf()
      return
    }

    // A card that cannot be built must stop itself, not the app. This is the
    // first thing the switch turns on, and a process death here would be a
    // crash he cannot escape by flipping a switch back.
    try {
      val player = CardStatePlayer { command -> MediaSessionBridge.dispatch(command) }
      val built = MediaSession.Builder(this, player)
        .apply {
          // Tapping the card opens the app; it does not deep link anywhere else.
          buildSessionActivity()?.let { setSessionActivity(it) }
        }
        .build()

      session = built
      MediaSessionBridge.attach(this, built, player)
    } catch (error: Throwable) {
      MediaSessionBridge.detach()
      session = null
      stopSelf()
    }
  }

  private fun createChannel() {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
    val manager = getSystemService(NotificationManager::class.java) ?: return
    if (manager.getNotificationChannel(CHANNEL_ID) != null) return
    manager.createNotificationChannel(
      NotificationChannel(CHANNEL_ID, "Now playing", NotificationManager.IMPORTANCE_LOW).apply {
        setShowBadge(false)
        description = "The Vibe2X media card"
      }
    )
  }

  /**
   * Silent, ongoing, and only there to hold the foreground.
   *
   * Built with the platform builder on purpose: the module declares no
   * dependency on androidx.core, and a helper that is only there transitively
   * is a compile failure waiting for the next version bump.
   */
  private fun ongoingNotification(): Notification {
    val builder = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      Notification.Builder(this, CHANNEL_ID)
    } else {
      Notification.Builder(this).setPriority(Notification.PRIORITY_LOW)
    }
    return builder
      .setSmallIcon(android.R.drawable.ic_media_play)
      .setContentTitle("Vibe2X")
      .setContentText("Preparing the media card")
      .setOngoing(true)
      .setShowWhen(false)
      .build()
  }

  private fun buildSessionActivity(): PendingIntent? {
    val launch = packageManager.getLaunchIntentForPackage(packageName) ?: return null
    launch.flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
    return PendingIntent.getActivity(
      this,
      0,
      launch,
      PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
    )
  }

  override fun onGetSession(controllerInfo: MediaSession.ControllerInfo): MediaSession? = session

  override fun onTaskRemoved(rootIntent: Intent?) {
    // The app being swiped away must not leave a card with no app behind it.
    if (session?.player?.playWhenReady != true) {
      stopSelf()
    }
  }

  companion object {
    private const val CHANNEL_ID = "vibe2x_media_card"
    private const val ONGOING_ID = 4701
  }

  override fun onDestroy() {
    session?.run {
      player.release()
      release()
    }
    session = null
    MediaSessionBridge.detach()
    super.onDestroy()
  }
}
