"""ガントの詳細の窓とカードとの結びを、実物のブラウザで 1 回ずつ測る。

- 窓の見出しを (+200,+100) ドラッグすると、窓の left/top がそれぞれ 200±2・100±2 動く。
- 窓を開いたまま別の作業の棒を押せ、窓は同じ位置で中身だけ替わる（幕を張らない窓）。親へ fleet-app-front は送らない。
- 子カードを結んだ作業の窓でカードの題を押すと、親へ fleet-open-card {slug} が 1 回届く。
- 見本の計画のままならずれは 0 件。作業 1 件の card を実在しない slug にずらすと、ずれがちょうど 1 件。
  別の案件の子のカードにしてもずれは 0 件（親子は計画で照らさない。束ねる関係はカードの側だけが持つ）。
- 未認証（API が 401）ではカードの題を出さず「確かめられない」と出す。
- TOP の継続課題の枠: /api/parents の継続課題が1行ずつ出る。止まっている印・日付ありの棒・「次の一手」の点がそれぞれ出て、
  休止は行が薄く印が無い。終了（board_open=false）の継続課題は出ない。押すと親へ fleet-open-card が届く。「未起票」の文字は出ない。

FLEET の口（/api/members・/api/processes・/api/shelf）は route で偽の応答を返し、アプリは同じ origin の親の枠の中で開く。
"""
from __future__ import annotations

import copy
import functools
import threading
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

