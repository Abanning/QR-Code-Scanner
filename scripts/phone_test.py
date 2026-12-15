"""QR Shield real-phone test runner (tester in the loop).

Shows one QR code at a time in a browser window on this computer. Scan it from the screen with
QR Shield (Expo Go) on the phone, then report what happened: the first card, Reveal destination
(for hidden links), and Safe preview. The window compares each answer with the expected result.
Every answer is saved immediately, so the run can be stopped and resumed. The test device is recorded
once per run: by default the authors' iPhone (DEVICE below), or whatever --device and --tester give.

Usage, from the project root (QR-Code-Scanner/):
    python3 scripts/phone_test.py                      # both phases: 69 sheet codes, then 11 preview pages
    python3 scripts/phone_test.py --phase sheet        # only the 69 codes in test_qr/codes/
    python3 scripts/phone_test.py --phase preview      # only the 11 Safe preview test pages
    python3 scripts/phone_test.py --resume             # continue the most recent run
    python3 scripts/phone_test.py --quick              # quick demo: one code of each type (7) + 3 preview pages
    python3 scripts/phone_test.py --quick --device "Pixel 9, Android 16" --tester "Your Name"

Phase 1 needs only the Python standard library. Phase 2 serves the preview test pages from
scripts/preview_test_server.py on port 8765 and needs the qrcode package for its QR images
(python3 -m pip install "qrcode[pil]"). The phone must be on the same Wi-Fi network as this computer.

Output (test_qr/phone_results/):
    run_<timestamp>.jsonl   one JSON object per line: a "session" record, then one "case" record per code
    run_<timestamp>.csv     the same results flattened into one row per code, written when the run ends
Keyboard: 1-9 pick an option, Enter submits a text answer, Backspace on an empty box goes back.
"""
import argparse, csv, glob, html, io, json, os, sys, threading, time, webbrowser
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CODES_DIR = os.path.join(ROOT, "test_qr", "codes")
OUT_DIR = os.path.join(ROOT, "test_qr", "phone_results")
sys.path.insert(0, os.path.join(ROOT, "scripts"))

VERDICTS = ["Looks Safe", "Be Careful", "Blocked", "Destination Hidden", "What this Code Does", "Something else"]
VCODE = {"safe": "Looks Safe", "warn": "Be Careful", "block": "Blocked", "hidden": "Destination Hidden", "info": "What this Code Does"}
PREVIEW_RESULTS = ["Looks Safe", "Be Careful", "Blocked", "Couldn't Load", "Preview not offered", "Skipped"]

# ---------------------------------------------------------------- questions
# Each question: id, text, kind ("choice" or "text"), options, optional flag, and a condition on the
# case and the answers so far. The runner asks the next question whose condition holds.
def is_link(case):
    """True when the code holds a web link, the only kind with Reveal destination and Safe preview."""
    return case.get("kind") == "url"

DEVICE = {"tester": "Alex Banning", "phone": "iPhone 15 Pro Max", "os": "iOS 26.7.3",
          "app": "QR Shield in Expo Go, served from the development Mac"}
# Quick demo (--quick): one code from each section of the test sheet, and one Safe preview page for each result.
QUICK_SHEET = {1: "Blocked", 19: "Be Careful: phishing pattern", 27: "Missed: harmful but Looks Safe",
               29: "Be Careful: harmless but flagged", 37: "Destination Hidden", 46: "What this Code Does",
               56: "Looks Safe"}
QUICK_PREVIEW = {1: "Looks Safe (ordinary page)", 5: "Be Careful (password page)", 6: "Blocked (direct download)"}
SESSION_QUESTIONS = []   # the device is fixed (DEVICE above), so a run starts straight at the first code

NO_SCAN = "Could not scan the code"
scanned = lambda c, a: a.get("initial") not in (None, NO_SCAN)

