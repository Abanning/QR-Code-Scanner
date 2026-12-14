"""Combine test_qr/*.png into one labeled sheet (test_qr/ALL_TEST_CODES.png) for scanning from a screen."""
import glob, os
from PIL import Image, ImageDraw, ImageFont
D = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "test_qr")
files = sorted(f for f in glob.glob(os.path.join(D, "[0-9]*.png")))
cell, pad, label_h, cols = 330, 30, 40, 4
rows = (len(files) + cols - 1) // cols
sheet = Image.new("RGB", (cols * (cell + pad) + pad, rows * (cell + label_h + pad) + pad), "white")
draw = ImageDraw.Draw(sheet)
try:
    font = ImageFont.truetype("DejaVuSans-Bold.ttf", 20)
except OSError:
    font = ImageFont.load_default()
for i, f in enumerate(files):
    r, c = divmod(i, cols)
    x, y = pad + c * (cell + pad), pad + r * (cell + label_h + pad)
    draw.text((x, y), os.path.basename(f)[:-4], fill="black", font=font)
    sheet.paste(Image.open(f).convert("RGB").resize((cell, cell)), (x, y + label_h))
sheet.save(os.path.join(D, "ALL_TEST_CODES.png"))
print(sheet.size)