import pytest
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
PLAN = {'schema_version': 1,
 'id': 'release-sample',
 'title': '入荷管理の更新計画',
 'project': 'anken-release-sample',
 'as_of': '2026-11-11',
 'holidays': ['2026-11-23'],
 'tasks': [{'id': 't01',
            'name': '費用を見積もり、承認を受ける',
            'owner': 'rep',
            'start': '2026-10-23',
            'end': '2026-11-10',
            'depends_on': [],
            'status': '完了'},
           {'id': 't02',
            'name': '切り替えの候補日を聞く',
            'owner': 'customer:試験',
            'start': '2026-11-11',
            'end': '2026-11-11',
            'depends_on': [],
            'status': '作業中'},
           {'id': 't03',
            'name': '検証環境を用意し、設定を確かめる',
            'owner': 'tester',
            'start': '2026-11-12',
            'end': '2026-11-14',
            'card': 'card-00000000000000000000000000000003',
            'depends_on': [],
            'status': '予定'},
           {'id': 't04',
            'name': '追加で必要なものの一覧を渡す',
            'owner': 'tester',
            'start': '2026-11-13',
            'end': '2026-11-13',
            'card': 'card-00000000000000000000000000000004',
            'depends_on': [],
            'status': '予定'},
           {'id': 't05',
            'name': '確認が残った項目の進め方を聞く',
            'owner': 'rep',
            'start': '2026-11-11',
            'end': '2026-11-16',
            'depends_on': [],
            'status': '予定'},
           {'id': 't06',
            'name': '承認された部品を用意する',
            'owner': 'customer:試験',
            'start': '2026-11-17',
            'end': '2026-11-17',
            'depends_on': ['t04', 't05'],
            'status': '予定'},
           {'id': 't07',
            'name': '検証環境で本体を更新し、置き換えを試す',
            'owner': 'tester',
            'start': '2026-11-16',
            'end': '2026-11-20',
            'card': 'card-00000000000000000000000000000007',
            'depends_on': ['t03'],
            'status': '予定'},
           {'id': 't08',
            'name': '切り替え日と担当を決める',
            'owner': 'customer:試験',
            'start': '2026-11-18',
            'end': '2026-11-18',
            'depends_on': ['t05'],
            'status': '予定'},
           {'id': 't09',
            'name': '新しい設定の手順を書く',
            'owner': 'tester',
            'start': '2026-11-20',
            'end': '2026-11-20',
            'card': 'card-00000000000000000000000000000009',
            'depends_on': ['t07'],
            'status': '予定'},
           {'id': 't10',
            'name': '切り替えにかかる時間を測る',
            'owner': 'tester',
            'start': '2026-11-20',
            'end': '2026-11-24',
            'card': 'card-0000000000000000000000000000000a',
            'depends_on': ['t07'],
            'status': '予定'},
           {'id': 't11',
            'name': '接続先の設定が合うか試す',
            'owner': 'customer:試験',
            'start': '2026-11-24',
            'end': '2026-11-24',
            'depends_on': ['t09'],
            'status': '予定'},
           {'id': 't12',
            'name': '検証環境で注文を試す',
            'owner': 'customer:試験',
            'start': '2026-11-24',
            'end': '2026-11-26',
            'depends_on': ['t10'],
            'status': '予定'},
           {'id': 't13',
            'name': '在庫の表示を整える',
            'owner': 'customer:試験',
            'start': '2026-11-24',
            'end': '2026-11-26',
            'depends_on': ['t08'],
            'status': '予定'},
           {'id': 't14',
            'name': '切り替えを実施するか決める',
            'owner': 'customer:試験',
            'start': '2026-11-25',
            'end': '2026-11-25',
            'depends_on': ['t10', 't12'],
            'status': '予定'},
           {'id': 't15',
            'name': '切り替えの作業をする',
            'owner': 'tester',
            'start': '2026-11-26',
            'end': '2026-11-26',
            'card': 'card-0000000000000000000000000000000f',
            'depends_on': ['t14'],
            'status': '予定'},
           {'id': 't16',
            'name': '設定の切り替えに立ち会う',
            'owner': 'rep',
            'start': '2026-11-26',
            'end': '2026-11-26',
            'depends_on': ['t14'],
            'status': '予定',
            'note': '23:30開始。切り替えに同席する'},
           {'id': 't17',
            'name': '販売開始時刻を設定し直す',
            'owner': 'customer:試験',
            'start': '2026-11-27',
            'end': '2026-11-28',
            'depends_on': ['t15', 't16'],
            'status': '予定'},
           {'id': 't18',
            'name': '切り替え後の画面を毎日見る',
            'owner': 'tester',
            'start': '2026-11-27',
            'end': '2026-11-30',
            'depends_on': ['t15'],
            'status': '予定'},
           {'id': 't19',
            'name': '販売開始前に注文を試す',
            'owner': 'customer:試験',
            'start': '2026-11-30',
            'end': '2026-11-30',
            'depends_on': ['t17'],
            'status': '予定'}],
 'decisions': [{'id': 'C6',
                'name': '部品を用意するか',
                'decider': 'customer:試験',
                'date': '2026-11-17',
                'tasks': ['t06', 't07']},
               {'id': 'C2',
                'name': '在庫を出す環境',
                'decider': 'customer:試験',
                'date': '2026-11-18',
                'tasks': ['t13']},
               {'id': 'C3-案',
                'name': '候補の切り替え日',
                'decider': 'customer:試験',
                'date': '2026-11-18',
                'tasks': ['t15', 't16']},
               {'id': 'C4',
                'name': '確認の担当と日',
                'decider': 'customer:試験',
                'date': '2026-11-18',
                'tasks': ['t12']},
               {'id': 'C5',
                'name': '差し替える機能',
                'decider': 'customer:試験',
                'date': '2026-11-18',
                'tasks': ['t07']},
               {'id': 'B3',
                'name': '設定を切り替える方法',
                'decider': 'rep',
                'date': '2026-11-20',
                'tasks': ['t16']},
               {'id': 'C3-最終',
                'name': '最終の切り替え日',
                'decider': 'customer:試験',
                'date': '2026-11-25',
                'tasks': ['t14', 't15', 't16']}]}
PROJECT = PLAN["project"]
THIS_CARD = "card-123456789abcdef0123456789abcdef0"
OTHER_PARENT_CARD = "card-otherparent00000000000000000000"
NOWHERE = "card-nowhere0000000000000000000000000"


def processes() -> dict[str, dict]:
    """/api/processes/<slug> の偽の応答。見本の子カードは全て見本の案件の子。"""
    rows = {PROJECT: {"id": PROJECT, "kind": "parent", "name": "見本の案件"}}
    for t in PLAN["tasks"]:
        if t.get("card"):
            rows[t["card"]] = {"id": t["card"], "name": f"子カード {t['id']} {t['card']}", "parent_link": {"id": PROJECT, "title": "見本の案件"}}
    rows[THIS_CARD] = {"id": THIS_CARD, "name": "試験用の子カード", "parent_link": {"id": PROJECT, "title": "見本の案件"}}
    rows[OTHER_PARENT_CARD] = {"id": OTHER_PARENT_CARD, "name": "別の案件の子", "parent_link": {"id": "anken-other", "title": "別の案件"}}
    return rows


