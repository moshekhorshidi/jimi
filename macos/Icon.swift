import AppKit

// Draw at each native icon size to keep the trace crisp in Finder and the Dock.
let iconset = URL(fileURLWithPath: CommandLine.arguments[1], isDirectory: true)
for size in [16, 32, 128, 256, 512] {
    for scale in [1, 2] {
        let pixels = size * scale
        let rep = NSBitmapImageRep(bitmapDataPlanes: nil, pixelsWide: pixels, pixelsHigh: pixels,
                                   bitsPerSample: 8, samplesPerPixel: 4, hasAlpha: true, isPlanar: false,
                                   colorSpaceName: .deviceRGB, bytesPerRow: 0, bitsPerPixel: 0)!
        NSGraphicsContext.saveGraphicsState()
        NSGraphicsContext.current = NSGraphicsContext(bitmapImageRep: rep)
        let transform = NSAffineTransform()
        transform.scale(by: CGFloat(pixels) / 128)
        transform.concat()
        let tile = NSBezierPath(roundedRect: NSRect(x: 7, y: 7, width: 114, height: 114),
                                xRadius: 26, yRadius: 26)
        NSGradient(starting: NSColor(srgbRed: 0.04, green: 0.40, blue: 0.34, alpha: 1),
                   ending: NSColor(srgbRed: 0.02, green: 0.18, blue: 0.21, alpha: 1))!.draw(in: tile, angle: -60)
        let trace = NSBezierPath()
        trace.move(to: NSPoint(x: 23, y: 64))
        for point in [(43,64), (55,89), (70,40), (82,64), (105,64)] {
            trace.line(to: NSPoint(x: point.0, y: point.1))
        }
        trace.lineWidth = 7
        trace.lineJoinStyle = .round
        trace.lineCapStyle = .round
        NSColor(srgbRed: 0.66, green: 0.99, blue: 0.79, alpha: 1).setStroke()
        trace.stroke()
        NSGraphicsContext.restoreGraphicsState()
        let suffix = scale == 1 ? "" : "@2x"
        let file = iconset.appendingPathComponent("icon_\(size)x\(size)\(suffix).png")
        try rep.representation(using: .png, properties: [:])!.write(to: file)
    }
}
