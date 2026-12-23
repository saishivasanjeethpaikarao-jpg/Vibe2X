package expo.modules.mediasession

import android.os.Looper
import androidx.media3.common.MediaItem
import androidx.media3.common.MediaMetadata
import androidx.media3.common.Player
import androidx.media3.common.SimpleBasePlayer
import androidx.media3.common.util.UnstableApi
import com.google.common.util.concurrent.Futures
import com.google.common.util.concurrent.ListenableFuture

/**
 * A player that renders no audio and reports exactly what JavaScript tells it.
 *
 * The sound comes from expo-audio's ExoPlayer. This object exists only so the
 * media card can be built from state we set, instead of state inferred from a
 * player we do not own. Nothing here touches the audio path.
 */
@UnstableApi
class CardStatePlayer(
  private val onCommand: (String) -> Unit
) : SimpleBasePlayer(Looper.getMainLooper()) {

  /** Which song the card is showing; media3 keys the item on this. */
  private var mediaId: String = "vibe2x"
  private var title: String = ""
  private var artist: String = ""
  private var album: String = ""
  private var artworkUri: String? = null
  private var playing: Boolean = false
  private var positionMs: Long = 0L
  private var durationMs: Long = 0L
  private var hasItem: Boolean = false
  private var hasNext: Boolean = false
  private var hasPrevious: Boolean = false

  /** Everything JS knows, in one call, so the card cannot be half-updated. */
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
  ) {
    // A constant item id is what made the card keep the first song: media3
    // identifies an item by its uid, so a new song under the same uid is the
    // same item with new text, and the session keeps the old one on screen.
    this.mediaId = mediaId.ifEmpty { "vibe2x" }
    this.title = title
    this.artist = artist
    this.album = album
    this.artworkUri = artworkUri
    this.playing = playing
    this.positionMs = positionMs.coerceAtLeast(0L)
    this.durationMs = durationMs.coerceAtLeast(0L)
    this.hasItem = title.isNotEmpty()
    this.hasNext = hasNext
    this.hasPrevious = hasPrevious
    invalidateState()
  }

  /** No song: the card goes away rather than showing an empty player. */
  fun clearState() {
    hasItem = false
    playing = false
    // An empty playlist must not carry the last song's position: media3
    // rejects a content position on a timeline with no items, and that
    // exception would land in the service.
    positionMs = 0L
    durationMs = 0L
    invalidateState()
  }

  override fun getState(): State {
    val commands = Player.Commands.Builder()
      .add(Player.COMMAND_PLAY_PAUSE)
      .add(Player.COMMAND_GET_CURRENT_MEDIA_ITEM)
      .add(Player.COMMAND_GET_TIMELINE)
      .add(Player.COMMAND_GET_METADATA)
      .add(Player.COMMAND_SEEK_IN_CURRENT_MEDIA_ITEM)
      .apply {
        if (hasNext) add(Player.COMMAND_SEEK_TO_NEXT)
        if (hasPrevious) add(Player.COMMAND_SEEK_TO_PREVIOUS)
      }
      .build()

    val metadata = MediaMetadata.Builder()
      .setTitle(title)
      .setArtist(artist)
      .setAlbumTitle(album)
      .apply { artworkUri?.let { setArtworkUri(android.net.Uri.parse(it)) } }
      .build()

    val item = MediaItemData.Builder(mediaId)
      .setMediaItem(MediaItem.Builder().setMediaId(mediaId).setMediaMetadata(metadata).build())
      .setDurationUs(durationMs * 1000)
      .build()

    // No song means no item at all: an empty playlist is how a session says
    // "nothing is loaded", and an item with an empty title would draw a blank
    // card instead.
    val playlist = if (hasItem) listOf(item) else emptyList()

    return State.Builder()
      .setAvailableCommands(commands)
      .setPlaylist(playlist)
      .setCurrentMediaItemIndex(0)
      .setContentPositionMs(if (hasItem) positionMs else 0L)
      .setPlayWhenReady(playing, Player.PLAY_WHEN_READY_CHANGE_REASON_USER_REQUEST)
      // The state follows the item, not the intent to play. An empty playlist is
      // only legal in STATE_IDLE or STATE_ENDED, and media3 enforces that by
      // throwing while the session is being built. This said READY
      // unconditionally, so a card with no song threw, the service stopped
      // itself, and the app played with no player outside it at all.
      .setPlaybackState(if (hasItem) Player.STATE_READY else Player.STATE_IDLE)
      .build()
  }

  override fun handleSetPlayWhenReady(playWhenReady: Boolean): ListenableFuture<*> {
    // Flip the card's own state before forwarding the press. The button must
    // answer the thumb; waiting for JavaScript to report the same thing back
    // left the icon unchanged for a moment and looked like a dead button.
    playing = playWhenReady
    invalidateState()
    onCommand(if (playWhenReady) "play" else "pause")
    return Futures.immediateVoidFuture()
  }

  /**
   * Every seek arrives here, including next and previous.
   *
   * `SimpleBasePlayer` has no `handleSeekToNext`: it forwards `seekToNext()` and
   * `seekToPrevious()` through this method with the matching seek command, so
   * the branching happens here rather than in overrides that do not exist.
   * Signatures checked against the media3 1.9.0 reference before this commit.
   */
  override fun handleSeek(
    mediaItemIndex: Int,
    positionMs: Long,
    seekCommand: Int
  ): ListenableFuture<*> {
    when (seekCommand) {
      Player.COMMAND_SEEK_TO_NEXT,
      Player.COMMAND_SEEK_TO_NEXT_MEDIA_ITEM -> onCommand("next")
      Player.COMMAND_SEEK_TO_PREVIOUS,
      Player.COMMAND_SEEK_TO_PREVIOUS_MEDIA_ITEM -> onCommand("previous")
      else -> onCommand("seek:$positionMs")
    }
    return Futures.immediateVoidFuture()
  }
}
