package expo.modules.roomnet

import android.util.Base64
import java.io.BufferedInputStream
import java.io.ByteArrayOutputStream
import java.io.File
import java.io.FileInputStream
import java.io.IOException
import java.io.InputStream
import java.io.OutputStream
import java.net.Inet4Address
import java.net.NetworkInterface
import java.net.ServerSocket
import java.net.Socket
import java.security.MessageDigest
import java.util.Locale
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.CopyOnWriteArrayList
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicInteger
import java.util.concurrent.atomic.AtomicLong
import java.util.concurrent.atomic.AtomicReference

/**
 * A small HTTP/1.1 + WebSocket server that lives on the host phone.
 *
 * It knows nothing about rooms, clocks or queues. It relays text between the
 * host's JavaScript and each connected guest, and it serves files the host has
 * already downloaded, with byte ranges so a guest can seek. Every protocol
 * decision is made in JavaScript on both ends, which keeps this file to
 * transport and keeps the timing maths testable without a phone.
 */
internal class TrackEntry(val file: File, val contentType: String, val size: Long)

internal class RoomServer(
  private val port: Int,
  private val roomCode: String,
  private val roomName: String,
  private val token: String,
  private val listener: Listener
) {
  interface Listener {
    fun onClientConnected(clientId: String, remote: String)
    fun onClientDisconnected(clientId: String)
    fun onClientMessage(clientId: String, text: String)
    fun onError(message: String)
  }

  private class Client(
    val id: String,
    val socket: Socket,
    val input: InputStream,
    val output: OutputStream
  ) {
    val sendLock = Any()
    @Volatile var open = true
  }

  private val running = AtomicBoolean(false)
  private val clients = CopyOnWriteArrayList<Client>()
  private val tracks = ConcurrentHashMap<String, TrackEntry>()
  private val clientCounter = AtomicInteger(0)

  // Counters, because "the guest is silent" has three very different causes and
  // this is how the host tells them apart: nobody asked, somebody asked and got
  // an error, or somebody got the bytes and their player still did not play.
  private val requestCount = AtomicInteger(0)
  private val servedCount = AtomicInteger(0)
  private val notFoundCount = AtomicInteger(0)
  private val rangeCount = AtomicInteger(0)
  private val bytesServed = AtomicLong(0)
  private val lastPath = AtomicReference("")
  private val lastStatus = AtomicInteger(0)
  private var serverSocket: ServerSocket? = null
  private var acceptThread: Thread? = null

  val isRunning: Boolean get() = running.get()

  fun start(): Int {
    if (running.get()) return serverSocket?.localPort ?: port
    val socket = ServerSocket(port)
    socket.reuseAddress = true
    serverSocket = socket
    running.set(true)
    val thread = Thread({ acceptLoop(socket) }, "vibe2x-room-accept")
    thread.isDaemon = true
    acceptThread = thread
    thread.start()
    return socket.localPort
  }

  fun stop() {
    running.set(false)
    try {
      serverSocket?.close()
    } catch (_: IOException) {
    }
    serverSocket = null
    for (client in clients) closeClient(client)
    clients.clear()
    acceptThread?.interrupt()
    acceptThread = null
  }

  fun registerTrack(id: String, path: String, contentType: String): Boolean {
    val file = File(path)
    if (!file.isFile || !file.canRead()) return false
    tracks[id] = TrackEntry(file, contentType.ifBlank { "application/octet-stream" }, file.length())
    return true
  }

  fun unregisterTrack(id: String) {
    tracks.remove(id)
  }

  fun clearTracks() {
    tracks.clear()
  }

  fun send(clientId: String, text: String): Boolean {
    val client = clients.firstOrNull { it.id == clientId } ?: return false
    return sendText(client, text)
  }

  fun broadcast(text: String): Int {
    var sent = 0
    for (client in clients) if (sendText(client, text)) sent++
    return sent
  }

  fun disconnect(clientId: String) {
    clients.firstOrNull { it.id == clientId }?.let { closeClient(it) }
  }

  fun clientCount(): Int = clients.size

  fun stats(): Map<String, Any?> = mapOf(
    "requests" to requestCount.get(),
    "served" to servedCount.get(),
    "notFound" to notFoundCount.get(),
    "ranges" to rangeCount.get(),
    "bytesServed" to bytesServed.get(),
    "clients" to clients.size,
    "tracks" to tracks.size,
    "lastPath" to lastPath.get(),
    "lastStatus" to lastStatus.get()
  )

  private fun sendText(client: Client, text: String): Boolean {
    if (!client.open) return false
    return try {
      synchronized(client.sendLock) {
        writeFrame(client.output, OPCODE_TEXT, text.toByteArray(Charsets.UTF_8))
      }
      true
    } catch (e: IOException) {
      closeClient(client)
      false
    }
  }

  private fun acceptLoop(socket: ServerSocket) {
    while (running.get()) {
      val accepted = try {
        socket.accept()
      } catch (e: IOException) {
        if (running.get()) listener.onError("accept failed: ${e.message ?: "closed"}")
        break
      }
      val thread = Thread({ handleConnection(accepted) }, "vibe2x-room-client")
      thread.isDaemon = true
      thread.start()
    }
  }

  private fun handleConnection(socket: Socket) {
    var client: Client? = null
    try {
      socket.tcpNoDelay = true
      socket.soTimeout = HTTP_IDLE_TIMEOUT_MS
      val input = BufferedInputStream(socket.getInputStream())
      val output = socket.getOutputStream()
      val head = readHead(input) ?: run {
        socket.close()
        return
      }
      val request = parseHead(head) ?: run {
        socket.close()
        return
      }

      if (request.isWebSocketUpgrade) {
        if (request.path != WS_PATH) {
          writeSimple(output, 404, "Not Found", "text/plain", "no such socket".toByteArray())
          socket.close()
          return
        }
        if (!handshake(output, request.headers["sec-websocket-key"])) {
          socket.close()
          return
        }
        val id = "c${clientCounter.incrementAndGet()}"
        val connected = Client(id, socket, input, output)
        client = connected
        clients.add(connected)
        listener.onClientConnected(id, socket.inetAddress?.hostAddress ?: "unknown")
        // The socket is a live WebSocket now: no read timeout, the guest pings.
        socket.soTimeout = 0
        readFrames(connected)
        return
      }

      requestCount.incrementAndGet()
      lastPath.set(request.path)

      when {
        request.path == HEALTH_PATH -> {
          val body = """{"room":"$roomCode","name":${jsonString(roomName)},"v":1,"clients":${clients.size}}"""
          writeSimple(output, 200, "OK", "application/json", body.toByteArray(Charsets.UTF_8))
        }
        request.path.startsWith(TRACK_PREFIX) -> serveTrack(output, request)
        else -> writeSimple(output, 404, "Not Found", "text/plain", "not found".toByteArray())
      }
    } catch (e: IOException) {
      // A guest that vanishes mid-request is normal, not an error to report.
    } catch (e: Throwable) {
      listener.onError("connection failed: ${e.message ?: e.javaClass.simpleName}")
    } finally {
      val connected = client
      if (connected != null) {
        closeClient(connected)
      } else {
        try {
          socket.close()
        } catch (_: IOException) {
        }
      }
    }
  }

  private fun closeClient(client: Client) {
    if (!client.open) return
    client.open = false
    clients.remove(client)
    try {
      synchronized(client.sendLock) { writeFrame(client.output, OPCODE_CLOSE, ByteArray(0)) }
    } catch (_: IOException) {
    }
    try {
      client.socket.close()
    } catch (_: IOException) {
    }
    listener.onClientDisconnected(client.id)
  }

  // ---- HTTP -----------------------------------------------------------------

  private class Request(
    val method: String,
    val path: String,
    val headers: Map<String, String>
  ) {
    val isWebSocketUpgrade: Boolean
      get() = headers["upgrade"]?.contains("websocket", ignoreCase = true) == true
  }

  private fun readHead(input: InputStream): String? {
    val buffer = ByteArrayOutputStream(1024)
    var matched = 0
    val terminator = byteArrayOf(13, 10, 13, 10)
    while (buffer.size() < MAX_HEAD_BYTES) {
      val next = input.read()
      if (next < 0) return null
      buffer.write(next)
      if (next.toByte() == terminator[matched]) {
        matched++
        if (matched == terminator.size) return buffer.toString("ISO-8859-1")
      } else {
        matched = if (next.toByte() == terminator[0]) 1 else 0
      }
    }
    return null
  }

  private fun parseHead(head: String): Request? {
    val lines = head.split("\r\n").filter { it.isNotEmpty() }
    if (lines.isEmpty()) return null
    val parts = lines[0].split(" ")
    if (parts.size < 2) return null
    val headers = HashMap<String, String>()
    for (line in lines.drop(1)) {
      val index = line.indexOf(':')
      if (index <= 0) continue
      headers[line.substring(0, index).trim().lowercase()] = line.substring(index + 1).trim()
    }
    val path = parts[1].substringBefore('?')
    return Request(parts[0].uppercase(), path, headers)
  }

  private fun serveTrack(output: OutputStream, request: Request) {
    val id = request.path.removePrefix(TRACK_PREFIX)
    val entry = tracks[id]
    if (entry == null) {
      notFoundCount.incrementAndGet()
      lastStatus.set(404)
      writeSimple(output, 404, "Not Found", "text/plain", "no such track".toByteArray())
      return
    }

    var start = 0L
    var end = entry.size - 1
    var partial = false
    val range = request.headers["range"]
    if (range != null) rangeCount.incrementAndGet()
    if (range != null && range.startsWith("bytes=")) {
      val spec = range.removePrefix("bytes=").substringBefore(',')
      val dash = spec.indexOf('-')
      if (dash >= 0) {
        val from = spec.substring(0, dash).trim()
        val to = spec.substring(dash + 1).trim()
        if (from.isEmpty() && to.isNotEmpty()) {
          // Suffix range: the last N bytes.
          val length = to.toLongOrNull() ?: 0L
          if (length > 0) {
            start = maxOf(0L, entry.size - length)
            end = entry.size - 1
            partial = true
          }
        } else if (from.isNotEmpty()) {
          start = from.toLongOrNull() ?: 0L
          if (to.isNotEmpty()) end = minOf(to.toLongOrNull() ?: (entry.size - 1), entry.size - 1)
          partial = true
        }
      }
    }
    if (entry.size == 0L) {
      writeSimple(output, 200, "OK", entry.contentType, ByteArray(0))
      return
    }
    if (start >= entry.size) {
      writeSimple(output, 416, "Range Not Satisfiable", "text/plain", "bad range".toByteArray())
      return
    }
    if (end < start) end = entry.size - 1
    val length = end - start + 1

    val head = StringBuilder()
    if (partial) {
      head.append("HTTP/1.1 206 Partial Content\r\n")
    } else {
      head.append("HTTP/1.1 200 OK\r\n")
    }
    head.append("Content-Type: ").append(entry.contentType).append("\r\n")
    head.append("Accept-Ranges: bytes\r\n")
    head.append("Content-Length: ").append(length).append("\r\n")
    if (partial) {
      head.append("Content-Range: bytes ").append(start).append('-').append(end).append('/')
        .append(entry.size).append("\r\n")
    }
    head.append("Cache-Control: no-store\r\n")
    head.append("Connection: close\r\n\r\n")
    lastStatus.set(if (partial) 206 else 200)
    output.write(head.toString().toByteArray(Charsets.ISO_8859_1))
    output.flush()

    if (request.method == "HEAD") {
      output.flush()
      return
    }

    FileInputStream(entry.file).use { stream ->
      var skipped = 0L
      while (skipped < start) {
        val step = stream.skip(start - skipped)
        if (step <= 0) break
        skipped += step
      }
      val buffer = ByteArray(SERVE_CHUNK_BYTES)
      var remaining = length
      while (remaining > 0) {
        val want = minOf(remaining, buffer.size.toLong()).toInt()
        val read = stream.read(buffer, 0, want)
        if (read <= 0) break
        output.write(buffer, 0, read)
        remaining -= read
        bytesServed.addAndGet(read.toLong())
      }
      output.flush()
      servedCount.incrementAndGet()
    }
  }

  private fun writeSimple(
    output: OutputStream,
    status: Int,
    reason: String,
    contentType: String,
    body: ByteArray
  ) {
    val head = "HTTP/1.1 $status $reason\r\n" +
      "Content-Type: $contentType\r\n" +
      "Content-Length: ${body.size}\r\n" +
      "Connection: close\r\n\r\n"
    output.write(head.toByteArray(Charsets.ISO_8859_1))
    output.write(body)
    output.flush()
  }

  // ---- WebSocket ------------------------------------------------------------

  private fun handshake(output: OutputStream, key: String?): Boolean {
    if (key.isNullOrBlank()) return false
    val accept = Base64.encodeToString(
      MessageDigest.getInstance("SHA-1")
        .digest((key + WS_GUID).toByteArray(Charsets.ISO_8859_1)),
      Base64.NO_WRAP
    )
    val response = "HTTP/1.1 101 Switching Protocols\r\n" +
      "Upgrade: websocket\r\n" +
      "Connection: Upgrade\r\n" +
      "Sec-WebSocket-Accept: $accept\r\n\r\n"
    output.write(response.toByteArray(Charsets.ISO_8859_1))
    output.flush()
    return true
  }

  private fun readFrames(client: Client) {
    val pending = ByteArrayOutputStream()
    while (running.get() && client.open) {
      val frame = readFrame(client.input) ?: break
      when (frame.opcode) {
        OPCODE_TEXT, OPCODE_BINARY, OPCODE_CONTINUATION -> {
          pending.write(frame.payload)
          if (frame.finished) {
            val text = pending.toString("UTF-8")
            pending.reset()
            if (text.isNotBlank()) listener.onClientMessage(client.id, text)
          }
        }
        OPCODE_PING -> synchronized(client.sendLock) {
          writeFrame(client.output, OPCODE_PONG, frame.payload)
        }
        OPCODE_CLOSE -> break
        else -> {}
      }
    }
  }

  private class Frame(val opcode: Int, val payload: ByteArray, val finished: Boolean)

  private fun readFrame(input: InputStream): Frame? {
    val first = input.read()
    if (first < 0) return null
    val second = input.read()
    if (second < 0) return null
    val finished = (first and 0x80) != 0
    val opcode = first and 0x0F
    val masked = (second and 0x80) != 0
    var length = (second and 0x7F).toLong()
    if (length == 126L) {
      val b = ByteArray(2)
      if (!readFully(input, b)) return null
      length = ((b[0].toLong() and 0xFFL) shl 8) or (b[1].toLong() and 0xFFL)
    } else if (length == 127L) {
      val b = ByteArray(8)
      if (!readFully(input, b)) return null
      var value = 0L
      for (byte in b) value = (value shl 8) or (byte.toLong() and 0xFFL)
      length = value
    }
    if (length < 0 || length > MAX_FRAME_BYTES) return null
    val mask = if (masked) ByteArray(4).also { if (!readFully(input, it)) return null } else null
    val payload = ByteArray(length.toInt())
    if (length > 0 && !readFully(input, payload)) return null
    if (mask != null) {
      for (index in payload.indices) {
        payload[index] = (payload[index].toInt() xor mask[index % 4].toInt()).toByte()
      }
    }
    return Frame(opcode, payload, finished)
  }

  private fun readFully(input: InputStream, target: ByteArray): Boolean {
    var offset = 0
    while (offset < target.size) {
      val read = input.read(target, offset, target.size - offset)
      if (read <= 0) return false
      offset += read
    }
    return true
  }

  private fun writeFrame(output: OutputStream, opcode: Int, payload: ByteArray) {
    val header = ByteArrayOutputStream(10)
    header.write(0x80 or opcode)
    when {
      payload.size < 126 -> header.write(payload.size)
      payload.size < 65536 -> {
        header.write(126)
        header.write((payload.size shr 8) and 0xFF)
        header.write(payload.size and 0xFF)
      }
      else -> {
        header.write(127)
        for (shift in intArrayOf(56, 48, 40, 32, 24, 16, 8, 0)) {
          header.write(((payload.size.toLong() shr shift) and 0xFFL).toInt())
        }
      }
    }
    output.write(header.toByteArray())
    if (payload.isNotEmpty()) output.write(payload)
    output.flush()
  }

  companion object {
    const val DEFAULT_PORT = 47777
    const val LOOKUP_PORT = 47779
    private const val WS_PATH = "/ws"
    private const val HEALTH_PATH = "/health"
    private const val TRACK_PREFIX = "/t/"
    private const val WS_GUID = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11"
    private const val OPCODE_CONTINUATION = 0x0
    private const val OPCODE_TEXT = 0x1
    private const val OPCODE_BINARY = 0x2
    private const val OPCODE_CLOSE = 0x8
    private const val OPCODE_PING = 0x9
    private const val OPCODE_PONG = 0xA
    private const val MAX_HEAD_BYTES = 8192
    private const val MAX_FRAME_BYTES = 1 shl 20
    private const val SERVE_CHUNK_BYTES = 64 * 1024
    private const val HTTP_IDLE_TIMEOUT_MS = 15000

    /** Every IPv4 address this phone can be reached on, LAN and hotspot. */
    fun localAddresses(): List<String> {
      val found = ArrayList<String>()
      try {
        for (iface in NetworkInterface.getNetworkInterfaces()) {
          if (!iface.isUp || iface.isLoopback) continue
          for (address in iface.inetAddresses) {
            if (address is Inet4Address && !address.isLoopbackAddress && !address.isLinkLocalAddress) {
              val host = address.hostAddress
              if (host != null && !found.contains(host)) found.add(host)
            }
          }
        }
      } catch (_: Throwable) {
      }
      return found
    }

    fun jsonString(value: String): String {
      val out = StringBuilder(value.length + 2)
      out.append('"')
      for (char in value) {
        when (char) {
          '"' -> out.append("\\\"")
          '\\' -> out.append("\\\\")
          '\n' -> out.append("\\n")
          '\r' -> out.append("\\r")
          '\t' -> out.append("\\t")
          else -> if (char < ' ') out.append(String.format(Locale.US, "\\u%04x", char.code)) else out.append(char)
        }
      }
      out.append('"')
      return out.toString()
    }
  }
}
