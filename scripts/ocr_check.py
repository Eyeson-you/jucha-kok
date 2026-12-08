"""합성 기둥 사진 세트로 OCR 정확도를 잰다 (헤드리스 크롬, 폰과 같은 WebAssembly 엔진).

사용법:  python3 scripts/ocr_check.py [세트 이름: ocr | holdout]   (먼저 make_samples.py 실행)
"""
import json
import sys
import time

from make_samples import ROOT, TEST_SET, serve
from playwright.sync_api import sync_playwright

CFG = {"floors": 2, "letters": "ABCDEFGH", "maxNumber": 16}


def main():
    test_set = TEST_SET.parent / (sys.argv[1] if len(sys.argv) > 1 else "ocr")
    manifest = json.loads((test_set / "manifest.json").read_text(encoding="utf-8"))
    httpd = serve(ROOT)
    port = httpd.server_address[1]
    ok_code = ok_floor = 0
    floor_total = 0
    rows = []
    with sync_playwright() as p:
        browser = p.chromium.launch(channel="chrome")
        page = browser.new_page()
        page.on("console", lambda m: m.type == "error" and print("console:", m.text, file=sys.stderr))
        page.goto(f"http://127.0.0.1:{port}/scripts/ocr_harness.html")
        page.wait_for_selector("body[data-ready='1']", state="attached")
        t = time.time()
        page.evaluate("window.warm()")
        print(f"엔진 준비 {time.time() - t:.1f}s")
        for case in manifest:
            url = f"/test/fixtures/{test_set.name}/{case['file']}"
            r = page.evaluate("([u, c]) => window.runOcr(u, c)", [url, CFG])
            code_ok = r["code"] == case["code"]
            floor_ok = (r["floor"] == case["floor"]) if case["floor"] else True
            ok_code += code_ok
            if case["floor"]:
                floor_total += 1
                ok_floor += r["floor"] == case["floor"]
            rows.append((case["file"], case["floor"], case["code"], r["floor"], r["code"], r["mode"], r["ms"], code_ok and floor_ok, r["raw"].strip().replace("\n", " | ")))
        browser.close()
    httpd.shutdown()
    for row in rows:
        mark = "OK " if row[7] else "XX "
        print(f"{mark}{row[0]}  정답 {row[1] or '-'} {row[2]:<5}  읽음 {row[3] or '-'} {row[4] or '-':<5} [{row[5]}, {row[6]}ms]  raw='{row[8]}'")
    n = len(manifest)
    summary = {
        "images": n,
        "pillar_correct": ok_code,
        "floor_images": floor_total,
        "floor_correct": ok_floor,
        "avg_ms": round(sum(r[6] for r in rows) / n),
    }
    print(json.dumps(summary, ensure_ascii=False))
    (test_set / "result.json").write_text(json.dumps(summary, ensure_ascii=False, indent=1), encoding="utf-8")


if __name__ == "__main__":
    main()
