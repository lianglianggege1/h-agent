export const phoneTools = {
  calendar_create: ["创建日历事件", "按本地时间写入系统默认日历", true],
  calendar_search: ["查询日程", "按日期和关键词查询，最多 20 项", false],
  reminder_create: [
    "创建系统提醒",
    "iOS 提醒事项或 Android 本地到期通知",
    true,
  ],
  contacts_search: [
    "查询通讯录",
    "按姓名查找最多 5 位联系人，预览后再分享",
    false,
  ],
  location_current: ["获取当前位置", "仅前台单次定位，分享前预览", false],
  weather_query: ["查询天气", "按城市或当前位置查询未来七天内天气", false],
  map_search: ["搜索附近地点", "使用当前位置和关键词查询周边地点", false],
  map_navigate: ["地图导航", "通过系统地图打开目的地路线", true],
  clipboard_read: ["读取剪贴板", "点击确认后只读取文本，预览后再分享", false],
  photo_search: [
    "查找照片",
    "按日期、截图或收藏查找，缩略图仅在本机显示",
    false,
  ],
  notification_send: ["发送本地通知", "立即或按指定时间向本机发送通知", true],
  open_app: ["打开其他应用", "打开系统支持的 HTTPS 链接或常用应用", true],
  qr_scan: [
    "扫描二维码",
    "拍照或从相册选图，在本机解码，不自动打开链接",
    false,
  ],
  shortcut_run: ["运行快捷指令", "仅调用授权中心配置的快捷指令", true],
} as const;
export type PhoneName = keyof typeof phoneTools;
export const isPhone = (action: string): action is PhoneName =>
  Object.hasOwn(phoneTools, action);
export type PhoneInput = {
  title?: string;
  note?: string;
  at?: string;
  start?: string;
  end?: string;
  place?: string;
  query?: string;
  city?: string;
  days?: number;
  destination?: string;
  travel?: string;
  url?: string;
  name?: string;
  kind?: string;
};
const pad = (n: number) => String(n).padStart(2, "0");
export function localTime(d = new Date()) {
  return (
    d.getFullYear() +
    "-" +
    pad(d.getMonth() + 1) +
    "-" +
    pad(d.getDate()) +
    "T" +
    pad(d.getHours()) +
    ":" +
    pad(d.getMinutes())
  );
}
export function parseTime(s?: string) {
  if (!s || !/^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(s))
    throw Error("请输入本地时间 YYYY-MM-DDTHH:mm");
  const date = new Date(s);
  if (!Number.isFinite(date.getTime()) || localTime(date) !== s)
    throw Error("日期或时间无效");
  return date.getTime();
}
export function prepare(action: PhoneName, a: PhoneInput, now = Date.now()) {
  const args: Record<string, string | number> = {};
  for (const [k, v] of Object.entries(a)) if (v !== undefined) args[k] = v;
  if (action === "reminder_create" || action === "notification_send") {
    args.at = action === "notification_send" && !a.at ? now : parseTime(a.at);
    if (a.at && args.at <= now) throw Error("请指定将来的提醒时间");
  }
  if (action.startsWith("calendar_") || action === "photo_search") {
    const photo = action === "photo_search";
    args.start = photo && !a.start ? 0 : parseTime(a.start);
    args.end = photo && !a.end ? now + 1000 : parseTime(a.end);
    if (
      args.end <= args.start ||
      (!photo && args.end - args.start > 366 * 86400000)
    )
      throw Error("时间范围无效，日历范围不能超过一年");
  }
  return args;
}
export function safeLink(value: string, custom = false) {
  if (/[\s\\\u0000-\u001f\u007f]/.test(value) || value.length > 1200)
    return false;
  if (/^https:\/\/[a-z0-9][a-z0-9.-]*(?::\d{1,5})?(?:[/?#]|$)/i.test(value))
    return true;
  return (
    custom &&
    /^[a-z][a-z0-9+.\-]*:\/\/.+/i.test(value) &&
    !/^(javascript|https?|data|file|blob|intent|content|about|hagentlocal|tel|sms|mailto|android-app):/i.test(
      value,
    )
  );
}
export function mapLink(platform: string, a: PhoneInput) {
  const target = encodeURIComponent(a.destination ?? "");
  const mode = a.travel === "walk" ? "w" : a.travel === "transit" ? "r" : "d";
  if (platform === "ios")
    return "https://maps.apple.com/?daddr=" + target + "&dirflg=" + mode;
  return (
    "https://www.google.com/maps/dir/?api=1&destination=" +
    target +
    "&travelmode=" +
    (mode === "w" ? "walking" : mode === "r" ? "transit" : "driving") +
    "&dir_action=navigate"
  );
}
