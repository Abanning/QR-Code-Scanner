"""Split the 69-code test sheet into one PNG per code plus a manifest.
Usage: python3 scripts/make_code_files.py test_qr/test_codes_checked.json test_qr/codes
Each PNG holds only the QR code (no expected verdict), so the phone test is not biased."""
import json, os, re, sys
import qrcode
src, out = sys.argv[1], sys.argv[2]
os.makedirs(out, exist_ok=True)
GROUPS = ["Blocked", "Be careful: phishing patterns", "Missed: harmful but Looks safe", "Be careful: harmless but flagged",
          "Destination hidden", "What this code does", "Looks safe"]
cases = json.load(open(src))["cases"]
manifest = []
for c in cases:
    slug = re.sub(r"[^a-z0-9]+", "_", c["title"].lower()).strip("_")[:40]
    name = f"{c['n']:02d}_{c['verdict']}_{slug}.png"
    img = qrcode.make(c["payload"], border=4, box_size=12, error_correction=qrcode.constants.ERROR_CORRECT_M)
    img.save(os.path.join(out, name))
    manifest.append({"n": c["n"], "file": name, "group": c["group"], "group_name": GROUPS[c["group"]], "title": c["title"],
                     "payload": c["payload"], "tests": c["tests"], "expected_verdict": c["verdict"],
                     "expected_reg_domain": c.get("regDomain"), "expected_reasons": c.get("reasons", []),
                     "model_score": c.get("score")})
json.dump({"source": os.path.basename(src), "codes": manifest}, open(os.path.join(out, "manifest.json"), "w"), indent=1, ensure_ascii=False)
print(len(manifest), "codes written to", out)
