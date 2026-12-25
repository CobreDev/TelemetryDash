import SwiftUI
import UIKit

/// What the server can alert about. The raw values are the server's.
enum AlertKind: String, CaseIterable {
    case red, green, pit, lead

    var title: String {
        switch self {
        case .red: "Red flag"
        case .green: "Green flag"
        case .pit: "Pinned car in the pits"
        case .lead: "Pinned car takes or loses the lead"
        }
    }
}

/// What the phone tells the server it wants.
struct AlertChoices: Codable, Equatable {
    var enabled: Bool
    var kinds: [String]
    var pins: [String: [String]]
}

/// The parts of the server's answer the app shows.
struct AlertsAnswer: Decodable {
    let topic: String
}

extension RaceServer {
    /// Reads the alert settings, or replaces them when there are choices to send.
    func alerts(_ choices: AlertChoices?) async throws -> AlertsAnswer {
        var request = URLRequest(url: base.appending(path: "api/v1/alerts"))
        request.timeoutInterval = 15
        if let choices {
            request.httpMethod = "PUT"
            request.setValue("application/json", forHTTPHeaderField: "Content-Type")
            request.httpBody = try JSONEncoder().encode(choices)
        }
        let (data, response) = try await Self.quick.data(for: request)
        guard (response as? HTTPURLResponse)?.statusCode == 200 else { throw URLError(.badServerResponse) }
        return try JSONDecoder().decode(AlertsAnswer.self, from: data)
    }

    /// Nil when ntfy took the test alert, else why not.
    func testAlert() async throws -> String? {
        struct Sent: Decodable { let error: String? }
        var request = URLRequest(url: base.appending(path: "api/v1/alerts/test"))
        request.httpMethod = "POST"
        request.timeoutInterval = 30
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        let (data, _) = try await Self.quick.data(for: request)
        return try JSONDecoder().decode(Sent.self, from: data).error
    }
}

struct AlertSettingsSection: View {
    @Bindable var store: RaceStore
    @State private var copied = false

    var body: some View {
        PageHeading("Alerts")
        VStack(alignment: .leading, spacing: 10) {
            Toggle("Send alerts", isOn: $store.alertsOn)
            if store.alertsOn {
                Divider()
                ForEach(AlertKind.allCases, id: \.self) { kind in
                    Toggle(kind.title, isOn: wants(kind))
                }
            }
        }
        .settingsPanel()
        if store.alertsOn {
            if let topic = store.alertTopic {
                VStack(alignment: .leading, spacing: 10) {
                    if store.alertTopicChanged { TopicChangedNotice(store: store) }
                    Text("Alerts arrive in the free ntfy app, even with this app closed. In ntfy, tap + and subscribe to this topic. Keep it private.")
                        .font(.footnote)
                    Text(topic)
                        .font(.footnote.monospaced())
                        .textSelection(.enabled)
                    Button(copied ? "Copied" : "Copy topic", systemImage: copied ? "checkmark" : "doc.on.doc") {
                        UIPasteboard.general.string = topic
                        copied = true
                    }
                    .frame(minHeight: 44)
                    Button("Send test alert", systemImage: "bell") { Task { await store.sendTestAlert() } }
                        .frame(minHeight: 44)
                }
                .settingsPanel()
            }
        }
        if let status = store.alertStatus {
            Text(status).font(.footnote)
        }
    }

    private func wants(_ kind: AlertKind) -> Binding<Bool> {
        Binding { store.alertKinds.contains(kind) } set: { on in
            if on { store.alertKinds.insert(kind) } else { store.alertKinds.remove(kind) }
        }
    }
}

/// Stays until it has been scrolled into view and then left.
private struct TopicChangedNotice: View {
    let store: RaceStore
    @State private var seen = false

    var body: some View {
        Label("The ntfy topic has changed. Subscribe to the new one in ntfy.", systemImage: "exclamationmark.triangle.fill")
            .font(.footnote.bold())
            .onScrollVisibilityChange { if $0 { seen = true } }
            .onDisappear { if seen { store.sawTopicChange() } }
    }
}

private extension View {
    func settingsPanel() -> some View {
        frame(maxWidth: .infinity, alignment: .leading)
            .padding(.leading, 17)
            .padding(.trailing, 12)
            .padding(.vertical, 10)
            .panel(edge: RacePalette.line)
    }
}
