package app.michoplay.desktop

import android.app.Activity
import android.Manifest
import android.content.pm.PackageManager
import android.content.Intent
import android.content.ClipData
import android.content.ContentUris
import android.content.ContentValues
import android.net.Uri
import android.os.Build
import android.os.storage.StorageManager
import android.provider.DocumentsContract
import android.provider.MediaStore
import android.media.MediaScannerConnection
import android.media.MediaMetadataRetriever
import android.os.Environment
import android.util.Log
import android.view.WindowManager
import app.tauri.annotation.Command
import app.tauri.annotation.ActivityCallback
import app.tauri.annotation.InvokeArg
import app.tauri.annotation.TauriPlugin
import androidx.activity.result.ActivityResult
import app.tauri.plugin.Invoke
import app.tauri.plugin.JSObject
import app.tauri.plugin.Plugin
import androidx.core.content.FileProvider
import androidx.core.content.ContextCompat
import com.yausername.youtubedl_android.YoutubeDL
import com.yausername.youtubedl_android.YoutubeDLRequest
import com.yausername.youtubedl_android.YoutubeDLResponse
import com.yausername.ffmpeg.FFmpeg
import org.json.JSONObject
import org.json.JSONArray
import java.io.File
import java.io.ByteArrayOutputStream
import java.io.DataOutputStream
import java.io.IOException
import java.nio.charset.Charset
import java.util.concurrent.Executors
import java.util.concurrent.CopyOnWriteArrayList
import java.util.concurrent.atomic.AtomicInteger
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicReference
import java.util.concurrent.TimeUnit
import java.net.HttpURLConnection
import java.net.SocketTimeoutException
import java.util.concurrent.ConcurrentHashMap
import java.util.Collections
import java.util.concurrent.locks.ReentrantReadWriteLock
import kotlin.concurrent.withLock

@InvokeArg
class CredentialArgs { var key: String = ""; var value: String? = null }

@InvokeArg
class ReplayExportArgs { var name: String = ""; var mime: String = ""; var dataBase64: String = "" }

@InvokeArg
class MediaUpdateArgs {
  var title: String = ""
  var artist: String = ""
  var isPlaying: Boolean = false
  var durationMs: Long = 0
  var positionMs: Long = 0
  var artworkPath: String? = null
  var interrupted: Boolean = false
  var focusGeneration: Long = 0
  var trackId: Long = -1
  var isFavorite: Boolean = false
}

@InvokeArg
class YoutubeSearchArgs { var query: String = ""; var limit: Int = 15; var offset: Int = 0; var includeLyrics: Boolean = false; var playlistItems: Boolean = false }

@InvokeArg
class SpotifyPreviewArgs { var url: String = "" }

@InvokeArg
class SpotifyLoadMoreArgs { var url: String = ""; var offset: Int = 100 }

@InvokeArg
class NativePlayerSheetArgs {
  var kind: String = ""
  var volume: Int = 100
  var equalizerBands: List<Int> = emptyList()
  var equalizerEnabled: Boolean = false
}

@InvokeArg
class HapticArgs { var style: String = "click" }

@InvokeArg
class ScreenAwakeArgs { var enabled: Boolean = false }

@InvokeArg
class LyricsSearchArgs { var url: String = "" }

@InvokeArg
class YoutubeDownloadArgs {
  var artist: String? = null
  var url: String = ""
  var title: String = ""
  var thumbnail: String? = null
  var isPlaylist: Boolean = false
  var playlistId: String? = null
  var playlistTitle: String? = null
  var playlistIndex: Int? = null
  var playlistTotal: Int? = null
  var id: String = ""
}

@InvokeArg
class YoutubeDownloadConcurrencyArgs { var maxConcurrent: Int = 5 }

@InvokeArg
class ShareTextArgs {
  var title: String = ""
  var text: String = ""
  var url: String = ""
}

@InvokeArg
class ShareReplayImageArgs {
  var dataBase64: String = ""
  var title: String = "MichoPlay Replay"
  var text: String = ""
  var url: String = ""
}

@InvokeArg
class MetadataFileAccessArgs { var path: String = "" }

@InvokeArg
class MetadataFileWriteArgs { var path: String = ""; var tempPath: String = "" }

@TauriPlugin
class MediaPlugin(private val activity: Activity) : Plugin(activity) {
  private val io = Executors.newCachedThreadPool()

  @Command
  fun credentialLoad(invoke: Invoke) {
    io.execute {
      try {
        val args = invoke.parseArgs(CredentialArgs::class.java)
        require(args.key in listOf("api-token", "auth-pkce-verifier"))
        val encoded = activity.getSharedPreferences("michoplay-credentials", 0).getString(args.key, null)
        val result = JSObject()
        if (encoded != null) {
          val pieces = encoded.split(":", limit = 2)
          require(pieces.size == 2)
          val cipher = javax.crypto.Cipher.getInstance("AES/GCM/NoPadding")
          cipher.init(javax.crypto.Cipher.DECRYPT_MODE, credentialKey(), javax.crypto.spec.GCMParameterSpec(128, android.util.Base64.decode(pieces[0], android.util.Base64.NO_WRAP)))
          result.put("value", String(cipher.doFinal(android.util.Base64.decode(pieces[1], android.util.Base64.NO_WRAP)), Charsets.UTF_8))
        }
        invoke.resolve(result)
      } catch (_: Exception) { invoke.reject("Your saved session could not be opened securely. Please sign in again.") }
    }
  }

  @Synchronized
  private fun credentialKey(): javax.crypto.SecretKey {
    val store = java.security.KeyStore.getInstance("AndroidKeyStore")
    store.load(null)
    val alias = "michoplay-session-key"
    val existing = store.getKey(alias, null)
    if (existing != null) return existing as javax.crypto.SecretKey
    val generator = javax.crypto.KeyGenerator.getInstance("AES", "AndroidKeyStore")
    generator.init(android.security.keystore.KeyGenParameterSpec.Builder(alias, android.security.keystore.KeyProperties.PURPOSE_ENCRYPT or android.security.keystore.KeyProperties.PURPOSE_DECRYPT)
      .setBlockModes(android.security.keystore.KeyProperties.BLOCK_MODE_GCM)
      .setEncryptionPaddings(android.security.keystore.KeyProperties.ENCRYPTION_PADDING_NONE).build())
    return generator.generateKey()
  }

  @Command
  fun credentialSave(invoke: Invoke) {
    io.execute {
      try {
        val args = invoke.parseArgs(CredentialArgs::class.java)
        require(args.key in listOf("api-token", "auth-pkce-verifier"))
        val editor = activity.getSharedPreferences("michoplay-credentials", 0).edit()
        val value = args.value
        if (value == null) editor.remove(args.key)
        else {
          require(value.length <= 8192)
          val cipher = javax.crypto.Cipher.getInstance("AES/GCM/NoPadding")
          cipher.init(javax.crypto.Cipher.ENCRYPT_MODE, credentialKey())
          val encoded = android.util.Base64.encodeToString(cipher.iv, android.util.Base64.NO_WRAP) + ":" + android.util.Base64.encodeToString(cipher.doFinal(value.toByteArray(Charsets.UTF_8)), android.util.Base64.NO_WRAP)
          editor.putString(args.key, encoded)
        }
        check(editor.commit())
        invoke.resolve()
      } catch (_: Exception) { invoke.reject("Your session could not be saved securely. Please try again.") }
    }
  }

  private val downloads = CopyOnWriteArrayList<MutableMap<String, Any?>>()
  private val jobGenerations = ConcurrentHashMap<String, AtomicInteger>()
  private val activeDownloads = AtomicInteger(0)
  private val runningProcesses = ConcurrentHashMap<String, String>()
  private val downloadQueueLock = Any()
  private val downloaderRuntimeLock = ReentrantReadWriteLock()
  private val downloadServiceLock = Any()
  @Volatile private var downloadServiceStarted = false
  private val downloadEvents = Executors.newSingleThreadScheduledExecutor()
  private var downloadEventPending = false
  // Keep the configured number of parallel extraction jobs within Settings limits.
  @Volatile private var maxConcurrentDownloads = 5
  private val nextDownloadId = AtomicInteger(1)
  @Volatile private var downloaderReady = false
  @Volatile private var downloaderError: String? = null
  @Volatile private var downloader403RefreshAttempted = false
  companion object {
    @Volatile private var notificationPermissionPrompted = false
    @Volatile private var activePlugin: MediaPlugin? = null
    private val pendingActions = CopyOnWriteArrayList<String>()
    private val pendingShortcuts = CopyOnWriteArrayList<String>()

    fun dispatch(action: String) {
      if (action != "youtube-downloads-updated") synchronized(pendingActions) { pendingActions.add(action) }
    }

    fun pauseDownloadsForServiceTimeout() {
      activePlugin?.pauseDownloadsForServiceTimeoutInternal()
    }

    fun dispatchOpenAudio() = dispatch("open-audio")
    fun dispatchShortcut(action: String) { synchronized(pendingShortcuts) { pendingShortcuts.add(action) } }
  }

  override fun load(webView: android.webkit.WebView) {
    super.load(webView)
    activePlugin = this
    restoreDownloads()
    syncDownloadForegroundService()
    io.execute { initializeDownloader(); startQueuedDownloads() }
  }

  @Command
  fun takePendingActions(invoke: Invoke) {
    val actions = JSONArray()
    synchronized(pendingActions) {
      pendingActions.forEach { actions.put(it) }
      pendingActions.clear()
    }
    invoke.resolve(JSObject().apply { put("actions", actions) })
  }

  @Command
  fun takePendingShortcut(invoke: Invoke) {
    val action = synchronized(pendingShortcuts) { pendingShortcuts.firstOrNull()?.also { pendingShortcuts.remove(it) } }
    invoke.resolveObject(JSObject().apply { put("action", action) })
  }

