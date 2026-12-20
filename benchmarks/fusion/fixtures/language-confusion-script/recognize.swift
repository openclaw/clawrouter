// Rebuild-time measurement only. The selector never reads these verdicts.
import Foundation
import NaturalLanguage

struct Record: Encodable {
    let document: String?
    let lines: [String?]
}

func language(_ text: String) -> String? {
    let recognizer = NLLanguageRecognizer()
    recognizer.processString(text)
    return recognizer.dominantLanguage?.rawValue
}

while let line = readLine() {
    let text = try JSONDecoder().decode(String.self, from: Data(line.utf8))
    let longLines = text.components(separatedBy: .newlines).filter { part in
        part.unicodeScalars.filter { CharacterSet.letters.contains($0) }.count >= 12
    }
    let record = Record(document: language(text), lines: longLines.map(language))
    let data = try JSONEncoder().encode(record)
    print(String(decoding: data, as: UTF8.self))
}
