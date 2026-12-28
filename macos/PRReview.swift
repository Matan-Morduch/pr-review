import Cocoa
import UserNotifications
import WebKit

let info = Bundle.main
let environment = ProcessInfo.processInfo.environment
let projectPath = environment["PR_REVIEW_PROJECT"] ?? (info.object(forInfoDictionaryKey: "PRProjectPath") as? String) ?? ""
let serverURL = URL(string: (info.object(forInfoDictionaryKey: "PRServerURL") as? String) ?? "http://127.0.0.1:5199")!
let startURL = URL(string: environment["PR_REVIEW_URL"] ?? serverURL.absoluteString) ?? serverURL
let supportFolder = FileManager.default.homeDirectoryForCurrentUser
  .appendingPathComponent("Library/Application Support/pr-review")
let maxAttempts = 120
let appName = (info.object(forInfoDictionaryKey: "CFBundleName") as? String) ?? "Software Factory"
// True for a copy made by ./install: launchd keeps its server (or the tunnel to it) running, so this app never starts one.
let serverIsService = (info.object(forInfoDictionaryKey: "PRServerIsService") as? Bool) ?? false
let pollSeconds: TimeInterval = 30

// What GET /api/notifications answers. The server decides what is worth a notification; this app only shows it.
struct Notifications: Decodable {
  struct Notice: Decodable {
    let id: String
    let title: String
    let body: String
    let link: String
  }
  struct Row: Decodable {
    let title: String
    let link: String
  }
  let count: Int
  let until: String
  let notice: Notice?
  let blocked: [Row]
}

final class AppDelegate: NSObject, NSApplicationDelegate, WKNavigationDelegate, WKUIDelegate, UNUserNotificationCenterDelegate {
  var window: NSWindow!
  var webView: WKWebView!
  var attempts = 0
  var askedToStartServer = false
  var showingApp = false
  var healthTimer: Timer?
  var misses = 0
  var banner: NSTextField?
  var statusItem: NSStatusItem!
  var pollTimer: Timer?
  var since: String?
  var linkToOpen: String?
  var awake: NSObjectProtocol?

  func applicationDidFinishLaunching(_ notification: Notification) {
    let configuration = WKWebViewConfiguration()
    // Off by default in an app window, and then a video has no full screen button.
    configuration.preferences.isElementFullscreenEnabled = true
    webView = WKWebView(frame: .zero, configuration: configuration)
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
    window.title = appName
    window.isReleasedWhenClosed = false
    window.center()
    window.setFrameAutosaveName("PRReviewMainWindow")
    window.contentView = webView
    window.makeKeyAndOrderFront(nil)

    NSApp.mainMenu = buildMenu()
    NSApp.activate(ignoringOtherApps: true)
    showStatus("Starting \(appName)…", detail: "")
    connect()
    startMenuBar()
  }

  // Closing the window leaves the menu bar item, the Dock badge and the notifications running.
  func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool { false }

  func applicationShouldHandleReopen(_ sender: NSApplication, hasVisibleWindows: Bool) -> Bool {
    showWindow()
    return true
  }

  @objc func showWindow() {
    if window.isMiniaturized { window.deminiaturize(nil) }
    window.makeKeyAndOrderFront(nil)
    NSApp.activate(ignoringOtherApps: true)
  }

  func startMenuBar() {
    statusItem = NSStatusBar.system.statusItem(withLength: NSStatusItem.variableLength)
    statusItem.button?.image = NSImage(systemSymbolName: "tray", accessibilityDescription: appName)
    statusItem.button?.imagePosition = .imageLeading
    showBlocked(nil)
    if environment["PR_REVIEW_SMOKE"] == nil && Bundle.main.bundleIdentifier != nil {
      let center = UNUserNotificationCenter.current()
      center.delegate = self
      center.requestAuthorization(options: [.alert, .sound]) { _, _ in }
    }
    // Without this macOS slows the timer down while no window is open.
    awake = ProcessInfo.processInfo.beginActivity(options: .userInitiatedAllowingIdleSystemSleep, reason: "Watching what needs you")
    let timer = Timer(timeInterval: pollSeconds, repeats: true) { [weak self] _ in self?.poll() }
    RunLoop.main.add(timer, forMode: .common)
    pollTimer = timer
    poll()
  }

  func viewing() -> String? {
    guard showingApp, NSApp.isActive, window.isVisible, window.isKeyWindow, let url = webView.url, isOwnPage(url) else { return nil }
    return url.query ?? ""
  }

  func poll() {
    guard var parts = URLComponents(url: serverURL, resolvingAgainstBaseURL: false) else { return }
    parts.path = "/api/notifications"
    var items: [URLQueryItem] = []
    if let since { items.append(URLQueryItem(name: "since", value: since)) }
    if let viewing = viewing() { items.append(URLQueryItem(name: "viewing", value: viewing)) }
    if !items.isEmpty { parts.queryItems = items }
    guard let url = parts.url else { return }
    var request = URLRequest(url: url)
    request.timeoutInterval = 20
    request.cachePolicy = .reloadIgnoringLocalCacheData
    URLSession.shared.dataTask(with: request) { data, response, _ in
      let isOk = (response as? HTTPURLResponse)?.statusCode == 200
      let answer = isOk ? data.flatMap { try? JSONDecoder().decode(Notifications.self, from: $0) } : nil
      DispatchQueue.main.async {
        self.showBlocked(answer)
        guard let answer else { return }
        self.since = answer.until
        if let notice = answer.notice { self.tell(notice) }
      }
    }.resume()
  }

