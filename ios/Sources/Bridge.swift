import UIKit
import WebKit
import Security

/// What the page may ask for: read and save its data, keep a key, call an AI service, and use the user's mailbox.
final class Bridge: NSObject, WKScriptMessageHandlerWithReply {
    private let queue = DispatchQueue(label: "palaver.store")
    private let mailQueue = DispatchQueue(label: "palaver.mail")
    private let session: URLSession = {
        let config = URLSessionConfiguration.ephemeral
        config.timeoutIntervalForRequest = 180
        return URLSession(configuration: config, delegate: NoRedirects(), delegateQueue: nil)
    }()
    private var store: URL {
        let folder = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
        try? FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        return folder.appendingPathComponent("palaver.json")
    }

    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage, replyHandler: @escaping (Any?, String?) -> Void) {
        let reply: (Any?, String?) -> Void = { value, error in DispatchQueue.main.async { replyHandler(value, error) } }
        guard message.frameInfo.isMainFrame, message.frameInfo.securityOrigin.protocol == "palaver",
              let body = message.body as? [String: Any], let type = body["type"] as? String else { return reply(nil, "Bad request") }
        let text = { (key: String) in body[key] as? String ?? "" }
        switch type {
        case "load":
            queue.async {
                guard FileManager.default.fileExists(atPath: self.store.path) else { return reply("", nil) }
                do { reply(try String(contentsOf: self.store, encoding: .utf8), nil) } catch { reply(nil, error.localizedDescription) }
            }
        case "save":
            queue.async {
                do { try Data(text("text").utf8).write(to: self.store, options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication]); reply(true, nil) }
                catch { reply(nil, error.localizedDescription) }
            }
        case "setKey":
            guard let host = URL(string: text("url"))?.host, Keychain.set(text("key"), host: host, agent: text("agent")) else { return reply(nil, "The key could not be saved") }
            reply(true, nil)
        case "deleteKey":
            Keychain.delete(agent: text("agent")); reply(true, nil)
        case "http":
            call(url: text("url"), method: text("method"), body: body["body"] as? String, key: body["key"] as? String, agent: text("agent"), reply: reply)
        case "setMailPassword":
            let password = text("password").replacingOccurrences(of: " ", with: "")
            guard Keychain.set(password, host: text("host"), agent: "mailbox") else { return reply(nil, "The password could not be saved") }
            reply(true, nil)
        case "hasMailPassword":
            reply(Keychain.get(host: text("host"), agent: "mailbox") != nil, nil)
        case "deleteMailPassword":
            Keychain.delete(agent: "mailbox"); reply(true, nil)
        case "checkMail", "sendMail", "fetchMail":
            mailQueue.async { self.mail(type: type, body: body, reply: reply) }
        default:
            reply(nil, "Bad request")
        }
    }

    private func mail(type: String, body: [String: Any], reply: @escaping (Any?, String?) -> Void) {
        let text = { (key: String) in body[key] as? String ?? "" }
        let num = { (key: String, fallback: Int) -> Int in
            if let n = body[key] as? Int { return n }
            if let n = body[key] as? Double { return Int(n) }
            if let n = body[key] as? NSNumber { return n.intValue }
            return Int(text(key)) ?? fallback
        }
        let host = text("imapHost")
        let given = text("password").replacingOccurrences(of: " ", with: "")
        guard let password = given.isEmpty ? Keychain.get(host: host, agent: "mailbox") : given, !password.isEmpty else {
            return reply(nil, "The mailbox password is missing. Connect your email again")
        }
        do {
            if type == "checkMail" {
                try Mail.check(user: text("user"), password: password, imapHost: host, imapPort: num("imapPort", 993), smtpHost: text("smtpHost"), smtpPort: num("smtpPort", 465))
                reply(true, nil)
            } else if type == "sendMail" {
                let id = try Mail.send(user: text("user"), password: password, smtpHost: text("smtpHost"), smtpPort: num("smtpPort", 465), to: text("to"), subject: text("subject"), text: text("text"))
                reply(id, nil)
            } else {
                let since = Date(timeIntervalSince1970: (body["since"] as? Double ?? Double(num("since", 0))) / 1000)
                reply(try Mail.fetch(user: text("user"), password: password, imapHost: host, imapPort: num("imapPort", 993), from: text("from"), subject: text("subject"), since: since), nil)
            }
        } catch { reply(nil, error.localizedDescription) }
    }

    private func call(url: String, method: String, body: String?, key: String?, agent: String, reply: @escaping (Any?, String?) -> Void) {
        guard let url = URL(string: url), url.scheme == "https", let host = url.host, ["GET", "POST"].contains(method) else { return reply(nil, "The address must start with https://") }
        // A saved key only ever goes to the service it was saved for.
        guard let key = key ?? Keychain.get(host: host, agent: agent) else { return reply(nil, "The key is missing. Add this AI again") }
        var request = URLRequest(url: url)
        request.httpMethod = method
        request.httpBody = body.map { Data($0.utf8) }
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        if host == "api.anthropic.com" {
            request.setValue(key, forHTTPHeaderField: "x-api-key")
            request.setValue("2023-06-01", forHTTPHeaderField: "anthropic-version")
        }
        if host != "api.anthropic.com" || method == "POST" { request.setValue("Bearer " + key, forHTTPHeaderField: "Authorization") }
        // iOS gives a little extra time to finish an answer when the app goes to the background.
        DispatchQueue.main.async {
            var background = UIBackgroundTaskIdentifier.invalid
            let end = { DispatchQueue.main.async { if background != .invalid { UIApplication.shared.endBackgroundTask(background); background = .invalid } } }
            background = UIApplication.shared.beginBackgroundTask { end() }
            self.session.dataTask(with: request) { data, response, error in
                if let error { reply(nil, error.localizedDescription) }
                else { reply(["status": (response as? HTTPURLResponse)?.statusCode ?? 0, "body": String(decoding: data ?? Data(), as: UTF8.self)], nil) }
                end()
            }.resume()
        }
    }
}

/// A redirect could carry a key to another site, so none is followed.
private final class NoRedirects: NSObject, URLSessionTaskDelegate {
    func urlSession(_ session: URLSession, task: URLSessionTask, willPerformHTTPRedirection response: HTTPURLResponse, newRequest request: URLRequest, completionHandler: @escaping (URLRequest?) -> Void) { completionHandler(nil) }
}

private enum Keychain {
    private static func query(_ agent: String) -> [CFString: Any] { [kSecClass: kSecClassGenericPassword, kSecAttrService: "palaver", kSecAttrAccount: agent] }

    static func set(_ key: String, host: String, agent: String) -> Bool {
        guard !key.isEmpty, !agent.isEmpty else { return false }
        delete(agent: agent)
        var item = query(agent)
        item[kSecAttrGeneric] = Data(host.utf8)
        item[kSecValueData] = Data(key.utf8)
        item[kSecAttrAccessible] = kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
        return SecItemAdd(item as CFDictionary, nil) == errSecSuccess
    }

    static func get(host: String, agent: String) -> String? {
        var item = query(agent)
        item[kSecReturnData] = true
        item[kSecReturnAttributes] = true
        var out: CFTypeRef?
        guard SecItemCopyMatching(item as CFDictionary, &out) == errSecSuccess, let found = out as? [CFString: Any],
              found[kSecAttrGeneric] as? Data == Data(host.utf8), let data = found[kSecValueData] as? Data else { return nil }
        return String(decoding: data, as: UTF8.self)
    }

    static func delete(agent: String) { SecItemDelete(query(agent) as CFDictionary) }
}
