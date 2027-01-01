/// Keeps the one ending of a file on offer, since iOS can report several while its screen closes.
public struct FileHandOver: Sendable {
  public enum Ending: Equatable, Sendable {
    case saved(place: String)
    case shared
    case cancelled
    case closed
    case failed
  }

  private var isChosen = false
  private var isClosing = false
  public private(set) var isOver = false

  public init() {}

  public mutating func choose() {
    isChosen = true
  }

  /// Answers nil when the person only came back from an app, since the share sheet can still be open then.
  public mutating func ending(
    ofReport isCompleted: Bool, hasFailed: Bool, cameFromAnApp: Bool
  ) -> Ending? {
    if isCompleted {
      return .shared
    }
    if hasFailed {
      return .failed
    }
    isChosen = false
    return cameFromAnApp ? nil : .cancelled
  }

  /// Answers false for an app that was chosen and is still on the screen, unless `evenIfChosen`.
  public mutating func startClosing(evenIfChosen: Bool, isOnScreen: Bool) -> Bool {
    guard !isOver, !isClosing, evenIfChosen || !isChosen || !isOnScreen else {
      return false
    }
    isClosing = true
    return true
  }

  /// Answers nil after the first ending, and counts a file that was taken while the screen closed as taken.
  public mutating func end(with ending: Ending) -> Ending? {
    guard !isOver else {
      return nil
    }
    isOver = true
    return isClosing && ending == .cancelled ? .closed : ending
  }
}
