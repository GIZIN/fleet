"""ガントの詳細の窓で、次の作業へ行くのかカードを開くのかを形で見分けられ、ブラウザバックで前の窓へ戻れることを、実物のブラウザで 1 回ずつ数える。

- 作業 A（t03）の棒 → 窓の中の次の作業 B（t07）を押した後に history.back() すると窓が A に戻り、もう一度 back すると窓が閉じる。
- 窓のカードの題の札の中にカードのアイコンが 1 つ、前後の作業の行の中には色の棒が 1 つずつ（札と棒の class は別）。
- カードの題を押すと fleet-open-card が 1 回届き、その後も窓は開いたまま。
- × で閉じた後の back で窓が再び開かず、計画の一覧への戻り（fromTop）は窓を積んでいても 1 回で TOP へ着く。
- 窓の中に、計画に書かれていない説明の文（。で終わる文）が無い。
"""
from __future__ import annotations

import json

from test_card_links import PLAN, browser, open_plan, open_task, server  # noqa: F401  （fixture を使い回す）

A, B = "t03", "t07"  # t03 は子カードあり・次が t07


def code(frame):
    return frame.locator("dialog#detail h2 .code").inner_text()


def app_frame(page):
    return next(f for f in page.frames if "index.html" in f.url)


def no_new_sentences(frame):
    plan_text = json.dumps(PLAN, ensure_ascii=False)
    lines = [l.strip() for l in frame.locator("dialog#detail").inner_text().splitlines() if l.strip().endswith("。")]
    extra = [l for l in lines if l not in plan_text]
    assert extra == [], extra


def test_back_card_and_close(browser, server):  # noqa: F811
    page, frame = open_plan(browser, server, PLAN)
    f = app_frame(page)
    depth0 = f.evaluate("history.length")
    open_task(frame, A)
    assert code(frame) == A
    d = frame.locator("dialog#detail")

    # 札と棒（形が別）
    chip = d.locator(".dlg-card .card-link")
    assert chip.count() == 1 and chip.locator("svg.card-ico").count() == 1
    steps = d.locator(".flow .step:not(.me)")
    n_steps = steps.count()
    bars = [steps.nth(i).locator(".tbar").count() for i in range(n_steps)]
    assert n_steps == 1 and bars == [1], bars
    assert chip.locator(".tbar").count() == 0 and steps.first.locator(".card-ico").count() == 0
    chip_cls, bar_cls = chip.get_attribute("class"), steps.first.locator("a").get_attribute("class")
    assert chip_cls != bar_cls, (chip_cls, bar_cls)
    no_new_sentences(frame)

    # カードを開いても窓は閉じない
    chip.click()
    page.wait_for_function("window.msgs.some((m) => m.type === 'fleet-open-card')")
    page.wait_for_timeout(200)
    opens = [m for m in page.evaluate("window.msgs") if m.get("type") == "fleet-open-card"]
    assert len(opens) == 1, opens
    assert frame.locator("dialog#detail[open]").count() == 1 and code(frame) == A

    # A → 窓の中の次の作業 B → back で A → back で閉じる
    steps.first.locator("a").click()
    frame.locator("dialog#detail h2 .code", has_text=B).wait_for()
    no_new_sentences(frame)
    f.evaluate("history.back()")
    frame.locator("dialog#detail h2 .code", has_text=A).wait_for()
    assert frame.locator("dialog#detail[open]").count() == 1
    f.evaluate("history.back()")
    frame.locator("dialog#detail[open]").wait_for(state="detached")
    assert f.evaluate("new URLSearchParams(location.search).get('plan')") == PLAN["id"]  # 計画のまま

    # × で閉じた後の back で窓が再び開かない（積んだ窓の分だけ戻っている）
    open_task(frame, A)
    d.locator(".flow .step:not(.me) a").first.click()
    frame.locator("dialog#detail h2 .code", has_text=B).wait_for()
    d.locator("button.x").click()
    page.wait_for_timeout(300)
    assert frame.locator("dialog#detail[open]").count() == 0
    assert f.evaluate("history.state && history.state.dlg") is None
    assert f.evaluate("history.length") >= depth0
    # Esc でも同じ（窓を積んだ後に Esc → 窓が閉じ、history に窓が残らない）
    open_task(frame, A)
    d.locator(".flow .step:not(.me) a").first.click()
    frame.locator("dialog#detail h2 .code", has_text=B).wait_for()
    frame.locator("dialog#detail h2").click()
    page.keyboard.press("Escape")
    page.wait_for_timeout(300)
    assert frame.locator("dialog#detail[open]").count() == 0
    assert f.evaluate("history.state && history.state.dlg") is None
    assert page.errors == [], page.errors
    print(f"A={A} B={B} back->A back->closed chip-ico=1 bars={bars} open-card={len(opens)} x-close-state=None")
    page.close()


def test_from_top_back_link_with_windows(browser, server):  # noqa: F811
    page, frame = open_plan(browser, server, PLAN)
    f = app_frame(page)
    # TOP から計画を開いた形（fromTop）にする
    f.evaluate("history.replaceState(null, '', location.pathname)")
    f.evaluate("history.pushState({fromTop: true}, '', location.pathname + '?plan=' + %s)" % json.dumps(PLAN["id"]))
    open_task(frame, A)
    frame.locator("dialog#detail .flow .step:not(.me) a").first.click()
    frame.locator("dialog#detail h2 .code", has_text=B).wait_for()
    assert f.evaluate("history.state.fromTop && history.state.dlg.n") == 2
    frame.locator("a.back").click()
    page.wait_for_timeout(400)
    assert f.evaluate("new URLSearchParams(location.search).get('plan')") is None
    assert frame.locator("dialog#detail[open]").count() == 0
    assert page.errors == [], page.errors
    print("back-link from window n=2 -> TOP in one step")
    page.close()
