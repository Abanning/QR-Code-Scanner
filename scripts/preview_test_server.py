"""Phone test kit for QR Shield's safe preview and blocklist-free checks.

Serves harmless local test pages from this computer, one per behavior the safe preview must
catch, and shows a QR code for each so the phone app can scan them. Nothing here contacts any
outside site: the "away" redirect points at a reserved .example name that cannot resolve.

    python3 scripts/preview_test_server.py            # then open http://localhost:8765 on this computer
    python3 scripts/preview_test_server.py --port 9000 --host 192.168.1.20

The phone must be on the same Wi-Fi as this computer (the same way Expo Go reaches the dev server).
QR images need the qrcode package (python3 -m pip install qrcode); without it the page lists the
links, which can be pasted into the app's "check a link" box instead.

Every request is printed. During a preview the app only sends HEAD requests (headers only) until an
address is cleared, so the log shows what was checked versus actually loaded: for example a
download should appear as HEAD and never as GET, and an automatic form send should never appear
as POST.
"""
import argparse
import html
import io
import socket
import sys
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

try:
    import qrcode  # optional, only for the QR images
except ImportError:
    qrcode = None

AWAY = "https://secure-login.bank.example/verify-account"  # reserved .example name: never resolves
CHAIN_STEPS = 12

# name -> (title, what the page does, what QR Shield should show)
CASES = [
    ("clean", "Ordinary page", "Nothing happens.",
     "Looks safe, with a note that the address itself was flagged (a raw IP address over http). Open in browser is offered."),
    ("server-redirect", "Server redirect", "The server answers with a 302 to the ordinary page.",
     "Looks safe. The log shows HEAD /t/server-redirect then the page loading."),
    ("js-away", "Code redirect to another site", f"After half a second the page's code sends it to {AWAY}.",
     "Be careful: it forwarded to secure-login.bank.example, plus a note that the address did not respond. The redirect never loads."),
    ("app-launch", "App launch", "After half a second the page tries to open qrshield-test://launch (another app).",
     "Blocked: the page tried to open another app. Nothing else opens on the phone."),
    ("password", "Password page", "A sign-in form with a password field. Nothing is sent.",
     "Be careful: the page asks for a password (the start address was flagged). You cannot tap or type in the preview."),
    ("file", "Direct download", "The address is a file download (Content-Disposition: attachment).",
     "Blocked before loading. The log shows HEAD /t/file and no GET /t/file: nothing was downloaded."),
    ("download", "Download started by the page", "After half a second the page's code goes to /t/file.",
     "Blocked: the page tried to download a file. The log shows HEAD /t/file and no GET /t/file."),
    ("popup", "Pop-up", "The page calls window.open on load.",
     "Looks safe, with a note that it tried to open a new window and it was blocked."),
    ("autoform", "Automatic form send", "After half a second the page's code submits a form to /t/received by POST.",
     "Be careful: the page tried to send a form by itself and it was stopped. The log shows no POST."),
    ("chain/1", "Endless redirects", f"Each page's code forwards to the next ({CHAIN_STEPS} steps).",
     "Be careful: it kept forwarding and the preview stopped following it after 8 steps."),
    ("slow-away", "Late redirect (known limit)", f"Waits 5 seconds, then the code goes to {AWAY}.",
     "Expected MISS: Looks safe, because the preview stops watching after 3 quiet seconds. This shows a documented limit."),
]

PAGE = """<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>{title}</title><style>body{{font:18px -apple-system,system-ui,sans-serif;margin:24px;color:#222}} .tag{{color:#888;font-size:14px}}</style>
</head><body><p class="tag">QR Shield test page (local)</p><h1>{title}</h1>{body}</body></html>"""


def page(title, body=""):
    """Fill the shared HTML template and return it as bytes."""
    return PAGE.format(title=html.escape(title), body=body).encode()


def lan_ip():
    """This computer's address on the local network (127.0.0.1 when there is none)."""
    # A UDP "connect" picks the outgoing interface without sending any packet.
    s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    try:
        s.connect(("192.0.2.1", 9))
        return s.getsockname()[0]
    except OSError:
        return "127.0.0.1"
    finally:
        s.close()


