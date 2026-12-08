"""README·발표 자료용 화면 캡처 (design/images/screen-*.png).

사용법:  python3 scripts/screenshots.py
"""
from pathlib import Path

from e2e_check import PHONE, fake_video
from make_samples import ROOT, serve
from playwright.sync_api import sync_playwright

OUT = ROOT / "design" / "images"
HIDE_TOAST = "#toast{display:none!important}"
DEPLOY = "https://eyeson-you.github.io/jucha-kok/"


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    httpd = serve(ROOT / "docs")
    base = f"http://localhost:{httpd.server_address[1]}/"
    with sync_playwright() as p:
        # 1) 층 표시 없는 기둥(D-7)을 비추면 층을 물어본다
        cam = fake_video(ROOT / "docs" / "samples" / "pillar-d7.jpg")
        browser = p.chromium.launch(channel="chrome", args=[
            "--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream", f"--use-file-for-fake-video-capture={cam}"])
        ctx = browser.new_context(**PHONE, permissions=["camera"], locale="ko-KR")
        page = ctx.new_page()
        page.goto(base)
        page.wait_for_selector(".view-title")
        page.screenshot(path=str(OUT / "screen-welcome.png"))
        page.goto(base + "#/settings")
        page.wait_for_selector("#cfg-form")
        page.fill("#f-name", "푸른마을 3단지")
        page.click("#cfg-form button[type=submit]")
        page.goto(base + "#/scan")
        page.wait_for_selector(".sheet [data-floor]", timeout=60000)
        page.add_style_tag(content=HIDE_TOAST)
        page.wait_for_timeout(300)
        page.screenshot(path=str(OUT / "screen-ask-floor.png"))
        browser.close()

        # 2) B2 C-14 기둥: 카메라 화면 → 처음 화면 → 길 안내
        cam = fake_video(ROOT / "docs" / "samples" / "pillar-b2-c14.jpg")
        browser = p.chromium.launch(channel="chrome", args=[
            "--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream", f"--use-file-for-fake-video-capture={cam}"])
        ctx = browser.new_context(**PHONE, permissions=["camera"], locale="ko-KR")
        page = ctx.new_page()
        page.goto(base)
        page.wait_for_selector("#demo")
        page.click("#demo")  # 예시 주차장 설정 + 2시간 40분 전 기록
        page.wait_for_selector(".pillar-code")
        page.add_style_tag(content=HIDE_TOAST)
        page.wait_for_timeout(300)
        page.screenshot(path=str(OUT / "screen-home.png"))

        page.goto(base + "#/find")
        page.wait_for_selector(".steps li")
        page.add_style_tag(content=HIDE_TOAST)
        page.screenshot(path=str(OUT / "screen-find.png"))
        page.evaluate("document.querySelector('.map-wrap').scrollIntoView({block: 'center'})")
        page.wait_for_timeout(200)
        page.screenshot(path=str(OUT / "screen-map.png"))

        page.goto(base + "#/edit")
        page.wait_for_selector("[data-letter]")
        page.click('[data-floor="B2"]')
        page.click('[data-letter="C"]')
        page.click('[data-number="14"]')
        page.evaluate("window.scrollTo(0, 0)")
        page.wait_for_timeout(150)
        page.screenshot(path=str(OUT / "screen-edit.png"))

        # 카메라 화면: OCR 엔진이 준비되기 전 순간을 잡기 위해 새 탭(엔진 미준비)에서 연다
        page2 = ctx.new_page()
        page2.goto(base + "#/scan")
        page2.wait_for_selector(".scan video")
        page2.wait_for_function("document.querySelector('video') && document.querySelector('video').videoWidth > 0")
        page2.evaluate("document.querySelector('.scan-status').textContent = 'B2 C-14 같아요. 그대로 잠깐만요'; document.querySelector('.scan-status').classList.add('good')")
        page2.evaluate("(() => { const s = document.querySelector('.scan-status'); new MutationObserver(() => {}).observe(s, {childList: true}); })()")
        page2.screenshot(path=str(OUT / "screen-scan.png"))
        page2.close()

        # 설정 공유 화면: 실제 배포 주소가 보이도록 배포 주소로 열고 요청은 로컬 파일로 응답
        real = browser.new_context(**PHONE, locale="ko-KR", service_workers="block")
        docs = ROOT / "docs"
        real.route(DEPLOY + "**", lambda r: r.fulfill(path=str(docs / (r.request.url[len(DEPLOY):].split("#")[0].split("?")[0] or "index.html"))))
        rp = real.new_page()
        rp.goto(DEPLOY)
        rp.wait_for_selector("#demo")
        rp.click("#demo")
        rp.wait_for_selector(".pillar-code")
        rp.goto(DEPLOY + "#/settings")
        rp.wait_for_selector("#share-link")
        rp.add_style_tag(content=HIDE_TOAST)
        rp.evaluate("document.querySelector('#share-link').closest('.group').scrollIntoView({block: 'start'})")
        rp.screenshot(path=str(OUT / "screen-share.png"))
        real.close()

        # 작동 원리 페이지 (데스크톱 폭)
        desk = browser.new_context(viewport={"width": 1280, "height": 900}, device_scale_factor=1.5, locale="ko-KR")
        d = desk.new_page()
        d.goto(base + "how.html")
        d.wait_for_selector("#sim-chart svg")
        d.evaluate("document.getElementById('floor').scrollIntoView({block: 'start'})")
        d.wait_for_timeout(200)
        d.screenshot(path=str(OUT / "how-simulator.png"))
        d.click("#ocr-run")
        d.wait_for_selector("#ocr-stages:not([hidden])", timeout=60000)
        d.evaluate("document.querySelector('.ocr-demo').scrollIntoView({block: 'start'})")
        d.wait_for_timeout(300)
        d.screenshot(path=str(OUT / "how-ocr.png"))
        browser.close()
    httpd.shutdown()
    for f in sorted(OUT.glob("*.png")):
        print(f.name)


if __name__ == "__main__":
    main()
