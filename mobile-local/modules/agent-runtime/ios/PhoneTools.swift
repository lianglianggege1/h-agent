import Contacts
import CoreLocation
import EventKit
import Foundation
import MapKit
import Photos
import UIKit
import UserNotifications

private struct DeviceError: LocalizedError {
  let errorDescription: String?
  init(_ text: String) { errorDescription = text }
}

@MainActor
private final class Fix: NSObject, @preconcurrency CLLocationManagerDelegate {
  private let manager = CLLocationManager()
  private var continuation: CheckedContinuation<CLLocation, Error>?
  func read() async throws -> CLLocation {
    try await withCheckedThrowingContinuation { waiter in
      continuation = waiter
      manager.delegate = self
      manager.desiredAccuracy = kCLLocationAccuracyHundredMeters
      locationManagerDidChangeAuthorization(manager)
      DispatchQueue.main.asyncAfter(deadline: .now() + 35) { [self] in
        finish(.failure(DeviceError("定位超时，请检查定位服务")))
      }
    }
  }
  private func finish(_ result: Result<CLLocation, Error>) {
    manager.delegate = nil
    manager.stopUpdatingLocation()
    continuation?.resume(with: result)
    continuation = nil
  }
  func locationManagerDidChangeAuthorization(_ manager: CLLocationManager) {
    switch manager.authorizationStatus {
    case .notDetermined: manager.requestWhenInUseAuthorization()
    case .authorizedAlways, .authorizedWhenInUse: manager.requestLocation()
    default: finish(.failure(DeviceError("定位权限未开启")))
    }
  }
  func locationManager(_ manager: CLLocationManager, didUpdateLocations locations: [CLLocation]) {
    if let last = locations.last { finish(.success(last)) }
  }
  func locationManager(_ manager: CLLocationManager, didFailWithError error: Error) {
    finish(.failure(DeviceError("无法定位，请检查系统定位设置")))
  }
}

private final class ForegroundNotifications: NSObject, UNUserNotificationCenterDelegate {
  static let shared = ForegroundNotifications()
  func userNotificationCenter(
    _ center: UNUserNotificationCenter, willPresent notification: UNNotification,
    withCompletionHandler completionHandler: @escaping (UNNotificationPresentationOptions) -> Void
  ) {
    completionHandler([.banner, .list, .sound])
  }
}

