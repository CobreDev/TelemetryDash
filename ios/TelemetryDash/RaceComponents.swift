import PDFKit
import SwiftUI

enum RacePalette {
    static let critical = adaptive(UIColor(red: 0.68, green: 0.09, blue: 0.13, alpha: 1),
                                   UIColor(red: 1, green: 0.52, blue: 0.54, alpha: 1))
    static let background = adaptive(UIColor(white: 0.96, alpha: 1),
                                     UIColor(red: 0.035, green: 0.043, blue: 0.055, alpha: 1))
    static let panel = adaptive(.white, UIColor(red: 0.082, green: 0.098, blue: 0.118, alpha: 1))
    static let quiet = adaptive(UIColor(red: 0.31, green: 0.34, blue: 0.38, alpha: 1),
                                UIColor(red: 0.70, green: 0.72, blue: 0.75, alpha: 1))
    static let line = Color(uiColor: .separator)

    private static func adaptive(_ light: UIColor, _ dark: UIColor) -> Color {
        Color(uiColor: UIColor { $0.userInterfaceStyle == .dark ? dark : light })
    }
}

struct RaceScroll<Content: View>: View {
    @ViewBuilder let content: Content

    var body: some View {
        ScrollView {
            LazyVStack(alignment: .leading, spacing: 14) {
                content
            }
            .frame(maxWidth: 690, alignment: .leading)
            .padding(16)
            .frame(maxWidth: .infinity)
        }
        .scrollDismissesKeyboard(.interactively)
    }
}

struct EventHeader<Status: View>: View {
    let label: String
    let title: String
    @ViewBuilder let status: Status

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            Text(label.uppercased())
                .font(.caption.weight(.bold))
                .tracking(0.8)
                .foregroundStyle(RacePalette.quiet)
            Text(title)
                .font(.title.bold())
                .accessibilityAddTraits(.isHeader)
            status
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(14)
        .background(alignment: .top) {
            RoundedRectangle(cornerRadius: 15)
                .fill(RacePalette.panel)
                .strokeBorder(RacePalette.line)
        }
        .overlay(alignment: .top) {
            Capsule()
                .fill(RacePalette.critical)
                .frame(height: 3)
                .padding(.horizontal, 14)
                .accessibilityHidden(true)
        }
    }
}

struct ClassFilters: View {
    @Binding var raceClass: RaceClass?

    var body: some View {
        ScrollView(.horizontal) {
            HStack(spacing: 0) {
                filter(nil, title: "All")
                ForEach(RaceClass.allCases, id: \.self) { value in
                    filter(value, title: value.title)
                }
            }
        }
        .scrollIndicators(.hidden)
        .overlay(alignment: .bottom) { Divider() }
        .accessibilityLabel("Filter by class")
    }

    private func filter(_ value: RaceClass?, title: String) -> some View {
        Button {
            raceClass = value
        } label: {
            Text(title)
                .font(.subheadline.weight(raceClass == value ? .bold : .medium))
                .fixedSize()
                .foregroundStyle(raceClass == value ? Color.primary : RacePalette.quiet)
                .padding(.horizontal, 11)
                .frame(minHeight: 44)
                .overlay(alignment: .bottom) {
                    if raceClass == value {
                        Rectangle().fill(RacePalette.critical).frame(height: 2)
                    }
                }
        }
        .buttonStyle(.plain)
        .accessibilityAddTraits(raceClass == value ? .isSelected : [])
    }
}

struct NumberPlate: View {
    let car: CarEntry

    var body: some View {
        Text("#" + car.number)
            .font(.subheadline.weight(.heavy).monospacedDigit())
            .foregroundStyle(car.classId == .gtd ? Color.black : Color.white)
            .padding(.horizontal, 7)
            .padding(.vertical, 4)
            .background(color, in: .rect(cornerRadius: 5))
            .accessibilityLabel("Car \(car.number)")
    }

    private var color: Color {
        switch car.classId {
        case .gtp: Color(red: 0.71, green: 0.15, blue: 0.21)
        case .lmp2: Color(red: 0.17, green: 0.36, blue: 0.66)
        case .gtdPro: Color(red: 0.60, green: 0.26, blue: 0.11)
        case .gtd: Color(red: 0.45, green: 0.80, blue: 0.58)
        }
    }
}

struct FavoriteButton: View {
    let car: CarEntry
    let store: RaceStore

