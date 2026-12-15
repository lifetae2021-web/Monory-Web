// 패키지(데이·나이트·올나잇) 시간·요금·안내 문구 설정
//
//  - 관리자 페이지 > 콘텐츠 편집에서 저장한 값(Firestore: monory_config/packages)을 읽어서 쓴다.
//    저장된 값이 없거나 잘못된 값이면 아래 DEFAULTS 로 대신한다.
//  - 같은 내용의 파일이 두 곳에 있다: 사이트용 package-config.js 와 서버용 functions/packages.js.
//    서버 함수는 functions 폴더만 배포되기 때문이다. 한쪽을 고치면 다른 쪽도 똑같이 고친다
//    (scripts/build-public.js 가 두 파일이 다르면 배포를 멈춘다).
//  - 시각은 0~36 의 정수로 적는다. 24 이상은 익일이다 (예: 33 = 익일 09시).
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.MonoryPackages = factory();
})(typeof self !== 'undefined' ? self : this, function () {
    const KEYS = ['day', 'night', 'allnight'];
    const NAMES = { day: '데이', night: '나이트', allnight: '올나잇' };
    const LIMITS = { START_MAX: 33, END_MAX: 36, HOURS_MAX: 24, PRICE_MIN: 10000, PRICE_MAX: 3000000, NOTE_MAX: 200, NOTICE_MAX: 300 };

    // change: { from: 'YYYY-MM-DD', start, end } → 이용 날짜가 from 이후인 예약부터 시간이 바뀐다 (없으면 null)
    const DEFAULTS = {
        packages: {
            day:      { start: 10, end: 17, weekday: 70000,  weekend: 100000, note: '', change: null },
            night:    { start: 18, end: 24, weekday: 100000, weekend: 150000, note: '', change: null },
            allnight: {
                start: 18, end: 33, weekday: 150000, weekend: 220000,
                note: '※ 2027년 1월 이용 건부터 18:00~익일 08:00(14시간) 운영 (12월까지는 09시 퇴실)',
                change: { from: '2027-01-01', start: 18, end: 32 },
            },
        },
        notice: { bannerOn: false, bannerText: '', bookingOn: false, bookingText: '' },
    };

    const isInt = (v) => typeof v === 'number' && Number.isInteger(v);
    const validRange = (s, e) => isInt(s) && isInt(e) && s >= 0 && s <= LIMITS.START_MAX && e > s && e <= LIMITS.END_MAX && e - s <= LIMITS.HOURS_MAX;
    const validPrice = (p) => isInt(p) && p >= LIMITS.PRICE_MIN && p <= LIMITS.PRICE_MAX;
    const text = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

    function validDate(s) {
        const m = typeof s === 'string' && s.match(/^(\d{4})-(\d{2})-(\d{2})$/);
        if (!m) return false;
        const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
        return d.getUTCFullYear() === +m[1] && d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[3];
    }

    // 저장된 값(raw)을 검사해서 쓸 수 있는 설정으로 만든다. 잘못된 항목은 기본값으로 대신한다.
    function sanitize(raw) {
        const src = raw && typeof raw === 'object' ? raw : {};
        const srcPkgs = src.packages && typeof src.packages === 'object' ? src.packages : {};
        const out = { packages: {}, notice: {} };
        KEYS.forEach((key) => {
            const def = DEFAULTS.packages[key];
            const p = srcPkgs[key] && typeof srcPkgs[key] === 'object' ? srcPkgs[key] : null;
            if (!p) { out.packages[key] = Object.assign({}, def, { change: def.change ? Object.assign({}, def.change) : null }); return; }
            const timeOk = validRange(p.start, p.end);
            let change = null;
            if (Object.prototype.hasOwnProperty.call(p, 'change')) {
                const c = p.change;
                if (c && typeof c === 'object' && validDate(c.from) && validRange(c.start, c.end)) change = { from: c.from, start: c.start, end: c.end };
            } else if (def.change) {
                change = Object.assign({}, def.change);
            }
            out.packages[key] = {
                start: timeOk ? p.start : def.start,
                end: timeOk ? p.end : def.end,
                weekday: validPrice(p.weekday) ? p.weekday : def.weekday,
                weekend: validPrice(p.weekend) ? p.weekend : def.weekend,
                note: typeof p.note === 'string' ? text(p.note, LIMITS.NOTE_MAX) : def.note,
                change,
            };
        });
        const n = src.notice && typeof src.notice === 'object' ? src.notice : {};
        out.notice = {
            bannerOn: n.bannerOn === true,
            bannerText: text(n.bannerText, LIMITS.NOTICE_MAX),
            bookingOn: n.bookingOn === true,
            bookingText: text(n.bookingText, LIMITS.NOTICE_MAX),
        };
        return out;
    }

    const pad = (n) => String(n).padStart(2, '0');
    // 18 → '18:00', 24 → '24:00', 33 → '익일 09:00'
    const hourText = (i) => (i > 24 ? '익일 ' + pad(i - 24) : pad(i)) + ':00';
    // 18 → '18시', 33 → '익일 9시'
    const hourShort = (i) => (i > 24 ? '익일 ' + (i - 24) : String(i)) + '시';

    // 이용 날짜(y, m: 1~12, d)에 적용되는 패키지 내용. 날짜를 안 주면 기본 시간(변경 전)으로 본다.
    function resolve(cfg, key, y, m, d) {
        const p = cfg && cfg.packages && cfg.packages[key];
        if (!p) return null;
        let start = p.start, end = p.end, changed = false;
        if (p.change && y != null) {
            const ymd = y + '-' + pad(m) + '-' + pad(d);
            if (ymd >= p.change.from) { start = p.change.start; end = p.change.end; changed = true; }
        }
        return {
            key, name: NAMES[key], start, end, hours: end - start, changed,
            weekday: p.weekday, weekend: p.weekend, note: p.note,
            timeText: hourText(start) + ' ~ ' + hourText(end),
            shortText: hourShort(start) + '~' + hourShort(end),
            label: NAMES[key] + ' 패키지 (' + hourText(start) + '~' + hourText(end) + ')',
        };
    }

    return { KEYS, NAMES, LIMITS, DEFAULTS, sanitize, resolve, hourText, hourShort, validRange, validPrice, validDate };
});
