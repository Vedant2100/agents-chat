// Agents: one window for the unified chat page plus the real chatgpt.com, claude.ai and muse.ai.
// The sites run as they would in a browser: this app adds no scripts to them and reads nothing from them.
import AppKit
import Carbon.HIToolbox
import WebKit

struct Site {
    let id: String, home: String
    let new: String?  // opens a new chat with the text that follows; nil if the site has no such link
    let hosts: [String]  // links to these stay in the tab; other links open in the default browser
}

let sites = [
    Site(id: "chatgpt", home: "https://chatgpt.com/", new: "https://chatgpt.com/?q=",
         hosts: ["chatgpt.com", "openai.com"]),
    Site(id: "claude", home: "https://claude.ai/new", new: "https://claude.ai/new?q=",
         hosts: ["claude.ai", "claude.com", "anthropic.com"]),
    Site(id: "muse", home: "https://muse.ai/", new: nil,
         hosts: ["muse.ai", "meta.ai", "meta.com", "facebook.com"]),
]

func belongs(_ url: URL?, to hosts: [String]) -> Bool {
    guard let h = url?.host?.lowercased() else { return false }
    return hosts.contains { h == $0 || h.hasSuffix("." + $0) }
}

func openOutside(_ url: URL?) {
    if let url, ["http", "https", "mailto"].contains(url.scheme?.lowercased() ?? "") { NSWorkspace.shared.open(url) }
}

