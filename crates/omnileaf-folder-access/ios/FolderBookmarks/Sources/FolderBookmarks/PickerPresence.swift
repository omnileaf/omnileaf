/// Tells when a folder picker has left the screen without an answer, which iOS reports to nobody.
public struct PickerPresence: Sendable {
  public static let lookInterval = Duration.milliseconds(250)
  /// How long iOS can take to answer for a picker that has just closed.
  private static let answersWithin = Int(Duration.seconds(2) / lookInterval)

  private var looksWithoutIt = 0

  public init() {}

  public mutating func isLost(isOnScreen: Bool) -> Bool {
    looksWithoutIt = isOnScreen ? 0 : looksWithoutIt + 1
    return looksWithoutIt >= Self.answersWithin
  }
}