HOST = """<!doctype html><meta charset="utf-8"><style>html,body{margin:0}iframe{border:0;width:1280px;height:900px;display:block}</style>
<script>window.msgs=[];addEventListener('message',(e)=>{if(e.origin===location.origin)window.msgs.push(e.data)})</script>
<iframe id="app" src="/index.html?plan=%s"></iframe>""" % PLAN["id"]


@pytest.fixture(scope="module")
def server():
    class Quiet(SimpleHTTPRequestHandler):
        def log_message(self, *args):
            pass

    handler = functools.partial(Quiet, directory=str(ROOT))
    srv = ThreadingHTTPServer(("127.0.0.1", 0), handler)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    yield f"http://127.0.0.1:{srv.server_address[1]}"
    srv.shutdown()


@pytest.fixture(scope="module")
def browser():
    with sync_playwright() as p:
        b = p.chromium.launch()
        yield b
        b.close()


def open_plan(browser, base, plan, auth=True):
    page = browser.new_page(viewport={"width": 1280, "height": 900})
    page.clock.set_fixed_time("2026-11-12T10:00:00")
    page.errors = []
    page.on("pageerror", lambda e: page.errors.append(str(e)))
    rows = processes()

    def api(route):
        url = route.request.url
        if not auth:
            return route.fulfill(status=401, json={"ok": False})
        if url.endswith("/api/members"):
            return route.fulfill(json={"representative": "rep", "profiles": {"rep": {"display_name": "決める人"}}, "console_logins": [{"id": "rep"}]})
        if "/api/shelf" in url:
            return route.fulfill(json={"items": []})
        if "/api/processes/" not in url:  # /api/user-state・/api/card-requests など、この試験が偽を持たない口
            return route.fulfill(status=404, json={"ok": False})
        slug = url.split("/api/processes/", 1)[1].split("?", 1)[0]
        if slug in rows:
            return route.fulfill(json=rows[slug])
        return route.fulfill(status=404, json={"ok": False})

    page.route("**/api/**", api)
    page.route("**/fleet-ui/**", lambda r: r.fulfill(status=200, content_type="text/css", body=""))
    page.route("**/icon/**", lambda r: r.fulfill(status=404, body=""))
    plan_reads = []
    def plan_api(route):
        plan_reads.append(route.request.url)
        route.fulfill(json={"plans": [plan]})

    page.route("**/api/app-results/gantt", plan_api)
    page.route("**/host.html", lambda r: r.fulfill(content_type="text/html", body=HOST))
    page.goto(base + "/host.html")
    frame = page.frame_locator("#app")
    frame.locator("#links").wait_for()
    frame.locator("#links:not(:has-text('確かめています'))").wait_for()
    assert page.errors == [], page.errors
    assert len(plan_reads) == 1
    return page, frame


def open_task(frame, task_id):
    name = next(t["name"] for t in PLAN["tasks"] if t["id"] == task_id)
    frame.locator(".vis-item.vis-range", has_text=name.split("（")[0][:10]).first.click()
    frame.locator("dialog#detail[open]").wait_for()


def with_card(task_id, slug):
    plan = copy.deepcopy(PLAN)
    next(t for t in plan["tasks"] if t["id"] == task_id)["card"] = slug
    return plan


