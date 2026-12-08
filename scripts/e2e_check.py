"""앱 전체 흐름 점검 (헤드리스 크롬, 폰 화면 크기, 가짜 카메라에 기둥 사진을 비춤).

1) 처음 화면 → 2) 설정 저장 → 3) 카메라로 기둥 자동 촬영(가짜 카메라) → 4) 처음 화면에 B2 C-14
5) 길 안내 → 6) 직접 입력 → 7) 설정 링크로 다른 폰에 설정 옮기기 → 8) 오프라인에서 다시 열기
사용법:  python3 scripts/e2e_check.py [스크린샷 폴더]
"""
import subprocess
import sys
import tempfile
from pathlib import Path

from make_samples import ROOT, serve
from playwright.sync_api import sync_playwright

OUT = Path(sys.argv[1]) if len(sys.argv) > 1 else Path(tempfile.mkdtemp())
OUT.mkdir(parents=True, exist_ok=True)
PHONE = {"viewport": {"width": 390, "height": 844}, "device_scale_factor": 2, "is_mobile": True, "has_touch": True}


def fake_video(src: Path) -> Path:
    y4m = Path(tempfile.mkdtemp()) / "cam.y4m"
    subprocess.run(["ffmpeg", "-loglevel", "error", "-y", "-loop", "1", "-i", str(src), "-t", "2", "-r", "10",
                    "-vf", "scale=720:960", "-pix_fmt", "yuv420p", str(y4m)], check=True)
    return y4m


def main():
    httpd = serve(ROOT / "docs")
    base = f"http://localhost:{httpd.server_address[1]}/"
    errors = []
    cam = fake_video(ROOT / "docs" / "samples" / "pillar-b2-c14.jpg")
    with sync_playwright() as p:
        browser = p.chromium.launch(channel="chrome", args=[
            "--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream", f"--use-file-for-fake-video-capture={cam}"])
        ctx = browser.new_context(**PHONE, permissions=["camera"], locale="ko-KR")
        page = ctx.new_page()
        page.on("console", lambda m: m.type == "error" and errors.append(m.text))
        page.on("pageerror", lambda e: errors.append(str(e)))
        shot = lambda name: page.screenshot(path=str(OUT / f"{name}.png"))

        page.goto(base)
        page.wait_for_selector(".view-title")
        shot("01-welcome")

        # 설정
        page.goto(base + "#/settings")
        page.wait_for_selector("#cfg-form")
        page.fill("#f-name", "푸른마을 3단지")
        page.fill('[data-ev-pillar="0"]', "e8")
        page.click("#cfg-form button[type=submit]")
        page.wait_for_timeout(300)
        shot("02-settings")
        link = page.inner_text("#share-link")
        assert "#cfg=" in link, link

        # 카메라 자동 촬영
        page.goto(base + "#/scan")
        page.wait_for_function("location.hash === '#/'", timeout=60000)
        page.wait_for_selector(".pillar-code")
        code = page.inner_text(".pillar-code")
        floor = page.inner_text(".pillar-floor")
        print("자동 촬영 결과:", floor, code)
        assert (floor, code) == ("B2", "C-14"), (floor, code)
        page.wait_for_timeout(400)
        shot("03-home")

        page.goto(base + "#/find")
        page.wait_for_selector(".steps li")
        steps = page.locator(".steps li").all_inner_texts()
        print("길 안내:", *steps, sep="\n  ")
        assert "지하 2층" in steps[0]
        shot("04-find")
        page.screenshot(path=str(OUT / "04-find-full.png"), full_page=True)

        page.goto(base + "#/edit")
        page.wait_for_selector("[data-letter]")
        page.click('[data-floor="B1"]')
        page.click('[data-letter="A"]')
        page.click('[data-number="3"]')
        shot("05-edit")
        page.click("#save")
        page.wait_for_function("location.hash === '#/'")
        assert page.inner_text(".pillar-code") == "A-3"

        # 스캐너 화면 모습 (자동 촬영 전에 찍기 위해 OCR이 준비되기 전에 캡처)
        page.goto(base + "#/scan")
        page.wait_for_selector(".scan video")
        page.wait_for_timeout(700)
        shot("06-scan")
        page.goto(base + "#/")

        # 다른 폰(새 브라우저 프로필)에서 설정 링크 열기
        ctx2 = browser.new_context(**PHONE, locale="ko-KR")
        p2 = ctx2.new_page()
        p2.on("pageerror", lambda e: errors.append("phone2: " + str(e)))
        p2.goto(link.replace("http://127.0.0.1", "http://localhost"))
        p2.wait_for_selector("#cfg-yes")
        p2.screenshot(path=str(OUT / "07-import.png"))
        p2.click("#cfg-yes")
        p2.goto(base + "#/settings")
        p2.wait_for_selector("#f-name")
        assert p2.input_value("#f-name") == "푸른마을 3단지"
        ctx2.close()

        # 오프라인으로 다시 열기 (서비스 워커 캐시)
        page.goto(base + "#/")
        page.wait_for_function("navigator.serviceWorker && navigator.serviceWorker.controller !== null", timeout=15000)
        page.wait_for_timeout(2500)  # 번호 읽기 엔진 미리 받기
        ctx.set_offline(True)
        page.reload()
        page.wait_for_selector(".pillar-code", timeout=10000)
        print("오프라인 다시 열기: OK", page.inner_text(".pillar-code"))
        cached = page.evaluate("caches.keys().then(async ks => { const out = {}; for (const k of ks) out[k] = (await (await caches.open(k)).keys()).length; return out; })")
        print("캐시:", cached)
        # 오프라인 상태에서 번호 읽기 (갤러리 사진)
        page.goto(base + "#/scan")
        page.wait_for_selector(".scan input[type=file]", state="attached")
        page.set_input_files(".scan-controls input[type=file]", str(ROOT / "docs" / "samples" / "pillar-b1-a3.jpg"))
        page.wait_for_function("location.hash === '#/'", timeout=60000)
        page.wait_for_selector(".pillar-code")
        print("오프라인 사진 읽기:", page.inner_text(".pillar-floor"), page.inner_text(".pillar-code"))
        ctx.set_offline(False)

        # 작동 원리 페이지
        page.goto(base + "how.html")
        page.wait_for_selector("#sim-chart svg")
        page.click("#ocr-run")
        page.wait_for_selector("#ocr-stages:not([hidden])", timeout=60000)
        page.wait_for_timeout(300)
        page.screenshot(path=str(OUT / "08-how.png"), full_page=True)
        print("작동 원리 OCR:", page.inner_text("#st-result pre").replace("\n", " "))
        browser.close()
    httpd.shutdown()
    errors = [e for e in errors if "favicon" not in e]
    print("콘솔 오류:", errors or "없음")
    print("스크린샷:", OUT)


if __name__ == "__main__":
    main()
