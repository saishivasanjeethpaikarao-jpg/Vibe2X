package expo.modules.notenative

import android.os.Build
import expo.modules.kotlin.modules.Module
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.File
import java.net.HttpURLConnection
import java.net.URL
import org.schabi.newpipe.extractor.NewPipe
import org.schabi.newpipe.extractor.ServiceList
import org.schabi.newpipe.extractor.exceptions.AccountTerminatedException
import org.schabi.newpipe.extractor.exceptions.AgeRestrictedContentException
import org.schabi.newpipe.extractor.exceptions.ContentNotAvailableException
import org.schabi.newpipe.extractor.exceptions.ContentNotSupportedException
import org.schabi.newpipe.extractor.exceptions.ExtractionException
import org.schabi.newpipe.extractor.exceptions.GeographicRestrictionException
import org.schabi.newpipe.extractor.exceptions.PaidContentException
import org.schabi.newpipe.extractor.exceptions.PrivateContentException
import org.schabi.newpipe.extractor.exceptions.ReCaptchaException
import org.schabi.newpipe.extractor.exceptions.SignInConfirmNotBotException
import org.schabi.newpipe.extractor.exceptions.YoutubeMusicPremiumContentException
import org.schabi.newpipe.extractor.localization.ContentCountry
import org.schabi.newpipe.extractor.localization.Localization
import org.schabi.newpipe.extractor.stream.AudioStream
import org.schabi.newpipe.extractor.stream.DeliveryMethod
import org.schabi.newpipe.extractor.stream.StreamInfo
import org.schabi.newpipe.extractor.stream.StreamType
import java.io.IOException

/**
 * Vibe2X's Android-only native surface.
 *
 * Only two things are exposed to JavaScript: a platform probe, and a single
 * stream-resolution call. The NewPipe Extractor API itself is deliberately NOT
 * bridged -- JS receives a small normalized record and nothing else.
 *
 * Every failure is returned as a structured `{ ok: false, reason, message }`
 * value rather than thrown, so a failed extraction can never take down the
 * React Native runtime.
 */
class NoteNativeModule : Module() {

  private companion object {
    /** Guards one-time NewPipe.init across concurrent resolves. */
    val initLock = Any()

    @Volatile
    var initialized = false
  }

  override fun definition() = ModuleDefinition {
    Name("NoteNative")

    Function("getPlatformInfo") {
      return@Function mapOf(
        "platform" to "android",
        "native" to true,
        "androidSdkInt" to Build.VERSION.SDK_INT
      )
    }

    // AsyncFunction runs off the JS thread, which is required here: extraction
    // performs several blocking network round-trips.
    AsyncFunction("resolveYouTubeStream") { videoId: String ->
      resolveYouTubeStream(videoId)
    }

    // Average colour of a cover, so the now-playing screen can tint itself from
    // the artwork. BitmapFactory does the decode on the device: no new
    // dependency, and a cover that cannot be fetched simply reports null.
    AsyncFunction("sampleArtworkColor") { url: String ->
      sampleArtworkColor(url)
    }
  }

  /**
   * The average colour of a cover, or the reason there is none.
   *
   * A null told the caller nothing: a 403, a decode failure and an all-black
   * image looked identical. The reason travels back with the result so Settings
   * can show it on the phone, where there is no logcat.
   */
  private fun sampleArtworkColor(url: String): Map<String, Any?> {
    if (url.isBlank()) return mapOf("reason" to "decode", "detail" to "empty cover address")
    return try {
      val bytes = if (url.startsWith("http")) {
        val connection = (URL(url).openConnection() as HttpURLConnection).apply {
          connectTimeout = 8_000
          readTimeout = 8_000
          instanceFollowRedirects = true
          setRequestProperty("User-Agent", NoteNativeDownloader.USER_AGENT)
        }
        val status = connection.responseCode
        if (status !in 200..299) {
          return mapOf("reason" to "http", "status" to status, "detail" to "cover answered HTTP $status")
        }
        connection.inputStream.use { it.readBytes() }
      } else {
        File(url.removePrefix("file://")).readBytes()
      }
      if (bytes.isEmpty()) return mapOf("reason" to "http", "detail" to "cover returned no bytes")
      val bitmap = BitmapFactory.decodeByteArray(bytes, 0, bytes.size)
        ?: return mapOf("reason" to "decode", "detail" to "decoded nothing from ${bytes.size} bytes")
      val size = 24
      val small = Bitmap.createScaledBitmap(bitmap, size, size, true)
      val pixels = IntArray(size * size)
      small.getPixels(pixels, 0, size, 0, 0, size, size)
      var r = 0L
      var g = 0L
      var b = 0L
      var count = 0L
      for (pixel in pixels) {
        if (((pixel ushr 24) and 0xFF) < 16) continue
        r += (pixel shr 16) and 0xFF
        g += (pixel shr 8) and 0xFF
        b += pixel and 0xFF
        count++
      }
      if (count == 0L) mapOf("reason" to "empty", "detail" to "every sampled pixel was transparent")
      else mapOf("r" to (r / count).toInt(), "g" to (g / count).toInt(), "b" to (b / count).toInt())
    } catch (error: Exception) {
      mapOf("reason" to "http", "detail" to (error.message ?: error.javaClass.simpleName))
    }
  }

