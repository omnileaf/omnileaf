import Foundation

/// Runs at once on the main thread, and otherwise next in its line, so what is reported first is also heard first.
public func runOnMain(_ work: @escaping @MainActor @Sendable () -> Void) {
  if Thread.isMainThread {
    MainActor.assumeIsolated(work)
  } else {
    DispatchQueue.main.async { work() }
  }
}
