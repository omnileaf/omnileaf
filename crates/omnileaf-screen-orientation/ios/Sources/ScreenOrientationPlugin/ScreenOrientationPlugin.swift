@preconcurrency import Tauri
import UIKit
import WebKit
import os

private let logger = Logger(subsystem: "app.omnileaf", category: "screen-orientation")

/// How long the screen can take to turn, which iOS tells no one of.
private let turnsWithin = Duration.seconds(2)
private let lookInterval = Duration.milliseconds(50)

/// The property of Tao's root view controller that UIKit asks which ways the app may turn.
private let allowedWays = "supportedInterfaceOrientations"

enum ScreenOrientation: String, Decodable {
  case followDevice
  case portraitOnPhones
  case portrait
  case landscape

  var ways: UIInterfaceOrientationMask {
    switch self {
    case .followDevice: .allButUpsideDown
    case .portraitOnPhones, .portrait: .portrait
    case .landscape: .landscape
    }
  }

  var isManual: Bool {
    switch self {
    case .portrait, .landscape: true
    case .followDevice, .portraitOnPhones: false
    }
  }
}

struct TurnArgs: Decodable {
  let orientation: ScreenOrientation
}

struct Support: Encodable {
  let supportsManualOrientation: Bool
}

enum TurnError: LocalizedError {
  case onlyOnPhones
  case noScreen
  case refused(String)
  case tookTooLong

  var errorDescription: String? {
    switch self {
    case .onlyOnPhones: "only a phone holds a way up"
    case .noScreen: "there is no screen yet"
    case .refused(let reason): "iOS refused to turn the screen: \(reason)"
    case .tookTooLong: "the screen did not turn in time"
    }
  }
}

final class ScreenOrientationPlugin: Plugin {
  /// Info.plist allows a phone every way the reader turns, so the app holds itself upright from its start.
  @objc public override func load(webview: WKWebView) {
    let root = manager.viewController
    MainActor.assumeIsolated {
      if let root, isPhone {
        allow(ScreenOrientation.portraitOnPhones.ways, in: root)
      }
    }
  }

  @objc public func turn(_ invoke: Invoke) {
    let orientation: ScreenOrientation
    do {
      orientation = try invoke.parseArgs(TurnArgs.self).orientation
    } catch {
      reject(invoke, error)
      return
    }
    let manager = self.manager
    Task { @MainActor in
      do {
        try await turnScreen(orientation, in: manager.viewController)
        invoke.resolve()
      } catch {
        reject(invoke, error)
      }
    }
  }

  @objc public func supported(_ invoke: Invoke) {
    DispatchQueue.main.async {
      invoke.resolve(Support(supportsManualOrientation: isPhone))
    }
  }
}

private func reject(_ invoke: Invoke, _ error: Error) {
  logger.error("turn the screen: \(error.localizedDescription, privacy: .public)")
  invoke.reject(error.localizedDescription)
}

/// iPadOS lets no app that can share its screen choose which way is up.
@MainActor
private var isPhone: Bool {
  UIDevice.current.userInterfaceIdiom == .phone
}

@MainActor
private func allow(_ ways: UIInterfaceOrientationMask, in root: UIViewController) {
  root.setValue(ways.rawValue, forKey: allowedWays)
  root.setNeedsUpdateOfSupportedInterfaceOrientations()
}

@MainActor
private func turnScreen(_ orientation: ScreenOrientation, in root: UIViewController?) async throws {
  guard isPhone else {
    if orientation.isManual {
      throw TurnError.onlyOnPhones
    }
    return
  }
  guard let root, let scene = root.view.window?.windowScene else {
    throw TurnError.noScreen
  }
  allow(orientation.ways, in: root)
  if orientation != .followDevice {
    try await turn(scene, to: orientation.ways)
  }
}

/// UIKit numbers a mask's ways by the orientations they stand for.
@MainActor
private func shownWay(in scene: UIWindowScene) -> UIInterfaceOrientationMask {
  UIInterfaceOrientationMask(rawValue: 1 << scene.effectiveGeometry.interfaceOrientation.rawValue)
}

@MainActor
private final class Refusal {
  var reason: String?
}

@MainActor
private func turn(_ scene: UIWindowScene, to ways: UIInterfaceOrientationMask) async throws {
  let refusal = Refusal()
  let request = UIWindowScene.GeometryPreferences.iOS(interfaceOrientations: ways)
  scene.requestGeometryUpdate(request) { @Sendable error in
    let reason = error.localizedDescription
    DispatchQueue.main.async {
      refusal.reason = reason
    }
  }
  let started = ContinuousClock.now
  while !ways.contains(shownWay(in: scene)) {
    if let reason = refusal.reason {
      throw TurnError.refused(reason)
    }
    if started.duration(to: .now) > turnsWithin {
      throw TurnError.tookTooLong
    }
    try await Task.sleep(for: lookInterval)
  }
}

@_cdecl("init_plugin_screen_orientation")
func initPlugin() -> Plugin {
  return ScreenOrientationPlugin()
}