SHEET_QUESTIONS = [
    dict(id="initial", text="What did the first card show?", kind="choice", options=VERDICTS + [NO_SCAN]),
    dict(id="initial_other", text="Describe what the card showed.", kind="text",
         when=lambda c, a: a.get("initial") == "Something else"),
    dict(id="reasons", text="Did the reasons on the card match the expected reasons?", kind="choice",
         options=["Yes, they matched", "Partly", "No"], when=lambda c, a: scanned(c, a) and c.get("expected_reasons")),
    dict(id="reveal", text="Tap Reveal destination. What happened?", kind="choice",
         options=["It revealed a final address", "It said the service did not reveal a destination",
                  "Error or timeout", "Reveal was not offered"],
         when=lambda c, a: a.get("initial") == "Destination Hidden"),
    dict(id="reveal_domain", text="Which registered domain did the revealed card show?", kind="text",
         when=lambda c, a: a.get("reveal") == "It revealed a final address"),
    dict(id="reveal_verdict", text="Which verdict did the revealed card show?", kind="choice", options=VERDICTS,
         when=lambda c, a: a.get("reveal") == "It revealed a final address"),
    dict(id="preview", text="Tap Safe preview and wait for it to finish. What was the result?", kind="choice",
         options=PREVIEW_RESULTS, when=lambda c, a: is_link(c) and a.get("initial") in ("Looks Safe", "Be Careful", "Destination Hidden")),
    dict(id="preview_detail", text="Where did the preview say the link ended, and which findings did it list? (optional)",
         kind="text", optional=True, when=lambda c, a: a.get("preview") in ("Looks Safe", "Be Careful", "Blocked")),
    dict(id="notes", text="Anything else that happened? (optional, Enter to skip)", kind="text", optional=True),
]

PREVIEW_QUESTIONS = [
    dict(id="initial", text="What did the first card show?", kind="choice", options=VERDICTS + [NO_SCAN]),
    dict(id="preview", text="Tap Safe preview and wait for it to finish. What was the result?", kind="choice",
         options=PREVIEW_RESULTS, when=scanned),
    dict(id="preview_matches", text="Did the preview result and its findings match the expected result?", kind="choice",
         options=["Yes", "Partly", "No"], when=lambda c, a: a.get("preview") not in (None, "Skipped", "Preview not offered")),
    dict(id="preview_detail", text="What did the preview report? (optional)", kind="text", optional=True,
         when=lambda c, a: a.get("preview_matches") in ("Partly", "No")),
    dict(id="notes", text="Anything else that happened? (optional, Enter to skip)", kind="text", optional=True),
]

def reserved(payload):
    """True for made-up addresses on reserved names (.example, 192.0.2.x), which never load."""
    p = payload.lower()
    return ".example" in p or "192.0.2." in p

def expected_preview(c):
    """The Safe preview result to expect for a case, or None when the code is not a web link."""
    if c["phase"] == "preview": return c.get("expected_text")
    if not is_link(c): return None
    if reserved(c["payload"]): return "Couldn't Load (made-up reserved address that never resolves)"
    return "No fixed expectation for this real link; record what the preview reports"

# ---------------------------------------------------------------- cases
def link_kind(payload):
    """'url' for http(s) links and bare domains such as uw.edu, otherwise 'other'."""
    p = payload.strip().lower()
    return "url" if p.startswith(("http://", "https://")) or ("://" not in p and ":" not in p.split("/")[0] and "." in p.split("/")[0]) else "other"

def sheet_cases():
    """The 69 test-sheet codes (test_qr/codes/manifest.json) as test cases."""
    m = json.load(open(os.path.join(CODES_DIR, "manifest.json"), encoding="utf-8"))["codes"]
    out = []
    for c in m:
        out.append(dict(id=f"sheet-{c['n']:02d}", phase="sheet", n=c["n"], title=c["title"], group_name=c["group_name"],
                        tests=c["tests"], payload=c["payload"], kind=link_kind(c["payload"]),
                        expected_verdict=VCODE[c["expected_verdict"]], expected_reg_domain=c.get("expected_reg_domain"),
                        expected_reasons=c.get("expected_reasons", []), image_file=c["file"]))
    return out

PREVIEW = {"base": None, "log": [], "lock": threading.Lock(), "qr": None}

def preview_cases():
    """The 11 Safe preview test pages as test cases (the preview server must be started first)."""
    import preview_test_server as pts
    out = []
    for i, (name, title, does, expect) in enumerate(pts.CASES, 1):
        out.append(dict(id=f"preview-{i:02d}", phase="preview", n=i, title=title, group_name="Safe preview test pages",
                        tests=does, payload=f"{PREVIEW['base']}/t/{name}", kind="url", expected_text=expect,
                        path=f"/t/{name}"))
    return out

