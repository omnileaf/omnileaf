import UIKit

extension UIViewController {
  var topmostPresented: UIViewController {
    var topmost = self
    while let presented = topmost.presentedViewController {
      topmost = presented
    }
    return topmost
  }
}