  @Command
  fun saveReplayExport(invoke: Invoke) {
    val args = invoke.parseArgs(ReplayExportArgs::class.java)
    if (!args.name.matches(Regex("MichoPlay-Replay-[A-Za-z0-9.-]+\\.(mp4|webm|png)")) || args.mime !in listOf("video/mp4", "video/webm", "image/png") || args.dataBase64.length > 100_000_000) {
      invoke.reject("Invalid Replay export.")
      return
    }
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) {
      val intent = Intent(Intent.ACTION_CREATE_DOCUMENT).apply {
        type = args.mime
        addCategory(Intent.CATEGORY_OPENABLE)
        putExtra(Intent.EXTRA_TITLE, args.name)
      }
      activity.runOnUiThread { startActivityForResult(invoke, intent, "onReplayDestinationChosen") }
      return
    }
    io.execute {
      var destination: Uri? = null
      try {
        val bytes = android.util.Base64.decode(args.dataBase64, android.util.Base64.DEFAULT)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
          val values = ContentValues().apply {
            put(MediaStore.MediaColumns.DISPLAY_NAME, args.name)
            put(MediaStore.MediaColumns.MIME_TYPE, args.mime)
            put(MediaStore.MediaColumns.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS + "/MichoPlay")
            put(MediaStore.MediaColumns.IS_PENDING, 1)
          }
          destination = activity.contentResolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values)
            ?: throw IOException("Downloads is unavailable.")
          activity.contentResolver.openOutputStream(destination!!)?.use { it.write(bytes) }
            ?: throw IOException("Downloads is unavailable.")
          activity.contentResolver.update(destination!!, ContentValues().apply { put(MediaStore.MediaColumns.IS_PENDING, 0) }, null, null)
        }
        invoke.resolve(JSObject().apply { put("saved", true) })
      } catch (_: Exception) {
        destination?.let { runCatching { activity.contentResolver.delete(it, null, null) } }
        invoke.reject("Replay couldn’t be saved to Downloads.")
      }
    }
  }

  @ActivityCallback
  fun onReplayDestinationChosen(invoke: Invoke, result: ActivityResult) {
    val uri = result.data?.data
    if (result.resultCode != Activity.RESULT_OK || uri == null) {
      invoke.resolve(JSObject().apply { put("saved", false) })
      return
    }
    io.execute {
      try {
        val args = invoke.parseArgs(ReplayExportArgs::class.java)
        val bytes = android.util.Base64.decode(args.dataBase64, android.util.Base64.DEFAULT)
        activity.contentResolver.openOutputStream(uri)?.use { it.write(bytes) }
          ?: throw IOException("This destination is unavailable.")
        invoke.resolve(JSObject().apply { put("saved", true) })
      } catch (_: Exception) {
        invoke.reject("Replay couldn’t be saved. Choose another destination.")
      }
    }
  }

  @Command
  fun shareReplayImage(invoke: Invoke) {
    val args = invoke.parseArgs(ShareReplayImageArgs::class.java)
    if (args.dataBase64.length > 16 * 1024 * 1024 || args.text.length > 16000 || args.title.length > 200) {
      invoke.reject("This Replay image is too large to share.")
      return
    }
    io.execute {
      try {
        val bytes = android.util.Base64.decode(args.dataBase64, android.util.Base64.DEFAULT)
        val signature = byteArrayOf(0x89.toByte(), 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)
        if (bytes.size > 12 * 1024 * 1024 || !bytes.take(8).toByteArray().contentEquals(signature)) {
          invoke.reject("The Replay image could not be read.")
          return@execute
        }
        val directory = File(activity.cacheDir, "replay-shares").apply { mkdirs() }
        val staleBefore = System.currentTimeMillis() - TimeUnit.DAYS.toMillis(1)
        directory.listFiles()?.filter { it.isFile && it.lastModified() < staleBefore }?.forEach { it.delete() }
        val image = File(directory, "MichoPlay-Replay-${System.nanoTime()}.png")
        image.outputStream().use { it.write(bytes) }
        val uri = FileProvider.getUriForFile(activity, "${activity.packageName}.fileprovider", image)
        val sharedText = listOf(args.text.trim(), args.url.trim()).filter { it.isNotBlank() }.joinToString("\n\n")
        activity.runOnUiThread {
          try {
            val intent = Intent(Intent.ACTION_SEND).apply {
              type = "image/png"
              putExtra(Intent.EXTRA_STREAM, uri)
              putExtra(Intent.EXTRA_TITLE, args.title)
              putExtra(Intent.EXTRA_SUBJECT, args.title)
              putExtra(Intent.EXTRA_TEXT, sharedText)
              clipData = ClipData.newUri(activity.contentResolver, "MichoPlay Replay", uri)
              addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
            }
            activity.startActivity(Intent.createChooser(intent, "Share your Replay"))
            invoke.resolve()
          } catch (_: Exception) {
            invoke.reject("The Android share menu couldn’t open. Save the image instead.")
          }
        }
      } catch (_: Exception) {
        invoke.reject("The Replay image couldn’t be shared. Try saving it instead.")
      }
    }
  }

  @Command
  fun shareText(invoke: Invoke) {
    val args = invoke.parseArgs(ShareTextArgs::class.java)
    val title = args.title.trim().ifBlank { "MichoPlay" }
    val text = buildString {
      if (args.text.isNotBlank()) append(args.text.trim())
      if (args.url.isNotBlank()) {
        if (isNotEmpty()) append("\n\n")
        append(args.url.trim())
      }
    }
    if (text.isBlank()) {
      invoke.reject("Nothing to share.")
      return
    }
    activity.runOnUiThread {
      try {
        val shareIntent = Intent(Intent.ACTION_SEND).apply {
          type = "text/plain"
          putExtra(Intent.EXTRA_TITLE, title)
          putExtra(Intent.EXTRA_SUBJECT, title)
          putExtra(Intent.EXTRA_TEXT, text)
        }
        activity.startActivity(Intent.createChooser(shareIntent, "Share MichoPlay"))
        invoke.resolve()
      } catch (error: Exception) {
        invoke.reject(error.message ?: "Could not open the Android share menu.")
      }
    }
  }

  @Command
  fun chooseMusicFolder(invoke: Invoke) {
    withAudioPermission(invoke) {
      val intent = Intent(Intent.ACTION_OPEN_DOCUMENT_TREE).apply {
        addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION)
        putExtra("android.content.extra.SHOW_ADVANCED", true)
      }
      activity.runOnUiThread { startActivityForResult(invoke, intent, "onMusicFolderChosen") }
    }
  }

  @Command
  fun discoverMusicFolders(invoke: Invoke) {
    withAudioPermission(invoke) {
      io.execute {
        try {
          val roots = linkedSetOf<String>()
          val projection = arrayOf(MediaStore.Audio.Media.DATA)
          activity.contentResolver.query(MediaStore.Audio.Media.EXTERNAL_CONTENT_URI, projection, null, null, null)?.use { cursor ->
            val pathColumn = cursor.getColumnIndex(MediaStore.Audio.Media.DATA)
            if (pathColumn >= 0) while (cursor.moveToNext()) {
              val path = cursor.getString(pathColumn) ?: continue
              val file = File(path)
              if (file.isFile && file.canRead() && isAudioName(file.name)) {
                libraryRootFor(file)?.let { roots.add(it.canonicalPath) }
              }
            }
          }
          invoke.resolveObject(roots.toList())
        } catch (error: Exception) { invoke.reject(error.message ?: "Could not discover music on this device.") }
      }
    }
  }

  /**
   * A fingerprint of the system audio index. The OS maintains it, so this answers in
   * milliseconds where walking shared storage takes seconds. The newest timestamp spots
   * additions and edits; the row count spots deletions, which bump no timestamp.
   */
  @Command
  fun audioIndexFingerprint(invoke: Invoke) {
    withAudioPermission(invoke) {
      io.execute {
        try {
          var newestModifiedSeconds = 0L
          var count = 0L
          val projection = arrayOf(MediaStore.Audio.Media.DATE_MODIFIED)
          activity.contentResolver.query(
            MediaStore.Audio.Media.EXTERNAL_CONTENT_URI,
            projection,
            null,
            null,
            null,
          )?.use { cursor ->
            val modifiedColumn = cursor.getColumnIndex(MediaStore.Audio.Media.DATE_MODIFIED)
            while (cursor.moveToNext()) {
              count += 1
              if (modifiedColumn >= 0) {
                val modified = cursor.getLong(modifiedColumn)
                if (modified > newestModifiedSeconds) newestModifiedSeconds = modified
              }
            }
          }
          invoke.resolveObject(JSObject().apply {
            put("newestModifiedSeconds", newestModifiedSeconds)
            put("count", count)
          })
        } catch (error: Exception) {
          invoke.reject(error.message ?: "The device music index could not be read.")
        }
      }
    }
  }

  private fun withAudioPermission(invoke: Invoke, action: () -> Unit) {
    val permission = if (Build.VERSION.SDK_INT >= 33) Manifest.permission.READ_MEDIA_AUDIO else Manifest.permission.READ_EXTERNAL_STORAGE
    if (ContextCompat.checkSelfPermission(activity, permission) == PackageManager.PERMISSION_GRANTED) {
      action()
      return
    }
    activity.runOnUiThread {
      (activity as? MainActivity)?.requestPermissions(arrayOf(permission)) { granted ->
        if (granted == true) action()
        else invoke.reject("Allow Music and audio access to use songs from their original folders.")
      } ?: invoke.reject("Music access is unavailable on this device.")
    }
  }

  private fun libraryRootFor(file: File): File? {
    val parent = file.parentFile ?: return null
    val path = file.canonicalPath
    val primary = Environment.getExternalStorageDirectory().canonicalPath
    val volumeRoot = when {
      path.startsWith("$primary/") -> primary
      path.startsWith("/storage/") -> path.split('/').take(3).joinToString("/")
      else -> return parent
    }
    val relative = path.removePrefix("$volumeRoot/")
    val topLevel = relative.substringBefore('/')
    // Android/data and Android/obb are protected by scoped storage. Never
    // promote their files to a broad Android/ scan root; users can still add
    // a readable folder explicitly through the system folder picker.
    if (topLevel.equals("Android", ignoreCase = true)) return null
    return if (topLevel.isBlank()) parent else File(volumeRoot, topLevel)
  }

  @Command
  fun youtubeMusicDirectory(invoke: Invoke) {
    val directory = File(Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_MUSIC), "MichoPlay")
    invoke.resolve(JSObject().apply { put("path", directory.absolutePath) })
  }

  @ActivityCallback
  fun onMusicFolderChosen(invoke: Invoke, result: ActivityResult) {
    if (result.resultCode != Activity.RESULT_OK) { invoke.reject("Folder selection cancelled."); return }
    val uri = result.data?.data ?: run { invoke.reject("No folder was selected."); return }
    io.execute {
      try {
        activity.contentResolver.takePersistableUriPermission(uri, Intent.FLAG_GRANT_READ_URI_PERMISSION)
        val name = queryTreeName(uri) ?: "Imported music"
        val folder = directPathForUri(uri)?.takeIf { it.isDirectory && it.canRead() }
          ?: throw IllegalArgumentException("Choose an on-device music folder that MichoPlay can read directly.")
        val count = folder.walkTopDown().maxDepth(32).filter { it.isFile && isAudioName(it.name) }.take(5000).count()
        if (count == 0) throw IllegalArgumentException("No supported audio files were found in that folder.")
        invoke.resolve(JSObject().apply { put("path", folder.canonicalPath); put("count", count); put("name", name) })
      } catch (error: Exception) { invoke.reject(error.message ?: "Could not add that music folder.") }
    }
  }

  private fun directPathForUri(uri: Uri): File? {
    if (uri.scheme == "file") return uri.path?.let(::File)?.canonicalFile
    if (DocumentsContract.isDocumentUri(activity, uri) || DocumentsContract.isTreeUri(uri)) {
      val id = try {
        if (DocumentsContract.isTreeUri(uri)) DocumentsContract.getTreeDocumentId(uri)
        else DocumentsContract.getDocumentId(uri)
      } catch (_: Exception) { null }
      if (uri.authority == "com.android.externalstorage.documents" && id != null) {
        val volume = id.substringBefore(':')
        val relative = id.substringAfter(':', "")
        if (relative.split('/').any { it == ".." }) return null
        val base = if (volume.equals("primary", ignoreCase = true)) Environment.getExternalStorageDirectory()
          else if (Build.VERSION.SDK_INT >= 30) {
            activity.getSystemService(StorageManager::class.java).storageVolumes
              .firstOrNull { it.uuid.equals(volume, ignoreCase = true) }?.directory
          } else File("/storage/$volume")
        if (base != null) {
          val canonicalBase = base.canonicalFile
          val candidate = File(canonicalBase, relative).canonicalFile
          if (candidate == canonicalBase || candidate.path.startsWith("${canonicalBase.path}/")) return candidate
        }
      }
    }
    return try {
      activity.contentResolver.query(uri, arrayOf(MediaStore.MediaColumns.DATA), null, null, null)?.use { cursor ->
        val column = cursor.getColumnIndex(MediaStore.MediaColumns.DATA)
        if (column >= 0 && cursor.moveToFirst()) cursor.getString(column)?.let { File(it).canonicalFile } else null
      }
    } catch (_: Exception) { null }
  }

  private fun queryTreeName(tree: Uri): String? = try {
    val document = DocumentsContract.buildDocumentUriUsingTree(tree, DocumentsContract.getTreeDocumentId(tree))
    activity.contentResolver.query(document, arrayOf(DocumentsContract.Document.COLUMN_DISPLAY_NAME), null, null, null)?.use { cursor ->
      if (cursor.moveToFirst()) cursor.getString(0)?.takeIf { it.isNotBlank() } else null
    }
  } catch (_: Exception) { null }
  private fun isAudioName(name: String): Boolean = name.substringAfterLast('.', "").lowercase() in setOf("mp3", "flac", "wav", "ogg", "opus", "m4a", "aac", "aiff", "aif")

  @Command
  fun chooseAudioFiles(invoke: Invoke) {
    withAudioPermission(invoke) {
      val intent = Intent(Intent.ACTION_OPEN_DOCUMENT).apply {
        addCategory(Intent.CATEGORY_OPENABLE)
        type = "audio/*"
        putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true)
        addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION)
      }
      activity.runOnUiThread { startActivityForResult(invoke, intent, "onAudioFilesChosen") }
    }
  }

  @Command
  fun requestMetadataWriteAccess(invoke: Invoke) {
    val args = invoke.parseArgs(MetadataFileAccessArgs::class.java)
    val expectedPath = try { File(args.path).canonicalPath } catch (_: Exception) {
      invoke.reject("This song's file path is unavailable."); return
    }
    val mainActivity = activity as? MainActivity
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) {
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M &&
        ContextCompat.checkSelfPermission(activity, Manifest.permission.WRITE_EXTERNAL_STORAGE) != PackageManager.PERMISSION_GRANTED) {
        if (mainActivity == null) { invoke.reject("Android could not request permission to edit this song."); return }
        mainActivity.requestPermissions(arrayOf(Manifest.permission.WRITE_EXTERNAL_STORAGE)) { granted ->
          if (granted == true) {
            activity.getSharedPreferences("michoplay_metadata", Activity.MODE_PRIVATE)
              .edit().putString(expectedPath, Uri.fromFile(File(expectedPath)).toString()).apply()
            invoke.resolve()
          } else invoke.reject("Allow storage access to edit this song file.")
        }
      } else {
        activity.getSharedPreferences("michoplay_metadata", Activity.MODE_PRIVATE)
          .edit().putString(expectedPath, Uri.fromFile(File(expectedPath)).toString()).apply()
        invoke.resolve()
      }
      return
    }

    val mediaUri = try { mediaStoreAudioUri(expectedPath) } catch (_: Exception) { null }
    if (mediaUri == null) {
      invoke.reject("Android could not find this song in its audio library, so it cannot request edit access.")
      return
    }
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
      val pendingIntent = try { MediaStore.createWriteRequest(activity.contentResolver, listOf(mediaUri)) }
      catch (error: Exception) { invoke.reject(error.message ?: "Android could not request permission to edit this song."); return }
      if (mainActivity == null) { invoke.reject("Android could not open the media edit permission prompt."); return }
      activity.runOnUiThread {
        mainActivity.requestMediaWriteAccess(pendingIntent.intentSender) { approved ->
          if (approved) {
            activity.getSharedPreferences("michoplay_metadata", Activity.MODE_PRIVATE)
              .edit().putString(expectedPath, mediaUri.toString()).apply()
            invoke.resolve()
          } else invoke.reject("Android did not approve editing this song.")
        }
      }
      return
    }

    io.execute {
      try {
        activity.contentResolver.openFileDescriptor(mediaUri, "rw")?.use { }
          ?: throw IllegalStateException("Android could not open this song for editing.")
        activity.getSharedPreferences("michoplay_metadata", Activity.MODE_PRIVATE)
          .edit().putString(expectedPath, mediaUri.toString()).apply()
        invoke.resolve()
      } catch (error: android.app.RecoverableSecurityException) {
        if (mainActivity == null) { invoke.reject("Android could not open the media edit permission prompt."); return@execute }
        activity.runOnUiThread {
          mainActivity.requestMediaWriteAccess(error.userAction.actionIntent.intentSender) { approved ->
            if (approved) {
              activity.getSharedPreferences("michoplay_metadata", Activity.MODE_PRIVATE)
                .edit().putString(expectedPath, mediaUri.toString()).apply()
              invoke.resolve()
            } else invoke.reject("Android did not approve editing this song.")
          }
        }
      } catch (error: Exception) { invoke.reject(error.message ?: "Could not request permission to edit this song.") }
    }
  }

  @Command
  fun writeMetadataFile(invoke: Invoke) {
    val args = invoke.parseArgs(MetadataFileWriteArgs::class.java)
    io.execute {
      try {
        val expectedPath = File(args.path).canonicalPath
        val uriValue = activity.getSharedPreferences("michoplay_metadata", Activity.MODE_PRIVATE).getString(expectedPath, null)
          ?: throw IllegalStateException("Request Android edit permission before saving metadata.")
        val uri = Uri.parse(uriValue)
        if (directPathForUri(uri)?.canonicalPath != expectedPath) {
          throw IllegalStateException("Android's file access expired. Choose the song again to continue.")
        }
        val source = File(args.tempPath)
        if (!source.isFile || !source.canRead()) throw IllegalArgumentException("The edited song could not be prepared.")
        copyEditedSong(source, uri)
        MediaScannerConnection.scanFile(activity, arrayOf(expectedPath), null, null)
        invoke.resolve()
      } catch (error: Exception) { invoke.reject(error.message ?: "Could not write metadata to the song file.") }
    }
  }

  @Command
  fun deleteAudioFile(invoke: Invoke) {
    val args = invoke.parseArgs(MetadataFileAccessArgs::class.java)
    val expectedPath = try { File(args.path).canonicalPath } catch (_: Exception) {
      invoke.reject("This song's file path is unavailable."); return
    }
    val mainActivity = activity as? MainActivity
    fun finishDelete() {
      activity.getSharedPreferences("michoplay_metadata", Activity.MODE_PRIVATE)
        .edit().remove(expectedPath).apply()
      MediaScannerConnection.scanFile(activity, arrayOf(expectedPath), null, null)
      invoke.resolve()
    }
    fun deleteLegacyFile() {
      io.execute {
        try {
          if (!File(expectedPath).delete()) throw IllegalStateException("Android could not delete this song file.")
          finishDelete()
        } catch (error: Exception) { invoke.reject(error.message ?: "Could not delete this song file.") }
      }
    }

    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) {
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M &&
        ContextCompat.checkSelfPermission(activity, Manifest.permission.WRITE_EXTERNAL_STORAGE) != PackageManager.PERMISSION_GRANTED) {
        if (mainActivity == null) { invoke.reject("Android could not request permission to delete this song."); return }
        mainActivity.requestPermissions(arrayOf(Manifest.permission.WRITE_EXTERNAL_STORAGE)) { granted ->
          if (granted == true) deleteLegacyFile()
          else invoke.reject("Allow storage access to delete this song file.")
        }
      } else deleteLegacyFile()
      return
    }

    val mediaUri = try { mediaStoreAudioUri(expectedPath) } catch (_: Exception) { null }
    if (mediaUri == null) {
      invoke.reject("Android could not find this song in its audio library, so it cannot delete it.")
      return
    }
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
      val pendingIntent = try { MediaStore.createDeleteRequest(activity.contentResolver, listOf(mediaUri)) }
      catch (error: Exception) { invoke.reject(error.message ?: "Android could not request permission to delete this song."); return }
      if (mainActivity == null) { invoke.reject("Android could not open the media delete permission prompt."); return }
      activity.runOnUiThread {
        mainActivity.requestMediaWriteAccess(pendingIntent.intentSender) { approved ->
          if (approved) finishDelete()
          else invoke.reject("Android did not approve deleting this song.")
        }
      }
      return
    }

    io.execute {
      try {
        val deleted = activity.contentResolver.delete(mediaUri, null, null)
        if (deleted <= 0) throw IllegalStateException("Android could not delete this song file.")
        finishDelete()
      } catch (error: android.app.RecoverableSecurityException) {
        if (mainActivity == null) { invoke.reject("Android could not open the media delete permission prompt."); return@execute }
        activity.runOnUiThread {
          mainActivity.requestMediaWriteAccess(error.userAction.actionIntent.intentSender) { approved ->
            if (!approved) { invoke.reject("Android did not approve deleting this song."); return@requestMediaWriteAccess }
            io.execute {
              try {
                val deleted = activity.contentResolver.delete(mediaUri, null, null)
                if (deleted <= 0) throw IllegalStateException("Android could not delete this song file.")
                finishDelete()
              } catch (retryError: Exception) { invoke.reject(retryError.message ?: "Could not delete this song file.") }
            }
          }
        }
      } catch (error: Exception) { invoke.reject(error.message ?: "Could not delete this song file.") }
    }
  }

  private fun copyEditedSong(source: File, uri: Uri) {
    if (uri.scheme == "file") {
      val target = File(uri.path ?: throw IllegalArgumentException("The song file path is unavailable."))
      source.inputStream().use { input -> target.outputStream().use { input.copyTo(it) } }
      return
    }
    val output = activity.contentResolver.openOutputStream(uri, "wt")
      ?: throw IllegalStateException("Android could not open this song for writing.")
    source.inputStream().use { input -> output.use { input.copyTo(it) } }
  }

  private fun mediaStoreAudioUri(path: String): Uri? {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) return null
    val collection = MediaStore.Audio.Media.EXTERNAL_CONTENT_URI
    val projection = arrayOf(MediaStore.Audio.Media._ID)
    val selection = "${MediaStore.Audio.Media.DATA} = ?"
    return activity.contentResolver.query(collection, projection, selection, arrayOf(path), null)?.use { cursor ->
      if (!cursor.moveToFirst()) null
      else ContentUris.withAppendedId(collection, cursor.getLong(cursor.getColumnIndexOrThrow(MediaStore.Audio.Media._ID)))
    }
  }

  @ActivityCallback
  fun onAudioFilesChosen(invoke: Invoke, result: ActivityResult) {
    if (result.resultCode != Activity.RESULT_OK) { invoke.reject("Audio selection cancelled."); return }
    val uris = linkedSetOf<Uri>()
    result.data?.data?.let { uris.add(it) }
    result.data?.clipData?.let { clip -> for (index in 0 until clip.itemCount) clip.getItemAt(index).uri?.let { uris.add(it) } }
    resolveAudioPaths(invoke, uris)
  }

  private fun resolveAudioPaths(invoke: Invoke, uris: Collection<Uri>) {
    io.execute {
      try {
        val paths = linkedSetOf<String>()
        for (uri in uris.take(100)) {
          try { activity.contentResolver.takePersistableUriPermission(uri, Intent.FLAG_GRANT_READ_URI_PERMISSION) }
          catch (_: Exception) { /* Shared audio intents can grant access only for this launch. */ }
          val file = directPathForUri(uri)?.takeIf { it.isFile && it.canRead() && isAudioName(it.name) }
            ?: throw IllegalArgumentException("Choose on-device audio that MichoPlay can read directly.")
          paths.add(file.canonicalPath)
        }
        if (paths.isEmpty()) throw IllegalArgumentException("No supported audio files were selected.")
        invoke.resolveObject(paths.toList())
      } catch (error: Exception) { invoke.reject(error.message ?: "Could not open the selected audio files.") }
    }
  }

  @Command
  fun spotifyPublicPreview(invoke: Invoke) {
    val args = invoke.parseArgs(SpotifyPreviewArgs::class.java)
    val settled = AtomicBoolean(false)
    val connection = AtomicReference<HttpURLConnection?>(null)
    val deadline = downloadEvents.schedule({
      if (settled.compareAndSet(false, true)) {
        invoke.reject("Spotify took too long to respond. Check your connection and retry.")
        io.execute { connection.get()?.disconnect() }
      }
    }, 20, TimeUnit.SECONDS)
    io.execute {
      try {
        val html = SpotifyPreviewClient.fetch(args.url, onConnection = { connection.set(it) })
        if (settled.compareAndSet(false, true)) invoke.resolveObject(mapOf("html" to html))
      } catch (error: Exception) {
        Log.w("MichoPlay", "Spotify preview request failed", error)
        val message = when (error) {
          is SocketTimeoutException -> "Spotify took too long to respond. Check your connection and retry."
          is java.net.UnknownHostException -> "Spotify could not be reached. Check your connection and retry."
          else -> error.message ?: "Spotify’s public preview could not be loaded. Retry the link."
        }
        if (settled.compareAndSet(false, true)) invoke.reject(message)
      } finally {
        deadline.cancel(false)
        connection.get()?.disconnect()
      }
    }
  }

  @Command
  fun spotifyPlaylistSongsPage(invoke: Invoke) {
    val args = invoke.parseArgs(SpotifyLoadMoreArgs::class.java)
    val settled = AtomicBoolean(false)
    val connection = AtomicReference<HttpURLConnection?>(null)
    val deadline = downloadEvents.schedule({
      if (settled.compareAndSet(false, true)) {
        invoke.reject("Spotify took too long to load more songs. Check your connection and retry.")
        io.execute { connection.get()?.disconnect() }
      }
    }, 75, TimeUnit.SECONDS)
    io.execute {
      try {
        val response = SpotifyPreviewClient.loadPlaylistSongsPage(
          args.url,
          args.offset,
          onConnection = { connection.set(it) },
        )
        if (settled.compareAndSet(false, true)) invoke.resolveObject(mapOf("response" to response))
      } catch (error: Exception) {
        Log.w("MichoPlay", "Spotify playlist pagination failed", error)
        if (settled.compareAndSet(false, true)) invoke.reject(error.message ?: "Could not load more Spotify songs. Retry the playlist.")
      } finally {
        deadline.cancel(false)
        connection.get()?.disconnect()
      }
    }
  }

  @Command
  fun backgroundApp(invoke: Invoke) {
    activity.runOnUiThread { activity.moveTaskToBack(true); invoke.resolve() }
  }

  @Command
  fun setScreenAwake(invoke: Invoke) {
    val enabled = invoke.parseArgs(ScreenAwakeArgs::class.java).enabled
    activity.runOnUiThread {
      try {
        if (enabled) activity.window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        else activity.window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        invoke.resolve()
      } catch (error: Exception) {
        invoke.reject(error.message ?: "Could not keep the display awake.")
      }
    }
  }

  private fun requestNotificationPermission() {
    activity.runOnUiThread {
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
        ContextCompat.checkSelfPermission(activity, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED &&
        !notificationPermissionPrompted) {
        notificationPermissionPrompted = true
        activity.requestPermissions(arrayOf(Manifest.permission.POST_NOTIFICATIONS), 9043)
      }
    }
  }

  @Command
  fun nativePlayerSheet(invoke: Invoke) {
    val args = invoke.parseArgs(NativePlayerSheetArgs::class.java)
    if (args.kind !in setOf("volume", "equalizer")) {
      invoke.reject("This native player sheet is not supported.")
      return
    }
    activity.runOnUiThread {
      try {
        showNativePlayerSheet(args)
        invoke.resolve()
      } catch (error: Exception) {
        invoke.reject(error.message ?: "Could not open the Android player controls.")
      }
    }
  }

  private fun showNativePlayerSheet(args: NativePlayerSheetArgs) {
    val dialog = com.google.android.material.bottomsheet.BottomSheetDialog(activity)
    val density = activity.resources.displayMetrics.density
    fun dp(value: Int) = (value * density).toInt()
    val surfaceColor = com.google.android.material.color.MaterialColors.getColor(activity, com.google.android.material.R.attr.colorSurface, android.graphics.Color.DKGRAY)
    val onSurfaceColor = com.google.android.material.color.MaterialColors.getColor(activity, com.google.android.material.R.attr.colorOnSurface, android.graphics.Color.WHITE)
    val secondaryTextColor = com.google.android.material.color.MaterialColors.getColor(activity, com.google.android.material.R.attr.colorOnSurfaceVariant, android.graphics.Color.LTGRAY)
    val content = android.widget.LinearLayout(activity).apply {
      orientation = android.widget.LinearLayout.VERTICAL
      setPadding(dp(24), dp(8), dp(24), dp(32))
      setBackgroundColor(surfaceColor)
    }
    val handle = android.view.View(activity).apply {
      background = android.graphics.drawable.GradientDrawable().apply {
        setColor(android.graphics.Color.LTGRAY)
        cornerRadius = dp(3).toFloat()
      }
    }
    content.addView(handle, android.widget.LinearLayout.LayoutParams(dp(38), dp(4)).apply {
      gravity = android.view.Gravity.CENTER_HORIZONTAL
      bottomMargin = dp(18)
    })
    content.addView(android.widget.TextView(activity).apply {
      text = if (args.kind == "volume") "Volume" else "Equalizer"
      textSize = 20f
      setTextColor(onSurfaceColor)
      gravity = android.view.Gravity.CENTER
    }, android.widget.LinearLayout.LayoutParams(-1, dp(44)))

    if (args.kind == "volume") {
      val row = android.widget.LinearLayout(activity).apply {
        orientation = android.widget.LinearLayout.HORIZONTAL
        gravity = android.view.Gravity.CENTER_VERTICAL
      }
      row.addView(android.widget.TextView(activity).apply {
        text = "Volume"
        setTextColor(secondaryTextColor)
      })
      val seek = android.widget.SeekBar(activity).apply { max = 100; progress = args.volume.coerceIn(0, 100) }
      row.addView(seek, android.widget.LinearLayout.LayoutParams(0, dp(52), 1f))
      val value = android.widget.TextView(activity).apply {
        text = "${seek.progress}%"
        setTextColor(onSurfaceColor)
        gravity = android.view.Gravity.END or android.view.Gravity.CENTER_VERTICAL
      }
      row.addView(value, android.widget.LinearLayout.LayoutParams(dp(52), dp(52)))
      seek.setOnSeekBarChangeListener(object : android.widget.SeekBar.OnSeekBarChangeListener {
        override fun onProgressChanged(seekBar: android.widget.SeekBar?, progress: Int, fromUser: Boolean) {
          value.text = "$progress%"
          if (fromUser) trigger("native-player-control", JSObject().apply { put("kind", "volume"); put("value", progress / 100.0) })
        }
        override fun onStartTrackingTouch(seekBar: android.widget.SeekBar?) = Unit
        override fun onStopTrackingTouch(seekBar: android.widget.SeekBar?) = Unit
      })
      content.addView(row, android.widget.LinearLayout.LayoutParams(-1, dp(64)))
    } else {
      val enabled = androidx.appcompat.widget.SwitchCompat(activity).apply {
        text = "Enable equalizer"
        setTextColor(onSurfaceColor)
        isChecked = args.equalizerEnabled
      }
      enabled.setOnCheckedChangeListener { _, checked ->
        trigger("native-player-control", JSObject().apply { put("kind", "equalizer-enabled"); put("enabled", checked) })
      }
      content.addView(enabled, android.widget.LinearLayout.LayoutParams(-1, dp(52)))
      val labels = listOf("60 Hz", "150 Hz", "400 Hz", "1 kHz", "2.4 kHz", "15 kHz")
      val bands = MutableList(6) { index -> args.equalizerBands.getOrNull(index)?.coerceIn(-12, 12) ?: 0 }
      labels.forEachIndexed { index, label ->
        val row = android.widget.LinearLayout(activity).apply {
          orientation = android.widget.LinearLayout.HORIZONTAL
          gravity = android.view.Gravity.CENTER_VERTICAL
        }
        row.addView(android.widget.TextView(activity).apply {
          text = label
          setTextColor(secondaryTextColor)
        }, android.widget.LinearLayout.LayoutParams(dp(60), dp(48)))
        val seek = android.widget.SeekBar(activity).apply { max = 24; progress = bands[index] + 12 }
        row.addView(seek, android.widget.LinearLayout.LayoutParams(0, dp(48), 1f))
        val value = android.widget.TextView(activity).apply {
          text = "${bands[index]} dB"
          setTextColor(onSurfaceColor)
          gravity = android.view.Gravity.END or android.view.Gravity.CENTER_VERTICAL
        }
        row.addView(value, android.widget.LinearLayout.LayoutParams(dp(52), dp(48)))
        seek.setOnSeekBarChangeListener(object : android.widget.SeekBar.OnSeekBarChangeListener {
          override fun onProgressChanged(seekBar: android.widget.SeekBar?, progress: Int, fromUser: Boolean) {
            bands[index] = progress - 12
            value.text = "${bands[index]} dB"
            if (fromUser) trigger("native-player-control", JSObject().apply { put("kind", "equalizer-bands"); put("bands", JSONArray().apply { bands.forEach(::put) }) })
          }
          override fun onStartTrackingTouch(seekBar: android.widget.SeekBar?) = Unit
          override fun onStopTrackingTouch(seekBar: android.widget.SeekBar?) = Unit
        })
        content.addView(row, android.widget.LinearLayout.LayoutParams(-1, dp(48)))
      }
    }
    dialog.setContentView(content)
    dialog.behavior.isDraggable = true
    dialog.behavior.isFitToContents = true
    dialog.show()
  }

  @Command
  fun haptic(invoke: Invoke) {
    val style = invoke.parseArgs(HapticArgs::class.java).style
    val feedback = when (style) {
      "tick" -> android.view.HapticFeedbackConstants.CLOCK_TICK
      "confirm" -> if (Build.VERSION.SDK_INT >= 30) android.view.HapticFeedbackConstants.CONFIRM else android.view.HapticFeedbackConstants.KEYBOARD_TAP
      "dismiss" -> android.view.HapticFeedbackConstants.CONTEXT_CLICK
      else -> android.view.HapticFeedbackConstants.CONTEXT_CLICK
    }
    activity.runOnUiThread {
      activity.window.decorView.performHapticFeedback(feedback)
      invoke.resolve()
    }
  }

  @Command
  fun lyricsSearch(invoke: Invoke) {
    val args = invoke.parseArgs(LyricsSearchArgs::class.java)
    io.execute {
      try {
        val response = LyricsSearchClient.fetch(args.url)
        invoke.resolveObject(mapOf("status" to response.status, "retryAfter" to response.retryAfter, "body" to response.body))
      } catch (error: Exception) {
        Log.w("MichoPlay", "Lyrics search request failed", error)
        val message = when (error) {
          is SocketTimeoutException -> "LRCLIB took too long to respond. Check your connection and retry."
          is java.net.UnknownHostException -> "LRCLIB could not be reached. Check your connection and retry."
          else -> error.message ?: "Could not reach LRCLIB. Check your connection and try again."
        }
        invoke.reject(message)
      }
    }
  }

  @Command
  fun youtubeSearch(invoke: Invoke) {
    val args = invoke.parseArgs(YoutubeSearchArgs::class.java)
    val query = args.query.trim()
    val limit = args.limit.coerceIn(1, if (args.playlistItems) 100 else 30)
    val offset = args.offset.coerceIn(0, if (args.playlistItems) 5000 else 50)
    val searchEnd = (offset + limit).coerceAtMost(if (args.playlistItems) 5000 else 50)
    if (query.isEmpty() || query.length > 200) { invoke.reject("Enter a YouTube search or link (up to 200 characters)."); return }
    io.execute {
      try {
        if (!downloaderReady) throw IllegalStateException("YouTube tools are still starting. Try again in a moment.")
        val isUrl = query.startsWith("https://") || query.startsWith("http://")
        if (isUrl && !isYoutubeUrl(query)) throw IllegalArgumentException("Enter a valid YouTube video or playlist URL.")
        val isPlaylist = isUrl && query.contains("list=")
        val request = YoutubeDLRequest(if (isUrl) query else "ytsearch$searchEnd:$query")
        request.addOption("--ignore-config"); request.addOption("--no-warnings"); if (isPlaylist || !args.includeLyrics) request.addOption("--flat-playlist")
        request.addOption("--dump-single-json"); request.addOption("--playlist-end", searchEnd.toString()); request.addOption("--skip-download")
        val json = downloaderRuntimeLock.readLock().withLock {
          JSONObject(YoutubeDL.getInstance().execute(request).out)
        }
        val results = mutableListOf<Map<String, Any?>>()
        if (isPlaylist && !args.playlistItems) {
          val id = json.optString("id", "playlist")
          results.add(mapOf("id" to id, "title" to json.optString("title", "YouTube playlist"), "url" to query, "thumbnail" to json.optString("thumbnail").takeIf { it.startsWith("https://") }, "durationSeconds" to null, "isPlaylist" to true, "hasLyrics" to false))
        } else {
          val entries = json.optJSONArray("entries")
          if (entries == null) addSearchEntry(results, json) else for (index in offset until minOf(entries.length(), offset + limit)) addSearchEntry(results, entries.optJSONObject(index) ?: JSONObject())
        }
        invoke.resolveObject(results)
      } catch (error: Exception) { invoke.reject(error.message ?: "YouTube search failed.") }
    }
  }

  private fun addSearchEntry(results: MutableList<Map<String, Any?>>, entry: JSONObject) {
    val id = entry.optString("id").takeIf { it.isNotBlank() } ?: return
    val title = entry.optString("title").trim().takeIf { it.isNotBlank() } ?: return
    val url = entry.optString("webpage_url").takeIf { isYoutubeUrl(it) } ?: "https://www.youtube.com/watch?v=$id"
    val duration = entry.opt("duration").takeIf { it is Number } as? Number
    results.add(mapOf("id" to id, "title" to title, "artist" to listOf("artist", "channel", "uploader").firstNotNullOfOrNull { entry.optString(it).takeIf { value -> value.isNotBlank() && value != "null" } }, "url" to url, "thumbnail" to (entry.optString("thumbnail").takeIf { it.startsWith("https://") } ?: "https://i.ytimg.com/vi/$id/hqdefault.jpg"), "durationSeconds" to duration?.toDouble(), "isPlaylist" to false, "hasLyrics" to hasEnglishCaptions(entry)))
  }

  private fun hasEnglishCaptions(entry: JSONObject): Boolean = listOf("subtitles", "automatic_captions").any { field ->
    val captions = entry.optJSONObject(field) ?: return@any false
    val keys = captions.keys()
    while (keys.hasNext()) {
      val language = keys.next()
      val formats = captions.optJSONArray(language)
      if (language.lowercase().startsWith("en") && formats != null && (0 until formats.length()).any { formats.optJSONObject(it)?.optString("ext") == "vtt" }) return@any true
    }
    false
  }

  private fun isYoutubeUrl(raw: String): Boolean = try {
    val uri = Uri.parse(raw)
    uri.scheme in listOf("https", "http") && (uri.host == "youtube.com" || uri.host == "www.youtube.com" || uri.host == "m.youtube.com" || uri.host == "music.youtube.com" || uri.host == "youtu.be" || uri.host == "www.youtu.be")
  } catch (_: Exception) { false }

  @Command
  fun youtubeDownloadsState(invoke: Invoke) = invoke.resolveObject(downloads.asReversed().map { synchronized(it) { it.toMap() } })

  @Command
  fun youtubeDownloadSetConcurrency(invoke: Invoke) {
    val requested = invoke.parseArgs(YoutubeDownloadConcurrencyArgs::class.java).maxConcurrent
    synchronized(downloadQueueLock) { maxConcurrentDownloads = requested.coerceIn(1, 10) }
    startQueuedDownloads()
    invoke.resolve()
  }

  @Command
  fun youtubeDownloadEnqueue(invoke: Invoke) {
    val args = invoke.parseArgs(YoutubeDownloadArgs::class.java)
    requestNotificationPermission()
    if (!isYoutubeUrl(args.url)) { invoke.reject("Enter a valid YouTube video or playlist URL."); return }
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q && ContextCompat.checkSelfPermission(activity, Manifest.permission.WRITE_EXTERNAL_STORAGE) != PackageManager.PERMISSION_GRANTED) {
      activity.runOnUiThread { activity.requestPermissions(arrayOf(Manifest.permission.WRITE_EXTERNAL_STORAGE), 9044) }
      invoke.reject("Allow storage access, then tap Download again.")
      return
    }
    val playlist = if (!args.playlistId.isNullOrBlank() && !args.playlistTitle.isNullOrBlank()) mapOf("id" to args.playlistId, "title" to args.playlistTitle, "index" to (args.playlistIndex ?: 0), "total" to (args.playlistTotal ?: 0)) else null
    val item = Collections.synchronizedMap(mutableMapOf<String, Any?>("id" to "youtube-${nextDownloadId.getAndIncrement()}", "title" to args.title.ifBlank { "YouTube audio" }, "artist" to args.artist, "url" to args.url, "thumbnail" to args.thumbnail, "isPlaylist" to (args.isPlaylist && args.url.contains("list=")), "playlist" to playlist, "status" to "queued", "phase" to "queued", "percent" to null, "downloadedBytes" to null, "totalBytes" to null, "totalBytesEstimated" to false, "speedBytesPerSecond" to null, "etaSeconds" to null, "message" to "Waiting to download", "filePaths" to emptyList<String>()))
    downloads.add(item); jobGenerations[item["id"] as String] = AtomicInteger(0)
    syncDownloadForegroundService()
    emitDownloads(); invoke.resolveObject(item); startQueuedDownloads()
  }

  private fun startQueuedDownloads() {
    while (true) {
      val work = synchronized(downloadQueueLock) {
        if (activeDownloads.get() >= maxConcurrentDownloads) null
        else downloads.firstOrNull { it["status"] == "queued" && !runningProcesses.containsKey(it["id"] as String) }?.let { item ->
          synchronized(item) {
            val id = item["id"] as String
            val generation = jobGenerations.getOrPut(id) { AtomicInteger(0) }.get()
            runningProcesses[id] = "$id-$generation"
            activeDownloads.incrementAndGet()
            item["status"] = "downloading"
            item["phase"] = "preparing"
            item["percent"] = null
            item["downloadedBytes"] = null
            item["totalBytes"] = null
            item["totalBytesEstimated"] = false
            item["speedBytesPerSecond"] = null
            item["etaSeconds"] = null
            item["message"] = "Starting download…"
            item to generation
          }
        }
      } ?: return
      val (item, generation) = work
      syncDownloadForegroundService()
      emitDownloads()
      io.execute {
        // Keep partial files across cache eviction and app restarts.
        val staging = File(activity.filesDir, "youtube/${item["id"]}")
        val published = mutableListOf<PublishedAudio>()
        try {
          try { android.os.Process.setThreadPriority(android.os.Process.THREAD_PRIORITY_BACKGROUND) } catch (_: Exception) { }
          if (!downloaderReady && !initializeDownloader()) throw IllegalStateException(downloaderError ?: "YouTube tools couldn’t start.")
          requireActiveJob(item, generation)
          staging.mkdirs()
          try {
            executeYoutubeAudioDownload(item, staging, generation)
          } catch (firstError: Exception) {
            if (!isYoutubeCompatibilityFailure(firstError)) throw firstError
            requireActiveJob(item, generation)

            // A fresh yt-dlp often fixes YouTube's frequently changing player
            // signatures. If the same client is still denied, retry with
            // clients that do not require a GVS PO token.
            item["message"] = "Refreshing YouTube support…"
            emitDownloads()
            val refreshed = refreshDownloaderForCompatibility()
            requireActiveJob(item, generation)
            // Never reuse a partial or already-processed file from the failed
            // attempt; a stale MP3 can make post-processing fail again.
            staging.deleteRecursively(); staging.mkdirs()
            if (refreshed) {
              try {
                executeYoutubeAudioDownload(item, staging, generation)
              } catch (refreshError: Exception) {
                if (!isYoutubeCompatibilityFailure(refreshError)) throw refreshError
                requireActiveJob(item, generation)
                item["message"] = "Trying another YouTube stream…"
                emitDownloads()
                staging.deleteRecursively(); staging.mkdirs()
                executeYoutubeAudioDownload(item, staging, generation, "android_vr,web_embedded")
              }
            } else {
              item["message"] = "Trying another YouTube stream…"
              emitDownloads()
              executeYoutubeAudioDownload(item, staging, generation, "android_vr,web_embedded")
            }
          }
          if (jobIsActive(item, generation)) {
            item["phase"] = "verifying"; item["message"] = "Checking the downloaded audio…"; emitDownloads()
            val audioFiles = staging.walkTopDown().filter { it.isFile && it.extension.equals("mp3", ignoreCase = true) }.toList()
            if (audioFiles.isEmpty()) throw IllegalStateException("YouTube did not produce a playable audio file.")
            val filePaths = audioFiles.map { audio ->
              requireActiveJob(item, generation)
              requirePlayableAudio(audio)
              val lyrics = staging.walkTopDown().filter { file -> file.isFile && file.length() <= 2000000 && (file.extension.equals("lrc", true) || file.extension.equals("vtt", true)) && (file.nameWithoutExtension == audio.nameWithoutExtension || file.nameWithoutExtension.startsWith(audio.nameWithoutExtension + ".")) }
                .sortedWith(compareBy<File>({ if (it.extension.equals("lrc", true)) 0 else 1 }, { it.name })).toList()
              for (lyric in lyrics) {
                item["phase"] = "lyrics"; item["message"] = "Embedding captions…"; emitDownloads()
                val embedded = runCatching {
                  val text = lyric.readText()
                  val synchronizedLyrics = if (lyric.extension.equals("vtt", true)) CaptionLyrics.fromVtt(text) else text
                  synchronizedLyrics.isNotBlank() && embedLyricsInMp3(audio, synchronizedLyrics)
                }.onFailure { Log.w("MichoPlay", "Could not attach optional captions", it) }.getOrDefault(false)
                if (embedded) break
              }
              requireActiveJob(item, generation)
              item["phase"] = "saving"; item["message"] = "Saving audio to Music…"; emitDownloads()
              val saved = publishAudioToMusic(audio, item, generation)
              published.add(saved)
              requireActiveJob(item, generation)
              saved.path
            }
            val finalBytes = audioFiles.sumOf { it.length() }
            synchronized(item) {
              requireActiveJob(item, generation)
              item["downloadedBytes"] = finalBytes; item["totalBytes"] = finalBytes
              item["speedBytesPerSecond"] = null; item["etaSeconds"] = null
              item["filePaths"] = filePaths
              item["status"] = "completed"; item["phase"] = "completed"; item["percent"] = 100.0; item["message"] = "Completed"
            }
          }
        } catch (error: Exception) {
          published.filter { it.created }.forEach { saved ->
            runCatching { if (saved.uri != null) activity.contentResolver.delete(saved.uri, null, null) else File(saved.path).delete() }
          }
          // A pause followed quickly by resume changes the item to queued before
          // this process exits. Do not let the old worker overwrite that request.
          synchronized(item) {
            if (jobIsActive(item, generation)) {
              item["status"] = "failed"; item["phase"] = "failed"; item["message"] = error.message ?: "Download failed"
              Log.w("MichoPlay", "YouTube download failed: ${error.message}", error)
            }
          }
        } finally {
          if (item["status"] == "completed" || item["status"] == "cancelled") staging.deleteRecursively()
          runningProcesses.remove(item["id"] as String)
          activeDownloads.decrementAndGet(); emitDownloads(); startQueuedDownloads(); syncDownloadForegroundService()
        }
      }
    }
  }

  private fun configureDownloadMetadata(request: YoutubeDLRequest, item: Map<String, Any?>) {
    if (item["isPlaylist"] == true) return
    request.addCommands(listOf("--parse-metadata", "title:%(meta_title)s",
      "--replace-in-metadata", "title,meta_title", "(?s)^.*$", (item["title"] as? String ?: "YouTube audio").replace("\\", "\\\\")))
    (item["artist"] as? String)?.takeIf { it.isNotBlank() }?.let { artist ->
      request.addCommands(listOf("--parse-metadata", "title:%(meta_artist)s",
        "--replace-in-metadata", "artist,meta_artist", "(?s)^.*$", artist.replace("\\", "\\\\")))
    }
  }

  private fun executeYoutubeAudioDownload(item: MutableMap<String, Any?>, staging: File, generation: Int, playerClients: String? = null) {
    val isPlaylist = item["isPlaylist"] == true
    val request = YoutubeDLRequest(item["url"] as String)
    configureDownloadMetadata(request, item)
    request.addOption("--ignore-config"); request.addOption("--ignore-errors"); request.addOption("--no-colors"); request.addOption("--newline"); request.addOption("--progress"); request.addOption("--continue")
    // Mobile networks often change between search and download. Let yt-dlp retry
    // short connection failures instead of immediately failing the whole job.
    request.addOption("--retries", "5"); request.addOption("--fragment-retries", "5")
    request.addOption("--extractor-retries", "3"); request.addOption("--socket-timeout", "30")
    request.addOption("--progress-template", "download:__MICHOPLAY_PROGRESS__%(progress._percent_str)s|%(progress.downloaded_bytes)s|%(progress.total_bytes)s|%(progress.total_bytes_estimate)s|%(progress.speed)s|%(progress.eta)s|%(progress._percent)s|%(progress.filename)s")
    request.addOption("--extractor-args", "youtube:skip=translated_subs" + (playerClients?.let { ";player_client=$it" } ?: ""))
    if (isPlaylist) request.addOption("--yes-playlist") else request.addOption("--no-playlist")
    request.addOption("--playlist-end", "100")
    // The app only needs an audio stream; selecting `best` can return a
    // video+audio file that fails during MP3 conversion on some devices.
    request.addOption("-f", "bestaudio[acodec!=none]/bestaudio")
    request.addOption("-x"); request.addOption("--audio-format", "mp3"); request.addOption("--audio-quality", "0"); request.addOption("--embed-metadata")
    request.addOption("--postprocessor-args", "ExtractAudio+ffmpeg_o:-threads 1")
    // --embed-metadata also enables chapters, and an existing MP3 may contain
    // attached pictures that the Android FFmpeg build cannot probe while
    // copying streams. Mirror the desktop workarounds so tagging cannot fail
    // before the MP3 is written.
    request.addOption("--no-embed-chapters")
    request.addOption("--postprocessor-args", "Metadata+ffmpeg_o:-vn")
    request.addOption("--write-subs"); request.addOption("--write-auto-subs"); request.addOption("--sub-format", "vtt")
    request.addOption("--embed-thumbnail")
    // Include the source ID so two songs with the same title cannot overwrite
    // each other in the public Music folder or be mistaken for the same file.
    request.addOption("-o", File(staging, "%(title).160B [%(id)s].%(ext)s").absolutePath)
    val downloadProgress = Regex("\\[download\\]\\s*([0-9]+(?:\\.[0-9]+)?)%")
    val sizeProgress = Regex("of\\s+~?\\s*([0-9]+(?:\\.[0-9]+)?)\\s*(KiB|MiB|GiB|KB|MB|GB|B)", RegexOption.IGNORE_CASE)
    val speedProgress = Regex("at\\s+([0-9]+(?:\\.[0-9]+)?)\\s*(KiB|MiB|GiB|KB|MB|GB|B)/s", RegexOption.IGNORE_CASE)
    val etaProgress = Regex("ETA\\s+(\\d{1,2}:\\d{2}(?::\\d{2})?)")
    val playlistItem = Regex("Downloading item\\s+(\\d+)\\s+of\\s+(\\d+)")
    var playlistPosition: Pair<Int, Int>? = null
    var isAudioTransfer = false
    // Keep stdout and stderr separate. yt-dlp writes the progress template to
    // stdout, while the library builds its exception message from stderr.
    // Merging the streams leaves response.err empty and hides the real error.
    requireActiveJob(item, generation)
    val response = downloaderRuntimeLock.readLock().withLock {
      requireActiveJob(item, generation)
      YoutubeDL.getInstance().execute(request, "${item["id"]}-$generation") { _, _, line ->
      if (!jobIsActive(item, generation)) {
        runCatching { YoutubeDL.getInstance().destroyProcessById("${item["id"]}-$generation") }
      } else {
        playlistItem.find(line)?.let { match ->
          val current = match.groupValues[1].toIntOrNull()
          val total = match.groupValues[2].toIntOrNull()
          if (current != null && total != null && total > 0) playlistPosition = current to total
        }
        val destination = Regex("^\\[download\\] Destination:\\s*(.+)$").find(line)?.groupValues?.get(1)?.trim()
        if (destination != null) {
          val extension = destination.substringAfterLast('.', "").substringBefore('?').lowercase()
          isAudioTransfer = extension in setOf("webm", "m4a", "mp3", "opus", "ogg", "aac", "flac", "wav")
          if (isAudioTransfer) { item["phase"] = "downloading"; item["message"] = "Downloading audio…"; emitDownloads() }
          else if (extension == "vtt") { item["phase"] = "lyrics"; item["message"] = "Fetching captions…"; emitDownloads() }
        }
        when {
          line.startsWith("[youtube]") -> { item["phase"] = "fetching"; item["message"] = "Getting song information…"; emitDownloads() }
          "[ExtractAudio]" in line -> { item["phase"] = "processing"; item["message"] = "Processing audio…"; emitDownloads() }
          "[Metadata]" in line || "[EmbedThumbnail]" in line -> { item["phase"] = "metadata"; item["message"] = "Adding artwork and song information…"; emitDownloads() }
        }
        val progressMatch = downloadProgress.find(line)
        val template = line.substringAfter("__MICHOPLAY_PROGRESS__", "").takeIf { it != line && it.isNotEmpty() }
        val fields = template?.split('|')
        val progressExtension = fields?.getOrNull(7)?.substringAfterLast('.', "")?.substringBefore('?')?.lowercase()
        val progressIsAudio = progressExtension in setOf("webm", "m4a", "mp3", "opus", "ogg", "aac", "flac", "wav")
        val percentValue = fields?.getOrNull(0)?.trim()?.removeSuffix("%")?.toDoubleOrNull()
          ?: fields?.getOrNull(6)?.trim()?.toDoubleOrNull()
          ?: progressMatch?.groupValues?.getOrNull(1)?.toDoubleOrNull()
        val isAudioProgress = isAudioTransfer || progressIsAudio || item["phase"] == "downloading"
        if (percentValue != null && isAudioProgress) {
          // Ignore caption/artwork transfers so the bar follows the audio stream.
          val trackPercent = percentValue.coerceIn(0.0, 100.0)
          val position = playlistPosition
          val reportedPercent = if (item["isPlaylist"] == true && position != null) {
            (((position.first - 1) + trackPercent / 100.0) / position.second * 100.0).coerceIn(0.0, 100.0)
          } else trackPercent
          val percent = maxOf(reportedPercent, (item["percent"] as? Number)?.toDouble() ?: 0.0)
          item["percent"] = percent
          val totalMatch = sizeProgress.find(line)
          val actualTotal = fields?.getOrNull(2)?.toLongOrNull()
          val estimatedTotal = fields?.getOrNull(3)?.toLongOrNull()
          val totalBytes = actualTotal ?: estimatedTotal
            ?: totalMatch?.let { toByteCount(it.groupValues[1], it.groupValues[2]) }
          val estimated = actualTotal == null && (estimatedTotal != null || (fields == null && line.contains("of ~")))
          val previousTotal = (item["totalBytes"] as? Number)?.toLong() ?: 0L
          if (item["isPlaylist"] == true) {
            item["downloadedBytes"] = null; item["totalBytes"] = null
            item["message"] = position?.let { "Track ${it.first} of ${it.second} · ${trackPercent.toInt()}% of this track" } ?: "Downloading audio…"
          } else {
            if (totalBytes != null && totalBytes >= previousTotal) {
              item["totalBytes"] = totalBytes
              item["totalBytesEstimated"] = estimated
            }
            val estimate = fields?.getOrNull(1)?.toLongOrNull() ?: (totalBytes?.let { (it * trackPercent / 100.0).toLong() } ?: 0L)
            val previousDownloaded = (item["downloadedBytes"] as? Number)?.toLong() ?: 0L
            item["downloadedBytes"] = maxOf(previousDownloaded, estimate).let { value -> if (estimated || totalBytes == null) value else value.coerceAtMost(totalBytes) }
          }
          item["speedBytesPerSecond"] = fields?.getOrNull(4)?.toDoubleOrNull()?.toLong()
            ?: speedProgress.find(line)?.let { toByteCount(it.groupValues[1], it.groupValues[2]) }
          item["etaSeconds"] = fields?.getOrNull(5)?.toLongOrNull() ?: etaProgress.find(line)?.groupValues?.getOrNull(1)?.let(::parseEtaSeconds)
          if (item["isPlaylist"] != true) item["message"] = "Downloading audio…"
          emitDownloads()
        }
      }
      kotlin.Unit
      }
    }
    // --ignore-errors keeps post-processing problems (for example a thumbnail
    // that cannot be attached) from aborting a download that already produced
    // audio. Inspect the exit code ourselves so genuine extractor failures are
    // surfaced and the compatibility retry can run.
    val produced = staging.walkTopDown().any { it.isFile && it.extension.equals("mp3", ignoreCase = true) }
    if (response.exitCode != 0) throw IllegalStateException(youtubeDownloadFailure(response))
    if (!produced) {
      throw IllegalStateException("YouTube did not produce a playable audio file.")
    }
  }

  /** Add/update the ID3 USLT frame while the MP3 is still in app-private storage. */
  private fun embedLyricsInMp3(audio: File, lyrics: String): Boolean {
    return try {
      val original = audio.readBytes()
      var version = 3
      var tagFlags = 0
      var audioOffset = 0
      val frames = ByteArrayOutputStream()
      if (original.size >= 10 && original.copyOfRange(0, 3).contentEquals(byteArrayOf(0x49, 0x44, 0x33))) {
        version = original[3].toInt() and 0xff
        tagFlags = original[5].toInt() and 0xff
        if (version !in 3..4 || tagFlags and 0x80 != 0 || (version == 4 && tagFlags and 0x10 != 0)) return false
        val tagLength = readSynchsafeInt(original, 6)
        audioOffset = 10 + tagLength
        if (audioOffset > original.size) return false
        val bodyStart = when {
          tagFlags and 0x40 == 0 -> 10
          version == 3 -> 10 + 4 + readBigEndianInt(original, 10)
          else -> 10 + readSynchsafeInt(original, 10)
        }
        if (bodyStart > audioOffset) return false
        var cursor = bodyStart
        while (cursor + 10 <= audioOffset) {
          if (original[cursor] == 0.toByte()) break // ID3 padding
          val id = String(original, cursor, 4, Charsets.ISO_8859_1)
          if (!id.matches(Regex("[A-Z0-9]{4}"))) return false
          val frameLength = if (version == 4) readSynchsafeInt(original, cursor + 4) else readBigEndianInt(original, cursor + 4)
          val frameEnd = cursor + 10 + frameLength
          if (frameLength < 0 || frameEnd > audioOffset) return false
          if (id != "USLT") frames.write(original, cursor, frameEnd - cursor)
          cursor = frameEnd
        }
        // The extended header was intentionally removed; its flag must not remain set.
        tagFlags = tagFlags and 0x40.inv()
      }

      val lyricFrameBody = ByteArrayOutputStream().apply {
        write(1) // UTF-16 with BOM, supported by ID3v2.3 and v2.4.
        write(byteArrayOf(0x75, 0x6e, 0x64)) // Undetermined; captions may use the song's original language.
        write(byteArrayOf(0xff.toByte(), 0xfe.toByte(), 0x00, 0x00)) // Empty UTF-16 descriptor.
        write(lyrics.toByteArray(Charset.forName("UTF-16")))
      }.toByteArray()
      DataOutputStream(frames).use { out ->
        out.writeBytes("USLT")
        if (version == 4) writeSynchsafeInt(out, lyricFrameBody.size) else out.writeInt(lyricFrameBody.size)
        out.writeShort(0)
        out.write(lyricFrameBody)
      }
      val newBody = frames.toByteArray()
      val temp = File(audio.parentFile, audio.name + ".lyrics-tmp")
      DataOutputStream(temp.outputStream().buffered()).use { out ->
        out.writeBytes("ID3")
        out.writeByte(version)
        out.writeByte(0)
        out.writeByte(tagFlags)
        writeSynchsafeInt(out, newBody.size)
        out.write(newBody)
        out.write(original, audioOffset, original.size - audioOffset)
      }
      if (temp.length() <= 10L) { temp.delete(); return false }
      val backup = File(audio.parentFile, audio.name + ".lyrics-backup")
      if (backup.exists()) backup.delete()
      if (!audio.renameTo(backup)) { temp.delete(); return false }
      if (!temp.renameTo(audio)) {
        backup.renameTo(audio)
        temp.delete()
        return false
      }
      backup.delete()
      true
    } catch (_: Exception) {
      false
    }
  }

  private fun readBigEndianInt(bytes: ByteArray, offset: Int): Int {
    if (offset + 4 > bytes.size) throw IOException("Incomplete ID3 frame size")
    return ((bytes[offset].toInt() and 0xff) shl 24) or ((bytes[offset + 1].toInt() and 0xff) shl 16) or
      ((bytes[offset + 2].toInt() and 0xff) shl 8) or (bytes[offset + 3].toInt() and 0xff)
  }

  private fun readSynchsafeInt(bytes: ByteArray, offset: Int): Int {
    if (offset + 4 > bytes.size) throw IOException("Incomplete ID3 size")
    val a = bytes[offset].toInt() and 0xff; val b = bytes[offset + 1].toInt() and 0xff
    val c = bytes[offset + 2].toInt() and 0xff; val d = bytes[offset + 3].toInt() and 0xff
    if ((a or b or c or d) and 0x80 != 0) throw IOException("Invalid ID3 synchsafe size")
    return (a shl 21) or (b shl 14) or (c shl 7) or d
  }

  private fun writeSynchsafeInt(out: DataOutputStream, value: Int) {
    if (value < 0 || value > 0x0fffffff) throw IOException("ID3 tag is too large")
    out.writeByte((value shr 21) and 0x7f); out.writeByte((value shr 14) and 0x7f)
    out.writeByte((value shr 7) and 0x7f); out.writeByte(value and 0x7f)
  }

  private fun isYoutubeCompatibilityFailure(error: Throwable): Boolean {
    var cause: Throwable? = error
    while (cause != null) {
      val message = cause.message.orEmpty()
      if (message.contains("403") || message.contains("forbidden", ignoreCase = true) ||
        (message.contains("yt-dlp version", ignoreCase = true) &&
          (message.contains("older than", ignoreCase = true) || message.contains("is old", ignoreCase = true))) ||
        message.contains("signature", ignoreCase = true) ||
        message.contains("challenge", ignoreCase = true) ||
        message.contains("javascript runtime", ignoreCase = true) ||
        message.contains("no video formats", ignoreCase = true) ||
        message.contains("unable to extract", ignoreCase = true) ||
        message.contains("player response", ignoreCase = true) ||
        message.contains("po token", ignoreCase = true) ||
        message.contains("nsig", ignoreCase = true) ||
        message.contains("requested format", ignoreCase = true)) return true
      cause = cause.cause
    }
    return false
  }

  /**
   * Keep the useful part of yt-dlp's stderr. Errors are reported one per line,
   * so prefer the ERROR lines and fall back to the tail of the output.
   */
  private fun youtubeDownloadFailure(response: YoutubeDLResponse): String {
    val lines = response.err.ifBlank { response.out }
      .lineSequence()
      .map { it.trim() }
      .filter { it.isNotEmpty() }
      .toList()
    val errors = lines.filter { it.startsWith("ERROR:", ignoreCase = true) }
    val detail = (errors.ifEmpty { lines }).takeLast(8).joinToString("\n")
    return detail.ifBlank { "yt-dlp stopped with exit code ${response.exitCode}." }
  }

  private fun refreshDownloaderForCompatibility(): Boolean {
    return downloaderRuntimeLock.writeLock().withLock {
      if (downloader403RefreshAttempted) return@withLock false
      downloader403RefreshAttempted = true
      try {
        YoutubeDL.getInstance().updateYoutubeDL(activity.applicationContext, YoutubeDL.UpdateChannel.NIGHTLY)
        activity.getSharedPreferences("michoplay-downloader", 0).edit()
          .putLong("last-successful-update", System.currentTimeMillis()).apply()
        downloaderError = null
        true
      } catch (error: Exception) {
        downloaderError = error.message ?: "YouTube support could not be refreshed."
        false
      }
    }
  }

  private data class PublishedAudio(val path: String, val uri: Uri?, val created: Boolean)

  private fun jobIsActive(item: Map<String, Any?>, generation: Int): Boolean =
    item["status"] == "downloading" && jobGenerations[item["id"] as? String]?.get() == generation

  private fun requireActiveJob(item: Map<String, Any?>, generation: Int) {
    if (!jobIsActive(item, generation)) throw IllegalStateException("The download was stopped.")
  }

  private fun requirePlayableAudio(file: File) {
    if (!file.isFile || file.length() == 0L) throw IllegalStateException("The downloaded audio couldn't be read.")
    val retriever = MediaMetadataRetriever()
    try {
      retriever.setDataSource(file.absolutePath)
      if ((retriever.extractMetadata(MediaMetadataRetriever.METADATA_KEY_DURATION)?.toLongOrNull() ?: 0L) <= 0L)
        throw IllegalStateException("The downloaded audio couldn't be read.")
    } catch (error: Exception) {
      throw IllegalStateException("The downloaded audio couldn't be read.", error)
    } finally { retriever.release() }
  }

  private fun requirePlayableAudio(uri: Uri) {
    val retriever = MediaMetadataRetriever()
    try {
      retriever.setDataSource(activity, uri)
      if ((retriever.extractMetadata(MediaMetadataRetriever.METADATA_KEY_DURATION)?.toLongOrNull() ?: 0L) <= 0L)
        throw IllegalStateException("The saved audio couldn't be read.")
    } catch (error: Exception) {
      throw IllegalStateException("The saved audio couldn't be read.", error)
    } finally { retriever.release() }
  }

  @Synchronized private fun emitDownloads() {
    if (downloadEventPending) return
    downloadEventPending = true
    downloadEvents.schedule({
      val snapshot = synchronized(this) {
        downloadEventPending = false
        JSONArray().apply { downloads.forEach { item -> put(JSONObject(synchronized(item) { item.toMap() })) } }
      }
      runCatching { trigger("youtube-downloads-updated", JSObject().apply { put("items", snapshot) }) }
      val jobs = downloads.map { item -> synchronized(item) { item.toMap() } }
      runCatching { YoutubeDownloadService.update(activity.applicationContext, jobs) }
      // SharedPreferences.apply writes asynchronously; never block a bridge or
      // progress callback with a synchronous disk commit for every percentage.
      activity.getSharedPreferences("michoplay_downloads", Activity.MODE_PRIVATE)
        .edit().putString("jobs", snapshot.toString()).apply()
    }, 250, java.util.concurrent.TimeUnit.MILLISECONDS)
  }

  private fun restoreDownloads() {
    val raw = activity.getSharedPreferences("michoplay_downloads", Activity.MODE_PRIVATE).getString("jobs", null) ?: return
    val saved = runCatching { JSONArray(raw) }.getOrNull() ?: return
    for (index in 0 until saved.length()) {
      val entry = saved.optJSONObject(index) ?: continue
      val id = entry.optString("id")
      val url = entry.optString("url")
      if (id.isBlank() || url.isBlank()) continue
      val item = Collections.synchronizedMap(mutableMapOf<String, Any?>())
      for (key in listOf("id", "title", "artist", "url", "thumbnail", "isPlaylist", "status", "phase", "percent", "downloadedBytes", "totalBytes", "totalBytesEstimated", "speedBytesPerSecond", "etaSeconds", "message")) {
        item[key] = entry.opt(key).takeUnless { it == JSONObject.NULL }
      }
      // SharedPreferences stores the playlist as a JSONObject. Convert it back
      // to a Map so resumed downloads still land in their playlist folder.
      item["playlist"] = entry.optJSONObject("playlist")?.let { playlist ->
        mapOf(
          "id" to playlist.optString("id"),
          "title" to playlist.optString("title"),
          "index" to playlist.optInt("index"),
          "total" to playlist.optInt("total"),
        )
      }
      item["filePaths"] = entry.optJSONArray("filePaths")?.let { array -> (0 until array.length()).mapNotNull { array.optString(it).takeIf(String::isNotBlank) } } ?: emptyList<String>()
      if (item["status"] == "downloading") {
        item["status"] = "queued"; item["phase"] = "queued"; item["message"] = "Resuming interrupted download…"
      }
      downloads.add(item)
      jobGenerations[id] = AtomicInteger(0)
      nextDownloadId.updateAndGet { current -> maxOf(current, (id.removePrefix("youtube-").toIntOrNull() ?: 0) + 1) }
    }
    emitDownloads()
  }

  private fun toByteCount(value: String, unit: String): Long {
    val base = if (unit.endsWith("iB")) 1024.0 else 1000.0
    val power = when (unit) { "KiB", "KB" -> 1.0; "MiB", "MB" -> 2.0; "GiB", "GB" -> 3.0; else -> 0.0 }
    return ((value.toDoubleOrNull() ?: 0.0) * Math.pow(base, power)).toLong()
  }

  private fun parseEtaSeconds(value: String): Long? {
    val parts = value.split(':').mapNotNull(String::toLongOrNull)
    if (parts.size !in 2..3) return null
    return if (parts.size == 3) parts[0] * 3600 + parts[1] * 60 + parts[2] else parts[0] * 60 + parts[1]
  }

  @Synchronized
  private fun initializeDownloader(): Boolean {
    if (downloaderReady) return true
    return try {
      val preferences = activity.getSharedPreferences("michoplay-downloader", 0)
      val bundledVersion = activity.resources.openRawResource(R.raw.michoplay_ytdlp_version).bufferedReader().use { it.readText().trim() }
      if (preferences.getString("bundled-version", null) != bundledVersion) {
        val binary = File(activity.noBackupFilesDir, "youtubedl-android/yt-dlp/yt-dlp")
        binary.parentFile?.mkdirs()
        val staged = File(binary.parentFile, "yt-dlp.new")
        activity.resources.openRawResource(R.raw.ytdlp).use { input -> staged.outputStream().use { input.copyTo(it) } }
        check(staged.renameTo(binary)) { "Could not install the packaged YouTube downloader." }
        // This APK already contains the verified current nightly. Start downloads
        // immediately instead of making first launch wait for another network update.
        preferences.edit().putString("bundled-version", bundledVersion)
          .putLong("last-successful-update", System.currentTimeMillis()).apply()
      }
      YoutubeDL.getInstance().init(activity.applicationContext)
      FFmpeg.getInstance().init(activity.applicationContext)
      // The APK can contain an old yt-dlp even when the Android wrapper is
      // current. Refresh it before search or queued downloads use it, at most
      // once a day. A failed check leaves the bundled tool available offline.
      val lastUpdate = preferences.getLong("last-successful-update", 0L)
      val now = System.currentTimeMillis()
      if (lastUpdate <= 0L || now < lastUpdate || now - lastUpdate >= TimeUnit.DAYS.toMillis(1)) {
        try {
          YoutubeDL.getInstance().updateYoutubeDL(activity.applicationContext, YoutubeDL.UpdateChannel.NIGHTLY)
          preferences.edit().putLong("last-successful-update", System.currentTimeMillis()).apply()
        } catch (error: Exception) {
          Log.w("MichoPlay", "Could not refresh YouTube support; using bundled downloader", error)
        }
      }
      downloaderError = null
      downloaderReady = true
      true
    } catch (error: Exception) {
      downloaderError = error.message ?: "YouTube tools could not initialize."
      false
    }
  }

  private fun copyAudioToOutput(file: File, output: java.io.OutputStream, item: Map<String, Any?>, generation: Int) {
    file.inputStream().use { input ->
      val buffer = ByteArray(64 * 1024)
      while (true) {
        requireActiveJob(item, generation)
        val count = input.read(buffer)
        if (count < 0) break
        output.write(buffer, 0, count)
      }
    }
    requireActiveJob(item, generation)
  }

  private fun publishAudioToMusic(file: File, item: Map<String, Any?>, generation: Int): PublishedAudio {
    val playlist = item["playlist"]
    val playlistTitle = when (playlist) {
      is Map<*, *> -> playlist["title"] as? String
      is JSONObject -> playlist.optString("title").takeIf { it.isNotBlank() }
      else -> null
    }
    val playlistFolder = if (playlistTitle != null || item["isPlaylist"] == true) safePlaylistFolderName(playlistTitle ?: item["title"] as? String) else null
    val folder = buildString {
      append("MichoPlay")
      if (playlistFolder != null) append("/").append(playlistFolder)
    }
    val destination = File(Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_MUSIC), "$folder/${file.name}")
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) {
      val directory = destination.parentFile ?: throw IllegalStateException("Android couldn’t create the playlist folder.")
      if (!directory.exists() && !directory.mkdirs()) throw IllegalStateException("Android couldn’t create the playlist folder in Music/MichoPlay.")
      if (destination.exists() && runCatching { requirePlayableAudio(destination) }.isSuccess)
        return PublishedAudio(destination.absolutePath, null, false)
      val created = !destination.exists() || destination.delete()
      try {
        destination.outputStream().use { output -> copyAudioToOutput(file, output, item, generation) }
        requirePlayableAudio(destination)
        return PublishedAudio(destination.absolutePath, null, created)
      } catch (error: Exception) {
        if (created) destination.delete()
        throw error
      }
    }
    val relativePath = "${Environment.DIRECTORY_MUSIC}/$folder/"
    val collection = MediaStore.Audio.Media.EXTERNAL_CONTENT_URI
    activity.contentResolver.query(collection, arrayOf(MediaStore.Audio.Media._ID, MediaStore.Audio.Media.DATA),
      "${MediaStore.Audio.Media.DISPLAY_NAME}=? AND ${MediaStore.Audio.Media.RELATIVE_PATH}=?",
      arrayOf(file.name, relativePath), null)?.use { cursor ->
      while (cursor.moveToNext()) {
        val existing = ContentUris.withAppendedId(collection, cursor.getLong(0))
        if (runCatching { requirePlayableAudio(existing) }.isSuccess) {
          val path = cursor.getString(1) ?: destination.absolutePath
          return PublishedAudio(path, existing, false)
        }
      }
    }
    val values = ContentValues().apply {
      put(MediaStore.Audio.Media.DISPLAY_NAME, file.name)
      put(MediaStore.Audio.Media.TITLE, item["title"] as? String ?: file.nameWithoutExtension)
      (item["artist"] as? String)?.takeIf { it.isNotBlank() }?.let {
        put(MediaStore.Audio.Media.ARTIST, it)
      }
      put(MediaStore.Audio.Media.MIME_TYPE, "audio/mpeg")
      put(MediaStore.Audio.Media.RELATIVE_PATH, relativePath)
      put(MediaStore.Audio.Media.IS_PENDING, 1)
    }
    val uri = activity.contentResolver.insert(MediaStore.Audio.Media.EXTERNAL_CONTENT_URI, values)
      ?: throw IllegalStateException("Android couldn’t create a file in the Music folder.")
    try {
      activity.contentResolver.openOutputStream(uri, "w")?.use { output -> copyAudioToOutput(file, output, item, generation) }
        ?: throw IllegalStateException("Android couldn’t open the new Music file.")
      requireActiveJob(item, generation)
      val published = ContentValues().apply { put(MediaStore.Audio.Media.IS_PENDING, 0) }
      if (activity.contentResolver.update(uri, published, null, null) <= 0) {
        throw IllegalStateException("Android couldn’t finish saving the audio file.")
      }
      requirePlayableAudio(uri)
      val storedPath = runCatching {
        activity.contentResolver.query(uri, arrayOf(MediaStore.Audio.Media.DATA), null, null, null)?.use { cursor ->
          val column = cursor.getColumnIndex(MediaStore.Audio.Media.DATA)
          if (column >= 0 && cursor.moveToFirst()) cursor.getString(column) else null
        }
      }.getOrNull()
      return PublishedAudio(storedPath ?: destination.absolutePath, uri, true)
    } catch (error: Exception) {
      activity.contentResolver.delete(uri, null, null)
      throw error
    }
  }

  private fun safePlaylistFolderName(title: String?): String {
    val cleaned = (title ?: "")
      .map { character -> if (character.isISOControl() || character in "\\/:*?\"<>|") '_' else character }
      .take(120)
      .joinToString("")
      .trim()
      .trim('.')
    if (cleaned.isEmpty() || cleaned == "." || cleaned == "..") return "Playlist"
    return if (cleaned.uppercase() in setOf("CON", "PRN", "AUX", "NUL", "COM1", "COM2", "COM3", "COM4", "COM5", "COM6", "COM7", "COM8", "COM9", "LPT1", "LPT2", "LPT3", "LPT4", "LPT5", "LPT6", "LPT7", "LPT8", "LPT9")) "_$cleaned" else cleaned
  }

  @Command
  fun youtubeDownloadPause(invoke: Invoke) = changeDownload(invoke, "paused", stop = true)
  @Command
  fun youtubeDownloadResume(invoke: Invoke) = changeDownload(invoke, "queued", stop = false)
  @Command
  fun youtubeDownloadCancel(invoke: Invoke) = changeDownload(invoke, "cancelled", stop = true)
  @Command
  fun youtubeDownloadRemove(invoke: Invoke) {
    val id = invoke.parseArgs(YoutubeDownloadArgs::class.java).id
    val removed = downloads.removeAll { it["id"] == id && it["status"] != "downloading" && !runningProcesses.containsKey(id) }
    if (removed) {
      jobGenerations.remove(id)
      File(activity.filesDir, "youtube/$id").deleteRecursively()
    }
    syncDownloadForegroundService()
    emitDownloads(); invoke.resolve()
  }
  private fun changeDownload(invoke: Invoke, status: String, stop: Boolean) {
    val id = invoke.parseArgs(YoutubeDownloadArgs::class.java).id
    val item = downloads.firstOrNull { it["id"] == id } ?: run { invoke.reject("Download was not found."); return }
    var processToStop: String? = null
    val changed = synchronized(downloadQueueLock) { synchronized(item) {
      processToStop = runningProcesses[id]
      val current = item["status"]
      val allowed = when (status) {
        "queued" -> current == "paused" || current == "failed"
        "paused" -> current == "queued" || current == "downloading"
        else -> current != "completed" && current != "cancelled"
      }
      if (allowed) {
        jobGenerations.getOrPut(id) { AtomicInteger(0) }.incrementAndGet()
        item["status"] = status
        if (status == "queued") { item["phase"] = "queued"; item["message"] = "Waiting to resume" }
        else if (stop) { item["phase"] = status; item["message"] = if (status == "paused") "Paused" else "Cancelled" }
      }
      allowed
    } }
    if (!changed) { invoke.resolve(); return }
    syncDownloadForegroundService()
    emitDownloads()
    invoke.resolve()
    if (status == "queued") io.execute { startQueuedDownloads() }
    else if (stop) processToStop?.let { processId -> io.execute {
      try { YoutubeDL.getInstance().destroyProcessById(processId) } catch (_: Exception) {}
    } }
  }

  private fun syncDownloadForegroundService() {
    val hasWork = downloads.any { item ->
      synchronized(item) { item["status"] == "queued" || item["status"] == "downloading" }
    }
    val context = activity.applicationContext
    val intent = Intent(context, YoutubeDownloadService::class.java)
    synchronized(downloadServiceLock) {
      if (hasWork && (!downloadServiceStarted || !YoutubeDownloadService.isRunning())) {
        try {
          ContextCompat.startForegroundService(context, intent)
          downloadServiceStarted = true
        } catch (error: Exception) {
          Log.w("MichoPlay", "Could not start download foreground service", error)
        }
      } else if (!hasWork && downloadServiceStarted) {
        context.stopService(intent)
        downloadServiceStarted = false
      }
    }
  }

  private fun pauseDownloadsForServiceTimeoutInternal() {
    val idsToStop = mutableListOf<String>()
    synchronized(downloadQueueLock) {
      downloads.forEach { item ->
        synchronized(item) {
          if (item["status"] == "queued" || item["status"] == "downloading") {
            val id = item["id"] as? String ?: return@synchronized
            jobGenerations.getOrPut(id) { AtomicInteger(0) }.incrementAndGet()
            item["status"] = "paused"
            item["phase"] = "paused"
            item["message"] = "Paused by Android. Open Downloads to resume."
            runningProcesses[id]?.let { idsToStop.add(it) }
          }
        }
      }
    }
    if (idsToStop.isNotEmpty()) {
      emitDownloads()
      io.execute {
        idsToStop.forEach { id ->
          try { YoutubeDL.getInstance().destroyProcessById(id) } catch (_: Exception) { }
        }
      }
    }
  }

  @Command
  fun requestAudioFocus(invoke: Invoke) {
    activity.runOnUiThread {
      try {
        MediaPlaybackService.requestFocus(activity) { granted, generation ->
          invoke.resolve(JSObject().apply { put("granted", granted); put("generation", generation) })
        }
      } catch (error: Exception) {
        android.util.Log.e("MichoPlayMedia", "Could not acquire audio focus", error)
        invoke.reject(error.message ?: "Could not acquire audio focus.")
      }
    }
  }

  @Command
  fun update(invoke: Invoke) {
    activity.runOnUiThread {
      try {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
          ContextCompat.checkSelfPermission(activity, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED &&
          !notificationPermissionPrompted) {
          notificationPermissionPrompted = true
          activity.requestPermissions(arrayOf(Manifest.permission.POST_NOTIFICATIONS), 9043)
        }
        MediaPlaybackService.publish(invoke.parseArgs(MediaUpdateArgs::class.java))
        invoke.resolve()
      } catch (error: Exception) {
        android.util.Log.e("MichoPlayMedia", "Could not update playback notification", error)
        invoke.reject(error.message ?: "Could not update Android playback controls.")
      }
    }
  }

  @Command
  fun stop(invoke: Invoke) {
    activity.runOnUiThread {
      MediaPlaybackService.stopFromPlayer(activity)
      invoke.resolve()
    }
  }

  @Command
  @Suppress("DEPRECATION")
  fun takeOpenedAudio(invoke: Invoke) {
    val intent = activity.intent
    val uris = linkedSetOf<Uri>()
    when (intent?.action) {
      Intent.ACTION_VIEW -> intent.data?.let { uris.add(it) }
      Intent.ACTION_SEND -> {
        if (Build.VERSION.SDK_INT >= 33) intent.getParcelableExtra(Intent.EXTRA_STREAM, Uri::class.java)?.let { uris.add(it) }
        else intent.getParcelableExtra<Uri>(Intent.EXTRA_STREAM)?.let { uris.add(it) }
      }
      Intent.ACTION_SEND_MULTIPLE -> {
        if (Build.VERSION.SDK_INT >= 33) intent.getParcelableArrayListExtra(Intent.EXTRA_STREAM, Uri::class.java)?.let { uris.addAll(it) }
        else intent.getParcelableArrayListExtra<Uri>(Intent.EXTRA_STREAM)?.let { uris.addAll(it) }
      }
    }
    intent?.clipData?.let { clip -> for (index in 0 until clip.itemCount) clip.getItemAt(index).uri?.let { uris.add(it) } }
    if (uris.isEmpty()) { invoke.resolveObject(emptyList<String>()); return }
    withAudioPermission(invoke) {
      activity.setIntent(Intent(Intent.ACTION_MAIN))
      resolveAudioPaths(invoke, uris)
    }
  }
}
