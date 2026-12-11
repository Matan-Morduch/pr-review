import Cocoa
import WebKit

let info = Bundle.main
let environment = ProcessInfo.processInfo.environment
let projectPath = environment["PR_REVIEW_PROJECT"] ?? (info.object(forInfoDictionaryKey: "PRProjectPath") as? String) ?? ""
let serverURL = URL(string: (info.object(forInfoDictionaryKey: "PRServerURL") as? String) ?? "http://127.0.0.1:5199")!
let startURL = URL(string: environment["PR_REVIEW_URL"] ?? serverURL.absoluteString) ?? serverURL
let supportFolder = FileManager.default.homeDirectoryForCurrentUser
  .appendingPathComponent("Library/Application Support/pr-review")
let maxAttempts = 120

final class AppDelegate: NSObject, NSApplicationDelegate, WKNavigationDelegate, WKUIDelegate {
  var window: NSWindow!
  var webView: WKWebView!
  var attempts = 0
  var askedToStartServer = false
  var showingApp = false
  var healthTimer: Timer?
  var misses = 0
  var banner: NSTextField?

  func applicationDidFinishLaunching(_ notification: Notification) {
    webView = WKWebView(frame: .zero, configuration: WKWebViewConfiguration())
    webView.navigationDelegate = self
    webView.uiDelegate = self
    webView.allowsMagnification = true
    if #available(macOS 13.3, *) { webView.isInspectable = true }

    window = NSWindow(
      contentRect: NSRect(x: 0, y: 0, width: 1500, height: 950),
      styleMask: [.titled, .closable, .miniaturizable, .resizable],
      backing: .buffered,
      defer: false
    )
    window.title = "PR Review"
    window.center()
    window.setFrameAutosaveName("PRReviewMainWindow")
    window.contentView = webView
    window.makeKeyAndOrderFront(nil)

    NSApp.mainMenu = buildMenu()
    NSApp.activate(ignoringOtherApps: true)
    showStatus("Starting PR Review…", detail: "")
    connect()
  }

  func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool { true }

  func connect() {
    var request = URLRequest(url: serverURL)
    request.timeoutInterval = 1
    URLSession.shared.dataTask(with: request) { _, response, _ in
      let isUp = (response as? HTTPURLResponse) != nil
      DispatchQueue.main.async { self.serverAnswered(isUp) }
    }.resume()
  }

  func serverAnswered(_ isUp: Bool) {
    if isUp {
      showingApp = true
      webView.load(URLRequest(url: startURL))
      watchHealth()
      return
    }
    let isLocal = ["127.0.0.1", "localhost"].contains(serverURL.host ?? "")
    if !isLocal {
      showStatus("Waiting for \(serverURL.host ?? "the server")…", detail: "\(unreachableReason()) Trying again every few seconds.")
      DispatchQueue.main.asyncAfter(deadline: .now() + 3) { self.connect() }
      return
    }
    if !askedToStartServer {
      askedToStartServer = true
      if let failure = startServer() {
        showStatus("Could not start the local server", detail: failure)
        return
      }
      showStatus("Starting the local server…", detail: projectPath)
    }
    attempts += 1
    if attempts > maxAttempts {
      showStatus(
        "The local server did not start",
        detail: "See \(supportFolder.path)/server.log — or run “npm run dev” in \(projectPath) and reopen this app."
      )
      return
    }
    DispatchQueue.main.asyncAfter(deadline: .now() + 0.5) { self.connect() }
  }

  func watchHealth() {
    healthTimer?.invalidate()
    healthTimer = Timer.scheduledTimer(withTimeInterval: 10, repeats: true) { [weak self] _ in self?.checkHealth() }
  }

  func checkHealth() {
    var request = URLRequest(url: serverURL)
    request.timeoutInterval = 5
    request.cachePolicy = .reloadIgnoringLocalCacheData
    URLSession.shared.dataTask(with: request) { _, response, _ in
      let isUp = (response as? HTTPURLResponse) != nil
      let reason = isUp ? "" : self.unreachableReason()
      DispatchQueue.main.async {
        if isUp {
          self.misses = 0
          self.hideBanner()
        } else {
          self.misses += 1
          if self.misses >= 2 { self.showBanner("\(serverURL.host ?? "The server") is unavailable. \(reason)") }
        }
      }
    }.resume()
  }

