import Foundation

/// SMTP send and IMAP fetch for the user's own mailbox. Passwords never appear in errors.
enum Mail {
    static func check(user: String, password: String, imapHost: String, imapPort: Int, smtpHost: String, smtpPort: Int) throws {
        var imap = try IMAP.login(user: user, password: password, host: imapHost, port: imapPort)
        imap.logout()
        try SMTP.login(user: user, password: password, host: smtpHost, port: smtpPort).quit()
    }

    static func send(user: String, password: String, smtpHost: String, smtpPort: Int, to: String, subject: String, text: String) throws -> String {
        let smtp = try SMTP.login(user: user, password: password, host: smtpHost, port: smtpPort)
        defer { smtp.quit() }
        return try smtp.send(from: user, to: to, subject: subject, text: text)
    }

    static func fetch(user: String, password: String, imapHost: String, imapPort: Int, from: String, subject: String, since: Date) throws -> [[String: Any]] {
        var imap = try IMAP.login(user: user, password: password, host: imapHost, port: imapPort)
        defer { imap.logout() }
        return try imap.search(from: from, subject: subject, since: since)
    }
}

private enum Fail: LocalizedError {
    case text(String)
    var errorDescription: String? { if case .text(let s) = self { return s }; return nil }
}

/// A TCP stream that can start in the clear and then switch to TLS (STARTTLS).
private final class Wire {
    private var input: InputStream
    private var output: OutputStream
    private var buffer = Data()
    private let host: String

    init(host: String, port: Int, tls: Bool) throws {
        self.host = host
        var read: InputStream?, write: OutputStream?
        Stream.getStreamsToHost(withName: host, port: port, inputStream: &read, outputStream: &write)
        guard let read, let write else { throw Fail.text("Could not open a connection to \(host)") }
        input = read; output = write
        if tls { enableTLS() }
        input.schedule(in: .current, forMode: .default)
        output.schedule(in: .current, forMode: .default)
        input.open(); output.open()
        try waitOpen()
    }

    func enableTLS() {
        let settings: [String: Any] = [kCFStreamSSLPeerName as String: host]
        input.setProperty(StreamSocketSecurityLevel.negotiatedSSL.rawValue, forKey: .socketSecurityLevelKey)
        output.setProperty(StreamSocketSecurityLevel.negotiatedSSL.rawValue, forKey: .socketSecurityLevelKey)
        input.setProperty(settings, forKey: Stream.PropertyKey(kCFStreamPropertySSLSettings as String))
        output.setProperty(settings, forKey: Stream.PropertyKey(kCFStreamPropertySSLSettings as String))
    }

    func close() { input.close(); output.close() }

    func settle() {
        let end = Date().addingTimeInterval(0.4)
        while Date() < end { RunLoop.current.run(mode: .default, before: Date().addingTimeInterval(0.05)) }
    }

    func write(_ text: String) throws { try write(Data(text.utf8)) }

    func write(_ data: Data) throws {
        var sent = 0
        let end = Date().addingTimeInterval(30)
        try data.withUnsafeBytes { raw in
            guard let base = raw.bindMemory(to: UInt8.self).baseAddress else { return }
            while sent < data.count {
                if Date() > end { throw Fail.text("The mailbox took too long to answer") }
                if output.hasSpaceAvailable {
                    let n = output.write(base + sent, maxLength: data.count - sent)
                    if n < 0 { throw Fail.text(output.streamError?.localizedDescription ?? "Could not write to the mailbox") }
                    sent += n
                } else { pump() }
            }
        }
    }

    func readLine() throws -> String {
        let end = Date().addingTimeInterval(45)
        while true {
            if let range = buffer.range(of: Data([13, 10])) {
                let line = buffer.subdata(in: buffer.startIndex..<range.lowerBound)
                buffer.removeSubrange(buffer.startIndex..<range.upperBound)
                return String(decoding: line, as: UTF8.self)
            }
            if Date() > end { throw Fail.text("The mailbox took too long to answer") }
            try fill()
        }
    }

    func readExact(_ count: Int) throws -> Data {
        let end = Date().addingTimeInterval(60)
        while buffer.count < count {
            if Date() > end { throw Fail.text("The mailbox took too long to answer") }
            try fill()
        }
        let out = buffer.prefix(count)
        buffer.removeFirst(count)
        return Data(out)
    }