def start_preview_server(port):
    """Serve the preview test pages on this computer's Wi-Fi address and log every request the phone makes."""
    import preview_test_server as pts
    try:
        import qrcode
        PREVIEW["qr"] = qrcode
    except ImportError:
        sys.exit('Phase 2 needs the qrcode package: python3 -m pip install "qrcode[pil]"')
    host = pts.lan_ip()
    if host.startswith("127."):
        sys.exit("Could not find this computer's Wi-Fi address; is it connected to the same network as the phone?")
    PREVIEW["base"] = f"http://{host}:{port}"
    Base = pts.make_handler(PREVIEW["base"])

    class Logged(Base):
        def note(self, extra=""):
            """Add the request to the run's server log, then print it as the base handler does."""
            with PREVIEW["lock"]:
                PREVIEW["log"].append({"t": time.time(), "method": self.command, "path": self.path,
                                       "client": self.client_address[0], "user_agent": self.headers.get("User-Agent", "")})
            super().note(extra)
    srv = ThreadingHTTPServer(("0.0.0.0", port), Logged)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    print(f"Preview test pages served at {PREVIEW['base']} (the phone loads them from here)")

def qr_png(text):
    """A QR code image (PNG bytes) for a preview test page."""
    img = PREVIEW["qr"].make(text, border=4, box_size=12)
    b = io.BytesIO(); img.save(b, format="PNG"); return b.getvalue()

# ---------------------------------------------------------------- run state
class Run:
    """One test run: the cases, the answers so far, and the results file they are saved to."""
    def __init__(self, path, cases, resume_records):
        """Start a run, or resume one from the records already saved."""
        self.path, self.cases = path, cases
        self.session = None
        self.done = {}
        for r in resume_records:
            if r.get("record") == "session": self.session = r
            elif r.get("record") == "case": self.done[r["case_id"]] = r
        self.idx = 0
        self.answers, self.history, self.started = {}, [], None
        self.session_answers = {} if self.session is None else self.session["answers"]
        self.skip_done()

    def skip_done(self):
        """Move past cases that already have a saved result."""
        while self.idx < len(self.cases) and self.cases[self.idx]["id"] in self.done:
            self.idx += 1

    def write(self, rec):
        """Append one record to the results file (saved immediately)."""
        with open(self.path, "a", encoding="utf-8") as f:
            f.write(json.dumps(rec, ensure_ascii=False) + "\n")

    def case(self):
        """The current case, or None when the run is finished."""
        return self.cases[self.idx] if self.idx < len(self.cases) else None

    def next_question(self):
        """The next question to ask. Saves the session record first and finishes a case once its questions are done."""
        if self.session is None:
            for q in SESSION_QUESTIONS:
                if q["id"] not in self.session_answers: return q
            self.session = {"record": "session", "started": time.strftime("%Y-%m-%dT%H:%M:%S%z"), "device": DEVICE,
                            "answers": self.session_answers}
            self.write(self.session)
        c = self.case()
        if c is None: return None
        if self.started is None:
            self.started = time.time()
            with PREVIEW["lock"]: self.log_start = len(PREVIEW["log"])
        qs = SHEET_QUESTIONS if c["phase"] == "sheet" else PREVIEW_QUESTIONS
        for q in qs:
            if q["id"] in self.answers: continue
            cond = q.get("when")
            if cond is None or cond(c, self.answers): return q
        self.finish_case()
        return self.next_question()

    def answer(self, qid, value):
        """Store the answer to the current question."""
        if self.session is None:
            self.session_answers[qid] = value
        else:
            self.answers[qid] = value
            self.history.append(qid)

    def back(self):
        """Undo the last answer for the current case."""
        if self.session is not None and self.history:
            self.answers.pop(self.history.pop(), None)

    def finish_case(self):
        """Save the current case's answers (and, for preview pages, the server log), then move on."""
        c = self.case()
        a = self.answers
        rec = {"record": "case", "case_id": c["id"], "phase": c["phase"], "n": c["n"], "title": c["title"],
               "group": c["group_name"], "tests": c["tests"], "payload": c["payload"],
               "expected_verdict": c.get("expected_verdict"), "expected_reg_domain": c.get("expected_reg_domain"),
               "expected_reasons": c.get("expected_reasons"), "expected_text": c.get("expected_text"),
               "answers": dict(a), "expected_preview": expected_preview(c),
               "initial_matches_expected": (a.get("initial") == c["expected_verdict"]) if c.get("expected_verdict") and scanned(c, a) else None,
               "seconds_on_case": round(time.time() - self.started, 1), "finished": time.strftime("%Y-%m-%dT%H:%M:%S%z")}
        if c["phase"] == "preview":
            with PREVIEW["lock"]:
                hits = [h for h in PREVIEW["log"][self.log_start:] if h["path"].startswith("/t/")]
            rec["server_log"] = [{"method": h["method"], "path": h["path"], "seconds": round(h["t"] - self.started, 2),
                                  "from": "headers check" if h["method"] == "HEAD" else "page load"} for h in hits]
        self.write(rec)
        self.done[c["id"]] = rec
        self.idx += 1
        self.skip_done()
        self.answers, self.history, self.started = {}, [], None

    def skip_case(self, reason="skipped by tester"):
        """Save the current case as skipped and move on."""
        c = self.case()
        if c is None: return
        self.answers = {"skipped": reason}
        self.finish_case()

