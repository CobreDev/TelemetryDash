import PDFKit
import Testing
import UIKit
@testable import TelemetryDash

@MainActor
struct MapContentsTests {
    @Test func aTitleIsTheLineThatStartsWithTheMark() {
        #expect(MapPage.title(in: "Notes\n– Go left\n\u{FFFC}\n\u{FFFC} » SPOTTER ROUTE\n\u{FFFC}") == "Spotter route")
        #expect(MapPage.title(in: "2026 EVENT MAPS\n\u{FFFC}") == nil)
        #expect(MapPage.title(in: "Turn » left\n»\n") == nil)
    }

    @Test func titlesBecomeSentencesThatKeepNames() {
        let titles = [
            "TO IMSA REGISTRATION (VIA BILL FRANCE BLVD)": "To IMSA registration (via Bill France Blvd)",
            "TO DIS MAILROOM": "To DIS mailroom",
            "TO IMSA LOT 4 PARKING (1/15 – 1/21)": "To IMSA Lot 4 parking (1/15 – 1/21)",
            "APEX CAFÉ LOCATION": "Apex Café location",
            "TO PADDOCK, POST-SESSION (MAZDA MX-5 CUP)": "To paddock, post-session (Mazda MX-5 Cup)",
            "DAMAGED CAR RETURN – YELLOW GARAGE": "Damaged car return – yellow garage",
            "DISTANCE TO GATES": "Distance to gates",
            "Fan Zone": "Fan Zone"
        ]
        for (title, wanted) in titles { #expect(MapPage.sentenceCase(title) == wanted) }
    }

    @Test func onlyTitledPagesAreListedByTheirPageNumber() async throws {
        let file = URL.temporaryDirectory.appending(path: "\(UUID().uuidString).pdf")
        func write(_ pages: [String]) throws {
            try UIGraphicsPDFRenderer(bounds: CGRect(x: 0, y: 0, width: 960, height: 540)).writePDF(to: file) { context in
                for page in pages {
                    context.beginPage()
                    (page as NSString).draw(at: CGPoint(x: 40, y: 40), withAttributes: [.font: UIFont.systemFont(ofSize: 24)])
                }
            }
        }
        defer { try? FileManager.default.removeItem(at: file) }
        try write(["2026 EVENT MAPS", "» CARE CENTER LOCATION", "Notes only", "» SPOTTER ROUTE"])
        #expect(await MapPage.contents(of: file) == [MapPage(number: 2, title: "Care center location"),
                                                    MapPage(number: 4, title: "Spotter route")])
        try write(["A plain map"])
        #expect(await MapPage.contents(of: file).isEmpty)
        #expect(await MapPage.contents(of: URL.temporaryDirectory.appending(path: "none.pdf")).isEmpty)
    }

    @Test func fileNamesReadAsMaps() {
        #expect(VenueMap.title("facility") == "Facility map")
        #expect(VenueMap.title("team-maps") == "Team maps")
    }
}
