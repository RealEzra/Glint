package com.ezra.glint

import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.Response
import okhttp3.WebSocket
import okhttp3.WebSocketListener
import org.json.JSONObject

/**
 * The page's connection to a Jam. A page that nobody sees is frozen after about a minute, with its
 * timers and connections, but it still gets events from here.
 */
class JamSocket(private val tell: (JSONObject) -> Unit) {
  private val client by lazy { OkHttpClient() }
  private var socket: WebSocket? = null
  private var current = 0

  /** Connects to one Jam, instead of the one before. The events carry `id`, so late ones of an older connection can be told apart. */
  @Synchronized
  fun open(id: Int, code: String) {
    close(current)
    current = id
    if (!CODE.matches(code)) return tell(event(id, "close").put("code", LOST))
    // The server only answers Glint, which it knows by the address of the page
    val request = Request.Builder().url("https://glintmedia.app/api/jam/$code").header("Origin", "http://tauri.localhost").build()
    socket = client.newWebSocket(request, object : WebSocketListener() {
      private var over = false

      override fun onOpen(webSocket: WebSocket, response: Response) = tell(event(id, "open"))

      override fun onMessage(webSocket: WebSocket, text: String) = tell(event(id, "message").put("data", text))

      override fun onClosing(webSocket: WebSocket, code: Int, reason: String) {
        webSocket.close(1000, null)
        end(code)
      }

      override fun onClosed(webSocket: WebSocket, code: Int, reason: String) = end(code)

      override fun onFailure(webSocket: WebSocket, t: Throwable, response: Response?) = end(LOST)

      private fun end(code: Int) {
        if (over) return
        over = true
        tell(event(id, "close").put("code", code))
      }
    })
  }

  @Synchronized
  fun send(id: Int, text: String) {
    if (id == current) socket?.send(text)
  }

  @Synchronized
  fun close(id: Int = current) {
    if (id != current) return
    // Sends what's still waiting first, such as that the person left
    socket?.close(1000, null)
    socket = null
  }

  private fun event(id: Int, type: String) = JSONObject().put("id", id).put("type", type)

  private companion object {
    val CODE = Regex("[2-9A-HJ-NP-Z]{8}")
    /** What browsers say when a connection breaks. */
    const val LOST = 1006
  }
}
