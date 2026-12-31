import Foundation
import UIKit
import PDFKit
import ImageIO
import ExpoModulesCore

// One Node environment per process. Fast Refresh replaces the event sink only.
private final class Runtime {
  static let shared = Runtime()
  let output = DispatchQueue(label: "local.hagent.node.output")
  private var writer: FileHandle?
  private var sink: ((String) -> Void)?
  func start(_ onLine: @escaping (String) -> Void) throws {
    try output.sync {
      sink = onLine
      if writer != nil { return }
      guard let entry = Bundle.main.path(forResource: "runtime", ofType: "cjs") else {
        throw NSError(domain: "AgentRuntime", code: 1, userInfo: [NSLocalizedDescriptionKey:"缺少 Node 资源"])
      }
      var fds = [Int32](repeating: -1, count: 2)
      guard socketpair(AF_UNIX, SOCK_STREAM, 0, &fds) == 0 else {
        throw POSIXError(.EIO)
      }
      var enabled: Int32 = 1
      setsockopt(fds[0], SOL_SOCKET, SO_NOSIGPIPE, &enabled, 4)
      let reader = FileHandle(fileDescriptor: fds[0], closeOnDealloc: true)
      writer = reader
      DispatchQueue.global(qos: .userInitiated).async {
        var pending = Data()
        // FileHandle.read(upToCount:) can wait for a full buffer on Darwin.
        // recv returns immediately when a short event reaches the socket.
        var buffer = [UInt8](repeating: 0, count: 65536)
        while true {
          let count = Darwin.recv(reader.fileDescriptor, &buffer, 65536, 0)
          if count < 0 && errno == EINTR { continue }
          if count <= 0 { break }
          pending.append(contentsOf: buffer.prefix(count))
          while let lf = pending.firstIndex(of: 10) {
            let line = String(decoding: pending[..<lf], as: UTF8.self)
            pending.removeSubrange(...lf)
            self.output.async { self.sink?(line) }
          }
        }
        self.output.async { self.sink?("{\"type\":\"exit\"}") }
      }
      let nodeFD = fds[1]
      let worker = Thread { LocalNode.run(entry, descriptor: nodeFD) }
      worker.name = "HAgentNode"
      worker.stackSize = 8 * 1024 * 1024
      worker.start()
    }
  }
  func send(_ line: String) throws {
    try output.sync {
      guard let writer else { throw POSIXError(.ENOTCONN) }
      try writer.write(contentsOf: Data((line + "\n").utf8))
    }
  }
}

public class AgentRuntimeModule: Module {
  public func definition() -> ModuleDefinition {
    Name("AgentRuntime")
    Events("onMessage")
    OnCreate { PhoneTools.configureNotifications() }
    AsyncFunction("billDirectory") { () -> String in
      let manager = FileManager.default
      var dir = try manager.url(for: .applicationSupportDirectory, in: .userDomainMask,
        appropriateFor: nil, create: true).appendingPathComponent("Bills", isDirectory: true)
      try manager.createDirectory(at: dir, withIntermediateDirectories: true)
      try manager.setAttributes([.protectionKey: FileProtectionType.complete], ofItemAtPath: dir.path)
      var flags = URLResourceValues()
      flags.isExcludedFromBackup = true
      try dir.setResourceValues(flags)
      return dir.absoluteString
    }
    AsyncFunction("modelDirectory") { () -> String in
      let manager = FileManager.default
      var dir = try manager.url(for: .applicationSupportDirectory, in: .userDomainMask,
        appropriateFor: nil, create: true).appendingPathComponent("Models", isDirectory: true)
      try manager.createDirectory(at: dir, withIntermediateDirectories: true)
      var flags = URLResourceValues()
      flags.isExcludedFromBackup = true
      try dir.setResourceValues(flags)
      return dir.path
    }
    AsyncFunction("device") { (action: String, json: String) async -> String in
      return await PhoneTools.perform(action, json)
    }
    AsyncFunction("page") { (uri: String, index: Int) -> [String: Any] in
      guard let url = URL(string: uri), url.isFileURL,
        url.resolvingSymlinksInPath().path.hasPrefix(URL(fileURLWithPath: NSHomeDirectory()).resolvingSymlinksInPath().path + "/")
      else { throw POSIXError(.EPERM) }
      let pdf = url.pathExtension.lowercased() == "pdf" ? PDFDocument(url: url) : nil
      let page = pdf?.page(at: index)
      let image: UIImage
      if let page {
        image = page.thumbnail(of: CGSize(width: 1850, height: 1850), for: .mediaBox)
      } else if index == 0, let source = CGImageSourceCreateWithURL(url as CFURL, nil),
        let cg = CGImageSourceCreateThumbnailAtIndex(source, 0, [
          kCGImageSourceCreateThumbnailFromImageAlways:true,
          kCGImageSourceCreateThumbnailWithTransform:true,
          kCGImageSourceThumbnailMaxPixelSize:1850
        ] as CFDictionary) {
        image = UIImage(cgImage:cg)
      } else { throw POSIXError(.EINVAL) }
      let target = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString + ".png")
      guard let png = image.pngData() else { throw POSIXError(.EIO) }
      try png.write(to:target)
      return ["path":target.path, "count":pdf?.pageCount ?? 1]
    }
    AsyncFunction("start") {
      try Runtime.shared.start { [weak self] line in self?.sendEvent("onMessage", ["line": line]) }
    }
    AsyncFunction("post") { (line: String) in try Runtime.shared.send(line) }
  }
}