enum PhoneTools {
  static func configureNotifications() {
    let center = UNUserNotificationCenter.current()
    if center.delegate == nil { center.delegate = ForegroundNotifications.shared }
  }
  typealias Fields = [String: Any]
  static func perform(_ action: String, _ json: String) async -> String {
    do {
      guard let args = try JSONSerialization.jsonObject(with: Data(json.utf8)) as? Fields else {
        throw DeviceError("参数错误")
      }
      let result = try await run(action, args)
      return String(decoding: try JSONSerialization.data(withJSONObject: result), as: UTF8.self)
    } catch {
      let reason = (error as? DeviceError)?.errorDescription ?? "系统操作未完成，请检查权限与系统设置"
      let payload = try? JSONSerialization.data(withJSONObject: ["error": reason])
      return String(decoding: payload ?? Data("{}".utf8), as: UTF8.self)
    }
  }
  private static func date(_ a: Fields, _ key: String) throws -> Date {
    guard let time = a[key] as? NSNumber else { throw DeviceError("需要有效时间") }
    return Date(timeIntervalSince1970: time.doubleValue / 1000)
  }
  private static func run(_ op: String, _ a: Fields) async throws -> Fields {
    let title = a["title"] as? String ?? ""
    let query = a["query"] as? String ?? ""
    let note = a["note"] as? String ?? ""
    switch op {
    case "calendar_create", "calendar_search", "reminder_create":
      let store = EKEventStore()
      let reminder = op == "reminder_create"
      let allowed: Bool
      if #available(iOS 17.0, *) {
        if reminder {
          allowed = try await store.requestFullAccessToReminders()
        } else if op == "calendar_create" {
          allowed = try await store.requestWriteOnlyAccessToEvents()
        } else {
          allowed = try await store.requestFullAccessToEvents()
        }
      } else {
        allowed = try await store.requestAccess(to: reminder ? .reminder : .event)
      }
      guard allowed else { throw DeviceError("请在系统设置中授权日历或提醒事项") }
      if reminder {
        let due = try date(a, "at")
        guard due > Date(), let list = store.defaultCalendarForNewReminders() else {
          throw DeviceError("请检查提醒时间和默认提醒列表")
        }
        let item = EKReminder(eventStore: store)
        item.calendar = list
        item.title = title
        item.notes = note
        item.dueDateComponents = Calendar.current.dateComponents(
          [.year, .month, .day, .hour, .minute, .second, .timeZone], from: due)
        item.addAlarm(EKAlarm(absoluteDate: due))
        try store.save(item, commit: true)
        return ["status": "已添加到系统提醒事项"]
      }
      let start = try date(a, "start")
      let end = try date(a, "end")
      guard start < end else { throw DeviceError("结束时间必须晚于开始时间") }
      if op == "calendar_create" {
        let event = EKEvent(eventStore: store)
        guard let calendar = store.defaultCalendarForNewEvents else {
          throw DeviceError("没有可写的默认日历")
        }
        event.calendar = calendar
        event.title = title
        event.startDate = start
        event.endDate = end
        event.location = a["place"] as? String
        event.notes = note
        try store.save(event, span: .thisEvent, commit: true)
        return ["status": "已添加到系统日历"]
      }
      let predicate = store.predicateForEvents(withStart: start, end: end, calendars: nil)
      let entries = store.events(matching: predicate).filter {
        query.isEmpty || ($0.title ?? "").localizedCaseInsensitiveContains(query)
      }.sorted { $0.startDate < $1.startDate }.prefix(20)
      let fmt = ISO8601DateFormatter()
      fmt.timeZone = .current
      return [
        "events": entries.map { e in
          [
            "title": e.title ?? "", "start": fmt.string(from: e.startDate),
            "end": fmt.string(from: e.endDate), "place": e.location ?? "",
          ]
        }
      ]
    case "contacts_search":
      let store = CNContactStore()
      guard !query.isEmpty, try await store.requestAccess(for: .contacts) else {
        throw DeviceError("未授权访问联系人")
      }
      let matches = try store.unifiedContacts(
        matching: CNContact.predicateForContacts(matchingName: query),
        keysToFetch: [
          CNContactFormatter.descriptorForRequiredKeys(for: .fullName),
          CNContactPhoneNumbersKey as CNKeyDescriptor,
        ])
      return [
        "contacts": matches.prefix(5).map { person in
          [
            "name": CNContactFormatter.string(from: person, style: .fullName) ?? "",
            "phone": person.phoneNumbers.first?.value.stringValue ?? "",
          ]
        }
      ]
    case "location_current", "map_search":
      let fix = try await Fix().read()
      let pos = fix.coordinate
      if op == "location_current" {
        return [
          "latitude": pos.latitude, "longitude": pos.longitude,
          "accuracyMeters": fix.horizontalAccuracy,
        ]
      }
      let request = MKLocalSearch.Request()
      request.naturalLanguageQuery = query
      request.region = MKCoordinateRegion(
        center: pos, latitudinalMeters: 5000, longitudinalMeters: 5000)
      let response = try await MKLocalSearch(request: request).start()
      return [
        "places": response.mapItems.prefix(8).map { item -> Fields in
          let c = item.placemark.coordinate
          return [
            "name": item.name ?? "", "address": item.placemark.title ?? "", "latitude": c.latitude,
            "longitude": c.longitude,
          ]
        }
      ]
    case "clipboard_read":
      let value = await MainActor.run { UIPasteboard.general.string }
      guard let value else { throw DeviceError("没有可读取的剪贴板文本") }
      return ["text": String(value.prefix(1500))]
    case "notification_send":
      let center = UNUserNotificationCenter.current()
      guard try await center.requestAuthorization(options: [.alert, .sound]) else {
        throw DeviceError("未开启系统通知权限")
      }
      let content = UNMutableNotificationContent()
      content.title = title
      content.body = note
      content.sound = .default
      let when = try date(a, "at")
      let trigger = UNTimeIntervalNotificationTrigger(
        timeInterval: max(1, when.timeIntervalSinceNow), repeats: false)
      try await center.add(
        UNNotificationRequest(identifier: UUID().uuidString, content: content, trigger: trigger))
      return ["status": "已提交通知至系统"]
    case "photo_search":
      let access = await PHPhotoLibrary.requestAuthorization(for: .readWrite)
      guard access == .authorized || access == .limited else { throw DeviceError("请先授权访问所选照片") }
      let options = PHFetchOptions()
      options.sortDescriptors = [NSSortDescriptor(key: "creationDate", ascending: false)]
      let from = try date(a, "start")
      let to = try date(a, "end")
      options.predicate = NSPredicate(
        format: "creationDate >= %@ AND creationDate < %@", from as NSDate, to as NSDate)
      let assets = PHAsset.fetchAssets(with: .image, options: options)
      let kind = a["kind"] as? String
      return await Task.detached(priority: .userInitiated) { () -> Fields in
        let request = PHImageRequestOptions()
        request.isSynchronous = true
        request.isNetworkAccessAllowed = false
        request.deliveryMode = .fastFormat
        var photos = [String]()
        assets.enumerateObjects { asset, _, stop in
          if kind == "screenshots" && !asset.mediaSubtypes.contains(.photoScreenshot) { return }
          if kind == "favorites" && !asset.isFavorite { return }
          PHImageManager.default().requestImage(
            for: asset, targetSize: CGSize(width: 400, height: 400), contentMode: .aspectFit,
            options: request
          ) { image, _ in
            guard let bytes = image?.jpegData(compressionQuality: 0.78) else { return }
            let dest = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask)[0].appendingPathComponent(
              "photo-" + UUID().uuidString + ".jpg")
            if (try? bytes.write(to: dest)) != nil { photos.append(dest.lastPathComponent) }
          }
          if photos.count >= 8 { stop.pointee = true }
        }
        return ["photos": photos]
      }.value
    default: throw DeviceError("此设备不支持该操作")
    }
  }
}
