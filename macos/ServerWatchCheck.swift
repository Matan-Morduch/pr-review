import Foundation

// Run by src/macServerWatch.test.ts: the parts of the Mac app that decide on the "is unavailable" line, without a window.
var line: String?
let stuck = DispatchSemaphore(value: 0)
let reasons = ReasonFinder(first: "plain") {
  stuck.wait()
  return "the VPN is on"
}
let watch = ServerWatch(reasons: reasons, show: { line = $0 }, hide: { line = nil })
func settle() { RunLoop.main.run(until: Date().addingTimeInterval(0.2)) }
func say(_ name: String) { print("\(name): \(line ?? "no line")") }

watch.checked(isUp: false)
say("one miss")
watch.checked(isUp: false)
say("two misses, reason still looked up")
watch.checked(isUp: true)
say("answers again, reason still looked up")
stuck.signal()
settle()
say("reason found after it answered")
watch.checked(isUp: false)
watch.checked(isUp: false)
stuck.signal()
settle()
say("down, reason found")
watch.checked(isUp: true)
say("up")

let started = Date()
let output = runHelper("/bin/sleep", ["30"], seconds: 0.5)
print("a helper that hangs: \(output.isEmpty && Date().timeIntervalSince(started) < 5 ? "given up" : "waited for")")
print("a helper that works: \(runHelper("/bin/echo", ["hello"]).trimmingCharacters(in: .whitespacesAndNewlines))")
print("a helper that is not there: \(runHelper("/no/such/helper", []).isEmpty ? "nothing" : "something")")
