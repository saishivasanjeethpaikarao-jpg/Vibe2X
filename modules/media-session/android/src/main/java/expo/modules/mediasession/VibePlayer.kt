package expo.modules.mediasession

import android.content.Context
import android.os.Handler
import android.os.Looper
import androidx.media3.common.AudioAttributes
import androidx.media3.common.C
import androidx.media3.common.MediaItem
import androidx.media3.common.PlaybackException
import androidx.media3.common.Player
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

  /** The extractor's User-Agent: a googlevideo URL fetched with another 403s. */
  private var userAgent: String? = null
  private var headers: Map<String, String>? = null

  val player: ExoPlayer = ExoPlayer.Builder(context.applicationContext)
    .setMediaSourceFactory(DefaultMediaSourceFactory(httpFactory()))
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
      if (playbackState == Player.STATE_ENDED) stopTicking()
    }

    override fun onPlayerError(error: PlaybackException) {
      stopTicking()
      onStatus(
        status() + mapOf(
          "error" to (error.errorCodeName ?: "error"),
          "errorMessage" to (error.message ?: ""),
        )
      )
    }
  }

  init {
    player.addListener(listener)
  }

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
  fun load(url: String, headers: Map<String, String>?, startPositionMs: Long, playWhenReady: Boolean): Boolean {
    return try {
      this.headers = headers
      this.userAgent = headers?.get("User-Agent")
      player.setMediaSource(
        DefaultMediaSourceFactory(httpFactory())
          .createMediaSource(MediaItem.fromUri(url))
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

  fun play() {
    player.play()
    startTicking()
  }

  fun pause() {
    player.pause()
    stopTicking()
  }

  fun seekTo(positionMs: Long) {
    player.seekTo(positionMs)
    report()
  }

  fun setVolume(volume: Float) {
    player.volume = volume.coerceIn(0f, 1f)
  }

  fun stop() {
    stopTicking()
    player.stop()
    player.clearMediaItems()
    report()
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

  fun status(): Map<String, Any?> = mapOf(
    "playing" to player.isPlaying,
    "loaded" to (player.playbackState == Player.STATE_READY || player.playbackState == Player.STATE_BUFFERING),
    "buffering" to (player.playbackState == Player.STATE_BUFFERING),
    "ended" to (player.playbackState == Player.STATE_ENDED),
    "positionMs" to player.currentPosition,
    "durationMs" to player.duration.coerceAtLeast(0L),
  )

  private fun report() {
    onStatus(status())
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
