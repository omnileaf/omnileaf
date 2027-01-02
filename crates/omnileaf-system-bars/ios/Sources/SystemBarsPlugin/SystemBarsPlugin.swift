import Foundation
@preconcurrency import Tauri
import UIKit
import WebKit
import os

private let logger = Logger(subsystem: "app.omnileaf", category: "system-bars")
private let rememberedStyleKey = "app.omnileaf.interface-style"

enum InterfaceStyle: String, Decodable {
  case unspecified
  case light
  case dark

  var userInterfaceStyle: UIUserInterfaceStyle {
    switch self {
    case .unspecified: .unspecified
    case .light: .light
    case .dark: .dark
    }
  }

  static var remembered: InterfaceStyle {
    UserDefaults.standard.string(forKey: rememberedStyleKey).flatMap(InterfaceStyle.init)
      ?? .unspecified
  }

  func remember() {
    UserDefaults.standard.set(rawValue, forKey: rememberedStyleKey)
  }
}

struct ShowStyleArgs: Decodable {
  let style: InterfaceStyle
}

enum ShowStyleError: LocalizedError {
  case noScreen

  var errorDescription: String? {
    "there is no screen yet"
  }
}

@MainActor private var pageInPlace: [NSKeyValueObservation] = []

final class SystemBarsPlugin: Plugin {
  private let boldText = MainActor.assumeIsolated {
    SettingFollower(changes: UIAccessibility.boldTextStatusDidChangeNotification) {
      UIAccessibility.isBoldTextEnabled
    }
  }
  private let reducedTransparency = MainActor.assumeIsolated {
    SettingFollower(changes: UIAccessibility.reduceTransparencyStatusDidChangeNotification) {
      UIAccessibility.isReduceTransparencyEnabled
    }
  }

  @objc public override func load(webview: WKWebView) {
    let root = manager.viewController
    let style = InterfaceStyle.remembered
    MainActor.assumeIsolated {
      fillScreen(webview)
      pageInPlace = keepPageInPlace(webview.scrollView)
      do {
        try show(style, in: root)
      } catch {
        logger.error("show the remembered style: \(error.localizedDescription, privacy: .public)")
      }
    }
  }

  @objc public func showStyle(_ invoke: Invoke) {
    let style: InterfaceStyle
    do {
      style = try invoke.parseArgs(ShowStyleArgs.self).style
    } catch {
      reject(invoke, error)
      return
    }
    style.remember()
    let manager = self.manager
    DispatchQueue.main.async {
      do {
        try show(style, in: manager.viewController)
        invoke.resolve()
      } catch {
        reject(invoke, error)
      }
    }
  }

  @objc public func followBoldText(_ invoke: Invoke) {
    follow(boldText, for: invoke)
  }

  @objc public func followReducedTransparency(_ invoke: Invoke) {
    follow(reducedTransparency, for: invoke)
  }
}

private func follow(_ setting: SettingFollower, for invoke: Invoke) {
  let channel: Channel
  do {
    channel = try invoke.parseArgs(FollowArgs.self).channel
  } catch {
    logger.error("follow a setting: \(error.localizedDescription, privacy: .public)")
    invoke.reject(error.localizedDescription)
    return
  }
  DispatchQueue.main.async {
    setting.follow(reportingTo: channel)
    invoke.resolve()
  }
}

private func reject(_ invoke: Invoke, _ error: Error) {
  logger.error("show the window's style: \(error.localizedDescription, privacy: .public)")
  invoke.reject(error.localizedDescription)
}

/// WebKit takes the safe areas off the height of a page that covers them until its view is resized.
@MainActor
private func fillScreen(_ webview: WKWebView) {
  webview.scrollView.contentInsetAdjustmentBehavior = .never
  let frame = webview.frame
  webview.frame.size.height += 1
  webview.frame = frame
}

/// WebKit scrolls the whole page up for a field under an iPhone's keyboard, which takes the page's top off the screen, where the page lifts the field over the keyboard itself, so the page moves no further than what it holds, nor shrinks under a pinch into a corner of the white behind it.
@MainActor
private func keepPageInPlace(_ scrollView: UIScrollView) -> [NSKeyValueObservation] {
  guard UIDevice.current.userInterfaceIdiom == .phone else {
    return []
  }
  scrollView.bouncesZoom = false
  return [
    scrollView.observe(\.contentOffset) { scrollView, _ in
      MainActor.assumeIsolated { putBackInPlace(scrollView) }
    },
    scrollView.observe(\.contentSize) { scrollView, _ in
      MainActor.assumeIsolated { putBackInPlace(scrollView) }
    },
  ]
}

/// A scroll view rounds its offset to the screen's own pixels, so less than this is no move to put back.
private let leastMove = 0.5

/// A pinch may settle a hair off the page's own size, where the page still lifts its fields over the keyboard itself.
private let leastZoom = 1.01

/// A page zoomed in lifts no field over the keyboard itself, so it may also be moved by the height of the keyboard, which WebKit counts in the scroll view's adjusted inset.
@MainActor
private func roomOverKeyboard(_ scrollView: UIScrollView) -> CGFloat {
  scrollView.zoomScale > scrollView.minimumZoomScale * leastZoom
    ? scrollView.adjustedContentInset.bottom : 0
}

@MainActor
private func putBackInPlace(_ scrollView: UIScrollView) {
  let room = CGSize(
    width: max(0, scrollView.contentSize.width - scrollView.bounds.width),
    height: max(0, scrollView.contentSize.height - scrollView.bounds.height)
      + roomOverKeyboard(scrollView))
  let offset = scrollView.contentOffset
  let inPlace = CGPoint(
    x: min(max(0, offset.x), room.width), y: min(max(0, offset.y), room.height))
  if abs(offset.x - inPlace.x) > leastMove || abs(offset.y - inPlace.y) > leastMove {
    scrollView.contentOffset = inPlace
  }
}

/// The status bar takes the root view controller's style, so it is restyled after the window.
@MainActor
private func show(_ style: InterfaceStyle, in root: UIViewController?) throws {
  guard let root, let window = root.view.window else {
    throw ShowStyleError.noScreen
  }
  window.overrideUserInterfaceStyle = style.userInterfaceStyle
  root.setNeedsStatusBarAppearanceUpdate()
}

@_cdecl("init_plugin_system_bars")
func initPlugin() -> Plugin {
  return SystemBarsPlugin()
}