  func showBanner(_ text: String) {
    let label = banner ?? {
      let field = NSTextField(labelWithString: "")
      field.drawsBackground = true
      field.backgroundColor = NSColor(red: 0.62, green: 0.13, blue: 0.11, alpha: 0.96)
      field.textColor = .white
      field.font = .systemFont(ofSize: 13, weight: .medium)
      field.alignment = .center
      field.lineBreakMode = .byWordWrapping
      field.maximumNumberOfLines = 2
      field.autoresizingMask = [.width, .minYMargin]
      webView.addSubview(field)
      banner = field
      return field
    }()
    label.stringValue = text
    label.frame = NSRect(x: 0, y: webView.bounds.height - 40, width: webView.bounds.width, height: 40)
    label.isHidden = false
  }

  func hideBanner() {
    banner?.isHidden = true
  }

  func run(_ path: String, _ arguments: [String]) -> String {
    let process = Process()
    process.executableURL = URL(fileURLWithPath: path)
    process.arguments = arguments
    let pipe = Pipe()
    process.standardOutput = pipe
    process.standardError = Pipe()
    do { try process.run() } catch { return "" }
    process.waitUntilExit()
    return String(data: pipe.fileHandleForReading.readDataToEndOfFile(), encoding: .utf8) ?? ""
  }

  func interface(of output: String) -> String? {
    output.split(separator: "\n").first { $0.contains("interface:") }.map { $0.replacingOccurrences(of: "interface:", with: "").trimmingCharacters(in: .whitespaces) }
  }

  func unreachableReason() -> String {
    let tailscale = interface(of: run("/sbin/route", ["-n", "get", "controlplane.tailscale.com"]))
    let normal = interface(of: run("/sbin/route", ["-n", "get", "default"]))
    if let tailscale, let normal, tailscale != normal, tailscale.hasPrefix("utun"), !run("/sbin/ifconfig", [tailscale]).contains("inet 100.") {
      let openvpn = NSWorkspace.shared.runningApplications.contains { ($0.bundleIdentifier ?? "").lowercased().contains("openvpn") }
      return "The \(openvpn ? "OpenVPN " : "")VPN on this Mac is on and takes Tailscale's traffic, so \(serverURL.host ?? "the server") cannot be reached. Turn the VPN off."
    }
    return "Check that \(serverURL.host ?? "the server") is on and that Tailscale is connected on this Mac."
  }

  func startServer() -> String? {
    do {
      try FileManager.default.createDirectory(at: supportFolder, withIntermediateDirectories: true)
      let logURL = supportFolder.appendingPathComponent("server.log")
      FileManager.default.createFile(atPath: logURL.path, contents: nil)
      let log = try FileHandle(forWritingTo: logURL)
      let server = Process()
      server.executableURL = URL(fileURLWithPath: "/bin/zsh")
      server.arguments = ["-ilc", "exec npm run dev"]
      server.currentDirectoryURL = URL(fileURLWithPath: projectPath)
      server.standardOutput = log
      server.standardError = log
      try server.run()
      return nil
    } catch {
      return "\(error.localizedDescription) — project folder: \(projectPath)"
    }
  }

  func showStatus(_ title: String, detail: String) {
    showingApp = false
    let escape = { (text: String) in
      text.replacingOccurrences(of: "&", with: "&amp;").replacingOccurrences(of: "<", with: "&lt;")
    }
    webView.loadHTMLString(
      """
      <body style="margin:0;height:100vh;display:grid;place-items:center;background:#1c1c1e;color:#f5f5f7;font:15px -apple-system">
      <div style="text-align:center;max-width:640px;padding:24px"><div style="font-size:20px;font-weight:600">\(escape(title))</div>
      <div style="margin-top:10px;color:#aeaeb2;word-break:break-all">\(escape(detail))</div></div></body>
      """,
      baseURL: nil
    )
  }

  func isOwnPage(_ url: URL) -> Bool {
    url.scheme == "about" || (url.host == serverURL.host && url.port == serverURL.port)
  }

  func webView(
    _ webView: WKWebView,
    decidePolicyFor navigationAction: WKNavigationAction,
    decisionHandler: @escaping (WKNavigationActionPolicy) -> Void
  ) {
    guard let url = navigationAction.request.url, !isOwnPage(url), navigationAction.navigationType == .linkActivated else {
      decisionHandler(.allow)
      return
    }
    NSWorkspace.shared.open(url)
    decisionHandler(.cancel)
  }

