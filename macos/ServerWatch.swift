import Foundation

/// Runs a small command and gives up on it. Asked about a name, /sbin/route can wait for ever while a VPN holds the DNS.
func runHelper(_ path: String, _ arguments: [String], seconds: TimeInterval = 3) -> String {
  let process = Process()
  process.executableURL = URL(fileURLWithPath: path)
  process.arguments = arguments
  let pipe = Pipe()
  process.standardOutput = pipe
  process.standardError = FileHandle.nullDevice
  let ended = DispatchSemaphore(value: 0)
  process.terminationHandler = { _ in ended.signal() }
  do { try process.run() } catch { return "" }
  if ended.wait(timeout: .now() + seconds) == .timedOut {
    kill(process.processIdentifier, SIGKILL)
    return ""
  }
  return String(data: pipe.fileHandleForReading.readDataToEndOfFile(), encoding: .utf8) ?? ""
}

/// Looks up why the server cannot be reached, on a queue of its own: whatever it waits for, no check and no window waits with it.
final class ReasonFinder {
  private let queue = DispatchQueue(label: "pr-review.reason")
  private let look: () -> String
  private var isLooking = false
  private(set) var last: String

  init(first: String, look: @escaping () -> String) {
    last = first
    self.look = look
  }

  /// Call on the main thread; `found` runs there too. While one look is going on, another call does nothing.
  func find(_ found: @escaping (String) -> Void) {
    if isLooking { return }
    isLooking = true
    queue.async {
      let reason = self.look()
      DispatchQueue.main.async {
        self.isLooking = false
        self.last = reason
        found(reason)
      }
    }
  }
}

/// Decides when the "is unavailable" line shows. One missed check is nothing; the first answer takes the line away. Main thread only.
final class ServerWatch {
  private let reasons: ReasonFinder
  private let show: (String) -> Void
  private let hide: () -> Void
  private var misses = 0
  private var isDown: Bool { misses >= 2 }

  init(reasons: ReasonFinder, show: @escaping (String) -> Void, hide: @escaping () -> Void) {
    self.reasons = reasons
    self.show = show
    self.hide = hide
  }

  func checked(isUp: Bool) {
    if isUp {
      misses = 0
      hide()
      return
    }
    misses += 1
    if !isDown { return }
    show(reasons.last)
    reasons.find { reason in if self.isDown { self.show(reason) } }
  }
}