    var body: some View {
        let pinned = store.favorites.contains(car.number)
        Button {
            store.toggleFavorite(car)
        } label: {
            Image(systemName: pinned ? "star.fill" : "star")
                .foregroundStyle(pinned ? RacePalette.critical : RacePalette.quiet)
                .frame(minWidth: 44, minHeight: 44)
                .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityLabel(pinned ? "Unpin car \(car.number)" : "Pin car \(car.number)")
    }
}

enum GuideAssets {
    static func image(for car: CarEntry, weekend: RaceWeekend) -> UIImage? {
        guard weekend.id == "daytona-2026",
              let url = Bundle.main.url(forResource: car.number, withExtension: "jpg", subdirectory: "GuideAssets")
        else { return nil }
        return UIImage(contentsOfFile: url.path)
    }

    static var pdf: URL? {
        Bundle.main.url(forResource: "guide", withExtension: "pdf", subdirectory: "GuideAssets")
    }
}

struct CarDetail: View {
    let car: CarEntry
    let weekend: RaceWeekend
    let store: RaceStore
    var standing: SampleStanding?
    @State private var showsGuide = false

    var body: some View {
        RaceScroll {
            HStack(alignment: .top, spacing: 10) {
                VStack(alignment: .leading, spacing: 6) {
                    NumberPlate(car: car)
                    Text(car.team).font(.title2.bold()).accessibilityAddTraits(.isHeader)
                    Text("\(car.classId.title) · \(car.vehicle)").foregroundStyle(RacePalette.quiet)
                }
                Spacer(minLength: 0)
                FavoriteButton(car: car, store: store)
            }

            if let image = GuideAssets.image(for: car, weekend: weekend) {
                Image(uiImage: image)
                    .resizable()
                    .scaledToFit()
                    .frame(maxWidth: .infinity)
                    .accessibilityLabel("Livery for car \(car.number)")
                Text("\(weekend.name) spotter guide")
                    .font(.caption)
                    .foregroundStyle(RacePalette.quiet)
            } else {
                Label("Livery image unavailable", systemImage: "photo")
                    .foregroundStyle(RacePalette.quiet)
            }

            if let standing {
                ViewThatFits(in: .horizontal) {
                    HStack(spacing: 18) { timingStats(standing) }
                    VStack(alignment: .leading, spacing: 10) { timingStats(standing) }
                }
                .accessibilityElement(children: .contain)
            }

            Text("Drivers").font(.headline).accessibilityAddTraits(.isHeader)
            ForEach(car.drivers, id: \.self) { driver in
                Text(driver)
                Divider()
            }

            if weekend.guide != nil, GuideAssets.pdf != nil {
                Button("Open spotter guide PDF", systemImage: "doc.richtext") { showsGuide = true }
                    .frame(minHeight: 44)
            } else if let guide = weekend.guide {
                Link(destination: guide) { Label("Published spotter guide", systemImage: "arrow.up.right") }
                    .frame(minHeight: 44)
            }
        }
        .sheet(isPresented: $showsGuide) {
            if let url = GuideAssets.pdf {
                NavigationStack {
                    GuidePDF(url: url)
                        .navigationTitle("Spotter guide")
                        .navigationBarTitleDisplayMode(.inline)
                        .toolbar {
                            ToolbarItem(placement: .confirmationAction) {
                                Button("Done") { showsGuide = false }
                            }
                        }
                }
            }
        }
    }

    @ViewBuilder private func timingStats(_ standing: SampleStanding) -> some View {
        stat("Class position", value: "P\(standing.position)")
        stat("Class gap", value: standing.gap)
        stat("Last lap", value: standing.lastLap)
    }

    private func stat(_ title: String, value: String) -> some View {
        VStack(alignment: .leading, spacing: 4) {
            Text(title).font(.caption).foregroundStyle(RacePalette.quiet)
            Text(value).font(.headline.monospacedDigit())
        }
        .fixedSize(horizontal: true, vertical: false)
        .accessibilityElement(children: .combine)
    }
}

struct GuidePDF: UIViewRepresentable {
    let url: URL

    func makeUIView(context: Context) -> PDFView {
        let view = PDFView()
        view.autoScales = true
        view.document = PDFDocument(url: url)
        return view
    }

    func updateUIView(_ view: PDFView, context: Context) {}
}
