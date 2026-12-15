"""Make QR images for testing the app without a camera. Only harmless or reserved (.example / 192.0.2.x) targets."""
import os, qrcode
OUT = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "test_qr")
CASES = {
    "01_safe_uw": "https://www.uw.edu/",
    "02_safe_instagram_costco": "https://www.instagram.com/costco/",
    "03_safe_with_tracking": "https://www.ticketmaster.com/broadway?utm_source=qr&utm_medium=print",
    "04_warn_fake_bank_login": "http://paypal-secure-login.example/verify/account",
    "05_warn_raw_ip": "http://192.0.2.15/admin/login.php",
    "06_warn_hidden_redirect": "https://www.uw.edu/r?url=https://evil.example/login",
    "07_warn_app_download": "https://wallet-recover.example/download/app.apk",
    "08_block_javascript": "javascript:alert('test')",
    "09_block_other_app": "myapp://transfer?amount=100",
    "10_info_open_wifi": "WIFI:S:Cafe Guest;T:nopass;;",
    "11_warn_two_factor": "otpauth://totp/Example:alex@example.com?secret=JBSWY3DPEHPK3PXP&issuer=Example",
    "12_info_phone": "tel:+12065550100",
    "13_info_plain_text": "Table 12 - thank you for visiting!",
}
os.makedirs(OUT, exist_ok=True)
for name, data in CASES.items():
    qrcode.make(data, border=4, box_size=10).save(os.path.join(OUT, name + ".png"))
with open(os.path.join(OUT, "README.txt"), "w") as f:
    f.write("Test QR codes (harmless or reserved addresses only). File name = expected verdict.\n\n")
    f.writelines(f"{k}: {v}\n" for k, v in CASES.items())
print(len(CASES), "images in", OUT)
