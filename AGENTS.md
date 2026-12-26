# Commands

- Test: `npm test`
- Type-check and build: `npm run build`
- Dev: `npm run dev:api` and `npm run dev:web`
- Check the projected finish against a finished season: `DATA_DIR=/some/spare/folder npx tsx scripts/check-projection.mts 2025`
- Run the build: `npm start` (port from `PORT`, default 8080)
- Stage the locally installed Daytona guide for iOS: `cp data/imsa/guides/daytona-2026/cars/*.jpg data/imsa/guides/daytona-2026/guide.pdf ios/GuideAssets/`
- Open the iOS app in Xcode: `open ios/TelemetryDash.xcodeproj`
- Build iOS: `xcodebuild -project ios/TelemetryDash.xcodeproj -scheme TelemetryDash -destination 'generic/platform=iOS Simulator' CODE_SIGNING_ALLOWED=NO build`
- Test iOS: `xcodebuild -project ios/TelemetryDash.xcodeproj -scheme TelemetryDash -destination 'platform=iOS Simulator,name=iPhone 17' -parallel-testing-enabled NO CODE_SIGNING_ALLOWED=NO test`
- GitHub account: CobreDev. If another `gh` account is active, push with `GH_TOKEN=$(gh auth token --user CobreDev) git push` (leaves the active account alone).
