import FileHandOver
import XCTest

final class FileHandOverTests: XCTestCase {
  private typealias Step = FileHandOver.Step

  private let saved = FileHandOver.Ending.saved(place: "/Comics/Panel.png")
  private let second = Int(Duration.seconds(1) / FileHandOver.lookInterval)

  private func opened() -> FileHandOver {
    var handOver = FileHandOver()
    XCTAssertEqual(handOver.look(at: .open), .wait)
    return handOver
  }

  /// The first step other than waiting, and after how many looks it came.
  private func next(
    _ handOver: inout FileHandOver, at screen: FileHandOver.Screen, within looks: Int
  ) -> (step: Step, after: Int)? {
    for look in 1...looks {
      let step = handOver.look(at: screen)
      if step != .wait {
        return (step, look)
      }
    }
    return nil
  }

  private func assertWaits(
    _ handOver: inout FileHandOver, at screen: FileHandOver.Screen, for looks: Int,
    line: UInt = #line
  ) {
    XCTAssertNil(next(&handOver, at: screen, within: looks)?.step, line: line)
  }

  func testAnswersOnlyOnceTheScreenHasGone() {
    var handOver = opened()
    handOver.report(saved)

    XCTAssertEqual(handOver.look(at: .open), .dismiss)
    XCTAssertEqual(handOver.look(at: .leaving), .wait)
    XCTAssertEqual(handOver.look(at: .gone), .answer(saved))
  }

  func testAnswersWithinSecondsForAScreenThatStays() throws {
    for screen in [FileHandOver.Screen.open, .leaving] {
      var handOver = opened()
      handOver.report(.cancelled)

      let steps = (1...5 * second).map { _ in handOver.look(at: screen) }

      XCTAssertEqual(steps.last, .answer(.cancelled))
      XCTAssertFalse(steps.dropLast().contains(.answer(.cancelled)))
    }
  }

  func testAScreenThatWasNeverPresentedFails() throws {
    for before in [FileHandOver.Screen.leaving, .gone] {
      var handOver = FileHandOver()
      assertWaits(&handOver, at: before, for: second)

      let answer = try XCTUnwrap(next(&handOver, at: .gone, within: 5 * second))

      XCTAssertEqual(answer.step, .answer(.failed))
    }
  }

  func testAScreenThatIsSlowToOpenDoesNotFail() {
    var handOver = FileHandOver()
    assertWaits(&handOver, at: .gone, for: second)

    assertWaits(&handOver, at: .open, for: 60 * second)
  }

  func testAFileTakenWhileTheScreenClosesCountsAsTaken() {
    for taken in [saved, .shared] {
      for heardAfter in [1, 2 * second, 10 * second] {
        var handOver = opened()
        handOver.close(evenIfChosen: true, at: .open)
        assertWaits(&handOver, at: .gone, for: heardAfter)

        handOver.report(taken)

        XCTAssertEqual(handOver.look(at: .gone), .answer(taken))
      }
    }
  }

  func testAFileTakenCountsOverWhatWasHeardBefore() {
    for heard in [FileHandOver.Ending.cancelled, .failed, .closed] {
      var handOver = opened()
      handOver.report(heard)
      XCTAssertEqual(handOver.look(at: .leaving), .wait)

      handOver.report(saved)
      handOver.report(heard)

      XCTAssertEqual(handOver.look(at: .gone), .answer(saved))
    }
  }

  func testStaysAMomentBeforeTheAppClosesTheScreen() throws {
    var handOver = opened()
    handOver.close(evenIfChosen: false, at: .open)

    let closing = try XCTUnwrap(next(&handOver, at: .open, within: 2 * second))

    XCTAssertEqual(closing.step, .dismiss)
    XCTAssertEqual(closing.after, second)
  }

  func testAScreenTheAppClosedAnswersWithoutAReport() throws {
    var handOver = opened()
    handOver.close(evenIfChosen: false, at: .open)

    let answer = try XCTUnwrap(next(&handOver, at: .gone, within: 12 * second))

    XCTAssertEqual(answer.step, .answer(.closed))
    XCTAssertGreaterThan(answer.after, 10 * second)
  }

  func testAScreenTheAppClosedIsNotOneThePersonCancelled() {
    var handOver = opened()
    handOver.close(evenIfChosen: false, at: .open)

    handOver.report(.cancelled)

    XCTAssertEqual(handOver.look(at: .gone), .answer(.closed))
  }

  func testAskingAgainToCloseDoesNotPutItOff() throws {
    var handOver = opened()
    handOver.close(evenIfChosen: false, at: .open)
    assertWaits(&handOver, at: .open, for: second - 1)

    handOver.close(evenIfChosen: true, at: .open)

    XCTAssertEqual(handOver.look(at: .open), .dismiss)
  }

