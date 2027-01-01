@preconcurrency import Tauri
import UIKit
import os

private let logger = Logger(subsystem: "app.omnileaf", category: "accessibility-settings")

struct FollowArgs: Decodable {
  let channel: Channel
}

/// Reports one of iOS's accessibility settings, at once and each time it changes.
@MainActor
final class SettingFollower: NSObject {
  private let isOn: @MainActor () -> Bool
  private var channel: Channel?

  init(changes: Notification.Name, isOn: @escaping @MainActor () -> Bool) {
    self.isOn = isOn
    super.init()
    NotificationCenter.default.addObserver(
      self, selector: #selector(report), name: changes, object: nil)
  }

  func follow(reportingTo channel: Channel) {
    self.channel = channel
    report()
  }

  @objc private func report() {
    do {
      try channel?.send(isOn())
    } catch {
      logger.error("report a setting: \(error.localizedDescription, privacy: .public)")
    }
  }
}
