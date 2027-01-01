import FileHandOver
import Foundation
import XCTest

@MainActor
private final class Listener {
  var heard: [String] = []
}

@MainActor
final class RunOnMainTests: XCTestCase {
  private let listener = Listener()

  func testRunsAtOnceOnTheMainThread() {
    let listener = self.listener

    runOnMain { listener.heard.append("choice") }

    XCTAssertEqual(listener.heard, ["choice"])
  }

  func testHearsAnotherThreadInTheOrderItReports() async {
    let listener = self.listener
    let allHeard = expectation(description: "every report heard")
    DispatchQueue.global().async {
      runOnMain { listener.heard.append("choice") }
      runOnMain { listener.heard.append("ending") }
      runOnMain { allHeard.fulfill() }
    }

    await fulfillment(of: [allHeard], timeout: 5)
    XCTAssertEqual(listener.heard, ["choice", "ending"])
  }

  func testHearsAnotherThreadBeforeWhatItThenHandsToTheMainThread() async {
    let listener = self.listener
    let allHeard = expectation(description: "every report heard")
    DispatchQueue.global().async {
      runOnMain { listener.heard.append("choice") }
      DispatchQueue.main.async {
        listener.heard.append("ending")
        allHeard.fulfill()
      }
    }

    await fulfillment(of: [allHeard], timeout: 5)
    XCTAssertEqual(listener.heard, ["choice", "ending"])
  }
}
