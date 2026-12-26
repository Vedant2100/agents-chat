// Agents: the unified chat page (unified.html) in its own window, with the real ChatGPT, Claude and Muse sites beside its list.
import AppKit
import Carbon.HIToolbox
import WebKit

/// Links to a site's own hosts stay in the app; other links open in the default browser.
let sites: [String: (home: String, hosts: [String])] = [
    "chatgpt": ("https://chatgpt.com/", ["chatgpt.com", "openai.com"]),
    "claude": ("https://claude.ai/new", ["claude.ai", "claude.com", "anthropic.com"]),
    "muse": ("https://muse.ai/", ["muse.ai", "meta.ai", "meta.com", "facebook.com"]),
]

class App: NSObject, NSApplicationDelegate, NSWindowDelegate, WKNavigationDelegate, WKUIDelegate, WKScriptMessageHandler, WKDownloadDelegate {
    let home: URL
    var window: NSWindow!
    var page: WKWebView!
    var opened: [String: WKWebView] = [:]  // each site's view, made the first time it is shown
    var shown = ""  // the site on screen, or "" for the chats
    var popups: [WKWebView: NSWindow] = [:]  // sign-in windows
    var watch: [NSKeyValueObservation] = []
    var hotKey: EventHotKeyRef?

    init(home: String = "http://127.0.0.1:8764/") { self.home = URL(string: home)! }

