"""Build the QR Shield test sheet PDF from test_qr/test_codes_checked.json (written by
app/scripts/check_test_codes.ts, so every printed verdict is what the app itself returns).
Usage: python3 scripts/make_test_pdf.py <checked.json> <codes.json> <out.pdf>"""
import io, json, sys, textwrap
import qrcode
from reportlab.lib.pagesizes import letter
from reportlab.lib.units import inch
from reportlab.lib.utils import ImageReader
from reportlab.pdfgen import canvas
from reportlab.lib.colors import HexColor, white, black

checked, codes, out = sys.argv[1], sys.argv[2], sys.argv[3]
cases = json.load(open(checked))["cases"]
meta = json.load(open(codes))
groups = meta["groups"]

COLOR = {"block": "#da3633", "warn": "#d29922", "hidden": "#768390", "safe": "#2ea043", "info": "#388bfd"}
LABEL = {"block": "Blocked", "warn": "Be careful", "hidden": "Destination hidden", "safe": "Looks safe", "info": "What this code does"}
W, H = letter
M = 0.5 * inch
COLS, CELL_W = 3, (W - 2 * M) / 3
CELL_H = 3.05 * inch
QR = 1.55 * inch

c = canvas.Canvas(out, pagesize=letter)
c.setTitle("QR Shield test codes")
page = [1]

def footer():
    c.setFont("Helvetica", 8); c.setFillColor(HexColor("#666666"))
    c.drawString(M, 0.3 * inch, "QR Shield test codes, December 12, 2026. Verdicts checked against the app's analyze() by app/scripts/check_test_codes.ts.")
    c.drawRightString(W - M, 0.3 * inch, f"Page {page[0]}")

def new_page():
    footer(); c.showPage(); page[0] += 1

def wrap(text, width, font, size, max_lines):
    words, lines, line = text.replace("\n", " ⏎ ").split(" "), [], ""
    for w in words:
        while c.stringWidth(w, font, size) > width:  # break very long tokens
            cut = len(w)
            while cut > 1 and c.stringWidth(w[:cut], font, size) > width: cut -= 1
            if line: lines.append(line); line = ""
            lines.append(w[:cut]); w = w[cut:]
        trial = (line + " " + w).strip()
        if c.stringWidth(trial, font, size) <= width: line = trial
        else: lines.append(line); line = w
    if line: lines.append(line)
    if len(lines) > max_lines: lines = lines[:max_lines]; lines[-1] = lines[-1][:-1] + "…"
    return lines

# ---- cover page ----
y = H - M - 10
c.setFont("Helvetica-Bold", 22); c.drawString(M, y, "QR Shield test codes"); y -= 24
c.setFont("Helvetica", 11); c.setFillColor(HexColor("#333333"))
counts = {}
for r in cases: counts[r["verdict"]] = counts.get(r["verdict"], 0) + 1
c.drawString(M, y, f"{len(cases)} codes, ordered from definitely unsafe to safe. Each card shows the verdict the app gives first."); y -= 28
c.setFillColor(black); c.setFont("Helvetica-Bold", 12); c.drawString(M, y, "Sections"); y -= 18
for gi, g in enumerate(groups):
    n = sum(1 for r in cases if r["group"] == gi)
    c.setFillColor(HexColor(g.get("color", COLOR[g["verdict"]]))); c.roundRect(M, y - 3, 10, 10, 2, fill=1, stroke=0)
    c.setFillColor(black); c.setFont("Helvetica-Bold", 10.5); c.drawString(M + 16, y, f"{g['name']} ({n})")
    c.setFont("Helvetica", 9.5); c.setFillColor(HexColor("#444444"))
    for ln in wrap(g["blurb"], W - 2 * M - 16, "Helvetica", 9.5, 2):
        y -= 12; c.drawString(M + 16, y, ln)
    c.setFillColor(black); y -= 18
