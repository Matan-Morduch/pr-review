import Cocoa

let size = 1024
let output = CommandLine.arguments[1]
let space = CGColorSpaceCreateDeviceRGB()
let context = CGContext(data: nil, width: size, height: size, bitsPerComponent: 8, bytesPerRow: 0, space: space, bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)!
let color = { (hex: UInt32, alpha: CGFloat) in
  CGColor(red: CGFloat((hex >> 16) & 0xff) / 255, green: CGFloat((hex >> 8) & 0xff) / 255, blue: CGFloat(hex & 0xff) / 255, alpha: alpha)
}

let tile = CGRect(x: 100, y: 100, width: 824, height: 824)
context.addPath(CGPath(roundedRect: tile, cornerWidth: 184, cornerHeight: 184, transform: nil))
context.clip()
let gradient = CGGradient(colorsSpace: space, colors: [color(0x2d3644, 1), color(0x151b23, 1)] as CFArray, locations: [0, 1])!
context.drawLinearGradient(gradient, start: CGPoint(x: 0, y: 924), end: CGPoint(x: 0, y: 100), options: [])

let rows: [(y: CGFloat, width: CGFloat, fill: UInt32, alpha: CGFloat)] = [
  (700, 420, 0x9198a1, 0.55),
  (590, 560, 0xe5534b, 0.95),
  (480, 500, 0x57ab5a, 0.95),
  (370, 330, 0x9198a1, 0.55),
]
for row in rows {
  context.setFillColor(color(row.fill, row.alpha))
  context.addPath(CGPath(roundedRect: CGRect(x: 210, y: row.y, width: row.width, height: 62), cornerWidth: 31, cornerHeight: 31, transform: nil))
  context.fillPath()
}

context.setFillColor(color(0x347d39, 1))
context.fillEllipse(in: CGRect(x: 560, y: 180, width: 300, height: 300))
context.setStrokeColor(color(0xffffff, 1))
context.setLineWidth(46)
context.setLineCap(.round)
context.setLineJoin(.round)
context.move(to: CGPoint(x: 640, y: 332))
context.addLine(to: CGPoint(x: 694, y: 276))
context.addLine(to: CGPoint(x: 786, y: 384))
context.strokePath()

let bitmap = NSBitmapImageRep(cgImage: context.makeImage()!)
try bitmap.representation(using: .png, properties: [:])!.write(to: URL(fileURLWithPath: output))