def test_drag_front_and_open_card(browser, server):
    page, frame = open_plan(browser, server, with_card("t05", THIS_CARD))
    open_task(frame, "t05")
    dlg = frame.locator("dialog#detail")
    before = dlg.evaluate("d => d.getBoundingClientRect().toJSON()")
    head = frame.locator("dialog#detail .dlg-head").bounding_box()
    x, y = head["x"] + head["width"] / 2, head["y"] + 12
    page.mouse.move(x, y)
    page.mouse.down()
    page.mouse.move(x + 200, y + 100, steps=8)
    page.mouse.up()
    after = dlg.evaluate("d => d.getBoundingClientRect().toJSON()")
    dx, dy = after["left"] - before["left"], after["top"] - before["top"]
    assert abs(dx - 200) <= 2 and abs(dy - 100) <= 2, (dx, dy)
    assert frame.locator("dialog#detail[open]").count() == 1  # 動かした後も窓は開いたまま

    # 枠の外へ引っぱっても窓全体が枠（1280x900）の中に残る。左上・右下の両方へ
    for tx, ty in ((x - 3000, y - 3000), (x + 3000, y + 3000)):
        grip = frame.locator("dialog#detail .dlg-head").bounding_box()
        page.mouse.move(grip["x"] + 20, grip["y"] + 12)
        page.mouse.down()
        page.mouse.move(tx, ty, steps=4)
        page.mouse.up()
        far = dlg.evaluate("d => d.getBoundingClientRect().toJSON()")
        assert far["left"] >= 0 and far["top"] >= 0 and far["right"] <= 1280 + 1 and far["bottom"] <= 900 + 1, far
    # 左上の隅へ戻す（押す棒 t03 に窓がかからず、中身が替わって背が伸びても端で押し戻されない位置）
    back = frame.locator("dialog#detail .dlg-head").bounding_box()
    page.mouse.move(back["x"] + 20, back["y"] + 12)
    page.mouse.down()
    page.mouse.move(20, 12, steps=4)
    page.mouse.up()

    # 窓を開いたまま別の作業の棒を押せる。窓は開いたまま・同じ位置で、中身がその作業に替わる
    placed = dlg.evaluate("d => d.getBoundingClientRect().toJSON()")
    other = next(t["name"] for t in PLAN["tasks"] if t["id"] == "t03")
    frame.locator(".vis-item.vis-range", has_text=other.split("（")[0][:10]).first.click()
    frame.locator("dialog#detail .dlg-head", has_text=other.split("（")[0][:10]).wait_for()
    moved = dlg.evaluate("d => d.getBoundingClientRect().toJSON()")
    assert frame.locator("dialog#detail[open]").count() == 1
    assert abs(moved["left"] - placed["left"]) <= 2 and abs(moved["top"] - placed["top"]) <= 2, (placed, moved)
    # 窓は計画より手前に描かれる（窓の真ん中の点を取る要素が窓の中）
    assert dlg.evaluate("d => { const r = d.getBoundingClientRect(); return d.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)); }")

    open_task(frame, "t05")
    frame.locator("dialog#detail .card-link").click()
    page.wait_for_function("window.msgs.some((m) => m.type === 'fleet-open-card')")
    msgs = page.evaluate("window.msgs")
    opens = [m for m in msgs if m.get("type") == "fleet-open-card"]
    fronts = [m for m in msgs if m.get("type") == "fleet-app-front"]
    assert opens == [{"type": "fleet-open-card", "slug": THIS_CARD}], msgs
    assert fronts == [], msgs
    assert page.errors == [], page.errors
    print(f"drag dx={dx:.1f} dy={dy:.1f} other-bar-while-open=ok open-card={len(opens)} front={len(fronts)}")
    page.close()


@pytest.mark.parametrize("slug,want", [(None, 0), (OTHER_PARENT_CARD, 0), (NOWHERE, 1)])
def test_drift_count(browser, server, slug, want):
    plan = PLAN if slug is None else with_card("t03", slug)
    page, frame = open_plan(browser, server, plan)
    got = frame.locator("#links .drift li").count()
    assert got == want, frame.locator("#links").inner_text()
    print(f"drift slug={slug} count={got}")
    page.close()


def test_unauthenticated_hides_titles(browser, server):
    page, frame = open_plan(browser, server, with_card("t05", THIS_CARD), auth=False)
    text = frame.locator("#links").inner_text()
    assert "確かめられない" in text and "見本の案件" not in text, text
    open_task(frame, "t05")
    cell = frame.locator("dialog#detail .dlg-card").inner_text()
    assert cell == "確かめられない" and frame.locator("dialog#detail .card-link").count() == 0, cell
    page.close()


ISSUE_ID = "anken-issue-open"
STOPPED_KID = "card-issuestopped000000000000000000"
NEXT_KID = "card-issuenext0000000000000000000000"
PROJECT_KID = "card-issueproject00000000000000000000"


