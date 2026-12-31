package local.hagent.runtime

import android.os.ParcelFileDescriptor
import android.graphics.Bitmap
import android.graphics.ImageDecoder
import android.graphics.pdf.PdfRenderer
import android.net.Uri
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.File
import java.io.OutputStream
import java.lang.ref.WeakReference
import kotlin.concurrent.thread

class AgentRuntimeModule : Module() {
  companion object {
    private val lock = Any()
    private var output: OutputStream? = null
    @Volatile private var active = WeakReference<AgentRuntimeModule>(null)
    init { System.loadLibrary("hagentnode") }
  }
  private external fun runNode(script: String, fd: Int): Int
  private fun receive(line: String) = sendEvent("onMessage", mapOf("line" to line))
  override fun definition() = ModuleDefinition {
    Name("AgentRuntime")
    AsyncFunction("billDirectory") {
      File(requireNotNull(appContext.reactContext).noBackupFilesDir, "Bills").apply {
        check(isDirectory || mkdirs())
      }.toURI().toString()
    }
    AsyncFunction("modelDirectory") {
      File(requireNotNull(appContext.reactContext).noBackupFilesDir, "Models").apply {
        check(isDirectory || mkdirs())
      }.absolutePath
    }
    Events("onMessage")
    AsyncFunction("device") { op: String, json: String, promise: expo.modules.kotlin.Promise ->
      val context = requireNotNull(appContext.reactContext).applicationContext
      thread(name="HAgentDevice") {
        promise.resolve(PhoneTools.perform(context, op, json))
      }
    }
    AsyncFunction("page") { uri: String, index: Int ->
      val cache = requireNotNull(appContext.reactContext).cacheDir
      val file = File(requireNotNull(Uri.parse(uri).path)).canonicalFile
      require(file.startsWith(cache.canonicalFile))
      var count = 1
      val bitmap = if (file.extension.equals("pdf", true)) {
        PdfRenderer(ParcelFileDescriptor.open(file, ParcelFileDescriptor.MODE_READ_ONLY)).use { doc ->
          count = doc.pageCount
          doc.openPage(index).use { page ->
            val scale = 1850.0 / maxOf(page.width, page.height)
            Bitmap.createBitmap((page.width*scale).toInt(), (page.height*scale).toInt(), Bitmap.Config.ARGB_8888).also {
              it.eraseColor(android.graphics.Color.WHITE)
              page.render(it, null, null, PdfRenderer.Page.RENDER_MODE_FOR_DISPLAY)
            }
          }
        }
      } else if (android.os.Build.VERSION.SDK_INT >= 28) {
        ImageDecoder.decodeBitmap(ImageDecoder.createSource(file)) { decoder, info, _ ->
          decoder.allocator = ImageDecoder.ALLOCATOR_SOFTWARE
          val scale = minOf(1.0, 1850.0 / maxOf(info.size.width,info.size.height))
          decoder.setTargetSize((info.size.width*scale).toInt(), (info.size.height*scale).toInt())
        }
      } else {
        val opts = android.graphics.BitmapFactory.Options().apply { inJustDecodeBounds = true }
        android.graphics.BitmapFactory.decodeFile(file.path,opts)
        opts.inJustDecodeBounds = false
        while (maxOf(opts.outWidth,opts.outHeight)/opts.inSampleSize.coerceAtLeast(1) > 1850) {
          opts.inSampleSize = opts.inSampleSize.coerceAtLeast(1) * 2
        }
        requireNotNull(android.graphics.BitmapFactory.decodeFile(file.path,opts))
      }
      val target = File.createTempFile("page", ".png",cache)
      try { target.outputStream().use { check(bitmap.compress(Bitmap.CompressFormat.PNG,100,it)) } }
      finally { bitmap.recycle() }
      mapOf("path" to target.absolutePath, "count" to count)
    }
    AsyncFunction("start") {
      synchronized(lock) {
        active = WeakReference(this@AgentRuntimeModule)
        if (output == null) {
          val context = requireNotNull(appContext.reactContext).applicationContext
          val entry = File(context.codeCacheDir, "runtime.cjs")
          context.assets.open("runtime.cjs").use { source ->
            entry.outputStream().use { target -> source.copyTo(target) }
          }
          val pair = ParcelFileDescriptor.createSocketPair()
          val fd = pair[1].detachFd()
          val input = ParcelFileDescriptor.AutoCloseInputStream(ParcelFileDescriptor.dup(pair[0].fileDescriptor))
          output = ParcelFileDescriptor.AutoCloseOutputStream(pair[0])
          thread(name="HAgentEvents", isDaemon=true) {
            try {
              input.bufferedReader().useLines { lines -> lines.forEach { active.get()?.receive(it) } }
            } finally { active.get()?.receive("""{"type":"exit"}""") }
          }
          Thread(null, Runnable { runNode(entry.absolutePath,fd) }, "HAgentNode", 8L*1024*1024).start()
        }
      }
    }
    AsyncFunction("post") { line: String ->
      synchronized(lock) { checkNotNull(output).write((line+"\n").toByteArray()) }
    }
  }
}