def write_csv(jsonl, csv_path):
    """Flatten a run's JSONL results into one CSV row per case; returns the number of cases."""
    rows = [json.loads(l) for l in open(jsonl, encoding="utf-8") if l.strip()]
    cases = [r for r in rows if r.get("record") == "case"]
    keys = sorted({k for r in cases for k in r["answers"]})
    head = ["case_id", "phase", "n", "group", "title", "payload", "expected_verdict", "initial_matches_expected", "expected_preview", "seconds_on_case"]
    with open(csv_path, "w", newline="", encoding="utf-8") as f:
        w = csv.writer(f)
        w.writerow(head + keys + ["server_log"])
        for r in cases:
            log = "; ".join(f"{h['method']} {h['path']} @{h['seconds']}s" for h in r.get("server_log", []))
            w.writerow([r.get(k) for k in head] + [r["answers"].get(k, "") for k in keys] + [log])
    return len(cases)

# ---------------------------------------------------------------- web page
PAGE = r"""<!doctype html><html><head><meta charset="utf-8"><title>QR Shield phone test</title>
<style>
 body{margin:0;font:17px -apple-system,system-ui,sans-serif;color:#1f2a44;background:#f4f6fa;display:flex;height:100vh}
 #left{flex:1.25;display:flex;flex-direction:column;align-items:center;justify-content:center;background:#fff}
 #left img{height:72vh;image-rendering:pixelated} #cap{margin-top:14px;color:#556;font-size:15px;max-width:90%;text-align:center}
 #right{flex:1;padding:28px 32px;overflow:auto} h1{font-size:15px;color:#667;font-weight:600;margin:0 0 6px}
 h2{font-size:24px;margin:0 0 4px;color:#1F3864} .tests{color:#556;margin-bottom:18px}
 .q{font-size:20px;margin:18px 0 12px;font-weight:600} button{display:block;width:100%;text-align:left;margin:8px 0;padding:12px 14px;
 font-size:17px;border:1px solid #c5cedd;border-radius:8px;background:#fff;cursor:pointer} button:hover{background:#e8edf4}
 .k{display:inline-block;width:24px;color:#889} input{width:100%;font-size:18px;padding:10px;border:1px solid #c5cedd;border-radius:8px}
 .exp{background:#fff;border:1px solid #d6dce8;border-radius:8px;padding:12px 14px;margin-top:16px;font-size:15px}
 .ok{color:#1e7b34;font-weight:600} .bad{color:#c62828;font-weight:600} .row{display:flex;gap:10px;margin-top:22px}
 .row button{width:auto;display:inline-block;font-size:14px;padding:8px 12px;color:#556} .bar{height:6px;background:#dde3ee;border-radius:3px;margin:10px 0 18px}
 .bar div{height:6px;background:#1F3864;border-radius:3px}
</style></head><body><div id="left"></div><div id="right"></div>
<script>
let S=null;
async function load(){S=await (await fetch('/state')).json();render()}
async function send(v){await fetch('/answer',{method:'POST',body:JSON.stringify({qid:S.question.id,value:v})});load()}
async function act(a){await fetch('/'+a,{method:'POST'});load()}
function esc(s){return (s??'').toString().replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]))}
function render(){
 const L=document.getElementById('left'),R=document.getElementById('right');
 if(S.finished){L.innerHTML='<h2>All done</h2>';R.innerHTML='<h2>Run complete</h2><p>'+S.count+' cases saved to</p><p><code>'+esc(S.jsonl)+'</code><br><code>'+esc(S.csv)+'</code></p><p>You can close this window.</p>';return}
 const c=S.case,q=S.question;
 if(!c){L.innerHTML='<h2 style="color:#1F3864">QR Shield phone test</h2>'}
 else{L.innerHTML='<img src="/img/'+c.id+'?'+Date.now()+'"><div id="cap">'+(c.phase==='preview'?'Preview test page '+c.n+' of 11':'Code '+c.n+' of 69')+' · scan this with QR Shield</div>'}
 let h='';
 if(c){h+='<h1>'+(S.reveal_expected?esc(c.group_name)+' · ':'')+S.position+' of '+S.total+'</h1><div class="bar"><div style="width:'+(100*S.position/S.total)+'%"></div></div><h2>'+esc(c.title)+'</h2><div class="tests">'+(S.reveal_expected||c.phase==='preview'?esc(c.tests):'Section and expected result appear after you report the first verdict.')+'</div>'}
 h+='<div class="q">'+esc(q.text)+'</div>';
 if(q.kind==='choice'){q.options.forEach((o,i)=>{h+='<button onclick="send(this.dataset.v)" data-v="'+esc(o)+'"><span class="k">'+(i+1)+'</span>'+esc(o)+'</button>'})}
 else{h+='<input id="t" autofocus placeholder="'+(q.optional?'optional':'')+'"><div class="row"><button onclick="send(document.getElementById(\'t\').value)">Save (Enter)</button></div>'}
 if(c && S.reveal_expected){
   h+='<div class="exp"><b>Expected'+(c.phase==='preview'?' (first card, then Safe preview)':' first card')+':</b> '+esc(c.expected_verdict||c.expected_text||'');
   if(c.expected_reg_domain)h+='<br><b>Registered domain:</b> '+esc(c.expected_reg_domain);
   if(S.expected_preview&&c.phase==='sheet')h+='<br><b>Expected Safe preview:</b> '+esc(S.expected_preview);
   if(c.expected_reasons&&c.expected_reasons.length)h+='<br><b>Reasons:</b><ul>'+c.expected_reasons.map(r=>'<li>'+esc(r)+'</li>').join('')+'</ul>';
   if(S.answered_verdict){h+=(S.answered_verdict===c.expected_verdict?'<div class="ok">Matches the expected verdict</div>':(c.expected_verdict?'<div class="bad">Differs from the expected verdict ('+esc(S.answered_verdict)+')</div>':''))}
   h+='<div style="margin-top:6px;color:#889;font-size:13px">Link: '+esc(c.payload)+'</div></div>'}
 if(c)h+='<div class="row"><button onclick="act(\'back\')">Back one question</button><button onclick="if(confirm(\'Skip this code?\'))act(\'skip\')">Skip this code</button></div>';
 R.innerHTML=h;
 const t=document.getElementById('t'); if(t){t.focus();t.onkeydown=e=>{if(e.key==='Enter')send(t.value);if(e.key==='Backspace'&&!t.value)act('back')}}
}
document.onkeydown=e=>{if(!S||S.finished||S.question.kind!=='choice')return;const i=parseInt(e.key);if(i>=1&&i<=S.question.options.length)send(S.question.options[i-1]);if(e.key==='Backspace')act('back')};
load();
</script></body></html>"""

