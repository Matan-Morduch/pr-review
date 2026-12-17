import Cocoa

// The Dock icon and the browser tab draw the same mark: public/favicon.svg.
let arguments = CommandLine.arguments
guard arguments.count == 3, let mark = NSImage(contentsOf: URL(fileURLWithPath: arguments[1])), mark.isValid else {
  FileHandle.standardError.write("usage: make-icon.swift <favicon.svg> <out.png> (reading SVG needs macOS 14)\n".data(using: .utf8)!)
  exit(1)
}

let size = 1024
let bitmap = NSBitmapImageRep(bitmapDataPlanes: nil, pixelsWide: size, pixelsHigh: size, bitsPerSample: 8, samplesPerPixel: 4, hasAlpha: true, isPlanar: false, colorSpaceName: .deviceRGB, bytesPerRow: 0, bitsPerPixel: 0)!
NSGraphicsContext.saveGraphicsState()
NSGraphicsContext.current = NSGraphicsContext(bitmapImageRep: bitmap)
// Apple's icon grid: an 824 pt tile on a 1024 canvas, with a soft drop shadow.
let shadow = NSShadow()
shadow.shadowColor = NSColor.black.withAlphaComponent(0.35)
shadow.shadowBlurRadius = 20
shadow.shadowOffset = NSSize(width: 0, height: -8)
shadow.set()
mark.draw(in: NSRect(x: 100, y: 100, width: 824, height: 824))
NSGraphicsContext.restoreGraphicsState()
try bitmap.representation(using: .png, properties: [:])!.write(to: URL(fileURLWithPath: arguments[2]))
