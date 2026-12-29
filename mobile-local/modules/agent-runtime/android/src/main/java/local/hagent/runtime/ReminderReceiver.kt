package local.hagent.runtime

import android.app.*
import android.content.*
import android.net.Uri
import org.json.JSONObject

class ReminderReceiver: BroadcastReceiver() {
  companion object {
    private const val channel = "agent.reminders"
    private fun pending(c: Context) = c.getSharedPreferences("agent_reminders",Context.MODE_PRIVATE)
    private fun manager(c: Context):NotificationManager {
      val m=c.getSystemService(NotificationManager::class.java)
      m.createNotificationChannel(NotificationChannel(channel,"本地提醒",NotificationManager.IMPORTANCE_HIGH))
      check(m.areNotificationsEnabled() && m.getNotificationChannel(channel).importance!=NotificationManager.IMPORTANCE_NONE){"请在设置中开启本地提醒通知"}
      return m
    }
    fun schedule(c: Context,id: String,a: JSONObject){
      val m=manager(c)
      val at=a.getLong("at")
      if(at<=System.currentTimeMillis()+500){
        val launch=c.packageManager.getLaunchIntentForPackage(c.packageName)
        val notice=Notification.Builder(c,channel).setSmallIcon(android.R.drawable.ic_dialog_info)
          .setContentTitle(a.getString("title")).setContentText(a.optString("note"))
          .setVisibility(Notification.VISIBILITY_PRIVATE).setAutoCancel(true)
        if(launch!=null)notice.setContentIntent(PendingIntent.getActivity(c,0,launch,PendingIntent.FLAG_IMMUTABLE))
        m.notify(id,1,notice.build())
        pending(c).edit().remove(id).apply()
      } else {
        val intent=Intent(c,ReminderReceiver::class.java).setData(Uri.parse("hagent-reminder://local/$id"))
        val alarm=PendingIntent.getBroadcast(c,0,intent,PendingIntent.FLAG_IMMUTABLE)
        pending(c).edit().putString(id,a.toString()).apply()
        try {
          c.getSystemService(AlarmManager::class.java).setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP,at,alarm)
        } catch(e:Exception){
          pending(c).edit().remove(id).apply()
          throw e
        }
      }
    }
  }
  override fun onReceive(c: Context, intent: Intent) {
    val items=pending(c)
    val ids=if(intent.action==Intent.ACTION_BOOT_COMPLETED) items.all.keys else listOfNotNull(intent.data?.lastPathSegment)
    for(id in ids)runCatching {
      val data=items.getString(id,null) ?: return@runCatching
      schedule(c,id,JSONObject(data))
    }
  }
}
