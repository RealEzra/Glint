package com.ezra.glint

import android.content.Context
import android.os.Process
import androidx.annotation.Keep
import org.json.JSONObject
import java.io.BufferedReader
import java.io.InputStreamReader
import java.util.concurrent.TimeUnit
import kotlin.system.exitProcess

@Keep
class ShizukuShellService : IShizukuShellService.Stub {
  private val volumes: AppVolumes?

  @Keep
  constructor() : super() {
    volumes = null
  }

  @Keep
  constructor(context: Context) : super() {
    volumes = AppVolumes(context)
  }

  override fun getAppVolumes(): String = volumes?.list()?.toString() ?: "[]"

  override fun setAppVolume(packageName: String?, volume: Float): Boolean =
    packageName != null && volumes?.set(packageName, volume) == true

  override fun destroy() {
    volumes?.reset()
    exitProcess(0)
  }

  override fun getUid(): Int = Process.myUid()

  override fun exec(command: String?): String {
    val json = JSONObject()
    if (command.isNullOrBlank()) {
      json.put("exitCode", -1)
      json.put("stdout", "")
      json.put("stderr", "Empty command")
      return json.toString()
    }

    return try {
      val proc = ProcessBuilder("sh", "-c", command).start()
      val stdout = StringBuilder()
      val stderr = StringBuilder()

      val outThread = Thread {
        try {
          BufferedReader(InputStreamReader(proc.inputStream)).use { reader ->
            var line: String?
            while (reader.readLine().also { line = it } != null) {
              if (stdout.length < 32768) {
                stdout.append(line).append('\n')
              }
            }
          }
        } catch (_: Throwable) {
        }
      }
      val errThread = Thread {
        try {
          BufferedReader(InputStreamReader(proc.errorStream)).use { reader ->
            var line: String?
            while (reader.readLine().also { line = it } != null) {
              if (stderr.length < 16384) {
                stderr.append(line).append('\n')
              }
            }
          }
        } catch (_: Throwable) {
        }
      }

      outThread.start()
      errThread.start()

      val finished = proc.waitFor(6, TimeUnit.SECONDS)
      if (!finished) {
        proc.destroyForcibly()
      }
      outThread.join(500)
      errThread.join(500)

      json.put("exitCode", if (finished) proc.exitValue() else -2)
      json.put("stdout", stdout.toString().trimEnd())
      json.put("stderr", if (finished) stderr.toString().trimEnd() else "Command timed out")
      json.toString()
    } catch (t: Throwable) {
      json.put("exitCode", -1)
      json.put("stdout", "")
      json.put("stderr", t.message ?: t.javaClass.simpleName)
      json.toString()
    }
  }
}
