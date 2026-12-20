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

  /**
   * The song published before the service was up.
   *
   * Starting a service is asynchronous: the first publish of a session starts
   * it and then has nothing to publish to, because `attach` only runs in the
   * service's onCreate. That race used to return false, which the app read as
   * "the card rejected this song", switched the card off and persisted it off,
   * so the very first song after the switch was turned on was enough to lose
   * the card for good. A publish that arrives early is now held here and
   * applied the moment the service attaches.
   */
  private data class CardPublish(
    val mediaId: String,
    val title: String,
    val artist: String,
    val album: String,
    val artworkUri: String?,
    val playing: Boolean,
    val positionMs: Long,
    val durationMs: Long,
    val hasNext: Boolean,
    val hasPrevious: Boolean
  )

  private var pending: CardPublish? = null

  fun attach(service: VibeMediaSessionService, session: MediaSession, player: CardStatePlayer) {
    this.service = service
    this.session = session
    this.player = player
    // Whatever was published while this service was starting is the first thing
    // the card should show.
    pending?.let { state ->
      player.publish(
        state.mediaId,
        state.title,
        state.artist,
        state.album,
        state.artworkUri,
        state.playing,
        state.positionMs,
        state.durationMs,
        state.hasNext,
        state.hasPrevious
      )
      pending = null
    }
  }

  fun detach() {
    service = null
    session = null
    player = null
    // A song held for a service that is gone must not reappear on a later one.
    pending = null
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
    mediaId: String,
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
    val state = CardPublish(mediaId, title, artist, album, artworkUri, playing, positionMs, durationMs, hasNext, hasPrevious)
    val target = player
    if (target == null) {
      // Accepted, not rejected: the service is still starting and will apply it.
      pending = state
      return true
    }
    target.publish(mediaId, title, artist, album, artworkUri, playing, positionMs, durationMs, hasNext, hasPrevious)
    pending = null
    return true
  }

  fun clear(): Boolean {
    pending = null
    val target = player ?: return true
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
