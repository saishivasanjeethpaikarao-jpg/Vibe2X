package expo.modules.mediasession

import android.app.PendingIntent
import android.content.Intent
import androidx.media3.common.AudioAttributes
import androidx.media3.common.C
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
