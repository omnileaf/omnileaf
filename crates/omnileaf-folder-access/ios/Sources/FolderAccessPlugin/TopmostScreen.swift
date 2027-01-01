import UIKit

extension UIViewController {
  /// Leaves out a screen that is being dismissed, since UIKit presents nothing from one.
  var topmostPresented: UIViewController {
    var topmost = self
    while let presented = topmost.presentedViewController, !presented.isBeingDismissed {
      topmost = presented
    }
    return topmost
  }
}
