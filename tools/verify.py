#!/usr/bin/env python3
"""범죄의 유형 — 로컬 서버 + Playwright 390×844 전 기능 검증 및 스크린샷.

사용법:
  python3 tools/verify.py                # 로컬 dist 검증 + 스크린샷 저장
  python3 tools/verify.py <live-url>     # 라이브 URL 검증
"""
import sys, os, json, time, threading, functools
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from playwright.sync_api import sync_playwright

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, '..'))
WS = os.path.abspath(os.path.join(ROOT, '..'))
SHOTS = os.path.join(WS, 'downloads')
os.makedirs(SHOTS, exist_ok=True)
LIVE = sys.argv[1] if len(sys.argv) > 1 else None


class Quiet(SimpleHTTPRequestHandler):
    def log_message(self, *a):
        pass


def serve():
    h = functools.partial(Quiet, directory=ROOT)
    srv = ThreadingHTTPServer(('127.0.0.1', 0), h)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    return srv, 'http://127.0.0.1:%d/' % srv.server_address[1]


def run(base):
    out = {'base': base, 'checks': [], 'errors': [], 'console': [], 'shots': []}

    def check(name, cond, detail=''):
        out['checks'].append({'name': name, 'ok': bool(cond), 'detail': str(detail)[:300]})
        if not cond:
            out['errors'].append(name + (' :: ' + str(detail)[:200] if detail else ''))

    with sync_playwright() as p:
        browser = p.chromium.launch()
        ctx = browser.new_context(viewport={'width': 390, 'height': 844}, device_scale_factor=2,
                                  locale='ko-KR', timezone_id='Asia/Seoul')
        page = ctx.new_page()
        page.on('console', lambda m: out['console'].append({'type': m.type, 'text': m.text}) if m.type in ('error', 'warning') else None)
        page.on('pageerror', lambda e: out['errors'].append('pageerror: ' + str(e)))
        page.on('requestfailed', lambda r: out['console'].append({'type': 'requestfailed', 'text': r.url + ' ' + (r.failure or '')}))

        page.goto(base, wait_until='networkidle')
        page.wait_for_selector('.tabbar')

        # ── 데이터 ──
        data = page.evaluate("""() => ({
            cats: window.CT_CATS.length,
            types: window.CT_TYPES_COUNT || 0,
            cases: window.CT_CASES.length,
            trafficCount: (window.CT_DATA.traffic||[]).length,
            verdicts: window.CT_CASES.reduce((a,c)=>{a[c.verdict]=(a[c.verdict]||0)+1;return a;},{}),
            typeIds: Object.keys(window.CT_DATA).reduce((a,k)=>a.concat((window.CT_DATA[k]||[]).map(t=>t.id)),[]),
            caseTypeIds: window.CT_CASES.map(c=>c.typeId).filter(Boolean),
            allSampled: window.CT_CASES.every(c=>c.laws && c.laws.length && c.semo && c.doc && c.reversal && c.criteria && c.criteria.length)
        })""")
        all_ids = set(data['typeIds'])
        check('9개 분야', data['cats'] == 9, data['cats'])
        check('60종 이상 유형(70종)', len(data['typeIds']) >= 60, len(data['typeIds']))
        check('유형 id 중복 없음', len(all_ids) == len(data['typeIds']), len(all_ids))
        check('일상 사례 25~30선(30선)', 25 <= data['cases'] <= 30, data['cases'])
        check('3개 판정 모두 존재', all(k in data['verdicts'] for k in ('crime', 'depends', 'civil')), data['verdicts'])
        check('모든 사례에 반전·기준·법령·세모판·서식왕', data['allSampled'])
        check('사례→유형 연결 모두 유효', all(t in all_ids for t in data['caseTypeIds']))

        # ── 홈 ──
        body = page.inner_text('body')
        check('홈 타이틀', '범죄의 유형' in body)
        check('홈 히어로 「이게 범죄일까?」', '이게 범죄일까?' in body)
        check('홈 「내가 판사라면?」 진입', '내가 판사라면?' in body)
        check('홈 분야 카드 9개', page.locator('.cat-card').count() == 9, page.locator('.cat-card').count())
        check('홈 푸터 고지', '다온소프트 · 법률 참고용(법률 자문 아님)' in body)
        check('피클 문구 0건', '피클' not in body)
        page.screenshot(path=os.path.join(SHOTS, 'crime-home.png'), full_page=False)
        out['shots'].append('downloads/crime-home.png')

        # ── 이게 범죄일까? — 검색 판별 ──
        page.click('.tabbar [data-nav="isit"]')
        page.wait_for_selector('#isitSearch')
        check('이게 범죄일까 화면', '이게 범죄일까?' in page.inner_text('body'))
        check('사례 카드 30개', page.locator('#isitList .case-card').count() == 30, page.locator('#isitList .case-card').count())

        queries = [
            ('빌려 간 돈 안 갚아요', '보통 형사범죄 아님 (민사/행정)', '채무불이행'),
            ('단톡방', '상황에 따라 다름', '명예훼손'),
            ('문 콕', '상황에 따라 다름', '스토킹'),
            ('주운 폰 안 돌려줌', '범죄 가능성 높음', '점유이탈물횡령'),
            ('술김에 밀쳤어요', '상황에 따라 다름', '폭행'),
            ('가게에서 그냥 나갔어요', '범죄 가능성 높음', '무전취식'),
            ('중고 거래 입금 후 잠수', '범죄 가능성 높음', '사기'),
            ('남의 와이파이', '상황에 따라 다름', '정보통신망'),
            ('알바비를 몇 달째 안 줘요', '범죄 가능성 높음', '임금 체불'),
        ]
        search_results = []
        for q, expect_verdict, expect_word in queries:
            page.fill('#isitSearch', q)
            page.wait_for_timeout(260)
            txt = page.inner_text('#isitResult')
            ok = expect_verdict in txt and expect_word in txt
            search_results.append({'q': q, 'ok': ok, 'expect': expect_verdict + ' / ' + expect_word, 'got': txt[:120].replace('\n', ' ')})
            check('검색 판별: ' + q, ok, txt[:160].replace('\n', ' '))

        # 스크린샷용: "빌려 간 돈" 결과 상태
        page.fill('#isitSearch', '빌려 간 돈 안 갚아요')
        page.wait_for_timeout(320)
        page.evaluate("window.scrollTo(0,0)")
        page.screenshot(path=os.path.join(SHOTS, 'crime-is-it.png'), full_page=False)
        out['shots'].append('downloads/crime-is-it.png')

        # 사례 카드 필터
        page.click('[data-isit-filter="crime"]')
        check('필터: 기소 가능 12선', page.locator('#isitList .case-card').count() == data['verdicts'].get('crime'), page.locator('#isitList .case-card').count())
        page.click('[data-isit-filter="all"]')

        # 사례 카드 → 3지선다 먼저 → 정답 공개
        page.click('[data-isit-filter="all"]')
        page.locator('#isitList .case-card').first.click()
        page.wait_for_selector('#sheet:not([hidden])')
        stxt = page.inner_text('#sheetBody')
        check('사례 상세: 열면 3지선다 먼저', page.locator('#sheetBody [data-modal-judge]').count() == 3 and '판결 전' in stxt, stxt[:120])
        check('사례 상세: 열었을 때 정답 도장 숨김', page.locator('#sheetBody .stamp').count() == 0)
        page.locator('#sheetBody [data-modal-judge="crime"]').click()
        page.wait_for_timeout(400)
        rt = page.inner_text('#sheetBody')
        check('사례 상세: 선택 후 판결 공개', page.locator('#sheetBody .stamp').count() == 1 and ('정답입니다' in rt or '아쉽지만' in rt), rt[:160].replace('\n', ' '))
        check('사례 상세: 기준·해결·법령·링크', all(w in rt for w in ('갈리는 결정적 기준', '해결 방법', '법령 근거', '세모판에서 판례 찾기', '서식왕에서')))
        hrefs = page.eval_on_selector_all('#sheetBody a.btn', 'els => els.map(e => e.getAttribute("href"))')
        check('세모판 검색 링크', any('kiyoung762-design.github.io/panrye/?q=' in h for h in hrefs), hrefs)
        check('서식왕 검색 링크', any('kiyoung762-design.github.io/docuhub/?q=' in h for h in hrefs), hrefs)
        page.click('#sheetClose')
        page.wait_for_selector('#sheet[hidden]', state='attached')

        # ── 범죄 유형 ──
        page.click('.tabbar [data-nav="types"]')
        page.wait_for_selector('#typeList .type-card')
        check('유형 목록 전체', page.locator('#typeList .type-card').count() == len(data['typeIds']), page.locator('#typeList .type-card').count())
        page.click('#catChips [data-cat="traffic"]')
        check('분야 필터: 교통범죄', page.locator('#typeList .type-card').count() == data['trafficCount'], page.locator('#typeList .type-card').count())
        page.click('#catChips [data-cat="all"]')
        page.fill('#typeSearch', '스토킹')
        page.wait_for_timeout(150)
        cnt = page.locator('#typeList .type-card').count()
        check('유형 검색: 스토킹', 1 <= cnt <= 3, cnt)
        page.fill('#typeSearch', '')
        page.wait_for_timeout(150)

        # 유형 상세: 사기 (스크린샷 crime-case.png)
        page.fill('#typeSearch', '사기')
        page.wait_for_timeout(150)
        page.locator('#typeList .type-card', has_text='사기').first.click()
        page.wait_for_selector('#sheet:not([hidden])')
        tt = page.inner_text('#sheetBody')
        check('유형 상세: 법령·법정형·요건·증거·대처', all(w in tt for w in ('공식 법령', '법정형', '성립 요건', '주요 증거', '주의사항 · 대처법')))
        threfs = page.eval_on_selector_all('#sheetBody a.btn', 'els => els.map(e => e.getAttribute("href"))')
        check('유형 상세: 세모판·서식왕 링크', any('panrye/?q=' in h for h in threfs) and any('docuhub/?q=' in h for h in threfs), threfs)
        check('유형 상세: 피클 0건', '피클' not in tt)
        page.wait_for_timeout(400)
        page.screenshot(path=os.path.join(SHOTS, 'crime-case.png'), full_page=False)
        out['shots'].append('downloads/crime-case.png')
        page.click('#sheetClose')
        page.wait_for_selector('#sheet[hidden]', state='attached')

        # ── 내가 판사라면? ──
        page.evaluate("localStorage.removeItem('crime_type_progress_v1')")
        page.reload(wait_until='networkidle')
        page.click('.tabbar [data-nav="judge"]')
        page.wait_for_selector('.judge-btns')
        jt = page.inner_text('body')
        check('판사: 첫 화면 3지선다', page.locator('.judge-btn').count() == 3 and 'CASE #01' in jt and '사건 해결 0 / 30' in jt)
        check('판사: 바로 정답 보기 제공', page.locator('[data-judge-skip]').count() == 1)
        # 정답 선택 (c01 = crime)
        page.click('.judge-btn.crime')
        page.wait_for_timeout(300)
        check('판사: 정답 연출·판결 반전', '정답입니다' in page.inner_text('body') and page.locator('#resultBox .stamp').count() == 1)
        check('판사: 진행도 1/30', '사건 해결 1 / 30' in page.inner_text('body'))
        # 다음 사건 → 미해결 CASE #02, 3지선다
        page.click('[data-next-judge]')
        page.wait_for_timeout(200)
        check('판사: 다음 사건 3지선다', page.locator('.judge-btn').count() == 3 and 'CASE #02' in page.inner_text('body'))
        # 오답 선택 → 연속 정답 0, 해결 2/30
        page.click('.judge-btn.civil')
        page.wait_for_timeout(300)
        jt2 = page.inner_text('body')
        check('판사: 오답 표시·해결 2/30', '아쉽지만' in jt2 and '사건 해결 2 / 30' in jt2)
        # localStorage 저장 & 새로고침 유지
        stored = page.evaluate("JSON.parse(localStorage.getItem('crime_type_progress_v1')||'{}')")
        check('localStorage 기록', len(stored.get('cases', {})) == 2 and stored['cases']['c01']['ok'] and not stored['cases']['c02']['ok'], stored)
        page.reload(wait_until='networkidle')
        page.click('.tabbar [data-nav="judge"]')
        page.wait_for_timeout(250)
        check('새로고침 후 기록 유지', '사건 해결 2 / 30' in page.inner_text('body'))
        # 새로고침 뒤 첫 미해결 사건(CASE #03) 화면에서 스크린샷
        page.wait_for_timeout(200)
        page.evaluate("window.scrollTo(0,0)")
        page.screenshot(path=os.path.join(SHOTS, 'crime-judge-quiz.png'), full_page=False)
        out['shots'].append('downloads/crime-judge-quiz.png')
        check('판사: 스크린샷 상태 CASE #03', 'CASE #03' in page.inner_text('body'))

        # 바로 정답 보기(미채점) — CASE #03
        page.click('[data-judge-skip]')
        page.wait_for_timeout(200)
        check('판사: 바로 정답 보기 동작(기록 미변경)', page.locator('#resultBox .stamp').count() == 1 and '사건 해결 2 / 30' in page.inner_text('body'))

        # 전체 30건 데이터 최소 품질 점검
        qual = page.evaluate("""() => {
            const issues=[];
            const seen=new Set();
            Object.values(CT_DATA).flat().forEach(t=>{
                if(seen.has(t.id)) issues.push('dup '+t.id); seen.add(t.id);
                const req=['id','name','file','one','story','cite','pen','penShort','bui','attempt','semo','doc','kw'];
                req.forEach(k=>{ if(!t[k] || (Array.isArray(t[k]) && !t[k].length)) issues.push(t.id+' missing '+k); });
                if(!Array.isArray(t.laws)||!t.laws.length) issues.push(t.id+' missing laws');
                if(!Array.isArray(t.elem)||!t.elem.length) issues.push(t.id+' missing elem');
                if(!Array.isArray(t.ev)||!t.ev.length) issues.push(t.id+' missing ev');
            });
            CT_CASES.forEach(c=>{
                ['id','title','q','scene','verdict','headline','reversal','reason','action','semo','doc'].forEach(k=>{ if(!c[k]) issues.push('case '+c.id+' missing '+k); });
                if(!Array.isArray(c.criteria)||!c.criteria.length) issues.push('case '+c.id+' missing criteria');
                if(!Array.isArray(c.laws)||!c.laws.length) issues.push('case '+c.id+' missing laws');
            });
            return issues;
        }""")
        check('전체 데이터 필드 품질', len(qual) == 0, qual[:10])

        out['search_results'] = search_results
        out['console_errors'] = [c for c in out['console'] if c['type'] in ('error', 'requestfailed')]
        check('콘솔 오류 0', len(out['console_errors']) == 0, out['console_errors'][:5])
        browser.close()
    return out


def main():
    srv = None
    if LIVE:
        base = LIVE
    else:
        srv, base = serve()
    try:
        res = run(base)
    finally:
        if srv:
            srv.shutdown()
    passed = sum(1 for c in res['checks'] if c['ok'])
    total = len(res['checks'])
    print(json.dumps({'base': res['base'], 'passed': passed, 'total': total, 'failed': [c for c in res['checks'] if not c['ok']],
                      'console_errors': res.get('console_errors', []), 'search_results': res.get('search_results', []),
                      'shots': res['shots']}, ensure_ascii=False, indent=2))
    sys.exit(0 if passed == total else 1)


if __name__ == '__main__':
    main()