    func applicationDidFinishLaunching(_ n: Notification) {
        window = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 1100, height: 780),
                          styleMask: [.titled, .closable, .miniaturizable, .resizable], backing: .buffered, defer: false)
        window.title = "Agents"
        window.minSize = NSSize(width: 400, height: 420)
        window.isReleasedWhenClosed = false
        window.delegate = self
        window.center()
        window.setFrameAutosaveName("main")
        let config = WKWebViewConfiguration()
        config.userContentController.add(self, name: "sites")  // only the local page gets this
        page = make(config)
        page.frame = window.contentView!.bounds
        page.autoresizingMask = [.width, .height]
        window.contentView!.addSubview(page)
        page.load(URLRequest(url: home))
        watch.append(page.observe(\.title) { w, _ in
            // the page's title starts with "(2)" when two agents are waiting
            let t = w.title ?? ""
            NSApp.dockTile.badgeLabel = t.hasPrefix("(") ? String(t.dropFirst().prefix { $0.isNumber }) : nil
        })
        NSEvent.addLocalMonitorForEvents(matching: .keyDown) { [weak self] e in  // ⌘B is for the list, also while a site is on screen
            guard let self, !self.shown.isEmpty, e.window === self.window, e.charactersIgnoringModifiers?.lowercased() == "b",
                  e.modifierFlags.intersection([.command, .shift, .option, .control]) == .command else { return e }
            if !e.isARepeat { self.page.evaluateJavaScript("hub.toggle()") }
            return nil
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

    func make(_ config: WKWebViewConfiguration) -> WKWebView {
        let w = WKWebView(frame: .zero, configuration: config)
        w.navigationDelegate = self
        w.uiDelegate = self
        return w
    }

    @objc func reload() {
        guard let site = opened[shown] else { page.load(URLRequest(url: home)); return }
        if belongs(site.url, to: shown) { site.reload() } else { site.load(URLRequest(url: URL(string: sites[shown]!.home)!)) }
    }

    // MARK: the real sites. The app adds no scripts to them and reads nothing from them

    /// The local page says which site to show and where its list ends.
    func userContentController(_ c: WKUserContentController, didReceive m: WKScriptMessage) {
        let o = m.frameInfo.securityOrigin
        guard m.frameInfo.isMainFrame, o.host == home.host, o.port == home.port ?? 0,
              let body = m.body as? [String: Any], let id = body["show"] as? String, let left = body["left"] as? Double else { return }
        show(id, left: min(max(left, 0), 300))
    }

    func show(_ id: String, left: CGFloat) {
        shown = sites[id] == nil ? "" : id
        if let site = sites[id] {
            let w = opened[id] ?? make(WKWebViewConfiguration())
            let b = window.contentView!.bounds
            w.frame = NSRect(x: left, y: 0, width: b.width - left, height: b.height)
            if opened[id] == nil {
                opened[id] = w
                w.autoresizingMask = [.width, .height]
                w.allowsBackForwardNavigationGestures = true
                window.contentView!.addSubview(w)
                watch.append(w.observe(\.url) { [weak self] _, _ in self?.updateTitle() })
                w.load(URLRequest(url: URL(string: site.home)!))
            }
        }
        for (k, w) in opened { w.isHidden = k != shown }
        window.makeFirstResponder(opened[shown] ?? page)
        updateTitle()
    }

    /// The title bar shows the address of the site you are typing into.
    func updateTitle() { window.title = opened[shown].map { $0.url?.host ?? shown } ?? "Agents" }

    func belongs(_ url: URL?, to id: String) -> Bool {
        guard let h = url?.host?.lowercased(), let own = sites[id]?.hosts else { return false }
        return own.contains { h == $0 || h.hasSuffix("." + $0) }
    }

    func windowDidResize(_ n: Notification) {  // the list may have changed width; the page's own resize event waits while the window is covered
        if !shown.isEmpty { page.evaluateJavaScript("web.place()") }
    }

    func windowWillClose(_ n: Notification) {
        if let p = popups.first(where: { $0.value === n.object as? NSWindow })?.key { popups[p] = nil }
    }
    func webViewDidClose(_ w: WKWebView) { popups[w]?.close() }

    // MARK: links. Outside links open in the default browser

    func openOutside(_ url: URL?) {
        if let url, ["http", "https", "mailto"].contains(url.scheme?.lowercased() ?? "") { NSWorkspace.shared.open(url) }
    }

    func webView(_ w: WKWebView, decidePolicyFor a: WKNavigationAction, decisionHandler done: @escaping (WKNavigationActionPolicy) -> Void) {
        let url = a.request.url
        if w !== page {
            if a.shouldPerformDownload { return done(.download) }
            // a clicked link that leaves the site; sign-in redirects stay
            if a.navigationType == .linkActivated, a.targetFrame?.isMainFrame == true,
               let id = opened.first(where: { $0.value === w })?.key, !belongs(url, to: id) {
                openOutside(url)
                return done(.cancel)
            }
            return done(.allow)
        }
        if url?.host == home.host && url?.port == home.port || a.targetFrame == nil || url?.scheme == "about" { return done(.allow) }
        openOutside(url)
        done(.cancel)
    }

    func webView(_ w: WKWebView, createWebViewWith c: WKWebViewConfiguration, for a: WKNavigationAction, windowFeatures f: WKWindowFeatures) -> WKWebView? {
        guard w !== page, a.navigationType != .linkActivated || f.width != nil else {
            if let id = opened.first(where: { $0.value === w })?.key, belongs(a.request.url, to: id) { w.load(a.request) } else { openOutside(a.request.url) }
            return nil
        }
        let p = make(c)
        let win = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 520, height: 680), styleMask: [.titled, .closable, .resizable], backing: .buffered, defer: false)
        win.isReleasedWhenClosed = false
        win.contentView = p
        win.delegate = self
        win.title = a.request.url?.host ?? ""
        watch.append(p.observe(\.url) { [weak win] p, _ in win?.title = p.url?.host ?? "" })
        win.center()
        win.makeKeyAndOrderFront(nil)
        popups[p] = win
        return p
    }

    func webView(_ w: WKWebView, decidePolicyFor r: WKNavigationResponse, decisionHandler done: @escaping (WKNavigationResponsePolicy) -> Void) {
        done(w === page || r.canShowMIMEType ? .allow : .download)
    }
    func webView(_ w: WKWebView, navigationAction a: WKNavigationAction, didBecome d: WKDownload) { d.delegate = self }
    func webView(_ w: WKWebView, navigationResponse r: WKNavigationResponse, didBecome d: WKDownload) { d.delegate = self }
    func download(_ d: WKDownload, decideDestinationUsing r: URLResponse, suggestedFilename name: String, completionHandler done: @escaping (URL?) -> Void) {
        let p = NSSavePanel()
        p.nameFieldStringValue = name
        p.begin { ok in
            guard ok == .OK, let u = p.url else { return done(nil) }
            try? FileManager.default.removeItem(at: u)  // the save panel already asked about replacing it
            done(u)
        }
    }

    func webView(_ w: WKWebView, didFailProvisionalNavigation n: WKNavigation!, withError e: Error) {
        guard w === page else {
            if (e as NSError).domain == NSURLErrorDomain, (e as NSError).code != NSURLErrorCancelled {
                w.loadHTMLString("<meta name=color-scheme content='light dark'><p style='font:15px system-ui;text-align:center;margin-top:30vh'>Can't connect. Press ⌘R to try again.</p>", baseURL: nil)
            }
            return
        }
        w.loadHTMLString("<meta name=color-scheme content='light dark'><p style='font:15px system-ui;text-align:center;margin-top:30vh'>Waiting for the chat server. If this stays, open Instinct Chat.</p>", baseURL: nil)
        DispatchQueue.main.asyncAfter(deadline: .now() + 2) { self.page.load(URLRequest(url: self.home)) }
    }

    func webViewWebContentProcessDidTerminate(_ w: WKWebView) { if w === page { page.load(URLRequest(url: home)) } else { w.reload() } }

    func webView(_ w: WKWebView, requestMediaCapturePermissionFor o: WKSecurityOrigin, initiatedByFrame f: WKFrameInfo, type: WKMediaCaptureType, decisionHandler done: @escaping (WKPermissionDecision) -> Void) {
        done(w !== page ? .prompt : o.host == home.host && type == .microphone ? .grant : .deny)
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
