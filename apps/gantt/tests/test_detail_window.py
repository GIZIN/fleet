"""ガントの詳細の窓の作り（デザインの見本 gantt-modal-mock-20261112/after.html）を、実物のブラウザで 1 回ずつ数える。

- 見出しの帯: 題名・番号の札・担当の顔と名前・日付の丸い札・状態の札（右寄せ）。カードの無い作業にも状態の札1枚だけ。
- 本文: 前と次は縦の線（.flow）、この作業は間の点（.step.me）1つ。判断は ◆ の行が判断の数だけ。メモの頭の時刻は大きく別の要素。
- 「前・次・判断・メモ・カード」の見出しの文字（dt）と、メモの書き手・日付は出ない。
- 前・次・判断・メモが無い作業では、その塊ごと出ない。
- 窓は角が丸く、影がある（幕は張らない）。
"""
from __future__ import annotations

import copy

from test_card_links import PLAN, browser, open_plan, open_task, server  # noqa: F401  （fixture を使い回す）


def test_task_window_parts(browser, server):  # noqa: F811
    page, frame = open_plan(browser, server, PLAN)
    open_task(frame, "t16")  # 前 1・次 1・判断 3・メモあり・カードなし（見本と同じ作業）
    d = frame.locator("dialog#detail")
    head = d.locator(".dlg-head")
    t = next(x for x in PLAN["tasks"] if x["id"] == "t16")
    assert head.locator("h2 .code").inner_text() == "t16"
    assert head.locator(".meta .face").count() == 1 and head.locator(".meta .who").count() == 1
    assert head.locator(".meta .dchip").inner_text().replace("\n", "") == "11/26木", head.locator(".meta .dchip").inner_text()
    chips = head.locator(".meta .gst").all_inner_texts()
    assert chips == [t["status"]], chips
    assert d.locator(".dlg-card").count() == 0  # カードの無い作業はカードの欄を出さない
    # 状態の札は帯の右端に寄る（広い幅と 390px の両方）
    for vw in (1280, 390):
        page.set_viewport_size({"width": vw, "height": 900})
        page.wait_for_timeout(100)
        hb = head.bounding_box()
        box = head.locator(".meta .gst").bounding_box()
        gap = hb["x"] + hb["width"] - (box["x"] + box["width"])
        assert gap <= 24, (vw, hb, box)
        print(f"vw={vw} status-chip right-gap={gap:.0f}")
    page.set_viewport_size({"width": 1280, "height": 900})
    assert d.locator(".flow .step").count() == 3 and d.locator(".flow .step.me").count() == 1
    order = d.locator(".flow .step").evaluate_all("els => els.map((e) => e.classList.contains('me'))")
    assert order == [False, True, False], order
    n_dec = sum(1 for x in PLAN["decisions"] if "t16" in x.get("tasks", []))
    assert d.locator(".dec .drow").count() == n_dec == 3
    assert d.locator(".memo b").inner_text() == "23:30", d.locator(".memo").inner_text()
    text = d.inner_text()
    assert d.locator("dt, dl").count() == 0
    for word in ("前", "次", "判断", "メモ", "カード"):
        assert not any(line.strip() == word for line in text.splitlines()), (word, text)
    assert d.locator(".memo i").count() == 0
    memo_text = d.locator(".memo span").inner_text()
    assert "2026-11-08" not in memo_text and not memo_text.endswith("）"), memo_text  # 書き手と日付の添え書きは出さない
    style = d.evaluate("e => { const s = getComputedStyle(e); return [s.borderTopLeftRadius, s.boxShadow] }")
    assert style[0] == "18px" and style[1] != "none", style
    assert d.evaluate("e => e.matches(':modal')") is False  # 幕を張らない窓のまま
    assert page.errors == [], page.errors
    print(f"t16 code=t16 chips={chips} flow=3(me=1) dec={n_dec} memo=23:30 dt=0 radius={style[0]}")
    page.close()


def test_empty_blocks_hidden(browser, server):  # noqa: F811
    plan = copy.deepcopy(PLAN)
    next(x for x in plan["tasks"] if x["id"] == "t01").pop("note", None)  # 前・次・判断・メモが全て無い作業にする
    page, frame = open_plan(browser, server, plan)
    open_task(frame, "t01")
    d = frame.locator("dialog#detail")
    counts = {k: d.locator(k).count() for k in (".flow", ".dec", ".memo", ".dlg-body")}
    assert counts == {".flow": 0, ".dec": 0, ".memo": 0, ".dlg-body": 0}, counts
    assert page.errors == [], page.errors
    print(f"t01 empty blocks={counts}")
    page.close()
