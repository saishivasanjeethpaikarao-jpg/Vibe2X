package expo.modules.mediasession

import android.content.Context
import android.os.Handler
import android.os.Looper
import androidx.media3.common.AudioAttributes
import androidx.media3.common.C
import androidx.media3.common.MediaItem
import androidx.media3.common.PlaybackException
import androidx.media3.common.Player
import androidx.media3.datasource.DefaultDataSource
import androidx.media3.datasource.DefaultHttpDataSource
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.exoplayer.source.DefaultMediaSourceFactory
import android.util.Log

/**
 * The player the app owns.
 *
 * expo-audio's player is driven from JavaScript: it reports that a track ended,
 * JavaScript decides what plays next, and that decision does not happen while
 * the app is in the background. This player is the other half of moving that
 * decision to where Android cannot suspend it: it lives in this module, it owns
 * the audio, and in the next stage it will own the queue.
 *
 * Stage one is one track: load, play, pause, seek, and a status line JS can
 * read. Nothing calls it yet, and the switch that will choose between this and
 * expo-audio defaults to off.
 */
class VibePlayer(
  context: Context,
  private val onStatus: (Map<String, Any?>) -> Unit,
) {
  private val handler = Handler(Looper.getMainLooper())
  private var ticking = false

  /**
   * The last status, readable from any thread.
   *
   * media3's player may only be touched on the thread that owns it, which is
   * the main thread here, and the module calls in from the JavaScript thread.
   * Every player call is posted to the main thread, and the status is a
   * snapshot so reading it is always safe.
   */
  @Volatile
  private var lastStatus: Map<String, Any?> = emptyMap()

  private fun onMain(block: () -> Unit) {
    if (Looper.myLooper() == Looper.getMainLooper()) block() else handler.post(block)
  }

  /** The extractor's User-Agent: a googlevideo URL fetched with another 403s. */
  private var userAgent: String? = null
  private var headers: Map<String, String>? = null

  /** The song this player is on, so JS can tell what actually happened. */
  private var currentTrackId: String? = null
  /**
   * The next song, already resolved, waiting for this one to end.
   *
   * This is the whole point of the native player: when the track ends, Android
   * may not run JavaScript for minutes, so the transition cannot wait for a JS
   * callback. The module starts this itself and tells JS afterwards.
   */
  private var next: NextSource? = null

  data class NextSource(val url: String, val headers: Map<String, String>?, val trackId: String)

  private val appContext = context.applicationContext

  val player: ExoPlayer = ExoPlayer.Builder(context.applicationContext)
    .setMediaSourceFactory(DefaultMediaSourceFactory(DefaultDataSource.Factory(context.applicationContext, httpFactory())))
    .setAudioAttributes(AudioAttributes.DEFAULT, true)
    // Same reason the patched expo-audio player sets it: a phone with the
    // screen off otherwise drops the next track's load.
    .setWakeMode(C.WAKE_MODE_NETWORK)
    .setLooper(Looper.getMainLooper())
    .build()

  private val listener = object : Player.Listener {
    override fun onIsPlayingChanged(isPlaying: Boolean) {
      report()
      if (isPlaying) startTicking() else stopTicking()
    }

    override fun onPlaybackStateChanged(playbackState: Int) {
      report()
      if (playbackState == Player.STATE_ENDED) {
        stopTicking()
        // The next song starts here, with no JavaScript involved.
        val upcoming = next
        if (upcoming != null) {
          next = null
          Log.i("Vibe2XPlayer", "advancing to the next song natively")
          load(upcoming.url, upcoming.headers, 0, true, upcoming.trackId)
        }
      }
    }

    override fun onPlayerError(error: PlaybackException) {
      stopTicking()
      // Publish what the player was doing, then the error on top of it: the
      // app shows this line to the user, so it has to carry both.
      report()
      onStatus(
        lastStatus + mapOf(
          "error" to (error.errorCodeName ?: "error"),
          "errorMessage" to (error.message ?: ""),
        )
      )
    }
  }

  init {
    player.addListener(listener)
  }

  /**
   * The factory that can open what the app actually hands us.
   *
   * A downloaded song is a file:// URI, and an HTTP data source cannot open
   * one: it rejects the scheme. That is why a downloaded song sat at
   * "Preparing" and never played through this player. DefaultDataSource
   * resolves file, content and asset URIs itself and falls back to the HTTP
   * source for network streams, so one factory covers both.
   */
  private fun mediaSourceFactory(): DefaultMediaSourceFactory =
    DefaultMediaSourceFactory(DefaultDataSource.Factory(appContext, httpFactory()))

  private fun httpFactory(): DefaultHttpDataSource.Factory {
    val factory = DefaultHttpDataSource.Factory()
      .setConnectTimeoutMs(15_000)
      .setReadTimeoutMs(20_000)
    userAgent?.let { factory.setUserAgent(it) }
    headers?.let { factory.setDefaultRequestProperties(it) }
    return factory
  }

  /**
   * Load one stream. Headers and agent are applied before the source is built,
   * because the data source factory is what carries them.
   */
  fun load(
    url: String,
    headers: Map<String, String>?,
    startPositionMs: Long,
    playWhenReady: Boolean,
    trackId: String? = currentTrackId
  ): Boolean {
    // The player lives on the main thread; this call comes from JavaScript.
    if (Looper.myLooper() != Looper.getMainLooper()) {
      handler.post { load(url, headers, startPositionMs, playWhenReady, trackId) }
      return true
    }
    return try {
      this.headers = headers
      this.userAgent = headers?.get("User-Agent")
      this.currentTrackId = trackId
      // A path with no scheme would otherwise be read as a relative URL and
      // handed to the network source.
      val resolvedUrl = if (url.contains("://")) url else "file://$url"
      player.setMediaSource(
        mediaSourceFactory().createMediaSource(MediaItem.fromUri(resolvedUrl))
      )
      player.prepare()
      if (startPositionMs > 0) player.seekTo(startPositionMs)
      player.playWhenReady = playWhenReady
      if (playWhenReady) startTicking()
      report()
      true
    } catch (error: Throwable) {
      Log.w("Vibe2XPlayer", "load failed", error)
      false
    }
  }

  fun togglePlayPause() {
    onMain { if (player.isPlaying) player.pause() else player.play() }
  }

  /**
   * Skip to the queued next song. True when there was one.
   *
   * This is what makes Next on the lock screen work with the app in the
   * background: the song is already resolved and waiting here.
   */
  fun skipToNext(): Boolean {
    if (Looper.myLooper() != Looper.getMainLooper()) {
      handler.post { skipToNext() }
      return true
    }
    val upcoming = next ?: return false
    next = null
    return load(upcoming.url, upcoming.headers, 0, true, upcoming.trackId)
  }

  fun play() {
    onMain {
      player.play()
      startTicking()
    }
  }

  fun pause() {
    onMain {
      player.pause()
      stopTicking()
    }
  }

  fun seekTo(positionMs: Long) {
    onMain {
      player.seekTo(positionMs)
      report()
    }
  }

  fun setVolume(volume: Float) {
    onMain { player.volume = volume.coerceIn(0f, 1f) }
  }

  fun stop() {
    onMain {
      stopTicking()
      player.stop()
      player.clearMediaItems()
      report()
    }
  }

  fun release() {
    stopTicking()
    try {
      player.removeListener(listener)
      player.release()
    } catch (error: Throwable) {
      Log.w("Vibe2XPlayer", "release failed", error)
    }
  }

  /** Give the player the next song, so it can start it without JS. */
  fun setNext(url: String, headers: Map<String, String>?, trackId: String): Boolean {
    onMain { next = NextSource(url, headers, trackId) }
    return true
  }

  fun clearNext() {
    onMain { next = null }
  }

  fun status(): Map<String, Any?> = lastStatus

  /** Read the player on its own thread and publish the result. */
  private fun report() {
    if (Looper.myLooper() != Looper.getMainLooper()) {
      handler.post { report() }
      return
    }
    val snapshot = mapOf(
      "trackId" to currentTrackId,
      "playing" to player.isPlaying,
      "loaded" to (player.playbackState == Player.STATE_READY || player.playbackState == Player.STATE_BUFFERING),
      "buffering" to (player.playbackState == Player.STATE_BUFFERING),
      "ended" to (player.playbackState == Player.STATE_ENDED),
      "positionMs" to player.currentPosition,
      "durationMs" to player.duration.coerceAtLeast(0L),
    )
    lastStatus = snapshot
    onStatus(snapshot)
  }

  /** Position while playing, at the same 250ms the rest of the app uses. */
  private fun startTicking() {
    if (ticking) return
    ticking = true
    handler.postDelayed(tick, TICK_MS)
  }

  private fun stopTicking() {
    ticking = false
    handler.removeCallbacks(tick)
  }

  private val tick = object : Runnable {
    override fun run() {
      if (!ticking) return
      report()
      handler.postDelayed(this, TICK_MS)
    }
  }

  private companion object {
    const val TICK_MS = 250L
  }
}
