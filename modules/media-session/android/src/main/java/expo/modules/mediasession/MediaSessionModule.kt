package expo.modules.mediasession

import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/**
 * The media card, from JavaScript's side.
 *
 * JS pushes the state it already knows; this module puts it on the session and
 * starts the foreground service that carries it. Nothing here reads the audio
 * player, and nothing here posts a notification by hand: Media3's own
 * notification provider does that inside the service we own, which is what
 * makes the card's state authoritative instead of inferred.
 */
class MediaSessionModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("VibeMediaSession")

    Events("transport")

    OnCreate {
      MediaSessionBridge.onCommand = { command ->
        sendEvent("transport", mapOf("command" to command))
      }
    }

    OnDestroy {
      MediaSessionBridge.onCommand = null
    }

    /** Whether this binary actually contains the card, so JS can fall back. */
    Function("isAvailable") { true }

    /**
     * Publish one song's state. Starting the service here is deliberate: the
     * card must exist before the first press, not after it.
     */
    Function("publish") { state: Map<String, Any?> ->
      val context = appContext.reactContext ?: return@Function false
      if (!MediaSessionBridge.ensureStarted(context)) return@Function false
      MediaSessionBridge.publish(
        mediaId = state["mediaId"] as? String ?: "",
        title = state["title"] as? String ?: "",
        artist = state["artist"] as? String ?: "",
        album = state["album"] as? String ?: "",
        artworkUri = state["artworkUri"] as? String,
        playing = state["playing"] as? Boolean ?: false,
        positionMs = (state["positionMs"] as? Number)?.toLong() ?: 0L,
        durationMs = (state["durationMs"] as? Number)?.toLong() ?: 0L,
        hasNext = state["hasNext"] as? Boolean ?: false,
        hasPrevious = state["hasPrevious"] as? Boolean ?: false
      )
    }

    /** Nothing loaded: the card goes away. */
    Function("clear") {
      try {
        MediaSessionBridge.clear()
      } catch (error: Throwable) {
        false
      }
    }

    /** What the card is showing, or null when nothing is running. */
    Function("state") {
      try {
        MediaSessionBridge.state()
      } catch (error: Throwable) {
        null
      }
    }
  }
}