class App: NSObject, NSApplicationDelegate, NSWindowDelegate, WKNavigationDelegate, WKUIDelegate,
    WKScriptMessageHandler, WKDownloadDelegate {
    let hubURL: URL
    var window: NSWindow!
    var hub: WKWebView!
    var pages: [String: WKWebView] = [:]  // made the first time each site is opened
    var room: CGFloat = 0  // how much of the right side the page's list of agents takes; 0 when it is hidden
    var shown = ""  // the site on screen, or "" for the agents
    var popups: [WKWebView: NSWindow] = [:]  // sign-in windows
    var watch: [NSKeyValueObservation] = []
    var hotKey: EventHotKeyRef?

    init(hub: String = "http://127.0.0.1:8764/") { hubURL = URL(string: hub)! }

    func applicationDidFinishLaunching(_ n: Notification) {
        window = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 1100, height: 780),
                          styleMask: [.titled, .closable, .miniaturizable, .resizable], backing: .buffered, defer: false)
        window.title = "Agents"
        window.minSize = NSSize(width: 480, height: 420)
        window.isReleasedWhenClosed = false
        window.delegate = self
        window.center()
        window.setFrameAutosaveName("main")

        let config = WKWebViewConfiguration()
        config.userContentController.add(self, name: "agents")  // only the local page can send messages to the app
        hub = make(config)
        hub.frame = window.contentView!.bounds
        hub.autoresizingMask = [.width, .height]
        window.contentView!.addSubview(hub)
        hub.load(URLRequest(url: hubURL))
        watch.append(hub.observe(\.title) { [weak self] w, _ in
            // the page's title starts with "(2)" when two agents are waiting
            let t = w.title ?? ""
            NSApp.dockTile.badgeLabel = t.hasPrefix("(") ? String(t.dropFirst().prefix { $0.isNumber }) : nil
            self?.updateTitle()
        })
        buildMenu()
        // ⌘B always means the list, even where a site would use it for bold
        NSEvent.addLocalMonitorForEvents(matching: .keyDown) { [weak self] e in
            guard let self, e.window === self.window, e.charactersIgnoringModifiers?.lowercased() == "b",
                  e.modifierFlags.intersection(.deviceIndependentFlagsMask).subtracting(.capsLock) == .command else { return e }
            if !e.isARepeat { self.toggleList() }
            return nil
        }
        registerHotKey()
        showWindow()
    }

    func make(_ config: WKWebViewConfiguration) -> WKWebView {
        let w = WKWebView(frame: .zero, configuration: config)
        w.navigationDelegate = self
        w.uiDelegate = self
        w.allowsBackForwardNavigationGestures = true
        return w
    }

    func showWindow() {
        window.makeKeyAndOrderFront(nil)
        NSApp.activate(ignoringOtherApps: true)
    }

    func applicationShouldHandleReopen(_ s: NSApplication, hasVisibleWindows: Bool) -> Bool { showWindow(); return true }
    func applicationShouldTerminateAfterLastWindowClosed(_ s: NSApplication) -> Bool { false }

    /// The address is always in the title bar, so you can see which site you are typing into.
    func updateTitle() {
        window.title = shown.isEmpty ? "Agents" : (pages[shown]?.url?.host ?? shown)
    }

    // MARK: tabs

    func userContentController(_ c: WKUserContentController, didReceive m: WKScriptMessage) {
        let o = m.frameInfo.securityOrigin
        guard m.frameInfo.isMainFrame, o.host == hubURL.host, o.port == hubURL.port ?? 0,
              let body = m.body as? [String: String] else { return }
        if let id = body["ask"], let text = body["text"], let site = sites.first(where: { $0.id == id }), let new = site.new {
            let safe = CharacterSet(charactersIn: "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_.~")
            if let q = text.addingPercentEncoding(withAllowedCharacters: safe), let url = URL(string: new + q) {
                page(site).load(URLRequest(url: url))
            }
        } else if let id = body["show"] {
            show(id)
        } else if let w = body["room"].flatMap(Double.init), w >= 0, w < 600 {
            room = w
            for w in pages.values { place(w) }
        }
    }

    func page(_ site: Site) -> WKWebView {
        if let w = pages[site.id] { return w }
        let w = make(WKWebViewConfiguration())
        place(w)
        w.autoresizingMask = [.width, .height]
        w.isHidden = true
        window.contentView!.addSubview(w)
        pages[site.id] = w
        watch.append(w.observe(\.url) { [weak self] _, _ in self?.updateTitle() })
        return w
    }

    func place(_ w: WKWebView) {
        let b = window.contentView!.bounds
        w.frame = NSRect(x: 0, y: 0, width: max(b.width - room, 100), height: b.height)
    }

    func show(_ id: String) {
        shown = ""
        if let site = sites.first(where: { $0.id == id }) {
            shown = id
            let w = page(site)
            if w.url == nil && !w.isLoading { w.load(URLRequest(url: URL(string: site.home)!)) }
        }
        for (k, w) in pages { w.isHidden = k != shown }
        window.makeFirstResponder(shown.isEmpty ? hub : pages[shown])
        updateTitle()
    }

    @objc func nextTab() { hub.evaluateJavaScript("hub.step(1)") }
    @objc func previousTab() { hub.evaluateJavaScript("hub.step(-1)") }
    @objc func toggleList() { hub.evaluateJavaScript("hub.toggle()") }
    @objc func reload() { (shown.isEmpty ? hub : pages[shown])?.reload() }
    @objc func back() { (shown.isEmpty ? nil : pages[shown])?.goBack() }

    // MARK: links, sign-in windows, downloads

    func hosts(for w: WKWebView) -> [String]? {
        pages.first { $0.value === w }.flatMap { p in sites.first { $0.id == p.key }?.hosts }
    }

    func webView(_ w: WKWebView, decidePolicyFor a: WKNavigationAction, decisionHandler done: @escaping (WKNavigationActionPolicy) -> Void) {
        let url = a.request.url
        if a.shouldPerformDownload { return done(.download) }
        if w === hub {
            let local = url?.host == hubURL.host && url?.port == hubURL.port
            if local || a.targetFrame == nil || url?.scheme == "about" { return done(.allow) }
            openOutside(url)
            return done(.cancel)
        }
        // a clicked link that leaves the site opens in the browser; sign-in redirects stay
        if a.navigationType == .linkActivated, a.targetFrame?.isMainFrame == true,
           let own = hosts(for: w), !belongs(url, to: own) {
            openOutside(url)
            return done(.cancel)
        }
        done(.allow)
    }

    func webView(_ w: WKWebView, decidePolicyFor r: WKNavigationResponse, decisionHandler done: @escaping (WKNavigationResponsePolicy) -> Void) {
        done(r.canShowMIMEType ? .allow : .download)
    }

    func webView(_ w: WKWebView, createWebViewWith config: WKWebViewConfiguration, for a: WKNavigationAction, windowFeatures f: WKWindowFeatures) -> WKWebView? {
        if w === hub { openOutside(a.request.url); return nil }
        if a.navigationType == .linkActivated && f.width == nil {
            if let own = hosts(for: w), belongs(a.request.url, to: own) { w.load(a.request) } else { openOutside(a.request.url) }
            return nil
        }
        let p = make(config)
        let win = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 520, height: 680),
                           styleMask: [.titled, .closable, .resizable], backing: .buffered, defer: false)
        win.isReleasedWhenClosed = false
        win.contentView = p
        win.delegate = self
        win.title = a.request.url?.host ?? "Sign in"
        win.center()
        popups[p] = win
        watch.append(p.observe(\.url) { [weak win] p, _ in win?.title = p.url?.host ?? "Sign in" })
        win.makeKeyAndOrderFront(nil)
        return p
    }

    func webViewDidClose(_ w: WKWebView) { popups[w]?.close() }

    func windowWillClose(_ n: Notification) {
        if let p = popups.first(where: { $0.value === n.object as? NSWindow })?.key { popups[p] = nil }
    }

    func webView(_ w: WKWebView, didFailProvisionalNavigation n: WKNavigation!, withError e: Error) {
        guard w === hub else { return }
        w.loadHTMLString("<meta name=color-scheme content='light dark'><p style='font:15px system-ui;text-align:center;margin-top:30vh'>Waiting for the chat server. If this stays, open Instinct Chat.</p>", baseURL: nil)
        DispatchQueue.main.asyncAfter(deadline: .now() + 2) { w.load(URLRequest(url: self.hubURL)) }
    }

    func webViewWebContentProcessDidTerminate(_ w: WKWebView) { w.reload() }

    func webView(_ w: WKWebView, navigationAction a: WKNavigationAction, didBecome d: WKDownload) { d.delegate = self }
    func webView(_ w: WKWebView, navigationResponse r: WKNavigationResponse, didBecome d: WKDownload) { d.delegate = self }
    func download(_ d: WKDownload, decideDestinationUsing r: URLResponse, suggestedFilename name: String, completionHandler done: @escaping (URL?) -> Void) {
        let p = NSSavePanel()
        p.nameFieldStringValue = name
        p.begin { ok in
            if ok == .OK, let u = p.url { try? FileManager.default.removeItem(at: u); done(u) } else { done(nil) }
        }
    }

    // MARK: things a browser asks about

    func webView(_ w: WKWebView, requestMediaCapturePermissionFor o: WKSecurityOrigin, initiatedByFrame f: WKFrameInfo, type: WKMediaCaptureType, decisionHandler done: @escaping (WKPermissionDecision) -> Void) {
        done(w === hub && o.host == hubURL.host && type == .microphone ? .grant : .prompt)
    }

    func webView(_ w: WKWebView, runOpenPanelWith p: WKOpenPanelParameters, initiatedByFrame f: WKFrameInfo, completionHandler done: @escaping ([URL]?) -> Void) {
        let o = NSOpenPanel()
        o.allowsMultipleSelection = p.allowsMultipleSelection
        o.canChooseDirectories = p.allowsDirectories
        o.begin { done($0 == .OK ? o.urls : nil) }
    }

    func ask(_ text: String, _ f: WKFrameInfo, cancel: Bool) -> Bool {
        let a = NSAlert()
        a.messageText = f.securityOrigin.host
        a.informativeText = text
        a.addButton(withTitle: "OK")
        if cancel { a.addButton(withTitle: "Cancel") }
        return a.runModal() == .alertFirstButtonReturn
    }
    func webView(_ w: WKWebView, runJavaScriptAlertPanelWithMessage m: String, initiatedByFrame f: WKFrameInfo, completionHandler done: @escaping () -> Void) {
        _ = ask(m, f, cancel: false); done()
    }
    func webView(_ w: WKWebView, runJavaScriptConfirmPanelWithMessage m: String, initiatedByFrame f: WKFrameInfo, completionHandler done: @escaping (Bool) -> Void) {
        done(ask(m, f, cancel: true))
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
        func item(_ t: String, _ s: Selector, _ k: String, _ mods: NSEvent.ModifierFlags = .command, own: Bool = false) -> NSMenuItem {
            let i = NSMenuItem(title: t, action: s, keyEquivalent: k)
            i.keyEquivalentModifierMask = mods
            if own { i.target = self }
            return i
        }
        menu("Agents", [item("Hide Agents", #selector(NSApplication.hide(_:)), "h"), .separator(),
                        item("Quit Agents", #selector(NSApplication.terminate(_:)), "q")])
        menu("Edit", [item("Undo", Selector(("undo:")), "z"), item("Redo", Selector(("redo:")), "z", [.command, .shift]), .separator(),
                      item("Cut", #selector(NSText.cut(_:)), "x"), item("Copy", #selector(NSText.copy(_:)), "c"),
                      item("Paste", #selector(NSText.paste(_:)), "v"), item("Select All", #selector(NSText.selectAll(_:)), "a")])
        menu("View", [item("Next Tab", #selector(nextTab), "\t", .control, own: true),
                      item("Previous Tab", #selector(previousTab), "\u{19}", [.control, .shift], own: true),
                      item("Show or Hide the List", #selector(toggleList), "b", own: true), .separator(),
                      item("Back", #selector(back), "[", own: true), item("Reload", #selector(reload), "r", own: true)])
        menu("Window", [item("Minimize", #selector(NSWindow.performMiniaturize(_:)), "m"),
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
