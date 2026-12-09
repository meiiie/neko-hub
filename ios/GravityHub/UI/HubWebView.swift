import SwiftUI
import UIKit
import WebKit

/// Hosts a warm pool of up to 3 WKWebView instances keyed by `ActiveWebTarget.poolKey`
/// so switching between Cloud computers (PC Nhà, Laptop VP, MacBook) or direct hosts
/// takes <50ms without reload.
struct HubWebView: UIViewRepresentable {
    let target: ActiveWebTarget
    let reloadNonce: UUID
    let onOpenHostSwitcher: () -> Void
    let onThemeChanged: (String) -> Void
    let onLoadingChanged: (Bool) -> Void
    let onLoadError: (String?) -> Void

    func makeCoordinator() -> Coordinator {
        Coordinator(
            target: target,
            onOpenHostSwitcher: onOpenHostSwitcher,
            onThemeChanged: onThemeChanged,
            onLoadingChanged: onLoadingChanged,
            onLoadError: onLoadError
        )
    }

    func makeUIView(context: Context) -> UIView {
        let container = UIView(frame: .zero)
        let obsidian = UIColor(red: 17 / 255, green: 17 / 255, blue: 20 / 255, alpha: 1)
        container.backgroundColor = obsidian
        context.coordinator.container = container
        context.coordinator.activate(target: target, nonce: reloadNonce)
        return container
    }

    func updateUIView(_ container: UIView, context: Context) {
        context.coordinator.target = target
        context.coordinator.onOpenHostSwitcher = onOpenHostSwitcher
        context.coordinator.onThemeChanged = onThemeChanged
        context.coordinator.onLoadingChanged = onLoadingChanged
        context.coordinator.onLoadError = onLoadError
        context.coordinator.container = container
        context.coordinator.activate(target: target, nonce: reloadNonce)
    }

    final class Coordinator: NSObject, WKNavigationDelegate, WKUIDelegate, WKScriptMessageHandler {
        private static let maxWarmViews = 3

        var target: ActiveWebTarget
        var onOpenHostSwitcher: () -> Void
        var onThemeChanged: (String) -> Void
        var onLoadingChanged: (Bool) -> Void
        var onLoadError: (String?) -> Void
        weak var container: UIView?

        private var pool: [String: WKWebView] = [:]
        private var lruOrder: [String] = []
        private var loadedURLs: [String: String] = [:]
        private var loadedNonces: [String: UUID] = [:]
        private var finishedKeys: Set<String> = []
        private var activeKey: String?

        init(
            target: ActiveWebTarget,
            onOpenHostSwitcher: @escaping () -> Void,
            onThemeChanged: @escaping (String) -> Void,
            onLoadingChanged: @escaping (Bool) -> Void,
            onLoadError: @escaping (String?) -> Void
        ) {
            self.target = target
            self.onOpenHostSwitcher = onOpenHostSwitcher
            self.onThemeChanged = onThemeChanged
            self.onLoadingChanged = onLoadingChanged
            self.onLoadError = onLoadError
            super.init()
            NotificationCenter.default.addObserver(
                self,
                selector: #selector(handleOpenSessionNotification(_:)),
                name: .nekoHubOpenSession,
                object: nil
            )
        }

        deinit {
            NotificationCenter.default.removeObserver(self)
        }

        @objc private func handleOpenSessionNotification(_ note: Notification) {
            guard let sid = note.userInfo?["sessionId"] as? String,
                  !sid.isEmpty,
                  let key = activeKey,
                  let webView = pool[key],
                  let jsonData = try? JSONSerialization.data(withJSONObject: [sid]),
                  let jsonArr = String(data: jsonData, encoding: .utf8) else { return }
            let js = "window.__nekohubOpenSession && window.__nekohubOpenSession(\(jsonArr)[0]);"
            webView.evaluateJavaScript(js, completionHandler: nil)
        }

        func activate(target: ActiveWebTarget, nonce: UUID) {
            guard let container else { return }
            let key = target.poolKey
            activeKey = key

            let webView: WKWebView
            let isNew: Bool
            if let existing = pool[key] {
                webView = existing
                isNew = false
            } else {
                webView = buildWebView()
                webView.translatesAutoresizingMaskIntoConstraints = false
                container.addSubview(webView)
                NSLayoutConstraint.activate([
                    webView.leadingAnchor.constraint(equalTo: container.leadingAnchor),
                    webView.trailingAnchor.constraint(equalTo: container.trailingAnchor),
                    webView.topAnchor.constraint(equalTo: container.topAnchor),
                    webView.bottomAnchor.constraint(equalTo: container.bottomAnchor),
                ])
                pool[key] = webView
                isNew = true
            }

            lruOrder.removeAll { $0 == key }
            lruOrder.insert(key, at: 0)
            while lruOrder.count > Self.maxWarmViews {
                let evicted = lruOrder.removeLast()
                if let oldView = pool.removeValue(forKey: evicted) {
                    oldView.removeFromSuperview()
                }
                loadedURLs.removeValue(forKey: evicted)
                loadedNonces.removeValue(forKey: evicted)
                finishedKeys.remove(evicted)
            }

            for (vid, view) in pool {
                view.isHidden = (vid != key)
            }
            container.bringSubviewToFront(webView)

            let urlStr = target.url.absoluteString
            let needsLoad = isNew
                || loadedURLs[key] != urlStr
                || loadedNonces[key] != nonce
            if needsLoad {
                finishedKeys.remove(key)
                loadTarget(target, nonce: nonce, into: webView)
            } else {
                let stillLoading = !finishedKeys.contains(key)
                DispatchQueue.main.async { [weak self] in
                    self?.onLoadError(nil)
                    self?.onLoadingChanged(stillLoading)
                }
            }
        }

