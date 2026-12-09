package expo.modules.stellarockhid

import android.content.Context
import android.os.Build
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class StellarockHidModule : Module() {
  private val context: Context
    get() = appContext.reactContext ?: throw Exceptions.ReactContextLost()
  private var controller: HidController? = null

  private fun hexToBytes(hex: String): ByteArray {
    val out = ByteArray(hex.length / 2)
    for (i in out.indices) out[i] = hex.substring(i * 2, i * 2 + 2).toInt(16).toByte()
    return out
  }

  private fun state(): Map<String, Any?> {
    val c = controller
    return mapOf(
      "supported" to (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P && (c?.supported ?: true)),
      "registered" to (c?.isRegistered ?: false),
      "connected" to (c?.connected ?: false),
      "connecting" to (c?.connecting ?: false),
      "error" to (c?.error ?: ""),
      "hostName" to (c?.hostName ?: ""),
      "hostAddress" to (c?.hostAddress ?: "")
    )
  }

  override fun definition() = ModuleDefinition {
    Name("StellarockHid")
    Events("onState")

    Function("isSupported") {
      Build.VERSION.SDK_INT >= Build.VERSION_CODES.P
    }

    Function("getState") {
      state()
    }

    Function("start") { descriptorHex: String, name: String ->
      if (Build.VERSION.SDK_INT < Build.VERSION_CODES.P) return@Function false
      if (controller == null) {
        controller = HidController(context) { sendEvent("onState", state()) }
      }
      controller!!.start(hexToBytes(descriptorHex), name)
    }

    Function("stop") {
      controller?.stop()
      controller = null
      sendEvent("onState", state())
    }

    Function("sendReport") { id: Int, dataHex: String ->
      controller?.send(id, hexToBytes(dataHex)) ?: false
    }

    Function("pairedDevices") {
      controller?.pairedDevices() ?: emptyList<Map<String, Any?>>()
    }

    Function("connect") { address: String ->
      controller?.connect(address) ?: false
    }

    Function("disconnect") {
      controller?.disconnect() ?: false
    }

    Function("makeDiscoverable") {
      controller?.makeDiscoverable() ?: false
    }

    OnDestroy {
      controller?.stop()
      controller = null
    }
  }
}