c.setFont("Helvetica-Bold", 12); c.drawString(M, y, "How to use"); y -= 16
notes = [
    "Scan each code with QR Shield (camera, or Check a QR image on a screenshot) and compare the first card with the label.",
    "\"If previewed\" lines say what Safe preview should show. Real sites can change, so treat those as expectations, not guarantees.",
    "Destination hidden codes are real short links from harmless QR codes collected in round 2. Reveal destination contacts the link service.",
    "Made-up attacks use reserved .example names and 192.0.2.x addresses, which never resolve, so nothing harmful can load. No reported phishing link is on this sheet; the blocklist is covered by the automated tests instead.",
    "Caveat: the model treats the .example ending like an unusual domain ending, so made-up attacks score higher than the same names would on .com (secure-login.bank.com scores 0.19, under the 0.59 line). The \"Missed\" section shows two attacks that get through anyway.",
    "Live behaviors (code redirects, app launches, downloads, pop-ups, form sends) are tested with scripts/preview_test_server.py, which serves harmless local pages.",
]
c.setFont("Helvetica", 9.5)
for n_ in notes:
    lines = wrap(n_, W - 2 * M - 14, "Helvetica", 9.5, 4)
    c.drawString(M, y, "•");
    for ln in lines: c.drawString(M + 12, y, ln); y -= 12
    y -= 4
new_page()

# ---- cards ----
y = H - M
col = 0
def header(g):
    global y
    c.setFillColor(HexColor(g.get("color", COLOR[g["verdict"]]))); c.rect(M, y - 26, W - 2 * M, 26, fill=1, stroke=0)
    c.setFillColor(white); c.setFont("Helvetica-Bold", 13); c.drawString(M + 8, y - 18, g["name"])
    c.setFont("Helvetica", 8.5); c.drawRightString(W - M - 8, y - 17, wrap(g["blurb"], 5.0 * inch, "Helvetica", 8.5, 1)[0])
    c.setFillColor(black); y -= 34

for gi, g in enumerate(groups):
    rows = [r for r in cases if r["group"] == gi]
    if y - 34 - CELL_H < M + 10: new_page(); y = H - M
    header(g); col = 0
    for r in rows:
        if col == 0 and y - CELL_H < M + 10:
            new_page(); y = H - M
            c.setFont("Helvetica-Oblique", 9); c.setFillColor(HexColor("#666666")); c.drawString(M, y - 10, f"{g['name']} (continued)"); c.setFillColor(black); y -= 18
        x = M + col * CELL_W
        top = y
        c.setStrokeColor(HexColor("#dddddd")); c.roundRect(x + 3, top - CELL_H + 3, CELL_W - 6, CELL_H - 6, 6, fill=0, stroke=1)
        # number + title
        c.setFont("Helvetica-Bold", 10); c.drawString(x + 10, top - 16, f"#{r['n']}")
        c.setFont("Helvetica-Bold", 9.5); c.drawString(x + 34, top - 16, wrap(r["title"], CELL_W - 46, "Helvetica-Bold", 9.5, 1)[0])
        # verdict badge
        v = r["verdict"]; lab = LABEL[v]; bw = c.stringWidth(lab, "Helvetica-Bold", 8) + 12
        c.setFillColor(HexColor(COLOR[v])); c.roundRect(x + 10, top - 34, bw, 13, 6, fill=1, stroke=0)
        c.setFillColor(white); c.setFont("Helvetica-Bold", 8); c.drawString(x + 16, top - 30.5, lab); c.setFillColor(black)
        if r.get("score") is not None:
            c.setFont("Helvetica", 7.5); c.setFillColor(HexColor("#666666")); c.drawString(x + 16 + bw, top - 30.5, f"model {r['score']:.2f}"); c.setFillColor(black)
        # QR
        img = qrcode.make(r["payload"], border=2, box_size=10, error_correction=qrcode.constants.ERROR_CORRECT_M)
        buf = io.BytesIO(); img.save(buf, format="PNG"); buf.seek(0)
        c.drawImage(ImageReader(buf), x + (CELL_W - QR) / 2, top - 40 - QR, QR, QR)
        ty = top - 48 - QR
        c.setFont("Courier", 6.8); c.setFillColor(HexColor("#333333"))
        for ln in wrap(r["payload"], CELL_W - 22, "Courier", 6.8, 3): c.drawString(x + 10, ty, ln); ty -= 8
        c.setFillColor(black); c.setFont("Helvetica", 7.3); ty -= 2
        for ln in wrap("Tests: " + r["tests"], CELL_W - 22, "Helvetica", 7.3, 3): c.drawString(x + 10, ty, ln); ty -= 9
        if r.get("preview"):
            c.setFont("Helvetica-Oblique", 7.3)
            for ln in wrap("If previewed: " + r["preview"], CELL_W - 22, "Helvetica-Oblique", 7.3, 2): c.drawString(x + 10, ty, ln); ty -= 9
        col += 1
        if col == COLS: col = 0; y -= CELL_H
    if col: y -= CELL_H; col = 0
    y -= 6
footer(); c.save()
print("pages:", page[0])
