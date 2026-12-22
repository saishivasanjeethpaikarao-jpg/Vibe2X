package expo.modules.mediasession

import android.os.Handler
import android.os.Looper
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
  /** The module's own player. One instance, owned by this module. */
  private var vibePlayer: VibePlayer? = null
  /** Everything that touches the player runs here: it lives on the main thread. */
  private val main = Handler(Looper.getMainLooper())

  override fun definition() = ModuleDefinition {
    Name("VibeMediaSession")

    Events("transport", "playerStatus")

    OnCreate {
      MediaSessionBridge.onCommand = { command ->
        sendEvent("transport", mapOf("command" to command))
      }
    }

    OnDestroy {
      MediaSessionBridge.onCommand = null
      // Stage one of the native player: nothing else owns it yet, so the module
      // is what releases it.
      vibePlayer?.release()
      vibePlayer = null
      MediaSessionBridge.nativePlayer = null
      MediaSessionBridge.nativeActive = false
    }

    /**
     * The native player, stage one: one track, driven by JS.
     *
     * It exists so playback can be owned by this module at all. Nothing calls
     * it until the engine is switched over, and that switch defaults to off.
     */
    Function("playerLoad") { url: String, headers: Map<String, String>, startPositionMs: Double, playWhenReady: Boolean, trackId: String ->
      val context = appContext.reactContext ?: return@Function false
      // media3 builds and drives its player on one thread only, and this call
      // arrives on the JavaScript thread. Everything below runs on the main
      // thread, which is where the player is created and where it stays.
      main.post {
        val player = vibePlayer ?: VibePlayer(context) { status ->
          sendEvent("playerStatus", status)
        }.also {
          vibePlayer = it
          MediaSessionBridge.nativePlayer = it
        }
        val started = player.load(url, headers, startPositionMs.toLong(), playWhenReady, trackId)
        if (started) MediaSessionBridge.nativeActive = true
      }
      true
    }

    /**
     * The next song, resolved and handed over before it is needed. When this
     * one ends, the player starts it itself, with no JavaScript involved.
     */
    Function("playerSetNext") { url: String, headers: Map<String, String>, trackId: String ->
      vibePlayer?.setNext(url, headers, trackId) ?: false
    }

    Function("playerClearNext") {
      vibePlayer?.clearNext()
      true
    }

    Function("playerPlay") {
      vibePlayer?.play()
      true
    }

    Function("playerPause") {
      vibePlayer?.pause()
      true
    }

    Function("playerSeek") { positionMs: Double ->
      vibePlayer?.seekTo(positionMs.toLong())
      true
    }

    Function("playerStop") {
      vibePlayer?.stop()
      MediaSessionBridge.nativeActive = false
      true
    }

    Function("playerSetVolume") { volume: Double ->
      vibePlayer?.setVolume(volume.toFloat())
      true
    }

    Function("playerStatus") {
      vibePlayer?.status() ?: mapOf(
        "playing" to false,
        "loaded" to false,
        "buffering" to false,
        "ended" to false,
        "positionMs" to 0,
        "durationMs" to 0
      )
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
