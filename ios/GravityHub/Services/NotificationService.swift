import Foundation
import UIKit
import UserNotifications

extension Notification.Name {
    static let nekoHubOpenSession = Notification.Name("NekoHubOpenSessionFromNotification")
}

final class NotificationService: NSObject, UNUserNotificationCenterDelegate {
    static let shared = NotificationService()

    private static let approvalCategoryId = "NEKO_APPROVAL"
    private static let turnDoneCategoryId = "NEKO_TURN_DONE"
    private static let errorCategoryId = "NEKO_ERROR"
    private static let openActionId = "NEKO_OPEN_SESSION"

    private override init() {
        super.init()
    }

    func configure() {
        let center = UNUserNotificationCenter.current()
        center.delegate = self

        let openApproval = UNNotificationAction(
            identifier: Self.openActionId,
            title: "Mở để duyệt",
            options: [.foreground]
        )
        let approvalCat = UNNotificationCategory(
            identifier: Self.approvalCategoryId,
            actions: [openApproval],
            intentIdentifiers: [],
            options: [.customDismissAction]
        )
        let openDone = UNNotificationAction(
            identifier: Self.openActionId,
            title: "Xem kết quả",
            options: [.foreground]
        )
        let doneCat = UNNotificationCategory(
            identifier: Self.turnDoneCategoryId,
            actions: [openDone],
            intentIdentifiers: [],
            options: []
        )
        let errCat = UNNotificationCategory(
            identifier: Self.errorCategoryId,
            actions: [openDone],
            intentIdentifiers: [],
            options: []
        )
        center.setNotificationCategories([approvalCat, doneCat, errCat])
    }

    func requestAuthorizationIfNeeded() {
        let center = UNUserNotificationCenter.current()
        center.getNotificationSettings { settings in
            guard settings.authorizationStatus == .notDetermined else { return }
            center.requestAuthorization(options: [.alert, .sound, .badge]) { _, _ in }
        }
    }

    func postLocalNotification(
        title: String,
        body: String,
        sessionId: String? = nil,
        kind: String = "info"
    ) {
        let content = UNMutableNotificationContent()
        content.title = title
        content.body = body
        content.sound = .default

        if let sessionId, !sessionId.isEmpty {
            content.threadIdentifier = "nekohub-session-\(sessionId)"
            content.userInfo = ["sessionId": sessionId, "kind": kind]
        } else {
            content.userInfo = ["kind": kind]
        }

        switch kind {
        case "approval":
            content.categoryIdentifier = Self.approvalCategoryId
            if #available(iOS 15.0, *) {
                content.interruptionLevel = .timeSensitive
            }
        case "error":
            content.categoryIdentifier = Self.errorCategoryId
            if #available(iOS 15.0, *) {
                content.interruptionLevel = .timeSensitive
            }
        default:
            content.categoryIdentifier = Self.turnDoneCategoryId
            if #available(iOS 15.0, *) {
                content.interruptionLevel = .active
            }
        }

        let identifier = sessionId.map { "nekohub-\(kind)-\($0)" } ?? "nekohub-\(UUID().uuidString)"
        let req = UNNotificationRequest(
            identifier: identifier,
            content: content,
            trigger: nil
        )
        UNUserNotificationCenter.current().add(req, withCompletionHandler: nil)
    }

    func userNotificationCenter(
        _ center: UNUserNotificationCenter,
        willPresent notification: UNNotification,
        withCompletionHandler completionHandler: @escaping (UNNotificationPresentationOptions) -> Void
    ) {
        completionHandler([.banner, .sound, .list])
    }

    func userNotificationCenter(
        _ center: UNUserNotificationCenter,
        didReceive response: UNNotificationResponse,
        withCompletionHandler completionHandler: @escaping () -> Void
    ) {
        if let sessionId = response.notification.request.content.userInfo["sessionId"] as? String,
           !sessionId.isEmpty {
            DispatchQueue.main.async {
                NotificationCenter.default.post(
                    name: .nekoHubOpenSession,
                    object: nil,
                    userInfo: ["sessionId": sessionId]
                )
            }
        }
        completionHandler()
    }
}

@MainActor
enum HapticService {
    static func fire(_ kind: String) {
        switch kind {
        case "success":
            let gen = UINotificationFeedbackGenerator()
            gen.notificationOccurred(.success)
        case "warning":
            let gen = UINotificationFeedbackGenerator()
            gen.notificationOccurred(.warning)
        case "error":
            let gen = UINotificationFeedbackGenerator()
            gen.notificationOccurred(.error)
        case "medium":
            let gen = UIImpactFeedbackGenerator(style: .medium)
            gen.impactOccurred()
        default:
            let gen = UIImpactFeedbackGenerator(style: .light)
            gen.impactOccurred()
        }
    }
}
