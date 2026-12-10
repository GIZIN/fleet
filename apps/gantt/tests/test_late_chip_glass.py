"""計画の一覧の「遅れ N」の札（.foot .late）は、親 FLEET が背景画像ありの時（html に data-bg）だけガラスの地を持つ。

- 背景あり: 夜は rgba(255,255,255,.07)、昼（data-theme="paper"）は rgba(255,255,255,.62)。赤い縁は残る。
- 背景なし: 地は透明のまま。data-bg を外せば元の見た目に戻り、寸法はどちらでも変わらない。

FLEET の base.css は本物を返し（--blocked などの値を使う）、計画は作業 1 件を「遅れ」にした写しを返す。
"""
from __future__ import annotations

import copy
from pathlib import Path

import pytest

from test_card_links import PLAN, browser, server  # noqa: F401  （fixture を使い回す）

BASE_CSS = Path(__file__).resolve().parents[5] / "fleet/core/ui/css/base.css"

HOST = """<!doctype html><meta charset="utf-8"><style>html,body{margin:0}iframe{border:0;width:1280px;height:900px;display:block}</style>
<iframe id="app" src="/index.html"></iframe>"""

LOOK = """() => { const el = document.querySelector('.foot .late'), cs = getComputedStyle(el), r = el.getBoundingClientRect();
  return { bg: cs.backgroundColor, edge: cs.borderTopColor, edgeW: cs.borderTopWidth, color: cs.color,
    blocked: getComputedStyle(document.documentElement).getPropertyValue('--blocked').trim(), box: [r.width, r.height] }; }"""


@pytest.mark.skipif(not BASE_CSS.exists(), reason="FLEET の base.css が無い")
def test_late_chip_gets_glass_only_with_background(browser, server):  # noqa: F811
    plan = copy.deepcopy(PLAN)
    plan["tasks"][0]["status"] = "遅れ"
    page = browser.new_page(viewport={"width": 1280, "height": 900})
    page.clock.set_fixed_time("2026-11-12T10:00:00")
    errors: list[str] = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.route("**/api/**", lambda r: r.fulfill(status=401, json={"ok": False}))
    page.route("**/fleet-ui/css/base.css", lambda r: r.fulfill(content_type="text/css", body=BASE_CSS.read_text(encoding="utf-8")))
    page.route("**/fleet-ui/css/type.css", lambda r: r.fulfill(content_type="text/css", body=""))
    page.route("**/icon/**", lambda r: r.fulfill(status=404, body=""))
    page.route("**/api/app-results/gantt", lambda r: r.fulfill(json={"plans": [plan]}))
    page.route("**/host.html", lambda r: r.fulfill(content_type="text/html", body=HOST))
    try:
        page.goto(server + "/host.html")
        frame = page.frame_locator("#app")
        frame.locator(".foot .late").wait_for()
        assert frame.locator(".foot .late").inner_text() == "遅れ 1"
        root = page.frame_locator("#app").locator("html")
        got = {}
        for theme in ("night", "paper"):
            root.evaluate(f"el => {{ el.dataset.theme = '{theme}'; delete el.dataset.bg; }}")
            plain = root.evaluate(f"el => ({LOOK})()")
            root.evaluate("el => { el.dataset.bg = '1'; }")
            glass = root.evaluate(f"el => ({LOOK})()")
            root.evaluate("el => { delete el.dataset.bg; }")
            assert root.evaluate(f"el => ({LOOK})()") == plain                 # 外せば元に戻る
            assert plain["bg"] == "rgba(0, 0, 0, 0)", plain                     # 背景なしは地なしのまま
            assert glass["box"] == plain["box"]                                 # 寸法は変わらない
            assert glass["edge"] == plain["edge"] == glass["color"] and glass["edgeW"] == "1px", glass  # 赤い縁は残る
            assert glass["blocked"], glass
            got[theme] = glass
            print(f"{theme}: plain={plain['bg']} glass={glass['bg']} edge={glass['edge']}")
        assert got["night"]["bg"] == "rgba(255, 255, 255, 0.07)", got
        assert got["paper"]["bg"] == "rgba(255, 255, 255, 0.62)", got
        assert errors == [], errors
    finally:
        page.close()
