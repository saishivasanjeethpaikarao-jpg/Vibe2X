package expo.modules.roomnet

import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/**
 * The room transport, from JavaScript's side.
 *
 * Everything here is transport: accept a guest, relay its text, serve a file
 * the host already downloaded, and answer a broadcast lookup. The room
 * protocol, the clock and the queue live in TypeScript so they can be tested
 * with a fake clock and no phone.
 */
class RoomNetModule : Module() {
  private var server: RoomServer? = null
  private var beacon: RoomBeacon? = null
  private var boundPort: Int = 0

  private val listener = object : RoomServer.Listener {
    override fun onClientConnected(clientId: String, remote: String) {
      sendEvent("clientConnected", mapOf("clientId" to clientId, "remote" to remote))
    }

    override fun onClientDisconnected(clientId: String) {
      sendEvent("clientDisconnected", mapOf("clientId" to clientId))
    }

    override fun onClientMessage(clientId: String, text: String) {
      sendEvent("clientMessage", mapOf("clientId" to clientId, "text" to text))
    }

    override fun onError(message: String) {
      sendEvent("serverError", mapOf("message" to message))
    }
  }

  override fun definition() = ModuleDefinition {
    Name("VibeRoomNet")

    Events("clientConnected", "clientDisconnected", "clientMessage", "serverError")

    OnDestroy {
      stopServerInternal()
    }

    /** Whether this binary carries the room transport, so JS can fall back. */
    Function("isAvailable") { true }

    /**
     * Open the room server. Binding happens off the main thread; the result
     * carries the port that was actually bound (0 asks the OS to choose) and
     * every address this phone can be reached on.
     */
    AsyncFunction("startServer") { options: Map<String, Any?> ->
      val port = (options["port"] as? Number)?.toInt() ?: RoomServer.DEFAULT_PORT
      val code = (options["roomCode"] as? String) ?: ""
      val name = (options["roomName"] as? String) ?: "Room"
      val token = (options["token"] as? String) ?: ""
      stopServerInternal()
      val created = RoomServer(port, code, name, token, listener)
      val bound = created.start()
      server = created
      boundPort = bound
      if (code.isNotEmpty()) {
        val opened = RoomBeacon(code, bound, token, name)
        if (opened.start(RoomServer.LOOKUP_PORT)) beacon = opened
      }
      mapOf(
        "port" to bound,
        "addresses" to RoomServer.localAddresses(),
        "lookupPort" to RoomServer.LOOKUP_PORT
      )
    }

    AsyncFunction("stopServer") {
      stopServerInternal()
      true
    }

    /** Make a downloaded file playable at /t/<id> for every guest. */
    Function("registerTrack") { options: Map<String, Any?> ->
      val current = server ?: return@Function false
      val id = (options["id"] as? String) ?: return@Function false
      val path = (options["path"] as? String) ?: return@Function false
      val contentType = (options["contentType"] as? String) ?: "audio/mp4"
      current.registerTrack(id, path, contentType)
    }

    Function("unregisterTrack") { id: String ->
      server?.unregisterTrack(id)
      true
    }

    Function("clearTracks") {
      server?.clearTracks()
      true
    }

    Function("send") { clientId: String, text: String ->
      server?.send(clientId, text) ?: false
    }

    Function("broadcast") { text: String ->
      server?.broadcast(text) ?: 0
    }

    Function("disconnect") { clientId: String ->
      server?.disconnect(clientId)
      true
    }

    Function("clientCount") { server?.clientCount() ?: 0 }

    /** Request and byte counters, so a silent guest can be diagnosed. */
    Function("serverStats") { server?.stats() ?: emptyMap<String, Any?>() }

    Function("serverPort") { boundPort }

    Function("addresses") { RoomServer.localAddresses() }

    /** Guest side: find a room by code on this network. */
    AsyncFunction("lookupRoom") { code: String, lookupPort: Int, timeoutMs: Int ->
      RoomFinder.lookup(code, lookupPort, timeoutMs)
    }
  }

  private fun stopServerInternal() {
    try {
      beacon?.stop()
    } catch (_: Throwable) {
    }
    beacon = null
    try {
      server?.stop()
    } catch (_: Throwable) {
    }
    server = null
    boundPort = 0
  }
}