  func showBlocked(_ answer: Notifications?) {
    let count = answer?.count ?? 0
    statusItem.button?.title = answer == nil ? " ?" : count > 0 ? " \(count)" : ""
    NSApp.dockTile.badgeLabel = count > 0 ? "\(count)" : nil
    let menu = NSMenu()
    let add = { (title: String, action: Selector?, link: String?) in
      let item = menu.addItem(withTitle: title, action: action, keyEquivalent: "")
      item.target = action == nil ? nil : self
      item.representedObject = link
    }
    let state = answer == nil ? "\(serverIsService ? appName : serverURL.host ?? "The server") does not answer" : count == 0 ? "Nothing needs you" : "\(count) need\(count == 1 ? "s" : "") you"
    statusItem.button?.toolTip = state
    add(state, nil, nil)
    for row in answer?.blocked ?? [] { add(row.title, #selector(openRow(_:)), row.link) }
    if count > (answer?.blocked.count ?? 0) { add("Show all on Work", #selector(openRow(_:)), "?at=work") }
    menu.addItem(.separator())
    add("New…", #selector(newWork), nil)
    add("Open \(appName)", #selector(showWindow), nil)
    menu.addItem(.separator())
    let quit = menu.addItem(withTitle: "Quit \(appName)", action: #selector(NSApplication.terminate(_:)), keyEquivalent: "")
    quit.target = NSApp
    statusItem.menu = menu
  }

  func tell(_ notice: Notifications.Notice) {
    guard Bundle.main.bundleIdentifier != nil else { return }
    let content = UNMutableNotificationContent()
    content.title = notice.title
    content.body = notice.body
    content.sound = .default
    content.userInfo = ["link": notice.link]
    UNUserNotificationCenter.current().add(UNNotificationRequest(identifier: notice.id, content: content, trigger: nil))
  }

  func userNotificationCenter(
    _ center: UNUserNotificationCenter,
    willPresent notification: UNNotification,
    withCompletionHandler completionHandler: @escaping (UNNotificationPresentationOptions) -> Void
  ) {
    completionHandler([.banner, .list, .sound])
  }

  func userNotificationCenter(
    _ center: UNUserNotificationCenter,
    didReceive response: UNNotificationResponse,
    withCompletionHandler completionHandler: @escaping () -> Void
  ) {
    let link = response.notification.request.content.userInfo["link"] as? String
    DispatchQueue.main.async { self.open(link: link ?? "?at=work") }
    completionHandler()
  }

  @objc func openRow(_ sender: NSMenuItem) { open(link: sender.representedObject as? String ?? "?at=work") }

  // Links are the part of the app's own address after its host. Anything else is not followed.
  func open(link: String) {
    showWindow()
    guard link.hasPrefix("?"), let url = URL(string: "/\(link)", relativeTo: serverURL)?.absoluteURL else { return }
    if showingApp {
      webView.load(URLRequest(url: url))
    } else {
      linkToOpen = link
      retryConnection()
    }
  }

  @objc func newWork() {
    showWindow()
    let ask = "document.querySelector('.sf-app') ? (window.dispatchEvent(new Event('software-factory:new')), true) : false"
    webView.evaluateJavaScript(ask) { result, _ in
      if (result as? Bool) != true { self.open(link: "?at=work&new=1") }
    }
  }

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
      // Two tries can both get an answer; the second must not load over the page the first one opened.
      if showingApp { return }
      showingApp = true
      let wanted = linkToOpen.flatMap { URL(string: "/\($0)", relativeTo: serverURL)?.absoluteURL }
      linkToOpen = nil
      webView.load(URLRequest(url: wanted ?? startURL))
      watchHealth()
      return
    }
    if serverIsService {
      showStatus("Waiting for \(appName)…", detail: "\(unreachableReason()) Trying again every few seconds.")
      DispatchQueue.main.asyncAfter(deadline: .now() + 3) { self.connect() }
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
          if self.misses >= 2 { self.showBanner("\(serverIsService ? appName : serverURL.host ?? "The server") is unavailable. \(reason)") }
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
    if serverIsService { return "It starts by itself. If this stays, run ./install status in the folder you installed it from." }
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

    let app = submenu(appName)
    add(app, "Hide \(appName)", #selector(NSApplication.hide(_:)), "h", .command)
    app.addItem(.separator())
    add(app, "Quit \(appName)", #selector(NSApplication.terminate(_:)), "q", .command)

    let file = submenu("File")
    add(file, "New…", #selector(newWork), "n", .command)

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
