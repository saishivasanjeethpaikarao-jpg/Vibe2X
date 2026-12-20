package expo.modules.roomnet

import java.io.IOException
import java.net.DatagramPacket
import java.net.DatagramSocket
import java.net.InetAddress
import java.net.NetworkInterface
import java.net.SocketTimeoutException
import java.util.concurrent.atomic.AtomicBoolean

/**
 * The room directory, with no server: a UDP broadcast on the local network.
 *
 * The host answers one question ("is room K7M4 here?") with its port, token and
 * name. The guest takes the host's address from the packet it received, so the
 * host never has to guess which of its interfaces the guest can reach.
 */
internal object RoomProtocol {
  const val QUERY_PREFIX = "V2XROOM?"
  const val REPLY_PREFIX = "V2XROOM!"

  fun query(code: String): String = "$QUERY_PREFIX$code"

  fun reply(code: String, port: Int, token: String, name: String): String =
    "$REPLY_PREFIX$code|$port|$token|${name.replace("|", " ")}"

  fun parseReply(text: String): Map<String, Any?>? {
    if (!text.startsWith(REPLY_PREFIX)) return null
    val parts = text.removePrefix(REPLY_PREFIX).split("|")
    if (parts.size < 4) return null
    val port = parts[1].toIntOrNull() ?: return null
    return mapOf(
      "code" to parts[0],
      "port" to port,
      "token" to parts[2],
      "name" to parts.subList(3, parts.size).joinToString("|")
    )
  }
}

/** The host's half: answer queries for its own code, and nothing else. */
internal class RoomBeacon(private val code: String, private val port: Int, private val token: String, private val name: String) {
  private var socket: DatagramSocket? = null
  private var thread: Thread? = null
  private val running = AtomicBoolean(false)

  fun start(lookupPort: Int): Boolean {
    if (running.get()) return true
    return try {
      val bound = DatagramSocket(lookupPort)
      bound.broadcast = true
      bound.soTimeout = 0
      socket = bound
      running.set(true)
      val worker = Thread({ receiveLoop(bound) }, "vibe2x-room-beacon")
      worker.isDaemon = true
      thread = worker
      worker.start()
      true
    } catch (e: IOException) {
      false
    }
  }

  fun stop() {
    running.set(false)
    try {
      socket?.close()
    } catch (_: IOException) {
    }
    socket = null
    thread?.interrupt()
    thread = null
  }

  private fun receiveLoop(bound: DatagramSocket) {
    val buffer = ByteArray(512)
    while (running.get()) {
      val packet = DatagramPacket(buffer, buffer.size)
      try {
        bound.receive(packet)
      } catch (e: IOException) {
        if (running.get()) continue else break
      }
      val text = String(packet.data, 0, packet.length, Charsets.UTF_8).trim()
      if (!text.equals(RoomProtocol.query(code), ignoreCase = true)) continue
      val reply = RoomProtocol.reply(code, port, token, name).toByteArray(Charsets.UTF_8)
      try {
        bound.send(DatagramPacket(reply, reply.size, packet.address, packet.port))
      } catch (_: IOException) {
      }
    }
  }
}

/** The guest's half: shout the code once and take the first sane answer. */
internal object RoomFinder {
  fun lookup(code: String, lookupPort: Int, timeoutMs: Int): Map<String, Any?> {
    val message = RoomProtocol.query(code).toByteArray(Charsets.UTF_8)
    var socket: DatagramSocket? = null
    try {
      socket = DatagramSocket()
      socket.broadcast = true
      socket.soTimeout = 300
      val targets = broadcastTargets()
      val deadline = System.currentTimeMillis() + timeoutMs.coerceIn(500, 8000)
      var attempt = 0
      while (System.currentTimeMillis() < deadline) {
        for (target in targets) {
          try {
            socket.send(DatagramPacket(message, message.size, target, lookupPort))
          } catch (_: IOException) {
          }
        }
        attempt++
        val until = System.currentTimeMillis() + 300
        while (System.currentTimeMillis() < until) {
          val buffer = ByteArray(512)
          val packet = DatagramPacket(buffer, buffer.size)
          try {
            socket.receive(packet)
          } catch (_: SocketTimeoutException) {
            break
          } catch (e: IOException) {
            break
          }
          val text = String(packet.data, 0, packet.length, Charsets.UTF_8).trim()
          val parsed = RoomProtocol.parseReply(text) ?: continue
          if (!(parsed["code"] as? String).equals(code, ignoreCase = true)) continue
          val host = packet.address?.hostAddress ?: continue
          return parsed + mapOf("found" to true, "host" to host, "attempts" to attempt)
        }
      }
    } catch (e: IOException) {
      return mapOf("found" to false, "reason" to (e.message ?: "socket failed"))
    } finally {
      try {
        socket?.close()
      } catch (_: IOException) {
      }
    }
    return mapOf("found" to false, "reason" to "no room answered")
  }

  private fun broadcastTargets(): List<InetAddress> {
    val targets = ArrayList<InetAddress>()
    try {
      targets.add(InetAddress.getByName("255.255.255.255"))
    } catch (_: IOException) {
    }
    try {
      for (iface in NetworkInterface.getNetworkInterfaces()) {
        if (!iface.isUp || iface.isLoopback) continue
        for (address in iface.interfaceAddresses) {
          val broadcast = address.broadcast ?: continue
          if (!targets.contains(broadcast)) targets.add(broadcast)
        }
      }
    } catch (_: Throwable) {
    }
    return targets
  }
}
