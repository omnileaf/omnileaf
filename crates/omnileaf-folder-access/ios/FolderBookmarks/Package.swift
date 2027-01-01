// swift-tools-version:6.0
import PackageDescription

let package = Package(
  name: "FolderBookmarks",
  platforms: [.iOS(.v16), .macOS(.v13)],
  products: [
    .library(name: "FolderBookmarks", targets: ["FolderBookmarks"]),
    .library(name: "FileHandOver", targets: ["FileHandOver"]),
  ],
  targets: [
    .target(name: "FolderBookmarks"),
    .target(name: "FileHandOver"),
    .testTarget(name: "FolderBookmarksTests", dependencies: ["FolderBookmarks"]),
    .testTarget(name: "FileHandOverTests", dependencies: ["FileHandOver"]),
  ]
)
