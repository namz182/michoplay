package app.michoplay.desktop

import android.os.Bundle
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import android.webkit.WebView
import android.widget.Toast
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.ActivityResultLauncher
import androidx.activity.result.contract.ActivityResultContracts
import androidx.activity.result.IntentSenderRequest
import android.content.IntentSender

class MainActivity : TauriActivity() {
  private var appWebView: WebView? = null
  private lateinit var mediaWriteLauncher: ActivityResultLauncher<IntentSenderRequest>
  private var mediaWriteResult: ((Boolean) -> Unit)? = null

  override fun onCreate(savedInstanceState: Bundle?) {
    enableEdgeToEdge()
    super.onCreate(savedInstanceState)
    mediaWriteLauncher = registerForActivityResult(ActivityResultContracts.StartIntentSenderForResult()) { result ->
      val callback = mediaWriteResult
      mediaWriteResult = null
      callback?.invoke(result.resultCode == RESULT_OK)
    }
    dispatchShortcut(intent)

    // Android 17 blocks LAN access for apps targeting API 37 unless the
    // ACCESS_LOCAL_NETWORK runtime permission is granted. Tauri's Android
    // dev proxy fetches Vite from the host machine over the local network.
    if (BuildConfig.DEBUG && Build.VERSION.SDK_INT >= 37) {
      val permission = "android.permission.ACCESS_LOCAL_NETWORK"
      if (checkSelfPermission(permission) != PackageManager.PERMISSION_GRANTED) {
        requestPermissions(arrayOf(permission)) { granted ->
          if (granted == true) {
            appWebView?.reload()
          } else {
            Toast.makeText(
              this,
              "Allow local network access to load the Android development server.",
              Toast.LENGTH_LONG,
            ).show()
          }
        }
      }
    }
  }

  fun requestMediaWriteAccess(intentSender: IntentSender, callback: (Boolean) -> Unit) {
    mediaWriteResult = callback
    mediaWriteLauncher.launch(IntentSenderRequest.Builder(intentSender).build())
  }

  override fun onWebViewCreate(webView: WebView) {
    appWebView = webView
    // Replay starts local excerpts after asynchronous native preparation.
    webView.settings.mediaPlaybackRequiresUserGesture = false
  }

  override fun onNewIntent(intent: Intent) {
    super.onNewIntent(intent)
    setIntent(intent)
    dispatchShortcut(intent)
    if (intent.action == Intent.ACTION_VIEW || intent.action == Intent.ACTION_SEND ||
      intent.action == Intent.ACTION_SEND_MULTIPLE || intent.clipData != null) {
      MediaPlugin.dispatchOpenAudio()
    }
  }

  private fun dispatchShortcut(intent: Intent?) {
    when (intent?.action) {
      "app.michoplay.desktop.OPEN_DOWNLOADS" -> MediaPlugin.dispatchShortcut("shortcut-downloads")
      "app.michoplay.desktop.SHORTCUT_YOUTUBE" -> MediaPlugin.dispatchShortcut("shortcut-youtube")
      "app.michoplay.desktop.SHORTCUT_LIBRARY" -> MediaPlugin.dispatchShortcut("shortcut-library")
    }
  }
}
