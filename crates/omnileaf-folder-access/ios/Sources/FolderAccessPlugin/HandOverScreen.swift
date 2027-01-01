import FileHandOver
import Foundation
import UIKit
import UniformTypeIdentifiers

@MainActor
final class HandOverScreen: NSObject, UIDocumentPickerDelegate {
  private static var shown: HandOverScreen?

  private let screen: UIViewController
  private let presenter: UIViewController
  private let answer: (FileHandOver.Ending) -> Void
  private var handOver = FileHandOver()

  /// An app chosen in the share sheet can show a screen of its own in the sheet's place.
  private var presented: FileHandOver.Screen {
    guard let presented = presenter.presentedViewController else {
      return .gone
    }
    return presented.isBeingDismissed ? .leaving : .open
  }

  private init(
    _ screen: UIViewController, over presenter: UIViewController,
    answer: @escaping (FileHandOver.Ending) -> Void
  ) {
    self.screen = screen
    self.presenter = presenter
    self.answer = answer
  }

  /// Presents full screen so the picker can't be swiped away without an answer.
  static func askForPlace(
    of file: URL, over presenter: UIViewController,
    answer: @escaping (FileHandOver.Ending) -> Void
  ) {
    let picker = UIDocumentPickerViewController(forExporting: [file], asCopy: true)
    picker.modalPresentationStyle = .fullScreen
    let shown = HandOverScreen(picker, over: presenter, answer: answer)
    picker.delegate = shown
    shown.show()
  }

  /// An iPad shows the sheet in a popover, which needs a place to stand.
  static func share(
    _ file: URL, over presenter: UIViewController,
    answer: @escaping (FileHandOver.Ending) -> Void
  ) {
    let offered = OfferedFile(file)
    let sheet = UIActivityViewController(activityItems: [offered], applicationActivities: nil)
    let shown = HandOverScreen(sheet, over: presenter, answer: answer)
    offered.chosen = { [weak shown] in shown?.handOver.choose() }
    sheet.completionWithItemsHandler = { [weak shown] activity, isCompleted, _, error in
      shown?.handOver.sheetReported(
        isCompleted: isCompleted, hasFailed: error != nil, cameFromAnApp: activity != nil)
    }
    if let popover = sheet.popoverPresentationController {
      let bounds = presenter.view.bounds
      popover.sourceView = presenter.view
      popover.sourceRect = CGRect(x: bounds.midX, y: bounds.midY, width: 0, height: 0)
      popover.permittedArrowDirections = []
    }
    shown.show()
  }

  static func close(evenIfChosen: Bool) {
    guard let shown else {
      return
    }
    shown.handOver.close(evenIfChosen: evenIfChosen, at: shown.presented)
  }

  /// UIKit can refuse to present and never says so, which only a look at the screen tells.
  private func show() {
    guard Self.shown == nil else {
      answer(.failed)
      return
    }
    Self.shown = self
    presenter.present(screen, animated: true)
    Task {
      await watch()
    }
  }

  private func watch() async {
    while true {
      try? await Task.sleep(for: FileHandOver.lookInterval)
      switch handOver.look(at: presented) {
      case .wait:
        continue
      case .dismiss:
        presenter.dismiss(animated: true)
      case .answer(let ending):
        Self.shown = nil
        answer(ending)
        return
      }
    }
  }

  func documentPicker(_ controller: UIDocumentPickerViewController, didPickDocumentsAt urls: [URL])
  {
    handOver.report(urls.first.map { .saved(place: $0.path) } ?? .failed)
  }

  func documentPickerWasCancelled(_ controller: UIDocumentPickerViewController) {
    handOver.report(.cancelled)
  }
}

/// The share sheet names an activity only once one was chosen.
/// Copy gets the picture itself, since the clipboard outlives the file and could no longer read it.
@MainActor
final class OfferedFile: NSObject, @preconcurrency UIActivityItemSource {
  private let file: URL
  var chosen: () -> Void = {}

  init(_ file: URL) {
    self.file = file
  }

  func activityViewControllerPlaceholderItem(_ controller: UIActivityViewController) -> Any {
    file
  }

  func activityViewController(
    _ controller: UIActivityViewController,
    itemForActivityType activityType: UIActivity.ActivityType?
  ) -> Any? {
    if activityType != nil {
      chosen()
    }
    return activityType == .copyToPasteboard ? try? Data(contentsOf: file) : file
  }

  func activityViewController(
    _ controller: UIActivityViewController,
    dataTypeIdentifierForActivityType activityType: UIActivity.ActivityType?
  ) -> String {
    UTType.png.identifier
  }
}