        private func buildWebView() -> WKWebView {
            let config = WKWebViewConfiguration()
            config.allowsInlineMediaPlayback = true
            config.defaultWebpagePreferences.allowsContentJavaScript = true

            let controller = WKUserContentController()
            let bootstrapJS = """
            window.__GRAVITYHUB_NATIVE__ = Object.freeze({ platform: 'ios', version: '2.4.1', warmPool: true, brand: 'NekoHub' });
            """
            controller.addUserScript(
                WKUserScript(source: bootstrapJS, injectionTime: .atDocumentStart, forMainFrameOnly: true)
            )
            controller.add(WeakBridgeProxy(target: self), name: "gravityHub")
            config.userContentController = controller

            let webView = WKWebView(frame: .zero, configuration: config)
            webView.navigationDelegate = self
            webView.uiDelegate = self
            webView.isOpaque = true
            let obsidian = UIColor(red: 17 / 255, green: 17 / 255, blue: 20 / 255, alpha: 1)
            webView.backgroundColor = obsidian
            webView.scrollView.backgroundColor = obsidian
            webView.scrollView.bounces = false
            webView.scrollView.isScrollEnabled = false
            webView.scrollView.contentInsetAdjustmentBehavior = .never
            webView.allowsBackForwardNavigationGestures = false
            return webView
        }

        private func makeCookie(for target: ActiveWebTarget) -> HTTPCookie? {
            guard let token = target.cookieToken, !token.isEmpty else { return nil }
            if target.cookieName == CloudAccountService.sessionCookieName {
                return CloudAccountService.makeRelayCookie(origin: target.url, token: token)
            }
            return HubAuthService.makeSessionCookie(origin: target.url, token: token)
        }

        func loadTarget(_ target: ActiveWebTarget, nonce: UUID, into webView: WKWebView) {
            loadedURLs[target.poolKey] = target.url.absoluteString
            loadedNonces[target.poolKey] = nonce

            DispatchQueue.main.async { [weak self] in
                self?.onLoadError(nil)
                self?.onLoadingChanged(true)
            }

            var didStart = false
            let startNavigation: (Bool) -> Void = { [weak webView] cookieTimedOut in
                guard !didStart, let webView else { return }
                didStart = true

                var loadURL = target.url
                if cookieTimedOut, target.allowFragmentFallback,
                   let token = target.cookieToken, !token.isEmpty
                {
                    var comps = URLComponents(url: target.url, resolvingAgainstBaseURL: false)
                    comps?.fragment = "token=\(token)"
                    if let fallbackURL = comps?.url {
                        loadURL = fallbackURL
                    }
                }
                var req = URLRequest(url: loadURL)
                req.cachePolicy = .reloadIgnoringLocalCacheData
                req.timeoutInterval = 20
                if let token = target.cookieToken, !token.isEmpty {
                    req.setValue("\(target.cookieName)=\(token)", forHTTPHeaderField: "Cookie")
                }
                webView.load(req)
            }

            if let cookie = makeCookie(for: target) {
                let timeoutWork = DispatchWorkItem { startNavigation(true) }
                DispatchQueue.main.asyncAfter(deadline: .now() + 0.35, execute: timeoutWork)
                webView.configuration.websiteDataStore.httpCookieStore.setCookie(cookie) {
                    DispatchQueue.main.async {
                        timeoutWork.cancel()
                        startNavigation(false)
                    }
                }
            } else {
                startNavigation(false)
            }
        }

        func userContentController(
            _ userContentController: WKUserContentController,
            didReceive message: WKScriptMessage
        ) {
            guard message.name == "gravityHub",
                  let body = message.body as? [String: Any],
                  let type = body["type"] as? String
            else { return }

            DispatchQueue.main.async { [weak self] in
                switch type {
                case "haptic":
                    let kind = body["kind"] as? String ?? "light"
                    HapticService.fire(kind)
                case "notify":
                    let title = body["title"] as? String ?? "NekoHub"
                    let text = body["body"] as? String ?? ""
                    let sessionId = body["sessionId"] as? String
                    let kind = body["kind"] as? String ?? "info"
                    if UIApplication.shared.applicationState != .active || (body["force"] as? Bool == true) {
                        NotificationService.shared.postLocalNotification(
                            title: title,
                            body: text,
                            sessionId: sessionId,
                            kind: kind
                        )
                    }
                case "copyText":
                    if let text = body["text"] as? String {
                        UIPasteboard.general.string = text
                    }
                case "theme":
                    if let theme = body["theme"] as? String {
                        let bg = theme == "light"
                            ? UIColor(red: 246 / 255, green: 246 / 255, blue: 248 / 255, alpha: 1)
                            : UIColor(red: 17 / 255, green: 17 / 255, blue: 20 / 255, alpha: 1)
                        UIView.animate(withDuration: 0.22) {
                            self?.container?.backgroundColor = bg
                            if let key = self?.activeKey, let wv = self?.pool[key] {
                                wv.backgroundColor = bg
                                wv.scrollView.backgroundColor = bg
                            }
                        }
                        self?.onThemeChanged(theme)
                    }
                case "openHostSwitcher":
                    self?.onOpenHostSwitcher()
                default:
                    break
                }
            }
        }

