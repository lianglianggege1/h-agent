import {
  Alert,
  AppState,
  Linking,
  PermissionsAndroid,
  Platform,
} from "react-native";
import * as Picker from "expo-image-picker";
import { File } from "expo-file-system";
import { randomUUID } from "expo-crypto";
import { native, rpc } from "./runtime";
import { db, policyFor, shortcuts, logDevice } from "./storage";
import {
  phoneTools,
  prepare,
  safeLink,
  mapLink,
  type PhoneName,
  type PhoneInput,
} from "../shared/phone";
import type { Step } from "./workspace";

type Confirm = (title: string, text: string) => Promise<boolean>;
type Args = Record<string, string | number>;
type Result = {
  error?: string;
  photos?: string[];
  text?: string;
  longitude?: number;
  latitude?: number;
  status?: string;
  events?: Record<string, string>[];
  contacts?: Record<string, string>[];
  places?: Record<string, string>[];
};
const p = PermissionsAndroid.PERMISSIONS;

async function askAndroid(name: PhoneName) {
  if (Platform.OS !== "android") return;
  const api = Number(Platform.Version);
  const list = (() => {
    switch (name) {
      case "calendar_search":
        return [p.READ_CALENDAR];
      case "calendar_create":
        return [p.READ_CALENDAR, p.WRITE_CALENDAR];
      case "notification_send":
      case "reminder_create":
        return api >= 33 ? [p.POST_NOTIFICATIONS] : [];
      case "contacts_search":
        return [p.READ_CONTACTS];
      case "location_current":
      case "map_search":
        return [p.ACCESS_COARSE_LOCATION, p.ACCESS_FINE_LOCATION];
      case "photo_search":
        return api >= 34
          ? [p.READ_MEDIA_IMAGES, p.READ_MEDIA_VISUAL_USER_SELECTED]
          : [api >= 33 ? p.READ_MEDIA_IMAGES : p.READ_EXTERNAL_STORAGE];
      default:
        return [];
    }
  })();
  if (!list.length) return;
  const result = await PermissionsAndroid.requestMultiple(list);
  const granted = list.map(
    (k) => result[k] === PermissionsAndroid.RESULTS.GRANTED,
  );
  if (
    !(name === "calendar_create"
      ? granted.every(Boolean)
      : granted.some(Boolean))
  )
    throw Error("权限未开启，可在系统设置中调整");
}
async function system(name: PhoneName, args: Args, active: () => boolean) {
  await askAndroid(name);
  if (!active()) throw Error("已取消操作");
  const result: Result = JSON.parse(
    await native.device(name, JSON.stringify(args)),
  );
  if (result.error) throw Error(result.error);
  return result;
}
async function fetchJSON(url: string) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 14000);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      redirect: "error",
    });
    if (!res.ok) throw Error();
    return await res.json();
  } catch {
    throw Error("天气服务暂时不可用，请检查网络");
  } finally {
    clearTimeout(timer);
  }
}
async function forecast(a: PhoneInput, active: () => boolean) {
  let lat: number,
    lon: number,
    place = "当前位置";
  if (a.city) {
    const geo = await fetchJSON(
      "https://geocoding-api.open-meteo.com/v1/search?count=1&language=zh&name=" +
        encodeURIComponent(a.city.replace(/市$/, "") || a.city),
    );
    const city = geo.results?.[0];
    if (!city) throw Error("未找到城市，请尝试城市全名或拼音");
    lat = city.latitude;
    lon = city.longitude;
    place = [city.name, city.admin1, city.country].filter(Boolean).join(" · ");
  } else {
    if (policyFor("location_current") === "deny")
      throw Error("定位已禁用，请指定城市");
    const pos = await system("location_current", {}, active);
    lat = pos.latitude!;
    lon = pos.longitude!;
  }
  if (!active() || !Number.isFinite(lat) || !Number.isFinite(lon))
    throw Error("无法确定查询地点");
  const data = await fetchJSON(
    "https://api.open-meteo.com/v1/forecast?latitude=" +
      lat.toFixed(2) +
      "&longitude=" +
      lon.toFixed(2) +
      "&timezone=auto&current=temperature_2m,weather_code,wind_speed_10m&daily=temperature_2m_max,temperature_2m_min,weather_code,precipitation_probability_max&forecast_days=" +
      (a.days ?? 3),
  );
  if (!data.daily || !data.current) throw Error("天气服务未返回结果");
  return {
    source: "Open-Meteo https://open-meteo.com/",
    place,
    timezone: data.timezone,
    now: data.current,
    units: data.current_units,
    daily: data.daily,
    dailyUnits: data.daily_units,
  };
}
async function scan(active: () => boolean) {
  const source = await new Promise<string>((resolve) =>
    Alert.alert(
      "识别二维码",
      "仅在本机解码，扫描后可预览内容。",
      [
        { text: "取消", style: "cancel", onPress: () => resolve("") },
        { text: "选择图片", onPress: () => resolve("library") },
        { text: "拍照扫码", onPress: () => resolve("camera") },
      ],
      { cancelable: false },
    ),
  );
  if (!source || !active()) throw Error("扫描已取消");
  const options: Picker.ImagePickerOptions = {
    mediaTypes: ["images"],
    quality: 1,
  };
  if (
    source === "camera" &&
    !(await Picker.requestCameraPermissionsAsync()).granted
  )
    throw Error("相机权限未开启");
  const result =
    source === "camera"
      ? await Picker.launchCameraAsync(options)
      : await Picker.launchImageLibraryAsync(options);
  if (result.canceled || !active()) throw Error("扫描已取消");
  const { path } = await native.page(result.assets[0].uri, 0);
  try {
    const text = await rpc<string>("decodeQR", path);
    if (!text) throw Error("未识别到二维码，请正对二维码拍摄");
    return { text };
  } finally {
    const file = new File("file://" + path);
    if (file.exists) file.delete();
  }
}
function appLink(url: string) {
  if (safeLink(url)) return url;
  const preset: Record<string, string[]> = {
    maps: ["https://maps.apple.com/", "geo:0,0"],
    calendar: [
      "calshow://",
      "content://com.android.calendar/time/" + Date.now(),
    ],
    music: ["music://", "https://music.youtube.com/"],
    photos: ["photos-redirect://", "content://media/external/images/media"],
  };
  const target = Object.hasOwn(preset, url)
    ? preset[url][Platform.OS === "ios" ? 0 : 1]
    : "";
  if (!target)
    throw Error("不支持此应用，请提供 HTTPS 链接或在授权中心配置快捷指令");
  return target;
}
async function launch(link: string) {
  try {
    await Linking.openURL(link);
    return { status: "已请求系统打开，未验证目标应用内的操作结果" };
  } catch {
    throw Error("系统未能打开链接，请检查应用是否已安装");
  }
}
export async function runPhone(
  name: PhoneName,
  a: PhoneInput,
  readOnly: boolean,
  active: () => boolean,
  confirm: Confirm,
  record: (s: Step) => void,
  local = false,
) {
  const [title, , write] = phoneTools[name];
  const policy = policyFor(name);
  if (policy === "deny" || (readOnly && write))
    return "错误：工具被禁用或处于只读模式";
  const live = () => active() && policyFor(name) !== "deny";
  try {
    if (!live() || AppState.currentState !== "active")
      throw Error("请在前台使用手机工具");
    const args = prepare(name, a);
    const when = [a.at, a.start, a.end]
      .filter(Boolean)
      .map((t) => t?.replace("T", " "))
      .join(" 至 ");
    const details = [
      a.title,
      a.note,
      when,
      a.place,
      a.query,
      a.destination,
      a.travel,
      a.city,
      a.url,
      a.name,
      a.kind,
    ]
      .filter(Boolean)
      .join("\n");
    let link = "";
    if (name === "open_app") link = appLink(a.url ?? "");
    if (name === "map_navigate") link = mapLink(Platform.OS, a);
    if (name === "shortcut_run") {
      const shortcut = shortcuts().find((s) => s.name === a.name);
      if (!shortcut) throw Error("未配置此快捷指令，请先到工具授权中心添加");
      link =
        Platform.OS === "ios"
          ? "shortcuts://run-shortcut?name=" + encodeURIComponent(shortcut.name)
          : shortcut.link;
      if (!safeLink(link, true)) throw Error("快捷指令链接无效");
    }
    if (
      (name === "map_search" || (name === "weather_query" && !a.city)) &&
      policyFor("location_current") === "deny"
    )
      throw Error("请先在授权中心启用定位");
    const notice =
      name === "weather_query"
        ? a.city
          ? "向 Open-Meteo 查询指定城市的天气"
          : "获取定位并将约 1 公里精度的坐标发送给 Open-Meteo"
        : name === "map_search"
          ? "使用定位和系统地图服务搜索附近地点"
          : name === "photo_search"
            ? "仅在本机显示最近 8 张匹配照片，向模型返回数量"
            : name === "shortcut_run"
              ? "请确认快捷指令及其可能执行的操作"
              : "";
    if (
      name !== "qr_scan" &&
      !(name === "weather_query" && a.city && policy === "allow")
    ) {
      if (
        !(await confirm(
          title + "？",
          [details, notice, link !== a.url ? link : ""]
            .filter(Boolean)
            .join("\n") || "仅允许本次访问，返回内容可先预览。",
        ))
      )
        throw Error("用户拒绝操作");
    }
    if (!live()) throw Error("操作已取消");
    let output: unknown;
    if (link) output = await launch(link);
    else if (name === "weather_query") output = await forecast(a, live);
    else {
      const result: Result =
        name === "qr_scan" ? await scan(live) : await system(name, args, live);
      if (result.photos) {
        const photos = result.photos
          .filter((n) => /^photo-[\w-]+\.jpg$/.test(n))
          .slice(0, 8);
        if (live() && photos.length)
          record({ label: "本机照片 · " + photos.length, photos });
        output = {
          count: photos.length,
          status: "仅在本机展示可读取的缩略图，未发送图片",
        };
      } else if (result.status) {
        if (["notification_send", "reminder_create"].includes(name))
          db.runSync(
            "INSERT INTO reminders VALUES(?,?,?,?)",
            randomUUID(),
            a.title!,
            Number(args.at),
            name,
          );
        output = result;
      } else {
        const items = result.events ?? result.contacts ?? result.places;
        const preview = items
          ? items
              .map((item) => Object.values(item).filter(Boolean).join(" · "))
              .join("\n")
          : (result.text ?? JSON.stringify(result));
        if (
          preview &&
          (!live() ||
            !(await confirm(
              local
                ? "将以下内容显示在本机会话中？"
                : "将以下内容发送给 MiniMax？",
              preview,
            )))
        )
          throw Error("用户未同意分享结果");
        output = preview ? { data: preview, source: title } : "没有匹配结果";
      }
    }
    logDevice(name, "已执行");
    return output;
  } catch (err) {
    const error = err instanceof Error ? err.message : "手机操作失败";
    logDevice(name, /拒绝|取消|未同意/.test(error) ? "已取消" : "未完成");
    return "错误：" + error;
  }
}