  func testAChosenAppStaysOpenWhileItIsOnTheScreenUnlessItMustClose() {
    for (evenIfChosen, screen, closes) in [
      (false, FileHandOver.Screen.open, false),
      (true, .open, true),
      (false, .gone, true),
      (false, .leaving, true),
    ] {
      var handOver = opened()
      handOver.choose()
      handOver.close(evenIfChosen: evenIfChosen, at: screen)

      XCTAssertEqual(next(&handOver, at: .open, within: 60 * second) != nil, closes)
    }
  }

  func testAChosenAppThatStayedOpenCanStillBeClosed() throws {
    var handOver = opened()
    handOver.choose()
    handOver.close(evenIfChosen: false, at: .open)
    assertWaits(&handOver, at: .open, for: 60 * second)

    handOver.close(evenIfChosen: true, at: .open)

    XCTAssertEqual(next(&handOver, at: .open, within: second)?.step, .dismiss)
  }

  func testAShareEndsAsTheSheetReportsIt() {
    for (isCompleted, hasFailed, cameFromAnApp, ending) in [
      (true, false, true, FileHandOver.Ending.shared),
      (true, true, true, .shared),
      (false, true, true, .failed),
      (false, false, false, .cancelled),
    ] {
      var handOver = opened()

      handOver.sheetReported(
        isCompleted: isCompleted, hasFailed: hasFailed, cameFromAnApp: cameFromAnApp)

      XCTAssertEqual(handOver.look(at: .gone), .answer(ending))
    }
  }

  func testComingBackFromAnAppLeavesTheSheetOpenUntilItLeaves() throws {
    for closing in [1, second / 2, 2 * second] {
      var handOver = opened()
      handOver.choose()
      handOver.sheetReported(isCompleted: false, hasFailed: false, cameFromAnApp: true)
      assertWaits(&handOver, at: .open, for: 60 * second)

      assertWaits(&handOver, at: .leaving, for: closing)

      XCTAssertEqual(
        next(&handOver, at: .gone, within: second)?.step, .answer(.cancelled))
    }
  }

  func testAReportJustAfterComingBackStillCounts() {
    var handOver = opened()
    handOver.choose()
    handOver.sheetReported(isCompleted: false, hasFailed: false, cameFromAnApp: true)
    assertWaits(&handOver, at: .gone, for: second / 2)

    handOver.sheetReported(isCompleted: true, hasFailed: false, cameFromAnApp: true)

    XCTAssertEqual(handOver.look(at: .gone), .answer(.shared))
  }

  func testComingBackAndChoosingAnotherAppIsNotCancelled() {
    var handOver = opened()
    handOver.choose()
    handOver.sheetReported(isCompleted: false, hasFailed: false, cameFromAnApp: true)
    assertWaits(&handOver, at: .open, for: second)

    handOver.choose()

    assertWaits(&handOver, at: .gone, for: 60 * second)
  }

  func testComingBackFromAnAppLetsTheSheetClose() {
    var handOver = opened()
    handOver.choose()
    handOver.sheetReported(isCompleted: false, hasFailed: false, cameFromAnApp: true)

    handOver.close(evenIfChosen: false, at: .open)

    XCTAssertEqual(next(&handOver, at: .open, within: second)?.step, .dismiss)
  }

  func testLeavesAnotherScreenAloneOnceItsOwnHasGone() throws {
    var handOver = opened()
    handOver.close(evenIfChosen: true, at: .open)
    XCTAssertEqual(next(&handOver, at: .open, within: second)?.step, .dismiss)
    assertWaits(&handOver, at: .gone, for: 2 * second)

    let answer = try XCTUnwrap(next(&handOver, at: .open, within: 10 * second))

    XCTAssertEqual(answer.step, .answer(.closed))
  }

  func testHearsALateSaveBesideAnotherScreen() {
    var handOver = opened()
    handOver.close(evenIfChosen: true, at: .open)
    assertWaits(&handOver, at: .gone, for: 3 * second)
    assertWaits(&handOver, at: .open, for: second)

    handOver.report(saved)

    XCTAssertEqual(handOver.look(at: .open), .answer(saved))
  }

  func testASheetDraggedDownHalfwayStaysOpenAfterComingBackFromAnApp() {
    var handOver = opened()
    handOver.choose()
    handOver.sheetReported(isCompleted: false, hasFailed: false, cameFromAnApp: true)
    assertWaits(&handOver, at: .open, for: 2 * second)

    assertWaits(&handOver, at: .leaving, for: second)

    assertWaits(&handOver, at: .open, for: 60 * second)
  }
}