        func webView(_ webView: WKWebView, didCommit navigation: WKNavigation!) {
            guard let key = activeKey, pool[key] === webView else { return }
            DispatchQueue.main.async { [weak self] in
                self?.onLoadError(nil)
            }
        }

        func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
            guard let key = activeKey, pool[key] === webView else { return }
            finishedKeys.insert(key)
            DispatchQueue.main.async { [weak self] in
                self?.onLoadError(nil)
                self?.onLoadingChanged(false)
            }
        }

        func webView(
            _ webView: WKWebView,
            didFailProvisionalNavigation navigation: WKNavigation!,
            withError error: Error
        ) {
            handleNavigationFailure(webView, error: error)
        }

        func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
            handleNavigationFailure(webView, error: error)
        }

        private func handleNavigationFailure(_ webView: WKWebView, error: Error) {
            guard let key = activeKey, pool[key] === webView else { return }
            let nsErr = error as NSError
            if nsErr.code == NSURLErrorCancelled { return }
            DispatchQueue.main.async { [weak self] in
                self?.onLoadingChanged(false)
                self?.onLoadError(error.localizedDescription)
            }
        }

        func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
            if let entry = pool.first(where: { $0.value === webView }) {
                finishedKeys.remove(entry.key)
                if entry.key == activeKey {
                    DispatchQueue.main.async { [weak self] in
                        self?.onLoadingChanged(true)
                    }
                    loadTarget(target, nonce: UUID(), into: webView)
                }
            } else {
                webView.reload()
            }
        }

        func webView(
            _ webView: WKWebView,
            decidePolicyFor navigationResponse: WKNavigationResponse,
            decisionHandler: @escaping (WKNavigationResponsePolicy) -> Void
        ) {
            if navigationResponse.isForMainFrame,
               let http = navigationResponse.response as? HTTPURLResponse
            {
                if http.statusCode == 401 {
                    if let key = activeKey, pool[key] === webView {
                        DispatchQueue.main.async { [weak self] in
                            self?.onLoadingChanged(false)
                            self?.onLoadError("Phiên đăng nhập đã hết hạn (HTTP 401). Hãy bấm Đổi máy tính / Tài khoản để đăng nhập lại.")
                        }
                    }
                    decisionHandler(.cancel)
                    return
                }
                if http.statusCode >= 500 {
                    if let key = activeKey, pool[key] === webView {
                        DispatchQueue.main.async { [weak self] in
                            self?.onLoadingChanged(false)
                            self?.onLoadError("Máy tính đang ngoại tuyến hoặc máy chủ phản hồi HTTP \(http.statusCode). Hãy kiểm tra NekoHub trên PC rồi thử lại.")
                        }
                    }
                    decisionHandler(.cancel)
                    return
                }
            }
            decisionHandler(.allow)
        }

        func webView(
            _ webView: WKWebView,
            decidePolicyFor navigationAction: WKNavigationAction,
            decisionHandler: @escaping (WKNavigationActionPolicy) -> Void
        ) {
            guard let targetURL = navigationAction.request.url else {
                decisionHandler(.allow)
                return
            }
            if navigationAction.navigationType == .linkActivated,
               let scheme = targetURL.scheme?.lowercased(),
               scheme == "http" || scheme == "https",
               let currentHost = target.url.host?.lowercased(),
               targetURL.host?.lowercased() != currentHost
            {
                UIApplication.shared.open(targetURL)
                decisionHandler(.cancel)
                return
            }
            decisionHandler(.allow)
        }

        func webView(
            _ webView: WKWebView,
            createWebViewWith configuration: WKWebViewConfiguration,
            for navigationAction: WKNavigationAction,
            windowFeatures: WKWindowFeatures
        ) -> WKWebView? {
            if let url = navigationAction.request.url {
                UIApplication.shared.open(url)
            }
            return nil
        }
    }
}

private final class WeakBridgeProxy: NSObject, WKScriptMessageHandler {
    weak var target: WKScriptMessageHandler?

    init(target: WKScriptMessageHandler) {
        self.target = target
    }

    func userContentController(
        _ userContentController: WKUserContentController,
        didReceive message: WKScriptMessage
    ) {
        target?.userContentController(userContentController, didReceive: message)
    }
}