def make_ui(run, csv_path):
    """The HTTP handler for the test window: the page, QR images, run state, and answers."""
    class UI(BaseHTTPRequestHandler):
        # Keep the terminal quiet: the test window shows progress.
        def log_message(self, *a): pass
        def send_bytes(self, body, ctype):
            """Send a 200 response with the given body and content type, never cached."""
            self.send_response(200); self.send_header("Content-Type", ctype); self.send_header("Cache-Control", "no-store")
            self.send_header("Content-Length", str(len(body))); self.end_headers(); self.wfile.write(body)
        def do_GET(self):
            """Serve the page, the current code's QR image, or the run state as JSON."""
            if self.path == "/":
                return self.send_bytes(PAGE.encode(), "text/html; charset=utf-8")
            if self.path.startswith("/img/"):
                cid = self.path[5:].split("?")[0]
                c = next(x for x in run.cases if x["id"] == cid)
                if c["phase"] == "sheet":
                    return self.send_bytes(open(os.path.join(CODES_DIR, c["image_file"]), "rb").read(), "image/png")
                return self.send_bytes(qr_png(c["payload"]), "image/png")
            if self.path == "/state":
                q = run.next_question()
                if q is None:
                    n = write_csv(run.path, csv_path)
                    return self.send_bytes(json.dumps({"finished": True, "count": n, "jsonl": run.path, "csv": csv_path}).encode(), "application/json")
                c = run.case() if run.session is not None else None
                qd = {k: v for k, v in q.items() if k != "when"}
                if c: qd["text"] = qd["text"].replace("{expected_reg_domain}", c.get("expected_reg_domain") or "")
                pos = sum(1 for x in run.cases if x["id"] in run.done) + 1
                # the expected result stays hidden until the tester has reported the first verdict
                reveal = bool(c) and "initial" in run.answers
                state = {"finished": False, "question": qd, "case": c, "position": min(pos, len(run.cases)), "total": len(run.cases),
                         "reveal_expected": reveal, "answered_verdict": run.answers.get("initial"),
                         "expected_preview": expected_preview(c) if c else None}
                return self.send_bytes(json.dumps(state, ensure_ascii=False).encode(), "application/json")
            self.send_response(404); self.end_headers()
        def do_POST(self):
            """Take an answer, a step back, or a skip from the test window."""
            n = int(self.headers.get("Content-Length", 0)); body = self.rfile.read(n) if n else b""
            if self.path == "/answer":
                d = json.loads(body); q = run.next_question()
                if q and q["id"] == d["qid"]:
                    v = (d["value"] or "").strip()
                    if v or q.get("optional"): run.answer(q["id"], v)
            elif self.path == "/back": run.back()
            elif self.path == "/skip": run.skip_case()
            self.send_bytes(b"{}", "application/json")
    return UI

