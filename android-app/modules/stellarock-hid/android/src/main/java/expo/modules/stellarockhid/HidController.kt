package expo.modules.stellarockhid

import android.annotation.SuppressLint
import android.bluetooth.BluetoothAdapter
import android.bluetooth.BluetoothDevice
import android.bluetooth.BluetoothHidDevice
import android.bluetooth.BluetoothHidDeviceAppSdpSettings
import android.bluetooth.BluetoothManager
import android.bluetooth.BluetoothProfile
import android.content.Context
import android.content.Intent
import java.util.concurrent.Executors

/**
 * Makes this phone appear as a Bluetooth HID device (keyboard + mouse + gamepad in one) using Android's BluetoothHidDevice profile (API 28+; StellarockHidModule only creates this class on Android 9 or newer).
 * The report descriptor and every report are built in JavaScript (src/core/hid.ts, unit tested); this class only registers the descriptor
 * with Android and forwards finished reports to the connected host.
 */
@SuppressLint("MissingPermission", "NewApi")
class HidController(private val context: Context, private val onChange: () -> Unit) {
  private val adapter: BluetoothAdapter? = (context.getSystemService(Context.BLUETOOTH_SERVICE) as? BluetoothManager)?.adapter
  private val executor = Executors.newSingleThreadExecutor()
  private var hid: BluetoothHidDevice? = null
  private var host: BluetoothDevice? = null
  private var registered = false
  private var descriptor: ByteArray = ByteArray(0)
  private var appName = "Stellarock Controller"
  private var wanted = false
  var connecting = false; private set
  var error = ""; private set

  private val callback = object : BluetoothHidDevice.Callback() {
    override fun onAppStatusChanged(pluggedDevice: BluetoothDevice?, registered: Boolean) {
      this@HidController.registered = registered
      error = if (registered || !wanted) "" else "Android did not accept the controller. Another Bluetooth keyboard or controller app may be using it, or this phone does not allow it."
      if (registered && pluggedDevice != null) host = pluggedDevice
      onChange()
    }

    override fun onConnectionStateChanged(device: BluetoothDevice?, state: Int) {
      if (state == BluetoothProfile.STATE_CONNECTING) {
        connecting = true; error = ""
      } else if (state == BluetoothProfile.STATE_CONNECTED) {
        connecting = false; error = ""; host = device
      } else if (state == BluetoothProfile.STATE_DISCONNECTED) {
        if (connecting) error = "The connection to " + (device?.name ?: "the device") + " failed. Make sure it is paired, then connect from the PC's Bluetooth settings instead."
        connecting = false
        if (device != null && device.address == host?.address) host = null
      }
      onChange()
    }
  }

  private val listener = object : BluetoothProfile.ServiceListener {
    override fun onServiceConnected(profile: Int, proxy: BluetoothProfile) {
      if (profile != BluetoothProfile.HID_DEVICE) return
      hid = proxy as BluetoothHidDevice
      if (wanted) registerApp()
      onChange()
    }

    override fun onServiceDisconnected(profile: Int) {
      if (profile != BluetoothProfile.HID_DEVICE) return
      hid = null
      registered = false
      host = null
      onChange()
    }
  }

  val supported: Boolean get() = adapter != null
  val isRegistered: Boolean get() = registered
  val connected: Boolean get() = host != null
  val hostName: String get() = host?.name ?: ""
  val hostAddress: String get() = host?.address ?: ""

  private fun registerApp() {
    val proxy = hid ?: return
    val sdp = BluetoothHidDeviceAppSdpSettings(appName, "Stellarock controller", "Stellarock", BluetoothHidDevice.SUBCLASS1_COMBO, descriptor)
    val ok = proxy.registerApp(sdp, null, null, executor, callback)
    if (!ok) { error = "Android refused to register the controller."; onChange() }
  }

  /** Starts the HID profile and registers the descriptor. Returns false when this phone has no Bluetooth or its Bluetooth stack has no HID device profile. */
  fun start(desc: ByteArray, name: String): Boolean {
    val a = adapter ?: return false
    descriptor = desc
    appName = name.ifBlank { "Stellarock Controller" }
    wanted = true
    if (hid != null) {
      if (!registered) registerApp()
      return true
    }
    return a.getProfileProxy(context, listener, BluetoothProfile.HID_DEVICE)
  }

  fun stop() {
    wanted = false
    val proxy = hid
    try {
      host?.let { proxy?.disconnect(it) }
      proxy?.unregisterApp()
    } catch (_: Exception) {
    }
    if (proxy != null) adapter?.closeProfileProxy(BluetoothProfile.HID_DEVICE, proxy)
    hid = null
    registered = false
    host = null
    onChange()
  }

  fun send(id: Int, data: ByteArray): Boolean {
    val h = host ?: return false
    return hid?.sendReport(h, id, data) ?: false
  }

  fun pairedDevices(): List<Map<String, Any?>> =
    (adapter?.bondedDevices ?: emptySet()).map { mapOf("name" to (it.name ?: it.address), "address" to it.address) }

  fun connect(address: String): Boolean {
    val a = adapter ?: return false
    val proxy = hid ?: return false
    if (!BluetoothAdapter.checkBluetoothAddress(address)) return false
    if (!registered) { error = "The controller is not ready yet. Wait a moment and try again."; onChange(); return false }
    val dev = a.getRemoteDevice(address)
    if (dev.bondState != BluetoothDevice.BOND_BONDED) { error = "That device is not paired yet. Pair it first."; onChange(); return false }
    error = ""
    val ok = proxy.connect(dev)
    if (!ok) { error = "Android could not start the connection."; onChange() }
    return ok
  }

  fun disconnect(): Boolean {
    val h = host ?: return false
    return hid?.disconnect(h) ?: false
  }

  fun makeDiscoverable(): Boolean {
    val i = Intent(BluetoothAdapter.ACTION_REQUEST_DISCOVERABLE)
    i.putExtra(BluetoothAdapter.EXTRA_DISCOVERABLE_DURATION, 120)
    i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
    context.startActivity(i)
    return true
  }
}
