import FileHandOver
import XCTest

final class FileHandOverTests: XCTestCase {
  private let saved = FileHandOver.Ending.saved(place: "/Comics/Panel.png")

  func testEndsOnceWithTheFirstThingHeard() {
    var handOver = FileHandOver()

    XCTAssertFalse(handOver.isOver)
    XCTAssertEqual(handOver.end(with: saved), saved)
    XCTAssertTrue(handOver.isOver)
    XCTAssertNil(handOver.end(with: .cancelled))
    XCTAssertNil(handOver.end(with: .closed))
  }

  func testAFileTakenWhileTheScreenClosesCountsAsTaken() {
    for taken in [saved, .shared] {
      var handOver = FileHandOver()

      XCTAssertTrue(handOver.startClosing(evenIfChosen: true, isOnScreen: true))

      XCTAssertEqual(handOver.end(with: taken), taken)
      XCTAssertNil(handOver.end(with: .closed))
    }
  }

  func testAScreenTheAppClosedIsNotOneThePersonCancelled() {
    var handOver = FileHandOver()

    XCTAssertTrue(handOver.startClosing(evenIfChosen: false, isOnScreen: true))

    XCTAssertEqual(handOver.end(with: .cancelled), .closed)
  }

  func testClosesOnlyOnceAndNeverAfterTheEnd() {
    var handOver = FileHandOver()
    XCTAssertTrue(handOver.startClosing(evenIfChosen: false, isOnScreen: true))
    XCTAssertFalse(handOver.startClosing(evenIfChosen: true, isOnScreen: true))

    var ended = FileHandOver()
    XCTAssertEqual(ended.end(with: .shared), .shared)
    XCTAssertFalse(ended.startClosing(evenIfChosen: true, isOnScreen: true))
  }

  func testAChosenAppStaysOpenWhileItIsOnTheScreenUnlessItMustClose() {
    var chosen = FileHandOver()
    chosen.choose()

    XCTAssertFalse(chosen.startClosing(evenIfChosen: false, isOnScreen: true))
    XCTAssertTrue(chosen.startClosing(evenIfChosen: true, isOnScreen: true))

    var gone = FileHandOver()
    gone.choose()
    XCTAssertTrue(gone.startClosing(evenIfChosen: false, isOnScreen: false))
  }

  func testAFinishedShareIsSharedEvenWithAnErrorBesideIt() {
    var handOver = FileHandOver()

    XCTAssertEqual(
      handOver.ending(ofReport: true, hasFailed: true, cameFromAnApp: true), .shared)
  }

  func testAShareThatFailedIsNotCancelled() {
    var handOver = FileHandOver()

    XCTAssertEqual(
      handOver.ending(ofReport: false, hasFailed: true, cameFromAnApp: true), .failed)
  }

  func testLeavingTheSheetCancels() {
    var handOver = FileHandOver()

    XCTAssertEqual(
      handOver.ending(ofReport: false, hasFailed: false, cameFromAnApp: false), .cancelled)
  }

  func testComingBackFromAnAppLeavesTheSheetOpenWithNoAppChosen() {
    var handOver = FileHandOver()
    handOver.choose()

    XCTAssertNil(handOver.ending(ofReport: false, hasFailed: false, cameFromAnApp: true))

    XCTAssertTrue(handOver.startClosing(evenIfChosen: false, isOnScreen: true))
  }
}