  private fun ensureInitialized() {
    if (initialized) return
    synchronized(initLock) {
      if (initialized) return
      NewPipe.init(
        NoteNativeDownloader(),
        Localization("en", "US"),
        ContentCountry("US")
      )
      initialized = true
    }
  }

  private fun resolveYouTubeStream(videoId: String): Map<String, Any?> {
    if (videoId.isBlank()) {
      return failure("invalid_id", "No video id supplied")
    }

    return try {
      ensureInitialized()

      val url = "https://www.youtube.com/watch?v=$videoId"
      val info = StreamInfo.getInfo(ServiceList.YouTube, url)

      when (info.streamType) {
        StreamType.LIVE_STREAM,
        StreamType.AUDIO_LIVE_STREAM ->
          return failure("live_stream", "Live streams are not supported yet")
        StreamType.NONE ->
          return failure("unsupported", "No playable stream for this item")
        else -> Unit
      }

      val best = bestProgressiveAudio(info.audioStreams)
        ?: return failure(
          "no_audio_stream",
          "No progressive audio stream available for this track"
        )

      mapOf(
        "ok" to true,
        "url" to best.content,
        "mimeType" to best.format?.mimeType,
        "bitrate" to best.averageBitrate,
        "durationSeconds" to info.duration,
        "title" to info.name,
        "uploader" to info.uploaderName,
        "streamType" to info.streamType.name,
        "extractor" to "NewPipeExtractor/v0.26.5",
        // googlevideo ties a stream URL to the client that asked for it, so the
        // player has to fetch it with the same User-Agent or it gets a 403.
        "userAgent" to NoteNativeDownloader.USER_AGENT
      )
    } catch (e: Throwable) {
      classify(e)
    }
  }

  /**
   * expo-audio plays progressive HTTP sources. DASH/HLS entries would resolve
   * fine here but fail at playback, so they are filtered out rather than
   * handed to the player.
   */
  private fun bestProgressiveAudio(streams: List<AudioStream>?): AudioStream? =
    streams
      ?.filter { it.deliveryMethod == DeliveryMethod.PROGRESSIVE_HTTP }
      ?.filter { it.isUrl && !it.content.isNullOrBlank() }
      ?.maxByOrNull { it.averageBitrate }

  /**
   * Map extractor and transport failures onto a small closed set of reasons the
   * TypeScript layer converts into Vibe2X's existing AppError kinds.
   *
   * The original message is always carried through -- nothing is swallowed.
   */
  private fun classify(e: Throwable): Map<String, Any?> {
    val message = e.message ?: e.javaClass.simpleName

    val reason = when (e) {
      is GeographicRestrictionException -> "geo_restricted"
      is AgeRestrictedContentException -> "age_restricted"
      is PaidContentException,
      is YoutubeMusicPremiumContentException -> "paid_content"
      is PrivateContentException -> "private_content"
      is AccountTerminatedException -> "unavailable"
      is SignInConfirmNotBotException -> "sign_in_required"
      is ReCaptchaException -> "rate_limited"
      is ContentNotSupportedException -> "unsupported"
      is ContentNotAvailableException -> "unavailable"
      is ExtractionException -> "extraction_failed"
      is IOException -> "network"
      else -> "unknown"
    }

    return failure(reason, message, e.javaClass.name)
  }

  private fun failure(reason: String, message: String, exception: String? = null) =
    mapOf(
      "ok" to false,
      "reason" to reason,
      "message" to message,
      "exception" to exception
    )
}
