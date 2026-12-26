import SwiftUI

/// Uses the current content area because both system bars and the hinge can change it.
struct RacePaneLayout: Equatable {
    enum Mode: Equatable {
        case single
        case columns
        case tabletop
    }

    let mode: Mode
    var firstLength: CGFloat = 0
    var gap: CGFloat = 0

    /// Rotating or folding can announce a keyboard with no height, and no matching "hide".
    static func isKeyboard(_ frame: CGRect?) -> Bool { (frame?.height ?? 0) > 0 }

    init(size: CGSize, division: CGRect?, regularWidth: Bool, accessibilityText: Bool) {
        if let division,
           division.width > division.height,
           division.minY >= 120, size.height - division.maxY >= 120 {
            mode = .tabletop
            firstLength = division.minY
            gap = division.height
        } else if let division,
                  division.height > division.width,
                  division.minX >= 185, size.width - division.maxX >= 185 {
            mode = .columns
            firstLength = division.minX
            gap = division.width
        } else if division == nil, regularWidth, size.width >= (accessibilityText ? 860 : 590) {
            mode = .columns
            // 43% of an unfolded display held upright is too narrow for a row of timing.
            let room = size.width - 1
            firstLength = max(room * 0.43, min(360, room * 0.54))
            gap = 1
        } else {
            mode = .single
        }
    }
}

struct RaceBrowser<Item: Hashable, Primary: View, Detail: View>: View {
    let title: String
    @Bindable var store: RaceStore
    @Binding var path: [Item]
    let openSettings: () -> Void
    /// A page's own title over the list's, when it has one.
    var pageTitle: (Item) -> String? = { _ in nil }
    @ViewBuilder let primary: (RacePaneLayout.Mode, @escaping (Item) -> Void) -> Primary
    @ViewBuilder let detail: (Item?) -> Detail

    @Environment(\.dynamicTypeSize) private var dynamicTypeSize
    @Environment(\.horizontalSizeClass) private var horizontalSizeClass
    @State private var keyboardShown = false

    var body: some View {
        GeometryReader { geometry in
            let layout = paneLayout(in: geometry)
            switch layout.mode {
            case .single:
                NavigationStack(path: $path) {
                    chrome {
                        primary(.single) { path = [$0] }
                    }
                    .navigationDestination(for: Item.self) { item in
                        detail(item)
                            .navigationTitle(pageTitle(item) ?? title)
                            .navigationBarTitleDisplayMode(.inline)
                            .toolbar { RadioToolbarItem(store: store) }
                    }
                }
                // On the stack, as folding with a car open shows that page and not the list.
                .onAppear { store.showsPanes = false }
            case .columns, .tabletop:
                NavigationStack {
                    chrome {
                        GeometryReader { content in
                            let inner = paneLayout(in: content)
                            panes(inner)
                                .onChange(of: inner.mode != .single, initial: true) { _, paned in
                                    store.showsPanes = paned
                                }
                        }
                        // The navigation stack applies the keyboard inset again, so ignore it here too.
                        .ignoresSafeArea(.keyboard)
                    }
                }
            }
        }
        // The keyboard must not change the layout: that rebuilds the search field and drops focus.
        .ignoresSafeArea(.keyboard)
        .onReceive(NotificationCenter.default.publisher(for: UIResponder.keyboardWillShowNotification)) { note in
            let frame = note.userInfo?[UIResponder.keyboardFrameEndUserInfoKey] as? CGRect
            keyboardShown = RacePaneLayout.isKeyboard(frame)
        }
        .onReceive(NotificationCenter.default.publisher(for: UIResponder.keyboardWillHideNotification)) { _ in
            keyboardShown = false
        }
        .background(RacePalette.background.ignoresSafeArea())
    }

