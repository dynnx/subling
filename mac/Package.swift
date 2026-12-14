// swift-tools-version: 5.10
// Subling for the Mac: a small Mac app that lays Subling over the video in Harbor (or any mpv).
// Build the app with mac/scripts/build-app.sh (docs/HARBOR.md); `swift build` alone makes the binary.
// Sources/SublingHarbor/Shared links to the iPhone app's runtime (ios/Subling/Runtime): the same
// code runs Subling's JavaScript in web views on both.
import PackageDescription

let package = Package(
    name: "SublingHarbor",
    platforms: [.macOS(.v14)],
    targets: [
        .executableTarget(
            name: "SublingHarbor",
            path: "Sources/SublingHarbor"
        ),
        .testTarget(
            name: "SublingHarborTests",
            dependencies: ["SublingHarbor"],
            path: "Tests/SublingHarborTests"
        ),
    ]
)
