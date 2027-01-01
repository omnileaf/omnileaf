/// Keeps the one ending of a file on offer, since iOS can report several while its screen closes.
/// Whoever shows the screen looks at it every `lookInterval` and does what each look answers.
public struct FileHandOver: Sendable {
  public enum Ending: Equatable, Sendable {
    case saved(place: String)
    case shared
    case cancelled
    case closed
    case failed

    fileprivate var isTaken: Bool {
      switch self {
      case .saved, .shared: true
      case .cancelled, .closed, .failed: false
      }
    }
  }

  public enum Screen: Sendable {
    case open
    case leaving
    case gone
  }

  public enum Step: Equatable, Sendable {
    case wait
    case dismiss
    case answer(Ending)
  }

  public static let lookInterval = Duration.milliseconds(100)
  /// How long iOS can take to say that the file was taken, from the tap that took it.
  private static let reportsWithin = looks(in: .seconds(1))
  /// How long a screen can take to open, or to leave.
  private static let movesWithin = looks(in: .seconds(5))
  /// How long to listen once the app has closed the screen, since iOS can still be copying the file.
  private static let listensFor = looks(in: .seconds(10))

  private var ending: Ending?
  private var hasOpened = false
  private var isChosen = false
  private var isBackFromAnApp = false
  private var isClosing = false
  private var hasLeft = false
  private var looks = 0

  public init() {}

  private static func looks(in time: Duration) -> Int {
    Int(time / lookInterval)
  }

  public mutating func choose() {
    isChosen = true
    isBackFromAnApp = false
  }

  /// Counts a file that was taken over anything heard before, for as long as nothing was answered.
  public mutating func report(_ heard: Ending) {
    if let ending, ending.isTaken || !heard.isTaken {
      return
    }
    ending = isClosing && heard == .cancelled ? .closed : heard
    looks = 0
  }

  /// The share sheet can still be open when the person only came back from an app.
  public mutating func sheetReported(isCompleted: Bool, hasFailed: Bool, cameFromAnApp: Bool) {
    if isCompleted {
      report(.shared)
    } else if hasFailed {
      report(.failed)
    } else if cameFromAnApp {
      isChosen = false
      isBackFromAnApp = true
      looks = isClosing ? looks : 0
    } else {
      report(.cancelled)
    }
  }

  /// Leaves an app that was chosen and is still on the screen open, unless `evenIfChosen`.
  public mutating func close(evenIfChosen: Bool, at screen: Screen) {
    guard ending == nil, !isClosing, evenIfChosen || !isChosen || screen != .open else {
      return
    }
    isClosing = true
    looks = 0
  }

  /// Answers only once the screen has gone, since iOS opens no other one before that.
  /// What opens after the app has closed the screen is another one, which is left alone.
  public mutating func look(at shown: Screen) -> Step {
    looks += 1
    hasLeft = hasLeft || (isClosing && looks >= Self.reportsWithin && shown == .gone)
    let screen = hasLeft ? .gone : shown
    hasOpened = hasOpened || screen == .open
    if let ending {
      if screen == .gone || looks >= Self.movesWithin {
        return .answer(ending)
      }
      return screen == .open ? .dismiss : .wait
    }
    if !hasOpened {
      if looks >= Self.movesWithin {
        report(.failed)
      }
    } else if isClosing {
      if looks >= Self.reportsWithin + Self.listensFor {
        report(.closed)
      } else if looks >= Self.reportsWithin, screen == .open {
        return .dismiss
      }
    } else if isBackFromAnApp, looks >= Self.reportsWithin, screen == .gone {
      report(.cancelled)
    }
    return .wait
  }
}