    @ViewBuilder private func panes(_ layout: RacePaneLayout) -> some View {
        switch layout.mode {
        case .columns:
            HStack(spacing: 0) {
                primary(.columns) { path = [$0] }
                    .frame(width: layout.firstLength)
                Rectangle()
                    .fill(layout.gap == 1 ? RacePalette.line : Color.clear)
                    .frame(width: layout.gap)
                    .accessibilityHidden(true)
                detail(path.last)
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
            }
        case .tabletop:
            // The keyboard covers the lower half, so the list moves above the hinge while typing.
            VStack(spacing: keyboardShown ? 0 : layout.gap) {
                detail(path.last)
                    // Half a display is short: headers and pictures use their low layouts.
                    .environment(\.verticalSizeClass, .compact)
                    .frame(height: keyboardShown ? 0 : layout.firstLength)
                    .clipped()
                    .accessibilityHidden(keyboardShown)
                primary(.tabletop) {
                    path = [$0]
                    // Close the keyboard so the selection above the hinge becomes visible.
                    UIApplication.shared.sendAction(#selector(UIResponder.resignFirstResponder), to: nil, from: nil, for: nil)
                }
                    .frame(maxHeight: keyboardShown ? layout.firstLength : .infinity)
            }
            .frame(maxHeight: .infinity, alignment: .top)
        case .single:
            // A navigation bar may reduce the area enough to change the inner layout.
            if let selected = path.last {
                VStack(spacing: 0) {
                    Button("Back to \(title)", systemImage: "chevron.backward") { path = [] }
                        .frame(minHeight: 44)
                    detail(selected)
                }
            } else {
                primary(.single) { path = [$0] }
            }
        }
    }

    /// NASCAR also names the series on screen, which the server picked.
    private var chosen: String {
        store.sport == .imsa ? Sport.imsa.title : "\(Sport.nascar.title) · \(store.series.title)"
    }

    private func seriesToggle(_ title: String, _ series: Series?) -> some View {
        Toggle(title, isOn: Binding(get: { store.nascarChoice == series }, set: { _ in store.chooseNascar(series) }))
    }

    private func paneLayout(in geometry: GeometryProxy) -> RacePaneLayout {
        RacePaneLayout(
            size: geometry.size,
            division: activeDivision(in: geometry),
            regularWidth: horizontalSizeClass == .regular,
            accessibilityText: dynamicTypeSize.isAccessibilitySize
        )
    }

    private func chrome<Content: View>(@ViewBuilder content: () -> Content) -> some View {
        content()
            .navigationTitle(title)
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .topBarLeading) {
                    Menu {
                        Toggle(Sport.imsa.title, isOn: Binding(get: { store.sport == .imsa }, set: { _ in store.sport = .imsa }))
                        // The series are a level down, so the list that opens first stays short.
                        // Toggles, so the series stays ticked from IMSA and tapping it still goes back.
                        Menu {
                            seriesToggle("Automatic", nil)
                            ForEach([Series.cup, .oreilly, .truck], id: \.self) { seriesToggle($0.title, $0) }
                        } label: {
                            if store.sport == .nascar { Image(systemName: "checkmark") }
                            Text(Sport.nascar.title)
                            Text(store.nascarChoice?.title ?? "Automatic")
                        }
                    } label: {
                        HStack(spacing: 4) {
                            Text(chosen).font(.headline).fixedSize()
                            Image(systemName: "chevron.up.chevron.down").font(.caption2.bold())
                        }
                    }
                    .accessibilityLabel("Sport, \(chosen)")
                }
                // Each opens its screen at once: an icon that sometimes opens a menu can't be told apart.
                ToolbarItemGroup(placement: .primaryAction) {
                    ForEach(Trackside.offered(for: store.sport, 
                                              // The saved maps are read from disk, so only when they decide it.
                                              savedMap: store.sport == .imsa && store.serverHasMap == false && !store.savedMaps.isEmpty,
                                              serverHasMap: store.serverHasMap)) { screen in
                        Button(screen.title, systemImage: screen.symbol) { store.trackside = screen }
                    }
                }
                RadioToolbarItem(store: store)
                ToolbarItem(placement: .primaryAction) {
                    Button("Settings", systemImage: "gearshape", action: openSettings)
                }
            }
    }

    private func activeDivision(in geometry: GeometryProxy) -> CGRect? {
        if #available(iOS 27.1, *),
           let region = geometry.reservedRegions(kind: .division).first(where: \.isActive) {
            let bounds = CGRect(origin: .zero, size: geometry.size)
            let frame = region.frame.intersection(bounds)
            if !frame.isNull, !frame.isEmpty { return frame }
        }
        return nil
    }
}

/// IMSA Radio's own button is on the IMSA timing tab, so NASCAR's screens carry one here: a stop
/// while it plays, and a way back after a pause, a call or pulled headphones.
struct RadioToolbarItem: ToolbarContent {
    let store: RaceStore

    var body: some ToolbarContent {
        if store.sport == .nascar, store.radio.phase != .stopped {
            ToolbarItem(placement: .primaryAction) {
                if store.radio.isOn {
                    Button("Stop IMSA Radio", systemImage: "stop.circle.fill") { store.radio.stop() }
                } else {
                    Button("Resume IMSA Radio", systemImage: "play.circle.fill") { store.radio.resume() }
                }
            }
        }
    }
}
