package local.hagent.runtime

import android.annotation.SuppressLint
import android.app.*
import android.content.*
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.location.*
import android.net.Uri
import android.os.*
import android.provider.CalendarContract
import android.provider.ContactsContract.CommonDataKinds.Phone
import android.provider.MediaStore
import android.util.Size
import java.io.File
import java.text.SimpleDateFormat
import java.util.*
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import org.json.JSONArray
import org.json.JSONObject

object PhoneTools {
  fun perform(c: Context, op: String, raw: String): String {
    val result = JSONObject()
    try {
      val a = JSONObject(raw)
      val resolver = c.contentResolver
      val q = a.optString("query")
      when (op) {
        "calendar_create" -> {
          val calendars = CalendarContract.Calendars.CONTENT_URI
          val id = resolver.query(calendars, arrayOf("_id"), "visible=1 AND calendar_access_level>=500",
            null, "isPrimary DESC")?.use { if (it.moveToFirst()) it.getLong(0) else null }
            ?: error("未找到可写系统日历，请先添加日历账户")
          val values = ContentValues().apply {
            put("calendar_id", id)
            put("title", a.getString("title"))
            put("dtstart", a.getLong("start"))
            put("dtend", a.getLong("end"))
            put("eventTimezone", TimeZone.getDefault().id)
            put("eventLocation", a.optString("place"))
            put("description", a.optString("note"))
          }
          checkNotNull(resolver.insert(CalendarContract.Events.CONTENT_URI, values)) { "日历事件保存失败" }
          result.put("status", "已添加到系统日历")
        }
        "calendar_search" -> {
          val uri = CalendarContract.Instances.CONTENT_URI.buildUpon()
          ContentUris.appendId(uri, a.getLong("start"))
          ContentUris.appendId(uri, a.getLong("end"))
          val list = JSONArray()
          val fmt = SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ssXXX", Locale.US)
          resolver.query(uri.build(), arrayOf("title","begin","end","eventLocation"),
            "visible=1", null, "begin ASC")?.use {
            while (list.length() < 20 && it.moveToNext()) {
              val title = it.getString(0) ?: ""
              if (!title.contains(q, ignoreCase=true)) continue
              list.put(JSONObject().put("title",title).put("start",fmt.format(Date(it.getLong(1))))
                .put("end",fmt.format(Date(it.getLong(2)))).put("place",it.getString(3)))
            }
          }
          result.put("events",list)
        }
        "contacts_search" -> {
          require(q.isNotBlank())
          val list = JSONArray()
          val uri = Uri.withAppendedPath(Phone.CONTENT_FILTER_URI, Uri.encode(q))
          resolver.query(uri, arrayOf(Phone.DISPLAY_NAME,Phone.NUMBER),null,null,null)?.use {
            while (list.length()<5 && it.moveToNext()) {
              list.put(JSONObject().put("name",it.getString(0)).put("phone",it.getString(1)))
            }
          }
          result.put("contacts",list)
        }
        "location_current", "map_search" -> {
          val fix = locate(c)
          if (op=="location_current") {
            result.put("latitude",fix.latitude).put("longitude",fix.longitude).put("accuracyMeters",fix.accuracy)
          } else {
            check(Geocoder.isPresent()) { "设备不支持地点查询" }
            val list = JSONArray()
            val lat=fix.latitude
            val lon=fix.longitude
            val places = Geocoder(c).getFromLocationName(q, 8,
              maxOf(-90.0,lat-0.08),maxOf(-180.0,lon-0.1),minOf(90.0,lat+0.08),minOf(180.0,lon+0.1))
            for (place in places.orEmpty()) {
              if (!place.hasLatitude() || !place.hasLongitude()) continue
              val to = Location("result").apply {latitude=place.latitude;longitude=place.longitude}
              if (fix.distanceTo(to)>12000) continue
              list.put(JSONObject().put("name",place.featureName).put("address",place.getAddressLine(0))
                .put("latitude",place.latitude).put("longitude",place.longitude))
            }
            result.put("places",list)
          }
        }
        "clipboard_read" -> {
          val clipboard = c.getSystemService(ClipboardManager::class.java)
          val text = clipboard.primaryClip?.getItemAt(0)?.text?.toString()
          check(!text.isNullOrEmpty()) { "剪贴板无文本，请保持应用在前台" }
          result.put("text",text.take(1500))
        }
        "photo_search" -> {
          val list = JSONArray()
          val uri = MediaStore.Images.Media.EXTERNAL_CONTENT_URI
          val kind = a.optString("kind")
          val where = ArrayList<String>()
          where.add("date_added>=? AND date_added<?")
          if (kind=="favorites") {
            check(Build.VERSION.SDK_INT>=30) { "系统不支持按收藏筛选" }
            where.add("is_favorite=1")
          }
          if (kind=="screenshots") where.add("(bucket_display_name LIKE '%screenshot%' OR _display_name LIKE '%screenshot%' OR _display_name LIKE '%截屏%')")
          val dates = arrayOf((a.getLong("start")/1000).toString(), (a.getLong("end")/1000).toString())
          resolver.query(uri,arrayOf("_id"),where.joinToString(" AND "),dates,"date_added DESC")?.use {
            while(list.length()<8 && it.moveToNext()) {
              val id = it.getLong(0)
              val src = ContentUris.withAppendedId(uri,id)
              val thumb = runCatching {
                if (Build.VERSION.SDK_INT>=29) resolver.loadThumbnail(src,Size(400,400),null)
                else MediaStore.Images.Thumbnails.getThumbnail(resolver,id,MediaStore.Images.Thumbnails.MINI_KIND,BitmapFactory.Options())
              }.getOrNull() ?: continue
              val f = File.createTempFile("photo-",".jpg",c.cacheDir)
              f.outputStream().use { out -> if(thumb.compress(Bitmap.CompressFormat.JPEG,78,out))list.put(f.name) }
              thumb.recycle()
            }
          }
          result.put("photos",list)
        }
        "notification_send","reminder_create" -> {
          ReminderReceiver.schedule(c,UUID.randomUUID().toString(),a)
          result.put("status", if(op=="reminder_create")"已设置 Android 本地提醒，系统省电可能延迟" else "已提交本地通知")
        }
        else -> error("不支持该操作")
      }
    } catch (e: Exception) {
      result.put("error", if(e is IllegalStateException) e.message?.take(120) ?: "操作失败" else "设备操作失败，请检查系统权限和服务")
    }
    return result.toString()
  }

  @SuppressLint("MissingPermission")
  private fun locate(c: Context): Location {
    val manager=c.getSystemService(LocationManager::class.java)
    val done=CountDownLatch(1)
    var fix: Location?=null
    val listener=object: LocationListener {
      override fun onLocationChanged(location:Location){fix=location;done.countDown()}
      override fun onProviderDisabled(provider:String){}
      override fun onProviderEnabled(provider:String){}
      override fun onStatusChanged(provider:String?,status:Int,extras:Bundle?){}
    }
    try {
      var requested=false
      for(provider in listOf("fused","network","gps")) {
        if(!manager.getProviders(true).contains(provider))continue
        runCatching {
          manager.requestSingleUpdate(provider,listener,Looper.getMainLooper())
          requested=true
        }
      }
      check(requested){"请开启系统定位服务"}
      done.await(22,TimeUnit.SECONDS)
      return fix ?: error("定位超时，请移到信号良好的位置")
    } finally { manager.removeUpdates(listener) }
  }
}
