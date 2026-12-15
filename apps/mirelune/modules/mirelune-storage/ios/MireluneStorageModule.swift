import ExpoModulesCore
import UIKit
import UniformTypeIdentifiers

// Keep the original security-scoped URL until a bookmark has been made.
private final class FolderPicker: NSObject, UIDocumentPickerDelegate {
  var pending: Promise?

  func documentPickerWasCancelled(_ controller: UIDocumentPickerViewController) {
    pending?.resolve(nil)
    pending = nil
  }

  func documentPicker(_ controller: UIDocumentPickerViewController, didPickDocumentsAt urls: [URL]) {
    defer { pending = nil }
    guard let url = urls.first, url.startAccessingSecurityScopedResource() else {
      pending?.reject("ERR_FOLDER", "The folder is unavailable.")
      return
    }
    defer { url.stopAccessingSecurityScopedResource() }
    do {
      let data = try url.bookmarkData(options: .minimalBookmark, includingResourceValuesForKeys: nil, relativeTo: nil)
      let token = UUID().uuidString
      UserDefaults.standard.set(data, forKey: "MireluneFolder." + token)
      pending?.resolve(["token": token, "label": url.lastPathComponent])
    } catch {
      pending?.reject(error)
    }
  }
}

public final class MireluneStorageModule: Module {
  private let picker = FolderPicker()
  private let lock = NSLock()
  private var folders = [String: URL]()

  // Playback may use songs from several previously selected locations.
  deinit {
    for url in folders.values { url.stopAccessingSecurityScopedResource() }
  }

  private func directory(_ token: String?) throws -> URL {
    guard let token else {
      let documents = try FileManager.default.url(for: .documentDirectory, in: .userDomainMask, appropriateFor: nil, create: true)
      return documents.appendingPathComponent("Downloads", isDirectory: true)
    }
    lock.lock()
    defer { lock.unlock() }
    if let folder = folders[token] { return folder }
    let key = "MireluneFolder." + token
    guard let data = UserDefaults.standard.data(forKey: key) else {
      throw CocoaError(.fileReadNoPermission)
    }
    var stale = false
    let folder = try URL(resolvingBookmarkData: data, options: .withoutUI, relativeTo: nil, bookmarkDataIsStale: &stale)
    guard folder.startAccessingSecurityScopedResource() else {
      throw CocoaError(.fileReadNoPermission)
    }
    if stale, let updated = try? folder.bookmarkData(options: .minimalBookmark, includingResourceValuesForKeys: nil, relativeTo: nil) {
      UserDefaults.standard.set(updated, forKey: key)
    }
    folders[token] = folder
    return folder
  }

  public func definition() -> ModuleDefinition {
    Name("MireluneStorage")

    AsyncFunction("remove") { (original: String, name: String, token: String?, bytes: Double) throws in
      let dir = try self.directory(token)
      let file = dir.appendingPathComponent(name)
      let info = try file.resourceValues(forKeys: [.isRegularFileKey, .isSymbolicLinkKey, .fileSizeKey])
      guard file.absoluteString == original, file.lastPathComponent == name,
            info.isRegularFile == true, info.isSymbolicLink != true, info.fileSize == Int(bytes) else {
        throw CocoaError(.fileWriteNoPermission)
      }
      try FileManager.default.removeItem(at: file)
    }

    AsyncFunction("pickFolder") { (promise: Promise) in
      guard let parent = self.appContext?.utilities?.currentViewController(), self.picker.pending == nil else {
        promise.reject("ERR_PICKER", "Could not open the folder picker.")
        return
      }
      self.picker.pending = promise
      let controller = UIDocumentPickerViewController(forOpeningContentTypes: [.folder], asCopy: false)
      controller.delegate = self.picker
      parent.present(controller, animated: true)
    }.runOnQueue(.main)

    Function("restore") { (_: String, name: String, token: String?) throws -> String? in
      let file = try self.directory(token).appendingPathComponent(name)
      return FileManager.default.isReadableFile(atPath: file.path) ? file.absoluteString : nil
    }

    AsyncFunction("save") { (source: URL, name: String, token: String?) throws -> [String: String] in
      let manager = FileManager.default
      let directory = try self.directory(token)
      if token == nil { try manager.createDirectory(at: directory, withIntermediateDirectories: true) }
      guard source.isFileURL, (name as NSString).lastPathComponent == name else {
        throw CocoaError(.fileWriteInvalidFileName)
      }
      let base = directory.appendingPathComponent(name)
      var target = base
      var suffix = 1
      while manager.fileExists(atPath: target.path) {
        target = directory.appendingPathComponent("\(base.deletingPathExtension().lastPathComponent) (\(suffix)).\(base.pathExtension)")
        suffix += 1
      }
      try manager.copyItem(at: source, to: target)
      return ["uri": target.absoluteString, "name": target.lastPathComponent]
    }
  }
}
