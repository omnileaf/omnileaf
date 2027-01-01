import FileHandOver
import Foundation
import UIKit

@MainActor
final class HandOverScreen: NSObject, UIDocumentPickerDelegate {
  private static var shown: HandOverScreen?
  /// How long iOS can take to say that the file was taken, from the tap that took it.
  private static let lateAnswer = Duration.seconds(1)

  private let screen: UIViewController
  private let presenter: UIViewController
  private let answer: (FileHandOver.Ending) -> Void
  private var handOver = FileHandOver()

  private var isOnScreen: Bool {
    presenter.presentedViewController != nil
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
      shown?.sheetReported(isCompleted, hasFailed: error != nil, cameFromAnApp: activity != nil)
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
    shown?.close(evenIfChosen: evenIfChosen)
  }

  private func show() {
    guard Self.shown == nil else {
      answer(.failed)
      return
    }
    Self.shown = self
    presenter.present(screen, animated: true)
  }

  /// Stays a moment first, since iOS need not answer for a screen that was closed while it was still copying the file.
  private func close(evenIfChosen: Bool) {
    guard handOver.startClosing(evenIfChosen: evenIfChosen, isOnScreen: isOnScreen) else {
      return
    }
    Task {
      try? await Task.sleep(for: Self.lateAnswer)
      if handOver.isOver {
        return
      }
      leave()
      try? await Task.sleep(for: Self.lateAnswer)
      end(with: .closed)
    }
  }

  func documentPicker(_ controller: UIDocumentPickerViewController, didPickDocumentsAt urls: [URL])
  {
    end(with: urls.first.map { .saved(place: $0.path) } ?? .failed)
  }

  func documentPickerWasCancelled(_ controller: UIDocumentPickerViewController) {
    end(with: .cancelled)
  }

  private func sheetReported(_ isCompleted: Bool, hasFailed: Bool, cameFromAnApp: Bool) {
    let ending = handOver.ending(
      ofReport: isCompleted, hasFailed: hasFailed, cameFromAnApp: cameFromAnApp)
    if let ending {
      end(with: ending)
      return
    }
    Task {
      try? await Task.sleep(for: Self.lateAnswer)
      if !isOnScreen {
        end(with: .cancelled)
      }
    }
  }

  private func end(with ending: FileHandOver.Ending) {
    guard let ending = handOver.end(with: ending) else {
      return
    }
    Self.shown = nil
    leave()
    answer(ending)
  }

  private func leave() {
    if let presented = presenter.presentedViewController, !presented.isBeingDismissed {
      presenter.dismiss(animated: true)
    }
  }
}

/// The share sheet names an activity only once one was chosen.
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
    return file
  }
}