    private func waitOpen() throws {
        let end = Date().addingTimeInterval(20)
        while input.streamStatus == .opening || output.streamStatus == .opening || input.streamStatus == .notOpen {
            if Date() > end { throw Fail.text("Could not reach \(host)") }
            if input.streamStatus == .error || output.streamStatus == .error {
                throw Fail.text(input.streamError?.localizedDescription ?? output.streamError?.localizedDescription ?? "Could not reach \(host)")
            }
            pump()
        }
        if input.streamStatus == .error { throw Fail.text(input.streamError?.localizedDescription ?? "Could not reach \(host)") }
    }

    private func fill() throws {
        if input.hasBytesAvailable {
            var chunk = [UInt8](repeating: 0, count: 4096)
            let n = input.read(&chunk, maxLength: chunk.count)
            if n < 0 { throw Fail.text(input.streamError?.localizedDescription ?? "Could not read from the mailbox") }
            if n == 0 { throw Fail.text("The mailbox closed the connection") }
            buffer.append(contentsOf: chunk.prefix(n))
        } else if input.streamStatus == .atEnd { throw Fail.text("The mailbox closed the connection") }
        else if input.streamStatus == .error { throw Fail.text(input.streamError?.localizedDescription ?? "Could not read from the mailbox") }
        else { pump() }
    }

    private func pump() { RunLoop.current.run(mode: .default, before: Date().addingTimeInterval(0.05)) }
}

private struct SMTP {
    let wire: Wire

    static func login(user: String, password: String, host: String, port: Int) throws -> SMTP {
        let implicit = port == 465
        let wire = try Wire(host: host, port: port, tls: implicit)
        let smtp = SMTP(wire: wire)
        try smtp.expect(220)
        try smtp.ehlo()
        if !implicit {
            try wire.write("STARTTLS\r\n")
            try smtp.expect(220)
            wire.enableTLS()
            wire.settle()
            try smtp.ehlo()
        }
        try wire.write("AUTH LOGIN\r\n")
        try smtp.expect(334)
        try wire.write(Data(user.utf8).base64EncodedString() + "\r\n")
        try smtp.expect(334)
        try wire.write(Data(password.utf8).base64EncodedString() + "\r\n")
        do { try smtp.expect(235) } catch { throw Fail.text("The mailbox refused the password. For Gmail, use an app password.") }
        return smtp
    }

    func send(from: String, to: String, subject: String, text: String) throws -> String {
        try wire.write("MAIL FROM:<\(from)>\r\n"); try expect(250)
        try wire.write("RCPT TO:<\(to)>\r\n"); try expect(250)
        try wire.write("DATA\r\n"); try expect(354)
        let id = "<\(UUID().uuidString.lowercased())@palaver.local>"
        let body = text.replacingOccurrences(of: "\r\n", with: "\n").replacingOccurrences(of: "\n", with: "\r\n")
            .split(separator: "\r\n", omittingEmptySubsequences: false).map { $0.hasPrefix(".") ? ".\($0)" : String($0) }.joined(separator: "\r\n")
        let message = [
            "From: \(from)", "To: \(to)", "Subject: \(encodeHeader(subject))", "Message-ID: \(id)",
            "MIME-Version: 1.0", "Content-Type: text/plain; charset=utf-8", "Content-Transfer-Encoding: 8bit", "", body, ".", "",
        ].joined(separator: "\r\n")
        try wire.write(message)
        try expect(250)
        return id
    }

    func quit() { try? wire.write("QUIT\r\n"); wire.close() }

    private func ehlo() throws { try wire.write("EHLO palaver.local\r\n"); try expect(250) }

    private func expect(_ code: Int) throws {
        while true {
            let line = try wire.readLine()
            guard line.count >= 3, let got = Int(line.prefix(3)) else { throw Fail.text("The mailbox sent an unreadable answer") }
            if line.count > 3, line[line.index(line.startIndex, offsetBy: 3)] == "-" { continue }
            if got != code { throw Fail.text("The mailbox answered \(got)") }
            return
        }
    }
}

private struct IMAP {
    let wire: Wire
    var seq = 0

    static func login(user: String, password: String, host: String, port: Int) throws -> IMAP {
        let implicit = port == 993
        let wire = try Wire(host: host, port: port, tls: implicit)
        var imap = IMAP(wire: wire)
        _ = try wire.readLine()
        if !implicit {
            _ = try imap.command("STARTTLS")
            wire.enableTLS()
            wire.settle()
        }
        do { _ = try imap.command("LOGIN \(imap.quote(user)) \(imap.quote(password))") }
        catch { throw Fail.text("The mailbox refused the password. For Gmail, use an app password.") }
        _ = try imap.command("SELECT INBOX")
        return imap
    }

