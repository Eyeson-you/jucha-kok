"""합성 기둥 사진 만들기 (앱 체험용 3장 + OCR 정확도 테스트용 세트).

사용법:  python3 scripts/make_samples.py
필요:    pip install playwright && playwright install chromium (또는 시스템 Chrome)
"""
import functools
import http.server
import json
import random
import threading
from pathlib import Path
from urllib.parse import urlencode

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent
APP_SAMPLES = ROOT / "docs" / "samples"
TEST_SET = ROOT / "test" / "fixtures" / "ocr"

BANDS = [  # (띠 색, 글자 색)
    ("#E07A1F", "#ffffff"), ("#2D7FC1", "#ffffff"), ("#23936A", "#ffffff"),
    ("#F2C230", "#1b1b1b"), ("#C8372D", "#ffffff"), ("#7A4FB5", "#ffffff"), ("#ECEDE8", "#1d2a26"),
]

APP = [
    ("pillar-b2-c14.jpg", dict(floor="B2", code="C-14", band="#E07A1F", ink="#ffffff", ry=10, rz=-2, blur=0.5, light=0.95, dark=0.35)),
    ("pillar-b1-a3.jpg", dict(floor="B1", code="A-3", band="#2D7FC1", ink="#ffffff", ry=-14, rz=2, blur=0.7, light=0.9, dark=0.4, layout="row")),
    ("pillar-d7.jpg", dict(code="D-7", band="#23936A", ink="#ffffff", ry=6, rz=-3, blur=0.6, light=0.85, dark=0.45)),
]


class QuietHandler(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


def serve(root):
    handler = functools.partial(QuietHandler, directory=str(root))
    httpd = http.server.ThreadingHTTPServer(("127.0.0.1", 0), handler)
    threading.Thread(target=httpd.serve_forever, daemon=True).start()
    return httpd


def shoot(page, port, params, out):
    url = f"http://127.0.0.1:{port}/scripts/pillar_scene.html?{urlencode(params)}"
    page.goto(url)
    page.wait_for_selector("body[data-ready='1']")
    page.screenshot(path=str(out), type="jpeg", quality=84)


def random_case(rng, letters="ABCDEFGH", max_number=16, floors=2):
    band, ink = rng.choice(BANDS)
    code = f"{rng.choice(letters)}-{rng.randint(1, max_number)}"
    floor = f"B{rng.randint(1, floors)}" if rng.random() < 0.7 else ""
    return dict(
        floor=floor, code=code, band=band, ink=ink,
        ry=rng.randint(-25, 25), rz=round(rng.uniform(-5, 5), 1), tx=rng.randint(-120, 120),
        blur=round(rng.uniform(0, 1.6), 2), light=round(rng.uniform(0.6, 1.1), 2),
        dark=round(rng.uniform(0.2, 0.55), 2), lx=rng.randint(25, 70),
        layout="row" if rng.random() < 0.35 else "col",
    )


def main():
    import argparse
    ap = argparse.ArgumentParser()
    ap.add_argument("--set", default="ocr", help="test/fixtures/<set> 에 저장")
    ap.add_argument("--seed", type=int, default=20261208)
    ap.add_argument("--count", type=int, default=30)
    args = ap.parse_args()
    test_set = ROOT / "test" / "fixtures" / args.set
    APP_SAMPLES.mkdir(parents=True, exist_ok=True)
    test_set.mkdir(parents=True, exist_ok=True)
    httpd = serve(ROOT)
    port = httpd.server_address[1]
    rng = random.Random(args.seed)
    manifest = []
    with sync_playwright() as p:
        browser = p.chromium.launch(channel="chrome")
        page = browser.new_page(viewport={"width": 1080, "height": 1440})
        if args.set == "ocr":
            for name, params in APP:
                shoot(page, port, params, APP_SAMPLES / name)
                print("앱 샘플:", name)
        for i in range(args.count):
            case = random_case(rng)
            name = f"case-{i:02d}.jpg"
            shoot(page, port, case, test_set / name)
            manifest.append({"file": name, "floor": case["floor"] or None, "code": case["code"], "params": case})
        browser.close()
    (test_set / "manifest.json").write_text(json.dumps(manifest, ensure_ascii=False, indent=1), encoding="utf-8")
    print(f"테스트 세트 {len(manifest)}장 →", test_set)
    httpd.shutdown()


if __name__ == "__main__":
    main()
