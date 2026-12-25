// 페이지에 꼭 필요한 파일을 못 받았을 때 스스로 되살린다. (2026-12-25)
// 전파가 잠깐 끊기거나 와이파이·LTE 가 바뀌는 순간 파일 하나가 빠지면, 손님이 새로고침하기 전까지 예약 달력·로그인이 멈춰 있었다.
//  - 우리 사이트 파일(Firebase 부품·설정·스타일): 뒤에서 다시 받아 보고, 받아지면 화면을 새로 연다.
//    끊긴 채로 바로 새로고침하면 브라우저 오류 화면이 뜨므로 꼭 받아진 뒤에 연다. 되풀이되지 않게 한 페이지를 10분에 두 번까지만 연다.
//  - 바깥 파일(카카오 로그인·결제 부품 등): 화면은 그대로 두고 그 파일만 다시 붙인다.
//  - window.monoryPartsBroken 이 true 면 곧 새로 열릴 화면이다. 주소에 실려 온 값(로그인 코드·결제 결과)은 쓰지 말고 남겨 둔다.
// 이 파일까지 못 받으면 소용이 없으므로, 배포할 때 각 페이지 HTML 안에 넣는다 (scripts/build-public.js 1-1). 고칠 때는 이 파일만 고친다.
(() => {
    // 새로 연 시각들을 적어 두는 자리. 페이지마다 따로 센다
    const KEY = 'monory_reopened:' + location.pathname;
    // 없어도 페이지가 도는 파일
    const NOT_NEEDED = /\/version-badge\.js/;
    // 1초, 2초, 4초, 그 뒤로는 5초마다 스물네 번(약 2분)까지 해 본다
    const LIMIT = 24, pause = (n) => Math.min(1000 * 2 ** n, 5000);
    const failed = new Set(), attached = {};
    let tries = 0, timer = null, busy = false;

    // 못 받은 파일을 전부 다시 받아 본다. 다 받아지면 화면을 새로 연다
    async function refetch() {
        if (busy) return;
        busy = true;
        const list = [...failed], stop = new AbortController(), limit = setTimeout(() => stop.abort(), 20000);
        let got = false;
        try {
            await Promise.all(list.map(async (url) => {
                const r = await fetch(url, { cache: 'reload', signal: stop.signal });
                if (!r.ok) throw new Error(String(r.status));
                // 끝까지 받아야 브라우저가 저장해 두었다가 새로 열 때 쓴다
                await r.arrayBuffer();
            }));
            got = true;
        } catch (e) { /* 아직 끊겨 있다 */ }
        clearTimeout(limit);
        busy = false;
        // 그사이 못 받은 파일이 더 나왔으면 그것까지 받는다
        if (got && failed.size > list.length) return refetch();
        if (got) return reopen();
        if (tries < LIMIT) timer = setTimeout(refetch, pause(tries++));
    }

    function reopen() {
        // 몇 번 열었는지 적어 둘 수 없으면 끝없이 되풀이될 수 있어 열지 않는다
        try {
            const recent = JSON.parse(sessionStorage.getItem(KEY) || '[]').filter((t) => Date.now() - t < 600000);
            if (recent.length >= 2) return;
            sessionStorage.setItem(KEY, JSON.stringify([...recent, Date.now()]));
        } catch (e) { return; }
        // 예약 창을 열어 둔 손님은 새로 열린 화면에서도 예약 창이 다시 열리게 한다 (?openModal=booking 은 index.html 이 처리한다)
        const q = location.search;
        if (document.querySelector('#bookingModal.active') && !/[?&](code|imp_uid|payment_return)=/.test(q)) location.replace(location.pathname + (q ? q + '&' : '?') + 'openModal=booking');
        else location.reload();
    }

    function reattach(el) {
        const n = attached[el.src] = (attached[el.src] || 0) + 1;
        if (n > LIMIT) return;
        setTimeout(() => {
            const s = document.createElement('script');
            if (el.crossOrigin !== null) s.crossOrigin = el.crossOrigin;
            if (el.integrity) s.integrity = el.integrity;
            s.src = el.src;
            document.head.appendChild(s);
        }, pause(n - 1));
    }

    // 코드 오류가 아니라 '파일을 못 받음'만 다룬다
    window.addEventListener('error', (e) => {
        const el = e.target;
        if (!el || !el.tagName) return;
        const url = el.tagName === 'SCRIPT' ? el.src : el.tagName === 'LINK' && el.rel === 'stylesheet' ? el.href : '';
        if (!url || NOT_NEEDED.test(url)) return;
        if (!url.startsWith(location.origin + '/')) { if (el.tagName === 'SCRIPT') reattach(el); return; }
        window.monoryPartsBroken = true;
        failed.add(url);
        if (!timer) timer = setTimeout(refetch, 300);
    }, true);
    window.addEventListener('online', () => { if (failed.size) { tries = 0; clearTimeout(timer); refetch(); } });
})();