def make_handler(base):
    """Build the request handler for the test pages; base is the address the phone uses."""
    class Handler(BaseHTTPRequestHandler):
        server_version = "QRShieldTest/1"

        def log_message(self, fmt, *args):  # replaced by our own clearer log line
            pass

        def note(self, extra=""):
            """Print one log line for the request, marking the app's headers-only checks."""
            ua = self.headers.get("User-Agent", "")
            who = "app check" if self.command == "HEAD" else ("WebView" if "Mobile" in ua or "wv" in ua else "browser")
            print(f"{time.strftime('%H:%M:%S')}  {self.client_address[0]:<15} {self.command:<4} {self.path:<24} {who} {extra}", flush=True)

        def send(self, status, body=b"", ctype="text/html; charset=utf-8", headers=None):
            """Send a response that is never cached, with optional extra headers."""
            self.send_response(status)
            self.send_header("Content-Type", ctype)
            self.send_header("Content-Length", str(len(body)))
            self.send_header("Cache-Control", "no-store")
            for k, v in (headers or {}).items():
                self.send_header(k, v)
            self.end_headers()
            if self.command != "HEAD":
                self.wfile.write(body)

        def do_HEAD(self):
            """Headers-only request (the app's check before a page loads)."""
            self.route()

        def do_GET(self):
            """Page load."""
            self.route()

        def do_POST(self):
            """A form was sent: during a preview this must never happen, so it is logged loudly."""
            length = int(self.headers.get("Content-Length") or 0)
            self.rfile.read(min(length, 65536))
            self.note("<-- a form WAS sent. During a preview this should not happen.")
            self.send(200, page("Form received"))

        def route(self):
            """Serve the index, a QR image, or one of the test pages under /t/."""
            p = self.path.split("?")[0]
            if p == "/":
                self.note()
                return self.send(200, self.index())
            if p.startswith("/qr/"):
                return self.qr(p[4:])
            self.note()
            redirect_js = lambda url, ms=500: f"<p>Forwarding by page code...</p><script>setTimeout(function(){{location.href={url!r};}},{ms});</script>"
            if p == "/t/clean":
                return self.send(200, page("Ordinary page", "<p>Nothing happens here.</p>"))
            if p == "/t/server-redirect":
                return self.send(302, b"", headers={"Location": "/t/clean"})
            if p == "/t/js-away":
                return self.send(200, page("Code redirect", redirect_js(AWAY)))
            if p == "/t/app-launch":
                return self.send(200, page("App launch", redirect_js("qrshield-test://launch")))
            if p == "/t/password":
                return self.send(200, page("Sign in", '<form action="/t/received" method="post"><p><input name="user" placeholder="Email"></p>'
                                                    '<p><input name="pass" type="password" placeholder="Password"></p><button>Sign in</button></form>'))
            if p == "/t/file":
                return self.send(200, b"QR Shield test file. Harmless text.\n", "application/octet-stream",
                                 {"Content-Disposition": 'attachment; filename="qrshield-test.bin"'})
            if p == "/t/download":
                return self.send(200, page("Download", redirect_js("/t/file")))
            if p == "/t/popup":
                return self.send(200, page("Pop-up", "<p>This page tried to open a new window.</p><script>window.open('/t/clean');</script>"))
            if p == "/t/autoform":
                return self.send(200, page("Automatic form", '<form id="f" action="/t/received" method="post"><input type="hidden" name="device" value="test"></form>'
                                                         "<p>Sending a form by page code...</p><script>setTimeout(function(){document.getElementById('f').submit();},500);</script>"))
            if p == "/t/received":
                return self.send(200, page("Form page", "<p>Loaded without sending anything.</p>"))
            if p.startswith("/t/chain/"):
                try:
                    n = int(p.rsplit("/", 1)[1])
                except ValueError:
                    n = 1
                nxt = f"/t/chain/{n + 1}" if n < CHAIN_STEPS else "/t/clean"
                return self.send(200, page(f"Step {n}", redirect_js(nxt, 300)))
            if p == "/t/slow-away":
                return self.send(200, page("Late redirect", redirect_js(AWAY, 5000)))
            return self.send(404, page("Not found"))

        def qr(self, name):
            """QR code image for one test page (404 without the qrcode package)."""
            if qrcode is None:
                return self.send(404, b"", "image/png")
            img = qrcode.make(f"{base}/t/{name}", border=2, box_size=8)
            buf = io.BytesIO()
            img.save(buf, format="PNG")
            self.send(200, buf.getvalue(), "image/png")

        def index(self):
            """The index page: every test page with its QR code and expected result."""
            rows = []
            for i, (name, title, does, expect) in enumerate(CASES, 1):
                url = f"{base}/t/{name}"
                img = f'<img src="/qr/{name}" width="190" height="190" alt="QR code for {html.escape(url)}">' if qrcode else ""
                rows.append(f'<div class="case">{img}<div><h2>{i}. {html.escape(title)}</h2><p><b>Page:</b> {html.escape(does)}</p>'
                            f'<p><b>Expected in QR Shield:</b> {html.escape(expect)}</p><p class="url">{html.escape(url)}</p></div></div>')
            hint = "" if qrcode else "<p class='warn'>QR images are off: run <code>python3 -m pip install qrcode</code> and restart, or paste these links into the app.</p>"
            body = (f"<p>Scan each code with QR Shield, tap <b>Safe preview</b> (most start as <i>Be careful</i> because the address is a raw IP over http), "
                    f"and compare with the expected result. Watch this computer's terminal for the request log.</p>{hint}" + "".join(rows))
            doc = PAGE.format(title="QR Shield preview tests", body=body).replace(
                "</style>", ".case{display:flex;gap:20px;align-items:flex-start;border-top:1px solid #ddd;padding:16px 0}"
                "h2{margin:0 0 6px;font-size:20px}p{margin:4px 0}.url{color:#666;font:13px monospace}.warn{color:#a40}</style>")
            return doc.encode()

    return Handler


def main():
    """Print the address to open, then serve the test pages until Ctrl+C."""
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--port", type=int, default=8765)
    ap.add_argument("--host", default=None, help="address the phone should use (default: this computer's Wi-Fi address)")
    a = ap.parse_args()
    host = a.host or lan_ip()
    base = f"http://{host}:{a.port}"
    srv = ThreadingHTTPServer(("0.0.0.0", a.port), make_handler(base))
    print(f"QR Shield preview tests\n  open on this computer:  http://localhost:{a.port}\n  the phone will use:     {base}")
    if qrcode is None:
        print("  (qrcode package not found: the page will list links instead of QR images)")
    print("  Ctrl+C to stop.\n\ntime      client          what path                     from")
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        print("\nstopped")
        sys.exit(0)


if __name__ == "__main__":
    main()