    mutating func search(from: String, subject: String, since: Date) throws -> [[String: Any]] {
        let day = IMAP.day(since)
        let found = try command("UID SEARCH FROM \(quote(from)) SUBJECT \(quote(subject)) SINCE \(day)")
        let uids = found.split(whereSeparator: \.isNewline).flatMap { line -> [String] in
            guard line.uppercased().contains("SEARCH") else { return [] }
            return line.split(separator: " ").dropFirst(2).map(String.init).filter { $0.allSatisfy(\.isNumber) }
        }
        var foundMessages: [[String: Any]] = []
        for uid in uids.suffix(20) {
            let raw = try command("UID FETCH \(uid) (UID INTERNALDATE BODY.PEEK[])", literals: true)
            foundMessages.append(contentsOf: IMAP.parse(raw))
        }
        return foundMessages
    }

    mutating func logout() { _ = try? command("LOGOUT"); wire.close() }

    private mutating func command(_ text: String, literals: Bool = false) throws -> String {
        seq += 1
        let tag = "A\(seq)"
        try wire.write("\(tag) \(text)\r\n")
        var out = ""
        while true {
            var line = try wire.readLine()
            if literals, let n = IMAP.literalCount(line) {
                let data = try wire.readExact(n)
                line += "\n" + String(decoding: data, as: UTF8.self)
            }
            if line.hasPrefix(tag + " ") {
                if line.uppercased().contains(" OK") { return out }
                throw Fail.text("The mailbox refused a command")
            }
            out += line + "\n"
        }
    }

    private func quote(_ s: String) -> String { "\"" + s.replacingOccurrences(of: "\\", with: "\\\\").replacingOccurrences(of: "\"", with: "\\\"") + "\"" }

    private static func literalCount(_ line: String) -> Int? {
        guard line.hasSuffix("}"), let start = line.lastIndex(of: "{") else { return nil }
        return Int(line[line.index(after: start)..<line.index(before: line.endIndex)])
    }

    private static func day(_ date: Date) -> String {
        let f = DateFormatter(); f.locale = Locale(identifier: "en_US_POSIX"); f.timeZone = TimeZone(secondsFromGMT: 0); f.dateFormat = "dd-MMM-yyyy"
        return f.string(from: date)
    }

    static func parse(_ raw: String) -> [[String: Any]] {
        var messages: [[String: Any]] = []
        let chunks = raw.components(separatedBy: "\n* ")
        for chunk in chunks {
            guard chunk.uppercased().contains("FETCH") else { continue }
            let body: String
            if let brace = chunk.range(of: "}\n") { body = String(chunk[brace.upperBound...]) }
            else { body = chunk }
            let parsed = MIME.parse(body)
            let stamp = internalDate(chunk) ?? parsed.date
            messages.append([
                "id": parsed.id, "from": parsed.from, "subject": parsed.subject, "body": parsed.body, "at": stamp,
            ])
        }
        return messages
    }

    private static func internalDate(_ chunk: String) -> Int? {
        guard let r = chunk.range(of: "INTERNALDATE \"") else { return nil }
        let rest = chunk[r.upperBound...]
        guard let end = rest.firstIndex(of: "\"") else { return nil }
        let f = DateFormatter(); f.locale = Locale(identifier: "en_US_POSIX"); f.dateFormat = "dd-MMM-yyyy HH:mm:ss Z"
        return f.date(from: String(rest[..<end])).map { Int($0.timeIntervalSince1970 * 1000) }
    }
}

