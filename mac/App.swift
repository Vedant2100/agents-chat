// Agents: the unified chat page (unified.html) in its own window.
import AppKit
import Carbon.HIToolbox
import WebKit

class App: NSObject, NSApplicationDelegate, WKNavigationDelegate, WKUIDelegate {
    let home: URL
    var window: NSWindow!
    var page: WKWebView!
    var watch: NSKeyValueObservation?
    var hotKey: EventHotKeyRef?

    init(home: String = "http://127.0.0.1:8764/") { self.home = URL(string: home)! }

    func applicationDidFinishLaunching(_ n: Notification) {
        window = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 1100, height: 780),
                          styleMask: [.titled, .closable, .miniaturizable, .resizable], backing: .buffered, defer: false)
        window.title = "Agents"
        window.minSize = NSSize(width: 400, height: 420)
        window.isReleasedWhenClosed = false
        window.center()
        window.setFrameAutosaveName("main")
        page = WKWebView(frame: .zero, configuration: WKWebViewConfiguration())
        page.navigationDelegate = self
        page.uiDelegate = self
        window.contentView = page
        page.load(URLRequest(url: home))
        watch = page.observe(\.title) { w, _ in
            // the page's title starts with "(2)" when two agents are waiting
            let t = w.title ?? ""
            NSApp.dockTile.badgeLabel = t.hasPrefix("(") ? String(t.dropFirst().prefix { $0.isNumber }) : nil
        }
        buildMenu()
        registerHotKey()
        showWindow()
    }

    func showWindow() {
        window.makeKeyAndOrderFront(nil)
        NSApp.activate(ignoringOtherApps: true)
    }

    func applicationShouldHandleReopen(_ s: NSApplication, hasVisibleWindows: Bool) -> Bool { showWindow(); return true }
    func applicationShouldTerminateAfterLastWindowClosed(_ s: NSApplication) -> Bool { false }

    @objc func reload() { page.load(URLRequest(url: home)) }

    // MARK: only the local page loads here; every other link opens in the default browser

    func openOutside(_ url: URL?) {
        if let url, ["http", "https", "mailto"].contains(url.scheme?.lowercased() ?? "") { NSWorkspace.shared.open(url) }
    }

    func webView(_ w: WKWebView, decidePolicyFor a: WKNavigationAction, decisionHandler done: @escaping (WKNavigationActionPolicy) -> Void) {
        let url = a.request.url
        if url?.host == home.host && url?.port == home.port || a.targetFrame == nil || url?.scheme == "about" { return done(.allow) }
        openOutside(url)
        done(.cancel)
    }

    func webView(_ w: WKWebView, createWebViewWith c: WKWebViewConfiguration, for a: WKNavigationAction, windowFeatures f: WKWindowFeatures) -> WKWebView? {
        openOutside(a.request.url)
        return nil
    }

    func webView(_ w: WKWebView, didFailProvisionalNavigation n: WKNavigation!, withError e: Error) {
        w.loadHTMLString("<meta name=color-scheme content='light dark'><p style='font:15px system-ui;text-align:center;margin-top:30vh'>Waiting for the chat server. If this stays, start the chats again.</p>", baseURL: nil)
        DispatchQueue.main.asyncAfter(deadline: .now() + 2) { self.reload() }
    }

    func webViewWebContentProcessDidTerminate(_ w: WKWebView) { reload() }

    func webView(_ w: WKWebView, requestMediaCapturePermissionFor o: WKSecurityOrigin, initiatedByFrame f: WKFrameInfo, type: WKMediaCaptureType, decisionHandler done: @escaping (WKPermissionDecision) -> Void) {
        done(o.host == home.host && type == .microphone ? .grant : .deny)
    }

    func webView(_ w: WKWebView, runOpenPanelWith p: WKOpenPanelParameters, initiatedByFrame f: WKFrameInfo, completionHandler done: @escaping ([URL]?) -> Void) {
        let o = NSOpenPanel()
        o.allowsMultipleSelection = p.allowsMultipleSelection
        o.begin { done($0 == .OK ? o.urls : nil) }
    }

    // MARK: menu and the ⌥⌘A shortcut

    func buildMenu() {
        let main = NSMenu()
        func menu(_ title: String, _ items: [NSMenuItem]) {
            let top = NSMenuItem(), m = NSMenu(title: title)
            items.forEach(m.addItem)
            top.submenu = m
            main.addItem(top)
        }
        func item(_ t: String, _ s: Selector, _ k: String, _ mods: NSEvent.ModifierFlags = .command) -> NSMenuItem {
            let i = NSMenuItem(title: t, action: s, keyEquivalent: k)
            i.keyEquivalentModifierMask = mods
            return i
        }
        let again = item("Reload", #selector(reload), "r")
        again.target = self
        menu("Agents", [item("Hide Agents", #selector(NSApplication.hide(_:)), "h"), .separator(),
                        item("Quit Agents", #selector(NSApplication.terminate(_:)), "q")])
        menu("Edit", [item("Undo", Selector(("undo:")), "z"), item("Redo", Selector(("redo:")), "z", [.command, .shift]), .separator(),
                      item("Cut", #selector(NSText.cut(_:)), "x"), item("Copy", #selector(NSText.copy(_:)), "c"),
                      item("Paste", #selector(NSText.paste(_:)), "v"), item("Select All", #selector(NSText.selectAll(_:)), "a")])
        menu("Window", [again, item("Minimize", #selector(NSWindow.performMiniaturize(_:)), "m"),
                        item("Close", #selector(NSWindow.performClose(_:)), "w")])
        NSApp.mainMenu = main
    }

    func registerHotKey() {
        var spec = EventTypeSpec(eventClass: OSType(kEventClassKeyboard), eventKind: UInt32(kEventHotKeyPressed))
        InstallEventHandler(GetApplicationEventTarget(), { _, _, me in
            let app = Unmanaged<App>.fromOpaque(me!).takeUnretainedValue()
            if NSApp.isActive && app.window.isKeyWindow { NSApp.hide(nil) } else { app.showWindow() }
            return noErr
        }, 1, &spec, Unmanaged.passUnretained(self).toOpaque(), nil)
        RegisterEventHotKey(UInt32(kVK_ANSI_A), UInt32(optionKey | cmdKey), EventHotKeyID(signature: 0x41474E54, id: 1),
                            GetApplicationEventTarget(), 0, &hotKey)
    }
}
