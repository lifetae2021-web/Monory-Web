// 패키지(데이·나이트·올나잇) 시간·요금·안내 문구, 기본 인원, 주말 요금 적용일 설정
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
    const LIMITS = {
        START_MAX: 33, END_MAX: 36, HOURS_MAX: 24, PRICE_MIN: 10000, PRICE_MAX: 3000000, NOTE_MAX: 200, NOTICE_MAX: 300,
        GUEST_BASE_MIN: 1, GUEST_BASE_MAX: 20, EXTRA_MIN: 0, EXTRA_MAX: 100000, SPECIAL_DAYS_MAX: 200,
    };

    // 주말 요금을 적용하는 공휴일 (대체공휴일 포함). 금·토·일은 원래 주말 요금이라 평일(월~목)에 오는 날만 실제로 영향을 준다.
    // 해가 바뀌면 다음 해 목록을 여기에 추가한다. 빠졌거나 틀린 날은 관리자 페이지 > 주말 요금 적용일에서 바로 고칠 수 있다.
    const HOLIDAYS = {
        '2026-12-25': '성탄절',
        '2027-01-01': '신정',
        '2027-02-05': '설날 연휴', '2027-02-06': '설날', '2027-02-07': '설날 연휴', '2027-02-08': '설날 대체공휴일',
        '2027-03-01': '삼일절',
        '2027-05-05': '어린이날',
        '2027-05-13': '부처님오신날',
        '2027-06-06': '현충일',
        '2027-07-17': '제헌절',
        '2027-08-15': '광복절', '2027-08-16': '광복절 대체공휴일',
        '2027-09-14': '추석 연휴', '2027-09-15': '추석', '2027-09-16': '추석 연휴',
        '2027-10-03': '개천절', '2027-10-04': '개천절 대체공휴일',
        '2027-10-09': '한글날', '2027-10-11': '한글날 대체공휴일',
        '2027-12-25': '성탄절', '2027-12-27': '성탄절 대체공휴일',
    };

    // change: { from: 'YYYY-MM-DD', start, end } → 이용 날짜가 from 이후인 예약부터 시간이 바뀐다 (없으면 null)
    // 공휴일은 아니지만 해마다 주말 요금을 적용하는 날 ('MM-DD')
    const YEARLY_PEAK = { '10-31': '할로윈', '12-24': '크리스마스 이브', '12-31': '연말' };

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
        // 기본 인원(이 인원까지 추가 요금 없음)과 초과 1인당 추가 요금. change: { from, base } → from 이후 이용분부터 기본 인원이 바뀐다
        guests: {
            base: 8, extra: 10000,
            note: '※ 2027년 1월 이용 건부터 기본 인원 6인 (12월까지는 8인까지 기본요금)',
            change: { from: '2027-01-01', base: 6 },
        },
        // 관리자가 직접 정한 날: { 'YYYY-MM-DD': 'weekend' | 'weekday' }. weekend = 주말 요금 적용, weekday = 평일 요금 적용(공휴일·주말이어도)
        specialDays: {},
        // 예약 2단계 환급 계좌 칸 위에 보이는 청소 보증금 안내 (실제 보증금 금액은 서버 코드 functions/sms.js 가 정한다)
        depositNote: '청소 보증금: 10인 미만 50,000원 / 10인 이상 100,000원 / 20인 이상 150,000원 · 예약 승인 문자를 받으면 바로 입금',
    };

    const isInt = (v) => typeof v === 'number' && Number.isInteger(v);
    const validRange = (s, e) => isInt(s) && isInt(e) && s >= 0 && s <= LIMITS.START_MAX && e > s && e <= LIMITS.END_MAX && e - s <= LIMITS.HOURS_MAX;
    const validPrice = (p) => isInt(p) && p >= LIMITS.PRICE_MIN && p <= LIMITS.PRICE_MAX;
    const validGuestBase = (n) => isInt(n) && n >= LIMITS.GUEST_BASE_MIN && n <= LIMITS.GUEST_BASE_MAX;
    const validExtra = (p) => isInt(p) && p >= LIMITS.EXTRA_MIN && p <= LIMITS.EXTRA_MAX;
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
        const g = src.guests && typeof src.guests === 'object' ? src.guests : null;
        const dg = DEFAULTS.guests;
        if (!g) {
            out.guests = Object.assign({}, dg, { change: Object.assign({}, dg.change) });
        } else {
            let gChange = null;
            if (Object.prototype.hasOwnProperty.call(g, 'change')) {
                if (g.change && typeof g.change === 'object' && validDate(g.change.from) && validGuestBase(g.change.base)) gChange = { from: g.change.from, base: g.change.base };
            } else {
                gChange = Object.assign({}, dg.change);
            }
            out.guests = {
                base: validGuestBase(g.base) ? g.base : dg.base,
                extra: validExtra(g.extra) ? g.extra : dg.extra,
                note: typeof g.note === 'string' ? text(g.note, LIMITS.NOTE_MAX) : dg.note,
                change: gChange,
            };
        }
        out.specialDays = {};
        const sd = src.specialDays && typeof src.specialDays === 'object' ? src.specialDays : DEFAULTS.specialDays;
        Object.keys(sd).sort().slice(0, LIMITS.SPECIAL_DAYS_MAX).forEach((k) => {
            if (validDate(k) && (sd[k] === 'weekend' || sd[k] === 'weekday')) out.specialDays[k] = sd[k];
        });
        out.depositNote = typeof src.depositNote === 'string' ? text(src.depositNote, LIMITS.NOTE_MAX) : DEFAULTS.depositNote;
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

    // 이용 날짜에 적용되는 기본 인원·추가 요금
    function resolveGuests(cfg, y, m, d) {
        const g = (cfg && cfg.guests) || DEFAULTS.guests;
        let base = g.base, changed = false;
        if (g.change && y != null && (y + '-' + pad(m) + '-' + pad(d)) >= g.change.from) { base = g.change.base; changed = true; }
        return { base, extra: g.extra, note: g.note, changed };
    }

    // 그 날짜의 요금 구분: { weekend: 주말 요금 여부, reason: 'special' | 'holiday' | 'weekend' | 'weekday', name: 공휴일 이름 }
    // 순서: 관리자가 정한 날 → 공휴일 → 해마다 주말 요금인 날(10/31, 12/24, 12/31) → 공휴일 전날 → 금·토·일
    function dayRate(cfg, y, m, d) {
        const ymd = y + '-' + pad(m) + '-' + pad(d);
        const special = cfg && cfg.specialDays && cfg.specialDays[ymd];
        const peak = YEARLY_PEAK[pad(m) + '-' + pad(d)];
        if (special) return { weekend: special === 'weekend', reason: 'special', name: HOLIDAYS[ymd] || peak || '' };
        if (HOLIDAYS[ymd]) return { weekend: true, reason: 'holiday', name: HOLIDAYS[ymd] };
        if (peak) return { weekend: true, reason: 'holiday', name: peak };
        // 공휴일 전날(다음 날이 쉬는 날)도 주말 요금
        const nx = new Date(Date.UTC(y, m - 1, d + 1));
        const eve = HOLIDAYS[nx.getUTCFullYear() + '-' + pad(nx.getUTCMonth() + 1) + '-' + pad(nx.getUTCDate())];
        if (eve) return { weekend: true, reason: 'holiday', name: eve + ' 전날' };
        const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
        const weekend = dow === 0 || dow === 5 || dow === 6;
        return { weekend, reason: weekend ? 'weekend' : 'weekday', name: '' };
    }

    return {
        KEYS, NAMES, LIMITS, DEFAULTS, HOLIDAYS, YEARLY_PEAK, sanitize, resolve, resolveGuests, dayRate, hourText, hourShort,
        validRange, validPrice, validDate, validGuestBase, validExtra,
    };
});
