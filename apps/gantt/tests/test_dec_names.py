"""同じ人の行で判断の◆が近い日に並んでも、名前の要素どうしが重ならない。

見本は見本の計画を決める人の判断5つ（11/18・11/21・11/22・12/10・12/11）。開いた時の日の幅（21px）で、
決める人の行の◆の名前の矩形を全組み合わせで比べて重なりが 0 件、11/22 の◆の手前で 11/18 の名前が「…」で切られ（最大幅 180px と線表の右端で切れるのは別）、
切った名前も◆にかざすと全文（吹き出し）が読めることを見る。
"""
from __future__ import annotations

import itertools

from test_card_links import browser, server  # noqa: F401  （fixture を使い回す）

REP = "owner"
NAMES = [
    ("2026-11-18", "12/17 に注文管理と在庫管理を同時に更新する日程で進める（11/15 に承認済み）"),
    ("2026-11-21", "受取場所の案（入口・倉庫前・案内所）と表示を固定するかの最終承認"),
    ("2026-11-22", "追加受付の条件（当日・翌日）と案内を送る時刻を決める"),
    ("2026-12-10", "告知の原稿とストアの見せ方を出してよいか"),
    ("2026-12-11", "リリースGO（審査に出してよいか）"),
]
PLAN = {
    "schema_version": 1, "id": "dec-names", "title": "判断の名前", "as_of": "2026-11-15",
    "holidays": ["2026-11-23"],
    "tasks": [{"id": "t01", "name": "作る", "owner": "tester", "start": "2026-11-15", "end": "2026-12-12",
               "depends_on": [], "status": "作業中"}],
    "decisions": [{"id": f"D{i + 1}", "name": n, "decider": REP, "date": d, "tasks": ["t01"]} for i, (d, n) in enumerate(NAMES)],
}
MEMBERS = {"representative": REP, "console_logins": [{"id": REP}], "profiles": {REP: {"display_name": "Owner"}}}

MEASURE = """() => [...document.querySelectorAll('#gantt .vis-point.dec.rep')].map((el) => {
  const nm = el.querySelector('.nm'), r = nm && nm.getBoundingClientRect(), d = el.querySelector('i').getBoundingClientRect();
  return { dia: [d.left, d.top, d.right, d.bottom],
    nm: r ? [r.left, r.top, r.right, r.bottom] : null, cut: nm ? nm.scrollWidth > nm.clientWidth && nm.clientWidth < 179 : false, text: nm ? nm.textContent : '' };
})"""


def _hit(a, b):
    return a[0] < b[2] and b[0] < a[2] and a[1] < b[3] and b[1] < a[3]


def test_decision_names_do_not_overlap(browser, server):  # noqa: F811
    page = browser.new_page(viewport={"width": 1280, "height": 900})
    page.clock.set_fixed_time("2026-11-15T10:00:00")
    errors: list[str] = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.route("**/api/members", lambda r: r.fulfill(json=MEMBERS))
    page.route("**/api/**", lambda r: r.fulfill(status=401, json={"ok": False}) if not r.request.url.endswith("/api/members") else r.fallback())
    page.route("**/icon/**", lambda r: r.fulfill(status=404, body=""))
    page.route("**/api/app-results/gantt", lambda r: r.fulfill(json={"plans": [PLAN]}))
    try:
        page.goto(server + "/index.html?plan=dec-names")
        page.locator("#gantt .vis-point.dec.rep").nth(len(NAMES) - 1).wait_for()
        got = page.evaluate(MEASURE)
        assert len(got) == len(NAMES), got
        rects = [g["nm"] for g in got if g["nm"]] + [g["dia"] for g in got]
        pairs = list(itertools.combinations(range(len(rects)), 2))
        overlaps = [(i, j) for i, j in pairs if _hit(rects[i], rects[j])]
        cut = [g["text"] for g in got if g["cut"]]
        print(f"names={sum(1 for g in got if g['nm'])} diamonds={len(got)} pairs={len(pairs)} overlaps={len(overlaps)} cut={cut}")
        assert overlaps == [], [(rects[i], rects[j]) for i, j in overlaps]
        assert got[0]["cut"] and got[0]["nm"][2] + 8 <= got[2]["dia"][0] + 2, got   # 11/18 の名前は 11/22 の◆の 8px 手前で「…」に切られる
        assert not got[1]["cut"] and not got[2]["cut"], got                        # 段を分けた名前は切らない（最大幅 180px まで）
        # 窓を狭めると引き伸ばされた日が縮む。名前の置き場所も実の幅で作り直され、重ならないまま
        step0 = got[2]["dia"][0] - got[1]["dia"][0]
        page.set_viewport_size({"width": 820, "height": 900})
        page.wait_for_function(f"() => {{ const d = [...document.querySelectorAll('#gantt .vis-point.dec.rep i')].map((e) => e.getBoundingClientRect().left); return d[2] - d[1] < {step0 - 1}; }}")
        page.wait_for_timeout(300)
        small = page.evaluate(MEASURE)
        rs = [g["nm"] for g in small if g["nm"]] + [g["dia"] for g in small]
        ps = list(itertools.combinations(range(len(rs)), 2))
        ov = [(i, j) for i, j in ps if _hit(rs[i], rs[j])]
        print(f"narrowed: day={small[2]['dia'][0] - small[1]['dia'][0]:.1f}px (was {step0:.1f}) names={sum(1 for g in small if g['nm'])} diamonds={len(small)} pairs={len(ps)} overlaps={len(ov)}")
        assert ov == [], [(rs[i], rs[j]) for i, j in ov]
        page.locator("#gantt .vis-point.dec.rep i").first.hover()
        tip = page.locator(".vis-tooltip")
        tip.wait_for(state="visible")
        assert tip.inner_text() == NAMES[0][1], tip.inner_text()                    # 切った名前も◆にかざすと全文が読める
        assert len({round(g["dia"][1]) for g in got}) == 2, got                      # 段は2段まで
        assert errors == [], errors
    finally:
        page.close()
