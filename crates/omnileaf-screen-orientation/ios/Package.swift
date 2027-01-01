// swift-tools-version:6.0
import PackageDescription

let package = Package(
  name: "omnileaf-screen-orientation",
  platforms: [.iOS(.v16)],
  products: [
    .library(
      name: "omnileaf-screen-orientation", type: .static, targets: ["omnileaf-screen-orientation"])
  ],
  dependencies: [
    .package(name: "Tauri", path: "../.tauri/tauri-api")
  ],
  targets: [
    .target(
      name: "omnileaf-screen-orientation",
      dependencies: [
        .product(name: "Tauri", package: "Tauri")
      ],
      path: "Sources/ScreenOrientationPlugin")
  ]
)