private enum MIME {
    static func parse(_ raw: String) -> (id: String, from: String, subject: String, body: String, date: Int) {
        let normalized = raw.replacingOccurrences(of: "\r\n", with: "\n")
        let parts = normalized.components(separatedBy: "\n\n")
        let header = parts.first ?? ""
        let body = parts.dropFirst().joined(separator: "\n\n")
        let headers = unfold(header)
        let from = address(headers["from"] ?? "")
        let subject = decodeHeader(headers["subject"] ?? "")
        let id = (headers["message-id"] ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
        let date = parseDate(headers["date"] ?? "") ?? Int(Date().timeIntervalSince1970 * 1000)
        let text = plain(headers: headers, body: body)
        return (id.isEmpty ? "msg-\(abs(normalized.hashValue))" : id, from, subject, text, date)
    }

    private static func unfold(_ header: String) -> [String: String] {
        var out: [String: String] = [:], key = "", value = ""
        for line in header.components(separatedBy: "\n") {
            if line.first?.isWhitespace == true { value += " " + line.trimmingCharacters(in: .whitespaces); continue }
            if !key.isEmpty { out[key] = value }
            guard let colon = line.firstIndex(of: ":") else { continue }
            key = line[..<colon].lowercased(); value = line[line.index(after: colon)...].trimmingCharacters(in: .whitespaces)
        }
        if !key.isEmpty { out[key] = value }
        return out
    }

    private static func address(_ from: String) -> String {
        if let start = from.firstIndex(of: "<"), let end = from.firstIndex(of: ">"), start < end {
            return String(from[from.index(after: start)..<end])
        }
        return from.trimmingCharacters(in: .whitespacesAndNewlines)
    }

    private static func plain(headers: [String: String], body: String) -> String {
        let type = (headers["content-type"] ?? "text/plain").lowercased()
        if type.contains("multipart/"), let bound = boundary(headers["content-type"] ?? "") {
            let bits = body.components(separatedBy: "--" + bound)
            var html: String?
            for bit in bits {
                let piece = parse(bit.trimmingCharacters(in: .whitespacesAndNewlines))
                let inner = unfold(bit.replacingOccurrences(of: "\r\n", with: "\n").components(separatedBy: "\n\n").first ?? "")
                let kind = (inner["content-type"] ?? "").lowercased()
                if kind.contains("text/plain") { return decode(body: piece.body, encoding: inner["content-transfer-encoding"]) }
                if kind.contains("text/html") { html = decode(body: piece.body, encoding: inner["content-transfer-encoding"]) }
                if kind.contains("multipart/") { let nested = plain(headers: inner, body: bit.components(separatedBy: "\n\n").dropFirst().joined(separator: "\n\n")); if !nested.isEmpty { return nested } }
            }
            return html?.replacingOccurrences(of: "<[^>]+>", with: " ", options: .regularExpression) ?? ""
        }
        return decode(body: body, encoding: headers["content-transfer-encoding"])
    }

    private static func boundary(_ type: String) -> String? {
        guard let r = type.range(of: "boundary=", options: .caseInsensitive) else { return nil }
        var b = String(type[r.upperBound...]).trimmingCharacters(in: .whitespaces)
        if b.hasPrefix("\"") { b.removeFirst(); if let q = b.firstIndex(of: "\"") { b = String(b[..<q]) } }
        else { b = String(b.split(separator: ";").first ?? "") }
        return b
    }

    private static func decode(body: String, encoding: String?) -> String {
        let enc = (encoding ?? "7bit").lowercased()
        if enc.contains("base64") { return String(decoding: Data(base64Encoded: body.filter { !$0.isWhitespace }) ?? Data(), as: UTF8.self) }
        if enc.contains("quoted-printable") { return quoted(body) }
        return body.trimmingCharacters(in: .whitespacesAndNewlines)
    }

    private static func quoted(_ body: String) -> String {
        var data = Data(), i = body.startIndex
        while i < body.endIndex {
            let c = body[i]
            if c == "=", body.index(after: i) < body.endIndex {
                let n = body.index(after: i)
                if body[n] == "\n" || body[n] == "\r" { i = body.index(after: n); if i < body.endIndex && body[i] == "\n" { i = body.index(after: i) }; continue }
                let m = body.index(n, offsetBy: 1, limitedBy: body.endIndex) ?? body.endIndex
                if m < body.endIndex, let byte = UInt8(body[n...m], radix: 16) { data.append(byte); i = body.index(after: m); continue }
            }
            data.append(contentsOf: String(c).utf8); i = body.index(after: i)
        }
        return String(decoding: data, as: UTF8.self).trimmingCharacters(in: .whitespacesAndNewlines)
    }

    private static func decodeHeader(_ value: String) -> String {
        guard value.contains("=?") else { return value }
        return value.replacingOccurrences(of: #"=\?[^?]+\?([bBqQ])\?([^?]+)\?="# , with: "$2", options: .regularExpression)
    }

    private static func parseDate(_ value: String) -> Int? {
        let f = DateFormatter(); f.locale = Locale(identifier: "en_US_POSIX")
        for format in ["EEE, dd MMM yyyy HH:mm:ss Z", "dd MMM yyyy HH:mm:ss Z"] {
            f.dateFormat = format
            if let d = f.date(from: value) { return Int(d.timeIntervalSince1970 * 1000) }
        }
        return nil
    }
}

private func encodeHeader(_ subject: String) -> String {
    if subject.unicodeScalars.allSatisfy({ $0.isASCII }) { return subject }
    return "=?UTF-8?B?\(Data(subject.utf8).base64EncodedString())?="
}
