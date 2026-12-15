package expo.modules.mirelunestorage

import android.content.ContentValues
import android.content.Context
import android.media.MediaScannerConnection
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.provider.DocumentsContract
import android.provider.MediaStore
import android.provider.OpenableColumns
import android.webkit.MimeTypeMap
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.File

class MireluneStorageModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("MireluneStorage")

    AsyncFunction("remove") { original: String, name: String, folder: String?, bytes: Double ->
      val context = requireNotNull(appContext.reactContext)
      val uri = Uri.parse(original)
      val resolver = context.contentResolver
      if (uri.scheme == "file" && Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) {
        @Suppress("DEPRECATION")
        val root = Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS)
        val file = File(requireNotNull(uri.path)).canonicalFile
        require(file.parentFile == root.canonicalFile && file.name == name && file.isFile && file.length() == bytes.toLong())
        check(file.delete())
        MediaScannerConnection.scanFile(context, arrayOf(file.path), null, null)
      } else {
        require(uri.scheme == "content")
        val columns = arrayOf(OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE)
        requireNotNull(resolver.query(uri, columns, null, null, null)).use {
          require(it.moveToFirst() && it.getString(0) == name && it.getLong(1) == bytes.toLong())
        }
        if (folder != null) {
          val tree = Uri.parse(folder)
          require(uri.authority == tree.authority && DocumentsContract.isDocumentUri(context, uri))
          require(DocumentsContract.getTreeDocumentId(uri) == DocumentsContract.getTreeDocumentId(tree))
          check(DocumentsContract.deleteDocument(resolver, uri))
        } else {
          require(Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q && uri.lastPathSegment?.toLongOrNull() != null)
          require(uri.authority == MediaStore.AUTHORITY && uri.pathSegments.size == 3 && uri.pathSegments[1] == "downloads")
          check(resolver.delete(uri, null, null) == 1)
        }
      }
      Unit
    }

    // Query the exact document, not the parent tree that granted access.
    Function("restore") { original: String, _: String, _: String? ->
      val context = requireNotNull(appContext.reactContext)
      val uri = Uri.parse(original)
      val readable = runCatching {
        if (uri.scheme == "file") File(requireNotNull(uri.path)).canRead()
        else context.contentResolver.query(uri, arrayOf(OpenableColumns.SIZE), null, null, null)?.use {
          it.moveToFirst() && (it.isNull(0) || it.getLong(0) > 0)
        } == true
      }.getOrDefault(false)
      if (readable) original else null
    }

    AsyncFunction("save") { source: String, name: String, folder: String? ->
      val context = requireNotNull(appContext.reactContext)
      val input = File(requireNotNull(Uri.parse(source).path)).canonicalFile
      require(input.parentFile == context.cacheDir.canonicalFile && input.isFile)
      require(name == File(name).name && name != "." && name != "..")
      publish(context, input, name, folder)
    }
  }

  private fun publish(context: Context, input: File, name: String, folder: String?): Map<String, String> {
    val resolver = context.contentResolver
    val mime = MimeTypeMap.getSingleton().getMimeTypeFromExtension(input.extension.lowercase())
      ?: "audio/" + input.extension.lowercase()
    val uri = if (folder != null) {
      val tree = Uri.parse(folder)
      val parent = DocumentsContract.buildDocumentUriUsingTree(tree, DocumentsContract.getTreeDocumentId(tree))
      requireNotNull(DocumentsContract.createDocument(resolver, parent, mime, name))
    } else if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
      val values = ContentValues().apply {
        put(MediaStore.MediaColumns.DISPLAY_NAME, name)
        put(MediaStore.MediaColumns.MIME_TYPE, mime)
        put(MediaStore.MediaColumns.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS)
        put(MediaStore.MediaColumns.IS_PENDING, 1)
      }
      requireNotNull(resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values))
    } else {
      return saveLegacy(context, input, name)
    }
    try {
      input.inputStream().use { from ->
        requireNotNull(resolver.openOutputStream(uri)).use { to ->
          check(from.copyTo(to) == input.length())
        }
      }
      if (folder == null && Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
        val values = ContentValues().apply { put(MediaStore.MediaColumns.IS_PENDING, 0) }
        check(resolver.update(uri, values, null, null) == 1)
      }
    } catch (error: Exception) {
      runCatching {
        if (folder == null) resolver.delete(uri, null, null)
        else DocumentsContract.deleteDocument(resolver, uri)
      }
      throw error
    }
    // Providers can rename a file to avoid overwriting an existing download.
    val actualName = runCatching {
      resolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use {
        if (it.moveToFirst()) it.getString(0) else null
      }
    }.getOrNull() ?: name
    val result = mutableMapOf("uri" to uri.toString(), "name" to actualName)
    // The media scanner exposes a file URI while playback uses our granted
    // content URI. Keep both to recognize the same file after the next scan.
    runCatching {
      val media = if (folder != null && Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
        MediaStore.getMediaUri(context, uri) ?: uri
      } else uri
      resolver.query(media, arrayOf(MediaStore.MediaColumns.DATA), null, null, null)?.use {
        if (it.moveToFirst()) it.getString(0)?.let { path ->
          result["scanUri"] = Uri.fromFile(File(path)).toString()
        }
      }
    }
    return result
  }

  @Suppress("DEPRECATION")
  private fun saveLegacy(context: Context, input: File, name: String): Map<String, String> {
    val directory = Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS)
    directory.mkdirs()
    var target = File(directory, name)
    var suffix = 1
    while (!target.createNewFile()) {
      target = File(directory, File(name).nameWithoutExtension + " (" + suffix++ + ")." + input.extension)
    }
    try {
      input.inputStream().use { from -> target.outputStream().use { to -> from.copyTo(to) } }
    } catch (error: Exception) {
      target.delete()
      throw error
    }
    MediaScannerConnection.scanFile(context, arrayOf(target.path), null, null)
    return mapOf("uri" to Uri.fromFile(target).toString(), "name" to target.name)
  }
}
