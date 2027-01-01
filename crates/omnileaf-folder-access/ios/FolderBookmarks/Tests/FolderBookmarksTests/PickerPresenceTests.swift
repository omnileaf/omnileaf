import FolderBookmarks
import XCTest

final class PickerPresenceTests: XCTestCase {
  private let second = Int(Duration.seconds(1) / PickerPresence.lookInterval)

  private func looksUntilLost(
    _ presence: inout PickerPresence, isOnScreen: Bool, within looks: Int
  ) -> Int? {
    (1...looks).first { _ in presence.isLost(isOnScreen: isOnScreen) }
  }

  func testAPickerOnTheScreenIsNeverLost() {
    var presence = PickerPresence()

    XCTAssertNil(looksUntilLost(&presence, isOnScreen: true, within: 600 * second))
  }

  func testAPickerThatNeverOpenedIsLostWithinSeconds() throws {
    var presence = PickerPresence()

    let looks = try XCTUnwrap(looksUntilLost(&presence, isOnScreen: false, within: 3 * second))

    XCTAssertGreaterThan(looks, second)
  }

  func testAPickerThatSomethingElseClosedIsLost() {
    var presence = PickerPresence()
    XCTAssertNil(looksUntilLost(&presence, isOnScreen: true, within: 60 * second))

    XCTAssertNotNil(looksUntilLost(&presence, isOnScreen: false, within: 3 * second))
  }

  func testAPickerSeenAgainIsGivenTheWholeTimeAnew() {
    var presence = PickerPresence()
    for _ in 1...10 {
      XCTAssertNil(looksUntilLost(&presence, isOnScreen: false, within: second))
      XCTAssertFalse(presence.isLost(isOnScreen: true))
    }
  }
}
