// Cuts a spotter guide PDF into one picture per car, for the server's private data folder.
//   swift scripts/cut-spotter-guide.swift guide.pdf scripts/guides/<id>.json data/imsa/guides/<id>
// The layout file lists each page's car numbers row by row ("" for an empty cell) and where the
// grid sits, as fractions of the page. Nothing this writes belongs in git: the artwork isn't ours.
import AppKit
import PDFKit

struct Layout: Decodable {
  let label: String
  let columns: [Double], columnWidth: Double
  let top: Double, rowStride: Double, rowHeight: Double
  let pages: [[[String]]]
}

let args = CommandLine.arguments
guard args.count == 4, let pdf = PDFDocument(url: URL(fileURLWithPath: args[1])) else {
  print("usage: cut-spotter-guide.swift guide.pdf layout.json outdir"); exit(1)
}
let layout = try JSONDecoder().decode(Layout.self, from: Data(contentsOf: URL(fileURLWithPath: args[2])))
let out = URL(fileURLWithPath: args[3])
let cars = out.appendingPathComponent("cars")
try FileManager.default.createDirectory(at: cars, withIntermediateDirectories: true)

var count = 0
for (index, rows) in layout.pages.enumerated() {
  let page = pdf.page(at: index)!
  let box = page.bounds(for: .cropBox)
  let width = 3600.0, height = width * box.height / box.width
  let thumb = page.thumbnail(of: CGSize(width: width, height: height), for: .cropBox)
  var frame = CGRect(origin: .zero, size: thumb.size)
  let image = thumb.cgImage(forProposedRect: &frame, context: nil, hints: nil)!
  let w = Double(image.width), h = Double(image.height)
  for (r, row) in rows.enumerated() {
    for (c, number) in row.enumerated() where !number.isEmpty {
      let cell = CGRect(x: layout.columns[c] * w, y: (layout.top + Double(r) * layout.rowStride) * h,
                        width: layout.columnWidth * w, height: layout.rowHeight * h)
      let jpeg = NSBitmapImageRep(cgImage: image.cropping(to: cell)!)
        .representation(using: .jpeg, properties: [.compressionFactor: 0.85])!
      try jpeg.write(to: cars.appendingPathComponent("\(number).jpg"))
      count += 1
    }
  }
}
try JSONSerialization.data(withJSONObject: ["label": layout.label]).write(to: out.appendingPathComponent("guide.json"))
let copy = out.appendingPathComponent("guide.pdf")
try? FileManager.default.removeItem(at: copy)
try FileManager.default.copyItem(at: URL(fileURLWithPath: args[1]), to: copy)
print("\(count) car pictures in \(cars.path)")
