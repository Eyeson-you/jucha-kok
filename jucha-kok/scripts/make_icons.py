"""앱 아이콘과 공유 미리보기 이미지 만들기 (헤드리스 크롬으로 HTML을 PNG로).

사용법:  python3 scripts/make_icons.py
"""
from pathlib import Path

from make_samples import ROOT, serve
from playwright.sync_api import sync_playwright

ICONS = ROOT / "docs" / "icons"

ICON_HTML = """<!doctype html><html><head><meta charset="utf-8"><style>
@font-face { font-family: Sign; src: url('/docs/fonts/barlow-condensed-800.woff2'); font-weight: 800; }
html, body { margin: 0; width: SIZEpx; height: SIZEpx; background: transparent; }
.bg { width: SIZEpx; height: SIZEpx; background: #2C6A4D; border-radius: RADIUS; position: relative; overflow: hidden; }
.pillar { position: absolute; left: 50%; top: TOP; width: PW; height: PH; transform: translateX(-50%);
  background: #F6F7F3; border-radius: calc(PW * 0.12) calc(PW * 0.12) 0 0; overflow: hidden; }
.band { position: absolute; left: 0; right: 0; top: 22%; height: 34%; background: #F2C230; display: grid; place-items: center;
  font: 800 FONT/1 Sign, sans-serif; color: #17201C; letter-spacing: 0.01em; }
.base { position: absolute; left: 0; right: 0; bottom: 0; height: 10%; background: repeating-linear-gradient(-45deg, #F2C230 0 STRIPE, #17201C STRIPE STRIPE2); }
</style></head><body><div class="bg"><div class="pillar"><div class="band">B2</div><div class="base"></div></div></div>
<script>document.fonts.ready.then(() => document.body.dataset.ready = 1)</script></body></html>"""

OG_HTML = """<!doctype html><html lang="ko"><head><meta charset="utf-8"><style>
@font-face { font-family: Sign; src: url('/docs/fonts/barlow-condensed-800.woff2'); font-weight: 800; }
html, body { margin: 0; width: 1200px; height: 630px; }
body { background: #E4E7E1; font-family: 'Noto Sans CJK KR', 'Noto Sans KR', sans-serif; color: #17201C; display: grid; grid-template-columns: 1fr 400px; align-items: center; padding: 0 80px; box-sizing: border-box; gap: 50px; }
h1 { font-size: 132px; line-height: 1; margin: 0 0 26px; letter-spacing: -0.05em; font-weight: 900; }
p { font-size: 48px; line-height: 1.35; margin: 0; font-weight: 700; color: #3E4A44; letter-spacing: -0.03em; }
.sign { background: #FBFBF8; border-radius: 30px 30px 10px 10px; overflow: hidden; box-shadow: inset 0 0 0 3px #C6CCC5; text-align: center; }
.band { background: #E07A1F; color: #fff; font: 800 84px/1 Sign; padding: 22px 0 14px; }
.code { font: 800 190px/0.9 Sign; padding: 30px 0 34px; }
.base { height: 34px; background: repeating-linear-gradient(-45deg, #F2C230 0 18px, #1D1D1A 18px 36px); }
</style></head><body><div><h1>주차콕</h1><p>내 차는 지하 몇 층,<br>어느 기둥에 있을까?</p></div>
<div class="sign"><div class="band">B2</div><div class="code">C-14</div><div class="base"></div></div>
<script>document.fonts.ready.then(() => document.body.dataset.ready = 1)</script></body></html>"""


def icon_html(size, maskable=False):
    # 마스커블 아이콘은 가장자리가 잘릴 수 있어 안쪽 80% 안에 그림을 둔다
    scale = 0.8 if maskable else 1.0
    pw = size * 0.40 * scale
    ph = size * 0.80 * scale
    top = (size - ph) / 2 + size * 0.06 * scale
    subs = {
        "SIZE": str(size), "RADIUS": "0" if maskable else f"{size * 0.22}px",
        "TOP": f"{top}px", "PW": f"{pw}px", "PH": f"{ph}px", "FONT": f"{pw * 0.62}px",
        "STRIPE2": f"{pw * 0.16}px", "STRIPE": f"{pw * 0.08}px",
    }
    html = ICON_HTML
    for k in sorted(subs, key=len, reverse=True):
        html = html.replace(k, subs[k])
    return html


def render(page, port, html, path, w, h, omit_background=True):
    tmp = ROOT / "scripts" / "_render.html"
    tmp.write_text(html, encoding="utf-8")
    page.set_viewport_size({"width": w, "height": h})
    page.goto(f"http://127.0.0.1:{port}/scripts/_render.html?{path.stem}")  # 같은 주소를 캐시하지 않도록
    page.wait_for_selector("body[data-ready='1']", state="attached")
    page.screenshot(path=str(path), omit_background=omit_background)
    tmp.unlink()


def main():
    ICONS.mkdir(parents=True, exist_ok=True)
    httpd = serve(ROOT)
    port = httpd.server_address[1]
    with sync_playwright() as p:
        browser = p.chromium.launch(channel="chrome")
        page = browser.new_page()
        for size, name, maskable in [(512, "icon-512.png", False), (192, "icon-192.png", False),
                                     (180, "apple-touch-icon.png", True), (512, "icon-maskable-512.png", True)]:
            render(page, port, icon_html(size, maskable), ICONS / name, size, size)
            print("아이콘:", name)
        render(page, port, OG_HTML, ICONS / "og.png", 1200, 630, omit_background=False)
        print("공유 이미지: og.png")
        browser.close()
    httpd.shutdown()


if __name__ == "__main__":
    main()