  func webView(
    _ webView: WKWebView,
    createWebViewWith configuration: WKWebViewConfiguration,
    for navigationAction: WKNavigationAction,
    windowFeatures: WKWindowFeatures
  ) -> WKWebView? {
    if let url = navigationAction.request.url { NSWorkspace.shared.open(url) }
    return nil
  }

  func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
    guard showingApp, let reportPath = environment["PR_REVIEW_SMOKE"] else { return }
    DispatchQueue.main.asyncAfter(deadline: .now() + 8) {
      let probe = """
        JSON.stringify({ title: document.title, files: document.querySelectorAll('.file').length,
          rows: document.querySelectorAll('.diff-row').length, highlighted: document.querySelectorAll('.code-inner span[style]').length,
          treeRows: document.querySelectorAll('.tree-row').length, errors: [...document.querySelectorAll('.banner-error')].map(e => e.textContent),
          background: getComputedStyle(document.body).backgroundColor, storage: (() => { try { localStorage.setItem('pr-review.probe', '1'); return localStorage.getItem('pr-review.probe') } catch (e) { return String(e) } })() })
        """
      webView.evaluateJavaScript(probe) { result, error in
        let report = (result as? String) ?? "error: \(String(describing: error))"
        try? report.write(toFile: reportPath, atomically: true, encoding: .utf8)
        NSApp.terminate(nil)
      }
    }
  }

  @objc func reloadPage() {
    if showingApp {
      webView.reload()
    } else {
      retryConnection()
    }
  }
  @objc func openInBrowser() { NSWorkspace.shared.open(webView.url.flatMap { isOwnPage($0) && $0.scheme != "about" ? $0 : nil } ?? serverURL) }
  @objc func zoomIn() { webView.pageZoom = min(webView.pageZoom + 0.1, 3) }
  @objc func zoomOut() { webView.pageZoom = max(webView.pageZoom - 0.1, 0.5) }
  @objc func zoomReset() {
    webView.pageZoom = 1
    webView.magnification = 1
  }

  func retryConnection() {
    attempts = 0
    connect()
  }

  func buildMenu() -> NSMenu {
    let main = NSMenu()
    let add = { (menu: NSMenu, title: String, action: Selector?, key: String, modifiers: NSEvent.ModifierFlags) in
      let item = menu.addItem(withTitle: title, action: action, keyEquivalent: key)
      item.keyEquivalentModifierMask = modifiers
    }
    let submenu = { (title: String) -> NSMenu in
      let item = main.addItem(withTitle: title, action: nil, keyEquivalent: "")
      let menu = NSMenu(title: title)
      item.submenu = menu
      return menu
    }

    let app = submenu("PR Review")
    add(app, "Hide PR Review", #selector(NSApplication.hide(_:)), "h", .command)
    app.addItem(.separator())
    add(app, "Quit PR Review", #selector(NSApplication.terminate(_:)), "q", .command)

    let edit = submenu("Edit")
    add(edit, "Cut", #selector(NSText.cut(_:)), "x", .command)
    add(edit, "Copy", #selector(NSText.copy(_:)), "c", .command)
    add(edit, "Paste", #selector(NSText.paste(_:)), "v", .command)
    add(edit, "Select All", #selector(NSText.selectAll(_:)), "a", .command)

    let view = submenu("View")
    add(view, "Reload", #selector(reloadPage), "r", .command)
    add(view, "Open in Browser", #selector(openInBrowser), "o", [.command, .shift])
    view.addItem(.separator())
    add(view, "Zoom In", #selector(zoomIn), "=", .command)
    add(view, "Zoom Out", #selector(zoomOut), "-", .command)
    add(view, "Actual Size", #selector(zoomReset), "0", .command)

    let windowMenu = submenu("Window")
    add(windowMenu, "Minimize", #selector(NSWindow.performMiniaturize(_:)), "m", .command)
    add(windowMenu, "Close", #selector(NSWindow.performClose(_:)), "w", .command)
    return main
  }
}

let application = NSApplication.shared
let delegate = AppDelegate()
application.delegate = delegate
application.setActivationPolicy(.regular)
application.run()
