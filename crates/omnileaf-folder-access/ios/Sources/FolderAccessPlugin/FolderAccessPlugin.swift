import FileHandOver
import FolderBookmarks
import Foundation
@preconcurrency import Tauri
import UIKit
import UniformTypeIdentifiers
import os

private let logger = Logger(subsystem: "app.omnileaf", category: "folder-access")

struct ReopenArgs: Decodable {
  let bookmark: [UInt8]
}

struct PickedFolder: Encodable {
  let path: String
  let bookmark: [UInt8]
}

struct ReopenedFolder: Encodable {
  let path: String
  let refreshed: [UInt8]?
}

struct FileArgs: Decodable {
  let path: String
}

struct ClosingArgs: Decodable {
  let evenIfChosen: Bool
}

struct HandedOver: Encodable {
  let ending: String
  let place: String?

  init(_ ending: FileHandOver.Ending) {
    place = if case .saved(let place) = ending { place } else { nil }
    self.ending =
      switch ending {
      case .saved: "saved"
      case .shared: "shared"
      case .cancelled: "cancelled"
      case .closed: "closed"
      case .failed: "failed"
      }
  }
}

final class FolderAccessPlugin: Plugin {
  private let bookmarks = FolderBookmarks()

  @objc public func pickFolder(_ invoke: Invoke) {
    let bookmarks = self.bookmarks
    let manager = self.manager
    DispatchQueue.main.async {
      guard let presenter = manager.viewController else {
        invoke.reject("There's no screen to show the folder picker on.")
        return
      }
      let isShown = FolderPicker.show(from: presenter) { picked in
        guard let picked else {
          invoke.resolve()
          return
        }
        DispatchQueue.global(qos: .userInitiated).async {
          do {
            let folder = try bookmarks.bookmark(for: picked)
            invoke.resolve(PickedFolder(path: folder.path, bookmark: Array(folder.bookmark)))
          } catch {
            logger.error(
              "bookmark a picked folder: \(error.localizedDescription, privacy: .public)")
            invoke.reject(error.localizedDescription)
          }
        }
      }
      if !isShown {
        invoke.reject("The folder picker is already open.")
      }
    }
  }

  @objc public func restoreAccess(_ invoke: Invoke) {
    do {
      let args = try invoke.parseArgs(ReopenArgs.self)
      let folder = try bookmarks.resolve(Data(args.bookmark))
      invoke.resolve(
        ReopenedFolder(path: folder.path, refreshed: folder.refreshedBookmark.map { Array($0) }))
    } catch {
      logger.error("reopen a bookmarked folder: \(error.localizedDescription, privacy: .public)")
      invoke.reject(error.localizedDescription)
    }
  }

  @objc public func exportFile(_ invoke: Invoke) {
    handOver(invoke) { file, presenter, answer in
      HandOverScreen.askForPlace(of: file, over: presenter, answer: answer)
    }
  }

  @objc public func shareFile(_ invoke: Invoke) {
    handOver(invoke) { file, presenter, answer in
      HandOverScreen.share(file, over: presenter, answer: answer)
    }
  }

  @objc public func closeHandOver(_ invoke: Invoke) {
    do {
      let args = try invoke.parseArgs(ClosingArgs.self)
      DispatchQueue.main.async {
        HandOverScreen.close(evenIfChosen: args.evenIfChosen)
        invoke.resolve()
      }
    } catch {
      invoke.reject(error.localizedDescription)
    }
  }

  private func handOver(
    _ invoke: Invoke,
    on show:
      @escaping @MainActor @Sendable (
        URL, UIViewController, @escaping (FileHandOver.Ending) -> Void
      ) -> Void
  ) {
    do {
      let file = URL(fileURLWithPath: try invoke.parseArgs(FileArgs.self).path)
      let manager = self.manager
      DispatchQueue.main.async {
        guard let root = manager.viewController,
          FileManager.default.fileExists(atPath: file.path)
        else {
          invoke.resolve(HandedOver(.failed))
          return
        }
        show(file, root.topmostPresented) { ending in
          invoke.resolve(HandedOver(ending))
        }
      }
    } catch {
      invoke.reject(error.localizedDescription)
    }
  }
}

/// Presents full screen so the picker can't be swiped away without an answer.
@MainActor
final class FolderPicker: NSObject, UIDocumentPickerDelegate {
  private static var shown: FolderPicker?
  private let picker: UIDocumentPickerViewController
  private let finish: (URL?) -> Void

  private init(_ picker: UIDocumentPickerViewController, finish: @escaping (URL?) -> Void) {
    self.picker = picker
    self.finish = finish
    super.init()
    Task {
      await answerOnceLost()
    }
  }

  static func show(from root: UIViewController, finish: @escaping (URL?) -> Void) -> Bool {
    guard shown == nil else {
      return false
    }
    let picker = UIDocumentPickerViewController(forOpeningContentTypes: [.folder], asCopy: false)
    picker.allowsMultipleSelection = false
    picker.modalPresentationStyle = .fullScreen
    let delegate = FolderPicker(picker, finish: finish)
    picker.delegate = delegate
    shown = delegate
    root.topmostPresented.present(picker, animated: true)
    return true
  }

  func documentPicker(_ controller: UIDocumentPickerViewController, didPickDocumentsAt urls: [URL])
  {
    end(with: urls.first)
  }

  func documentPickerWasCancelled(_ controller: UIDocumentPickerViewController) {
    end(with: nil)
  }

  /// UIKit can refuse to open the picker, and says nothing when something else closes it.
  private func answerOnceLost() async {
    var presence = PickerPresence()
    while Self.shown === self {
      try? await Task.sleep(for: PickerPresence.lookInterval)
      if presence.isLost(isOnScreen: picker.presentingViewController != nil) {
        end(with: nil)
      }
    }
  }

  private func end(with picked: URL?) {
    guard Self.shown === self else {
      return
    }
    Self.shown = nil
    finish(picked)
  }
}

@_cdecl("init_plugin_folder_access")
func initPlugin() -> Plugin {
  return FolderAccessPlugin()
}
