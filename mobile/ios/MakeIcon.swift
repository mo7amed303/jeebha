import AppKit
import Foundation
let args = CommandLine.arguments
guard args.count == 3, let logo = NSImage(contentsOfFile: args[1]) else { fatalError("Logo unavailable") }
let size = NSSize(width: 1024, height: 1024)
let canvas = NSImage(size: size)
canvas.lockFocus()
NSColor.white.setFill()
NSBezierPath(rect: NSRect(origin: .zero, size: size)).fill()
let scale = min(820 / logo.size.width, 820 / logo.size.height)
let w = logo.size.width * scale, h = logo.size.height * scale
logo.draw(in: NSRect(x: (1024-w)/2, y: (1024-h)/2, width: w, height: h), from: .zero, operation: .sourceOver, fraction: 1)
canvas.unlockFocus()
guard let tiff = canvas.tiffRepresentation, let bitmap = NSBitmapImageRep(data: tiff), let png = bitmap.representation(using: .png, properties: [:]) else { fatalError("Icon export failed") }
// Re-encode as opaque RGB for the iOS app icon.
let rgb = NSBitmapImageRep(bitmapDataPlanes: nil, pixelsWide: 1024, pixelsHigh: 1024, bitsPerSample: 8, samplesPerPixel: 3, hasAlpha: false, colorSpaceName: .deviceRGB, bytesPerRow: 0, bitsPerPixel: 0)!
NSGraphicsContext.saveGraphicsState()
NSGraphicsContext.current = NSGraphicsContext(bitmapImageRep: rgb)
NSImage(data: png)!.draw(in: NSRect(x: 0, y: 0, width: 1024, height: 1024))
NSGraphicsContext.restoreGraphicsState()
try rgb.representation(using: .png, properties: [:])!.write(to: URL(fileURLWithPath: args[2]))
