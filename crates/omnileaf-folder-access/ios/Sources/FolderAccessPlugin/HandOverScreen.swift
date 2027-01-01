import FileHandOver
import Foundation
import UIKit
import UniformTypeIdentifiers

@MainActor
final class HandOverScreen: NSObject, UIDocumentPickerDelegate {
  private static var shown: HandOverScreen?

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
    over presenter: UIViewController, answer: @escaping (FileHandOver.Ending) -> Void
  ) {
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
    let shown = HandOverScreen(over: presenter, answer: answer)
    picker.delegate = shown
    shown.show(picker)
  }

  /// An iPad shows the sheet in a popover, which needs a place to stand.
  static func share(
    _ file: URL, over presenter: UIViewController,
    answer: @escaping (FileHandOver.Ending) -> Void
  ) {
    let shown = HandOverScreen(over: presenter, answer: answer)
    let offered = OfferedFile(file) { [weak shown] in shown?.choose() }
    let sheet = UIActivityViewController(activityItems: [offered], applicationActivities: nil)
    sheet.completionWithItemsHandler = { @Sendable [weak shown] activity, isCompleted, _, error in
      shown?.sheetReported(
        isCompleted: isCompleted, hasFailed: error != nil, cameFromAnApp: activity != nil)
    }
    if let popover = sheet.popoverPresentationController {
      let bounds = presenter.view.bounds
      popover.sourceView = presenter.view
      popover.sourceRect = CGRect(x: bounds.midX, y: bounds.midY, width: 0, height: 0)
      popover.permittedArrowDirections = []
    }
    shown.show(sheet)
  }

  nonisolated private func choose() {
    runOnMain { self.handOver.choose() }
  }

  nonisolated private func sheetReported(
    isCompleted: Bool, hasFailed: Bool, cameFromAnApp: Bool
  ) {
    runOnMain {
      self.handOver.sheetReported(
        isCompleted: isCompleted, hasFailed: hasFailed, cameFromAnApp: cameFromAnApp)
    }
  }

  static func close(evenIfChosen: Bool) {
    guard let shown else {
      return
    }
    shown.handOver.close(evenIfChosen: evenIfChosen, at: shown.presented)
  }

  /// UIKit can refuse to present and never says so, which only a look at the screen tells.
  private func show(_ screen: UIViewController) {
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
/// Answers on any thread, since Swift ends the app when iOS asks the main actor from another one.
final class OfferedFile: NSObject, UIActivityItemSource {
  private let file: URL
  private let chosen: @Sendable () -> Void

  nonisolated init(_ file: URL, chosen: @escaping @Sendable () -> Void) {
    self.file = file
    self.chosen = chosen
  }

  nonisolated func activityViewControllerPlaceholderItem(
    _ controller: UIActivityViewController
  ) -> Any {
    file
  }

  nonisolated func activityViewController(
    _ controller: UIActivityViewController,
    itemForActivityType activityType: UIActivity.ActivityType?
  ) -> Any? {
    if activityType != nil {
      chosen()
    }
    return activityType == .copyToPasteboard ? try? Data(contentsOf: file) : file
  }

  nonisolated func activityViewController(
    _ controller: UIActivityViewController,
    dataTypeIdentifierForActivityType activityType: UIActivity.ActivityType?
  ) -> String {
    UTType.png.identifier
  }
}