def parents_api() -> dict:
    """/api/parents の偽の応答。開いている継続課題1つ（直下に止まっている子・日付の無い子、配下プロジェクトに計画の作業 t03 の子）、
    休止1つ、終了1つ（board_open=false）。"""
    blocked = {"column": {"key": "blocked"}}
    return {"items": [
        {"id": ISSUE_ID, "kind": "continuing_issue", "title": "読み込みの速さ", "owner": "tester", "status": "in_progress",
         "board_open": True, "stopped": True, "stopped_count": 1,
         "children": [{"id": STOPPED_KID, "name": "止まっている子", "terminal": False, "display_state": blocked},
                      {"id": NEXT_KID, "name": "日付の無い子", "terminal": False, "display_state": {"column": {"key": "start_wait"}}}]},
        {"id": "anken-issue-project", "kind": "project", "parent_id": ISSUE_ID, "title": "配下のプロジェクト", "status": "in_progress",
         "board_open": True, "children": [{"id": PLAN["tasks"][2]["card"], "name": "日付のある子", "terminal": False,
                                           "display_state": {"column": {"key": "running"}}}]},
        {"id": "anken-issue-rest", "kind": "continuing_issue", "title": "休んでいる課題", "owner": "tester", "status": "paused",
         "board_open": False, "stopped": False, "stopped_count": 0,
         "children": [{"id": "card-issuerest00000000000000000000000", "name": "休止中の子", "terminal": False, "display_state": blocked}]},
        {"id": "anken-issue-done", "kind": "continuing_issue", "title": "終わった課題", "owner": "tester", "status": "completed",
         "board_open": False, "children": []},
    ]}


def test_continuing_issue_panel(browser, server):
    page = browser.new_page(viewport={"width": 1280, "height": 900})
    page.clock.set_fixed_time("2026-11-12T10:00:00")
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))

    def api(route):
        url = route.request.url
        if url.endswith("/api/parents"):
            return route.fulfill(json=parents_api())
        if url.endswith("/api/members"):
            return route.fulfill(json={"representative": "rep", "console_logins": [{"id": "rep"}]})
        if url.endswith("/api/app-results/gantt"):
            return route.fulfill(json={"plans": [PLAN]})
        return route.fulfill(status=404, json={"ok": False})

    page.route("**/api/**", api)
    page.route("**/fleet-ui/**", lambda r: r.fulfill(status=200, content_type="text/css", body=""))
    page.route("**/icon/**", lambda r: r.fulfill(status=404, body=""))
    page.route("**/host.html", lambda r: r.fulfill(content_type="text/html", body=HOST.replace("?plan=%s" % PLAN["id"], "")))
    page.goto(server + "/host.html")
    frame = page.frame_locator("#app")
    frame.locator("[data-issues]").wait_for()
    sec = frame.locator("[data-issues]")
    names = sec.locator(".ci-name").all_inner_texts()
    assert [n.strip() for n in names] == ["読み込みの速さ", "休んでいる課題"], names
    assert sec.locator(".ci-name .ci-stop").count() == 1  # 止まっている印は開いている課題だけ
    assert sec.locator("[data-issue='%s'] .ci-stop" % ISSUE_ID).count() == 1
    assert sec.locator(".ci-name.ci-row-rest").count() == 1 and sec.locator(".ci-name.ci-row-rest .ci-stop").count() == 0
    assert sec.locator(".ci-tl .gbar").count() == 1  # 日付ありの棒は計画の t03 を指す子だけ
    assert sec.locator(".ci-nexth").inner_text() == "次の一手"
    dots = sec.locator(".ci-next").nth(0).locator("i")
    assert dots.count() == 2 and dots.evaluate_all("els => els.map((e) => e.className)") == ["s-stop", "s-plan"]
    assert sec.locator(".ci-next").nth(1).locator("i.s-stop").count() == 1  # 休止の行の子も点で出す（行ごと薄い）
    assert "未起票" not in frame.locator("body").inner_text()
    dots.nth(1).click()
    page.wait_for_function("window.msgs.some((m) => m.type === 'fleet-open-card')")
    opens = [m for m in page.evaluate("window.msgs") if m.get("type") == "fleet-open-card"]
    assert opens == [{"type": "fleet-open-card", "slug": NEXT_KID}], opens
    assert errors == [], errors
    print(f"issues rows={len(names)} stop=1 rest=1 bars=1 next-dots=2 open={opens[0]['slug']}")
    page.close()
