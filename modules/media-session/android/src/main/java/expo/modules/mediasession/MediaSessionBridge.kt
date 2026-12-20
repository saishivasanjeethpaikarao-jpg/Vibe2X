package expo.modules.mediasession

import android.content.Context
import android.content.Intent
import androidx.media3.session.MediaSession

/**
 * The one place the service and the module meet.
 *
 * The module publishes state and starts the service; the service owns the
 * session. Keeping the handover here means neither side has to hold a Context
 * it does not need, and it is obvious when nothing is running yet.
 */
object MediaSessionBridge {
  private var service: VibeMediaSessionService? = null
  private var session: MediaSession? = null
  private var player: CardStatePlayer? = null

  /** Commands from the card, forwarded to JavaScript. */
  var onCommand: ((String) -> Unit)? = null

  fun attach(service: VibeMediaSessionService, session: MediaSession, player: CardStatePlayer) {
    this.service = service
    this.session = session
    this.player = player
  }

  fun detach() {
    service = null
    session = null
    player = null
  }

  fun isRunning(): Boolean = session != null && player != null

  /** Start the service if it is not up yet, so the card exists before a press. */
  fun ensureStarted(context: Context): Boolean {
    if (service != null) return true
    return try {
      val intent = Intent(context, VibeMediaSessionService::class.java)
      // Deliberately NOT startForegroundService. That call puts the service
      // under a five second obligation to call startForeground, and Android
      // kills the whole process when it is missed. The app is in the
      // foreground when this runs, so a plain start is legal and carries no
      // such contract. The service still calls startForeground itself, first
      // thing, so the card exists from the first moment.
      context.startService(intent)
      true
    } catch (error: Throwable) {
      // A service that cannot start leaves the old card in charge, not a crash.
      false
    }
  }

  fun publish(
    title: String,
    artist: String,
    album: String,
    artworkUri: String?,
    playing: Boolean,
    positionMs: Long,
    durationMs: Long,
    hasNext: Boolean,
    hasPrevious: Boolean
  ): Boolean {
    val target = player ?: return false
    target.publish(title, artist, album, artworkUri, playing, positionMs, durationMs, hasNext, hasPrevious)
    return true
  }

  fun clear(): Boolean {
    val target = player ?: return false
    target.clearState()
    return true
  }

  fun dispatch(command: String) {
    onCommand?.invoke(command)
  }

  /** What the card is showing right now, so JS can stop guessing. */
  fun state(): Map<String, Any?>? {
    val target = player ?: return null
    return mapOf(
      "running" to isRunning(),
      "playing" to target.playWhenReady,
      "positionMs" to target.currentPosition,
      "hasSession" to (session != null)
    )
  }
}
