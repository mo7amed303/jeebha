import SwiftUI
import WebKit
import UIKit

@main
struct JeebhaApp: App {
    var body: some Scene {
        WindowGroup { JeebhaScreen() }
    }
}

struct JeebhaScreen: UIViewRepresentable {
    let home = URL(string: "https://jeebha-p7eg.onrender.com/?v=6")!

    func makeCoordinator() -> Coordinator { Coordinator() }

    func makeUIView(context: Context) -> WKWebView {
        let configuration = WKWebViewConfiguration()
        configuration.websiteDataStore = .default()
        configuration.preferences.javaScriptCanOpenWindowsAutomatically = false
        let web = WKWebView(frame: .zero, configuration: configuration)
        web.navigationDelegate = context.coordinator
        web.uiDelegate = context.coordinator
        web.allowsBackForwardNavigationGestures = true
        web.backgroundColor = .systemBackground
        web.scrollView.keyboardDismissMode = .interactive
        web.load(URLRequest(url: home))
        return web
    }

    func updateUIView(_ uiView: WKWebView, context: Context) {}

    final class Coordinator: NSObject, WKNavigationDelegate, WKUIDelegate {
        func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
            guard let url = action.request.url, url.scheme == "https" else {
                decisionHandler(.cancel)
                return
            }
            if action.targetFrame?.isMainFrame == false {
                decisionHandler(.allow)
                return
            }
            if url.host == "jeebha-p7eg.onrender.com" {
                decisionHandler(.allow)
            } else {
                decisionHandler(.cancel)
                if action.navigationType == .linkActivated { UIApplication.shared.open(url) }
            }
        }
        func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration, for action: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
            if let url = action.request.url, url.scheme == "https" {
                if url.host == "jeebha-p7eg.onrender.com" { webView.load(action.request) }
                else { UIApplication.shared.open(url) }
            }
            return nil
        }
    }
}