def main():
    """Parse the options, start or resume a run, start the servers, and open the test window."""
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--phase", choices=["all", "sheet", "preview"], default="all")
    ap.add_argument("--resume", action="store_true", help="continue the most recent run in test_qr/phone_results/")
    ap.add_argument("--port", type=int, default=8800, help="port for the test window on this computer")
    ap.add_argument("--preview-port", type=int, default=8765)
    ap.add_argument("--quick", action="store_true", help="quick demo: 7 sheet codes (one per section) and 3 preview pages")
    ap.add_argument("--device", help='phone and OS to record, e.g. "Pixel 9, Android 16" (default: the authors\' iPhone)')
    ap.add_argument("--tester", help="name to record as the tester (default: Alex Banning)")
    a = ap.parse_args()
    if a.device: DEVICE.update(phone=a.device, app="QR Shield in Expo Go"); DEVICE.pop("os", None)
    if a.tester: DEVICE["tester"] = a.tester
    prefix = "quick" if a.quick else "run"
    os.makedirs(OUT_DIR, exist_ok=True)
    if a.resume:
        runs = sorted(glob.glob(os.path.join(OUT_DIR, prefix + "_*.jsonl")))
        if not runs: sys.exit("No earlier run to resume.")
        path = runs[-1]
        records = [json.loads(l) for l in open(path, encoding="utf-8") if l.strip()]
    else:
        path = os.path.join(OUT_DIR, time.strftime(prefix + "_%Y%m%d_%H%M%S.jsonl")); records = []
    cases = []
    if a.phase in ("all", "sheet"):
        cases += [c for c in sheet_cases() if not a.quick or c["n"] in QUICK_SHEET]
    if a.phase in ("all", "preview"):
        start_preview_server(a.preview_port)
        cases += [c for c in preview_cases() if not a.quick or c["n"] in QUICK_PREVIEW]
    run = Run(path, cases, records)
    csv_path = path[:-6] + ".csv"
    ui = ThreadingHTTPServer(("127.0.0.1", a.port), make_ui(run, csv_path))
    url = f"http://127.0.0.1:{a.port}/"
    print(f"Test window: {url}\nResults: {path}\nCtrl+C stops; rerun with --resume to continue.\n")
    webbrowser.open(url)
    # setup.sh stops the demo with SIGTERM when the app server closes: treat it like Ctrl+C so the CSV is written
    import signal
    def _stop(*_): raise KeyboardInterrupt
    signal.signal(signal.SIGTERM, _stop)
    try:
        ui.serve_forever()
    except KeyboardInterrupt:
        if not os.path.exists(path):
            print("\nStopped before any answer, so nothing was saved."); return
        n = write_csv(path, csv_path)
        print(f"\nStopped. {n} cases saved. CSV: {csv_path}")

if __name__ == "__main__":
    main()
