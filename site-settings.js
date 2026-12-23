// 사이트 정책·문구 설정
//  최대 인원, 청소 보증금, 청소 대행 요금, 결제 후 무료취소 시간, 보증금 환급 시기, 이벤트·올나잇·이용 유의사항·FAQ 문구
//
//  - 관리자 페이지 > 사이트 설정(정책·문구)에서 저장한 값(Firestore: monory_config/site_settings)을 읽어서 쓴다.
//    저장된 값이 없거나, 불러오지 못했거나, 잘못된 항목이면 아래 DEFAULTS 로 대신한다 (2026-12-23 확정 기준).
//  - 기본 인원(8인·6인)과 초과 1인당 요금, 상단 공지 배너·예약 창 주의사항은 package-config.js 설정(monory_config/packages)이 기준이다.
//    서버가 결제 요금을 그 값으로 계산하기 때문이다. 관리자 화면에서는 두 문서를 한 화면에서 같이 고친다.
//  - 같은 내용의 파일이 두 곳에 있다: 사이트용 site-settings.js 와 서버용 functions/site-settings.js.
//    한쪽을 고치면 다른 쪽도 똑같이 고친다 (scripts/build-public.js 가 두 파일이 다르면 배포를 멈춘다).
//  - 인원 구간의 경계는 보증금과 청소 대행이 같다: 10인 미만 / 10~20인 / 21인 이상
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.MonorySettings = factory();
})(typeof self !== 'undefined' ? self : this, function () {
    const DOC = 'site_settings';
    const PROJECT_ID = 'monory-web';
    const CONTACT = '010-9130-1577';
    const TIER_MID = 10, TIER_HIGH = 21;
    const LIMITS = {
        GUESTS_MIN: 1, GUESTS_MAX: 100, MONEY_MAX: 1000000, CANCEL_HOURS_MAX: 72, RETURN_MAX: 100,
        EVENT_TITLE_MAX: 80, EVENT_BODY_MAX: 1500, NOTE_MAX: 400, USAGE_MAX: 2000,
        FAQ_MAX: 50, FAQ_CAT_MAX: 20, FAQ_Q_MAX: 150, FAQ_A_MAX: 2000,
    };

    // 글 안에서 {최대인원} 처럼 적으면 지금 설정값으로 바뀐다 (tokens 참고). **굵게** 표시와 줄바꿈을 쓸 수 있다.
    const DEFAULT_FAQ = [
        { cat: '예약 · 결제', q: '예약은 어떻게 하나요?', a: '웹사이트에서 날짜를 고르고 패키지 또는 시간제를 선택한 뒤, 인원과 예약자 정보(사용 용도, 청소 보증금 반환 계좌 포함)를 입력하고 결제하시면 됩니다.' },
        { cat: '예약 · 결제', q: '결제하면 바로 예약이 확정되나요?', a: '결제 후 예약이 접수되고, 운영자가 승인하면 **승인 안내 문자**가 발송됩니다. 승인 문자에서 청소 보증금 입금을 함께 안내드립니다. 운영 사정으로 승인이 어려운 경우 결제 금액은 전액 환불됩니다.' },
        { cat: '예약 · 결제', q: '시간제는 최소 몇 시간부터 예약하나요?', a: '시간제는 **최소 3시간**부터 예약하실 수 있습니다.' },
        { cat: '예약 · 결제', q: '이용 요금은 어떻게 되나요?', a: '**시간제** — 평일(월~목) 00~18시 15,000원/시간, 평일 18~24시 25,000원/시간, 주말(금·토·일)·공휴일 30,000원/시간\n**패키지(평일/주말)** — {패키지요금}\n일요일 밤 입실이나 공휴일에 걸친 이용은 고객센터에서 확인 후 안내드립니다.' },
        { cat: '예약 · 결제', q: '최대 몇 명까지 이용할 수 있나요?', a: '최대 **{최대인원}**까지 이용하실 수 있습니다. {기본인원}' },
        { cat: '예약 · 결제', q: '인원이 늘거나 줄면 요금이 달라지나요?', a: '{기본인원} 인원이 바뀌면 이용 전에 고객센터({고객센터})로 알려 주세요. 확인 후 안내드립니다.' },
        { cat: '예약 · 결제', q: '시간을 연장할 수 있나요?', a: '연장은 가능하며 시간제 요금 기준으로 계산합니다. 연장하려는 시간에 다음 예약이 있는지 확인이 필요하니 고객센터로 문의해 주세요.' },
        { cat: '예약 · 결제', q: '같은 날 나이트 예약이 있어도 올나잇을 이용할 수 있나요?', a: '{올나잇안내}' },
        { cat: '취소 · 환불', q: '취소하면 환불은 어떻게 되나요?', a: '이용일 8일 전 자정까지 **100%**, 7일 전~4일 전 자정까지 **50%**, 3일 전~당일(노쇼 포함)은 환불이 불가합니다. {무료취소} 일수는 매일 밤 12시(자정)를 기준으로 계산하며, 환불은 영업일 기준 3~7일 걸릴 수 있습니다.' },
        { cat: '취소 · 환불', q: '날짜를 바꾸고 싶어요.', a: '날짜 변경도 취소와 같은 환불 규정이 적용되어, 기존 예약을 취소하신 뒤 다시 예약해 주셔야 합니다. 취소는 마이페이지에서 하실 수 있어요.' },
        { cat: '이용 안내', q: '외부 음식이나 주류, 배달 음식을 가져가도 되나요?', a: '네, 외부 음식과 배달 음식, 주류 반입이 모두 가능합니다. 퇴실하실 때 음식물과 쓰레기는 분리수거를 부탁드립니다.' },
        { cat: '이용 안내', q: '청소 보증금은 무엇인가요?', a: '공간을 청결하게 유지하기 위한 보증금입니다. 인원에 따라 **{보증금}**이고, 올나잇 패키지는 {올나잇보증금}입니다. 청소 대행을 신청하신 경우에는 받지 않습니다. 공간과 기물 상태(설거지, 분리수거, 실내 금연 등)에 문제가 없으면 **{환급기한}에 전액 환급**해 드립니다. 예약이 승인되면 문자로 입금 계좌를 안내드리니, 문자를 받으시면 바로 입금해 주세요. 입금이 확인되어야 예약이 최종 확정됩니다.' },
        { cat: '이용 안내', q: '청소 대행 요금은 얼마인가요?', a: '인원에 따라 **{청소대행}**입니다. 청소 대행을 신청하시면 청소 보증금은 받지 않습니다.' },
        { cat: '이용 안내', q: '흡연이 가능한가요? 소음 제한은 있나요?', a: '전 공간 **절대 금연**입니다. 흡연은 건물 외부 지정 장소를 이용해 주세요. 소음에 대한 별도 제한은 없습니다.' },
        { cat: '이용 안내', q: '신발을 신고 들어가나요?', a: '네, 신발을 신고 이용하는 공간입니다. 맨발은 안 됩니다.' },
        { cat: '오시는 길', q: '주차는 어떻게 하나요?', a: '건물 안에는 주차 공간이 없습니다. 맞은편 부전주차장 또는 인근 주차장을 이용하실 수 있으며, 주차 요금과 운영 시간은 이용 전 직접 확인해 주세요.' },
        { cat: '오시는 길', q: '엘리베이터가 있나요?', a: '엘리베이터가 없는 4층입니다. 짐이 많거나 거동이 불편한 분이 계시면 미리 알려 주세요.' },
        { cat: '쿠폰 · 이벤트', q: '리뷰 이벤트는 어떻게 참여하나요?', a: '**{이벤트제목}**\n{이벤트본문}' },
        { cat: '쿠폰 · 이벤트', q: '쿠폰과 포인트는 어떻게 쓰나요?', a: '카카오로 가입하면 10,000원 할인 쿠폰을 드리며, 예약하실 때 쿠폰을 선택해 적용하실 수 있습니다. 이용이 끝나면 실제 결제금액의 5%가 포인트로 적립되고, 1,000P 이상부터 다음 예약 결제에 사용할 수 있습니다(적립일로부터 12개월 유효).' },
    ];

    const DEFAULTS = {
        maxGuests: 30,
        // 청소 보증금. 올나잇 패키지는 인원과 관계없이 allnight, 21인부터는 allnight30
        deposit: { under10: 50000, to20: 100000, to30: 150000, allnight: 100000, allnight30: 150000 },
        // 청소 대행 옵션 요금 (결제 금액에 더해진다). 신청하면 보증금은 받지 않는다
        cleaning: { under10: 50000, to20: 100000, to30: 150000 },
        // 결제 후 이 시간 안에 취소하면 100% 환불 (이용일 1일 전·당일 결제 건 제외). 0 이면 무료취소 없음
        freeCancelHours: 2,
        depositReturn: '퇴실·청소 확인 후 48시간 이내',
        event: {
            on: true,
            title: '리뷰 최대 전액 페이백 + 상금 20만원 이벤트',
            body: '이용 후 네이버·스페이스클라우드·모노리 사이트 중 예약하신 곳에 리뷰를 남기고, 인스타그램에 @monory.place 를 태그해 주세요.\n· 참여 조건: 공개 계정, 팔로워 100명 이상, @monory.place 태그\n· 혜택: 리뷰 최대 전액 페이백 + 상금 20만원\n· 페이백 금액과 선정 기준은 고객센터({고객센터})에서 안내해 드립니다.',
        },
        allnightNote: '같은 날 나이트(18~24시) 예약이 먼저 있으면 올나잇은 익일 01시 이후 입실만 가능합니다. 이 경우 고객센터({고객센터})로 문의해 주세요.',
        // 한 줄에 하나씩 (예약 창 2단계에 목록으로 보인다)
        usageNotes: '전 공간 절대 금연입니다. 흡연은 건물 외부 지정 장소를 이용해 주세요.\n외부 음식·주류·배달 음식을 가져오실 수 있습니다. 퇴실하실 때 음식물과 쓰레기는 분리수거해 주세요.\n신발을 신고 이용하는 공간입니다. 맨발은 안 됩니다.\n엘리베이터가 없는 4층이며, 건물 안에는 주차 공간이 없습니다.\n최대 {최대인원}까지 이용하실 수 있습니다. 인원이 바뀌면 이용 전에 고객센터({고객센터})로 알려 주세요.',
        // null 이면 위 DEFAULT_FAQ 를 쓴다. 관리자가 고치면 전체 목록이 저장된다
        faq: null,
    };

    const isInt = (v) => typeof v === 'number' && Number.isInteger(v);
    const text = (v, max) => (typeof v === 'string' ? v.replace(/\r\n/g, '\n').trim().slice(0, max) : '');
    const validGuests = (n) => isInt(n) && n >= LIMITS.GUESTS_MIN && n <= LIMITS.GUESTS_MAX;
    const validMoney = (n) => isInt(n) && n >= 0 && n <= LIMITS.MONEY_MAX;
    const validHours = (n) => isInt(n) && n >= 0 && n <= LIMITS.CANCEL_HOURS_MAX;
    const own = (o, k) => !!o && Object.prototype.hasOwnProperty.call(o, k);

    function moneyGroup(raw, def) {
        const out = {};
        Object.keys(def).forEach((k) => { out[k] = raw && validMoney(raw[k]) ? raw[k] : def[k]; });
        return out;
    }

    // 저장된 값(raw)을 검사해서 쓸 수 있는 설정으로 만든다. 잘못된 항목만 기본값으로 대신한다.
    function sanitize(raw) {
        const src = raw && typeof raw === 'object' ? raw : {};
        const D = DEFAULTS;
        const out = {
            maxGuests: validGuests(src.maxGuests) ? src.maxGuests : D.maxGuests,
            deposit: moneyGroup(src.deposit, D.deposit),
            cleaning: moneyGroup(src.cleaning, D.cleaning),
            freeCancelHours: validHours(src.freeCancelHours) ? src.freeCancelHours : D.freeCancelHours,
            depositReturn: text(src.depositReturn, LIMITS.RETURN_MAX) || D.depositReturn,
            allnightNote: typeof src.allnightNote === 'string' ? text(src.allnightNote, LIMITS.NOTE_MAX) : D.allnightNote,
            usageNotes: typeof src.usageNotes === 'string' ? text(src.usageNotes, LIMITS.USAGE_MAX) : D.usageNotes,
        };
        const e = src.event && typeof src.event === 'object' ? src.event : null;
        out.event = e
            ? { on: e.on === true, title: text(e.title, LIMITS.EVENT_TITLE_MAX) || D.event.title, body: typeof e.body === 'string' ? text(e.body, LIMITS.EVENT_BODY_MAX) : D.event.body }
            : Object.assign({}, D.event);
        out.faq = Array.isArray(src.faq)
            ? src.faq.filter((x) => x && typeof x === 'object').map((x) => ({
                cat: text(x.cat, LIMITS.FAQ_CAT_MAX) || '이용 안내', q: text(x.q, LIMITS.FAQ_Q_MAX), a: text(x.a, LIMITS.FAQ_A_MAX),
            })).filter((x) => x.q && x.a).slice(0, LIMITS.FAQ_MAX)
            : null;
        return out;
    }
    const faqList = (s) => (s.faq || DEFAULT_FAQ).map((x) => Object.assign({}, x));

    // ── 금액 계산 (사이트 화면과 서버가 같은 함수를 쓴다) ──────────────
    const tierKey = (guests) => { const g = Number(guests) || 1; return g < TIER_MID ? 'under10' : g < TIER_HIGH ? 'to20' : 'to30'; };
    const cleaningFor = (s, guests) => s.cleaning[tierKey(guests)];
    // b: { guests, packageKey }
    function depositFor(s, b) {
        const g = Number(b && b.guests) || 1;
        if (b && b.packageKey === 'allnight') return g >= TIER_HIGH ? s.deposit.allnight30 : s.deposit.allnight;
        return s.deposit[tierKey(g)];
    }
    // 이 예약에 적용되는 무료취소 시간: 예약할 때 안내한 시간(policy)과 지금 설정 중 긴 쪽 (설정을 줄여도 이미 안내받은 고객은 그대로)
    function freeHoursFor(reservation, s) {
        const p = reservation && reservation.policy;
        return Math.max(p && validHours(p.freeCancelHours) ? p.freeCancelHours : 0, s.freeCancelHours);
    }
    // 예약 날짜 문자열('26.10.22 (목)' 또는 '2026년 10월 22일') → 이용일 0시(한국 시간) ms. 못 읽으면 null
    function useDateMs(str) {
        const v = String(str || '');
        let m = v.match(/(\d{4})년 (\d+)월 (\d+)일/);
        if (m) return Date.UTC(+m[1], +m[2] - 1, +m[3]) - 9 * 3600000;
        m = v.match(/(\d{2})\.(\d{2})\.(\d{2})/);
        return m ? Date.UTC(2000 + (+m[1]), +m[2] - 1, +m[3]) - 9 * 3600000 : null;
    }
    // 환불 비율 (약관 제6조). 서버의 취소 처리와 마이페이지의 취소 전 안내가 같은 계산을 쓴다.
    //  useMs: 이용일 0시(한국 시간), createdMs: 결제(예약 생성) 시각, freeHours: 무료취소 시간
    function refundRate(o) {
        const day = (ms) => Math.floor((ms + 9 * 3600000) / 86400000);
        if (o.useMs == null) return { rate: 0, reason: '예약 날짜를 확인할 수 없습니다.' };
        const paidDays = o.createdMs != null ? day(o.useMs) - day(o.createdMs) : 0;
        if (o.freeHours > 0 && o.createdMs != null && o.nowMs - o.createdMs <= o.freeHours * 3600000 && paidDays >= 2) {
            return { rate: 1, label: '결제 후 ' + o.freeHours + '시간 이내' };
        }
        const d = day(o.useMs) - day(o.nowMs);
        if (d >= 8) return { rate: 1, label: '이용일 8일 전까지' };
        if (d >= 4) return { rate: 0.5, label: '이용일 7~4일 전' };
        return { rate: 0, label: '이용일 3일 전~당일' };
    }

    // ── 안내 문구 만들기 ───────────────────────────────────────
    const won = (n) => (Number(n) || 0).toLocaleString('ko-KR') + '원';
    const depositAmt = (n) => (n > 0 ? won(n) : '없음');
    const shortAmt = (n) => (n > 0 ? (n % 10000 === 0 ? n / 10000 + '만원' : won(n)) : '없음');   // 문자용: 100000 → 10만원
    const span = (from, to) => (from === to ? from + '인' : from + '~' + to + '인');
    function tiers(s) {
        const max = s.maxGuests, out = [{ key: 'under10', label: TIER_MID + '인 미만' }];
        if (max >= TIER_MID) out.push({ key: 'to20', label: span(TIER_MID, Math.min(TIER_HIGH - 1, max)) });
        if (max >= TIER_HIGH) out.push({ key: 'to30', label: span(TIER_HIGH, max) });
        return out;
    }
    const tierText = (s, group, sep, fmt) => tiers(s).map((t) => t.label + ' ' + fmt(s[group][t.key])).join(sep);
    const depositText = (s) => tierText(s, 'deposit', ', ', depositAmt);
    const cleaningText = (s, sep) => tierText(s, 'cleaning', sep || ', ', won);
    // 올나잇: '인원과 관계없이 100,000원(21~30인 150,000원)'
    function allnightDepositText(s, fmt, prefix) {
        const f = fmt || depositAmt, high = s.maxGuests >= TIER_HIGH && s.deposit.allnight30 !== s.deposit.allnight;
        return (prefix == null ? '인원과 관계없이 ' : prefix) + f(s.deposit.allnight) + (high ? '(' + span(TIER_HIGH, s.maxGuests) + ' ' + f(s.deposit.allnight30) + ')' : '');
    }
    const depositNote = (s) => '청소 보증금: ' + tierText(s, 'deposit', ' / ', depositAmt) + ' · 올나잇은 ' + allnightDepositText(s) + ' · 예약 승인 문자를 받으면 바로 입금';
    const depositSmsNote = (s) => tierText(s, 'deposit', ' · ', shortAmt) + ' / 올나잇 ' + allnightDepositText(s, shortAmt, '');
    const freeCancelText = (s) => (s.freeCancelHours > 0 ? '결제 후 ' + s.freeCancelHours + '시간 이내 취소는 100% 환불됩니다(이용일 1일 전·당일 결제 건 제외).' : '');

    // 기본 인원·패키지 요금 문구는 패키지 설정(P = MonoryPackages, cfg = 정리된 패키지 설정)으로 만든다
    const today = () => { const n = new Date(); return [n.getFullYear(), n.getMonth() + 1, n.getDate()]; };
    const ymdKo = (ymd) => { const p = ymd.split('-').map(Number); return p[0] + '년 ' + p[1] + '월 ' + p[2] + '일'; };
    function guestText(P, cfg) {
        const g = cfg.guests, now = P.resolveGuests(cfg, ...today());
        if (!g.extra) return '인원이 늘어도 추가 요금은 없습니다.';
        return now.base + '명까지는 추가 요금이 없고, 넘으면 1인당 ' + won(g.extra) + '이 추가됩니다.'
            + (g.change && !now.changed ? ' ' + ymdKo(g.change.from) + ' 이용분부터는 ' + g.change.base + '명까지 기본요금입니다.' : '');
    }
    function packagePriceText(P, cfg) {
        return P.KEYS.map((k) => {
            const p = cfg.packages[k], now = P.resolve(cfg, k, ...today());
            const later = p.change && !now.changed ? ', ' + ymdKo(p.change.from) + ' 이용분부터 ' + P.hourShort(p.change.start) + '~' + P.hourShort(p.change.end) : '';
            return P.NAMES[k] + '(' + P.hourShort(now.start) + '~' + P.hourShort(now.end) + later + ') ' + won(p.weekday) + '/' + won(p.weekend);
        }).join(', ');
    }

    // 글 안의 {표시} → 지금 값. P·cfg 를 주지 않으면 기본 인원·패키지 요금은 바꾸지 않는다
    function tokens(s, P, cfg) {
        const t = {
            '최대인원': s.maxGuests + '인', '보증금': depositText(s), '올나잇보증금': allnightDepositText(s),
            '청소대행': cleaningText(s), '무료취소': freeCancelText(s), '무료취소시간': s.freeCancelHours + '시간',
            '환급기한': s.depositReturn, '고객센터': CONTACT,
        };
        if (P && cfg) { t['기본인원'] = guestText(P, cfg); t['패키지요금'] = packagePriceText(P, cfg); }
        const fillOne = (v) => fill(v, t);
        t['올나잇안내'] = fillOne(s.allnightNote);
        t['이벤트제목'] = s.event.on ? fillOne(s.event.title) : '';
        t['이벤트본문'] = s.event.on ? fillOne(s.event.body) : '';
        return t;
    }
    function fill(v, t) {
        return String(v == null ? '' : v).replace(/\{([^{}\n]{1,20})\}/g, (all, k) => (own(t, k) ? t[k] : all));
    }
    const esc = (v) => String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    // 화면에 넣을 안전한 HTML: 글자를 먼저 모두 이스케이프한 뒤 **굵게** 와 줄바꿈만 태그로 바꾼다 (관리자가 태그를 적어도 글자로 보인다)
    const html = (v, t) => esc(fill(v, t || {})).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/\n/g, '<br>');
    const plain = (v, t) => fill(v, t || {}).replace(/\*\*(.+?)\*\*/g, '$1');
    const lines = (v, t) => fill(v, t || {}).split('\n').map((x) => x.trim()).filter(Boolean).map((x) => html(x));
    // 화면에 보일 FAQ. 꺼 둔 이벤트처럼 채우고 나면 답이 비는 질문은 뺀다
    function faqView(s, t) {
        return faqList(s).map((x) => ({ cat: x.cat, q: plain(x.q, t), a: html(x.a, t), empty: !plain(x.a, t).replace(/[*\s]/g, '') })).filter((x) => !x.empty);
    }

    // ── 브라우저에서 읽기 ───────────────────────────────────────
    // 기본값으로 먼저 cb 를 한 번 부르고, DB 값이 오거나 관리자가 저장할 때마다 다시 부른다. 실패하면 기본값 그대로 둔다.
    function watch(docId, onRaw) {
        let tries = 0;
        (function wait() {
            if (typeof firebase === 'undefined' || !firebase.apps || !firebase.apps.length || !firebase.firestore) {
                if (tries++ < 100) setTimeout(wait, 100); else console.warn('사이트 설정: Firebase 로드 실패 (기본값 사용)');
                return;
            }
            firebase.firestore().collection('monory_config').doc(docId).onSnapshot(
                (doc) => onRaw(doc.exists ? doc.data() : null),
                (e) => console.warn('사이트 설정을 불러오지 못했습니다 (기본값 사용):', docId, e.code || e)
            );
        })();
    }
    function subscribe(cb) {
        cb(sanitize(null), null);
        watch(DOC, (raw) => cb(sanitize(raw), raw));
    }
    // 기본 인원·패키지 요금 (FAQ 의 {기본인원}·{패키지요금} 을 채우는 페이지용). P = MonoryPackages
    function subscribePackages(P, cb) {
        cb(P.sanitize(null));
        watch('packages', (raw) => cb(P.sanitize(raw)));
    }
    // DB SDK 를 쓰지 않는 페이지(이용약관)용: 공개 문서를 REST 로 한 번 읽는다. 실패하면 기본값
    function fromRest(v) {
        if (!v || typeof v !== 'object') return null;
        if ('integerValue' in v) return Number(v.integerValue);
        if ('doubleValue' in v) return v.doubleValue;
        if ('stringValue' in v) return v.stringValue;
        if ('booleanValue' in v) return v.booleanValue;
        if ('mapValue' in v) return fromRestFields(v.mapValue.fields);
        if ('arrayValue' in v) return (v.arrayValue.values || []).map(fromRest);
        return null;
    }
    function fromRestFields(fields) { const o = {}; Object.keys(fields || {}).forEach((k) => { o[k] = fromRest(fields[k]); }); return o; }
    function fetchOnce() {
        return fetch('https://firestore.googleapis.com/v1/projects/' + PROJECT_ID + '/databases/(default)/documents/monory_config/' + DOC)
            .then((r) => (r.ok ? r.json() : null))
            .then((d) => sanitize(d && d.fields ? fromRestFields(d.fields) : null))
            .catch(() => sanitize(null));
    }

    return {
        DOC, CONTACT, LIMITS, DEFAULTS, DEFAULT_FAQ, sanitize, faqList, validGuests, validMoney, validHours,
        depositFor, cleaningFor, freeHoursFor, useDateMs, refundRate,
        won, shortAmt, tiers, depositText, allnightDepositText, cleaningText, depositNote, depositSmsNote, freeCancelText, guestText, packagePriceText,
        tokens, fill, esc, html, plain, lines, faqView, subscribe, subscribePackages, fetchOnce, fromRestFields,
    };
});
