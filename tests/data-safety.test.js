// ============================================================
// tests/data-safety.test.js — 라운드 데이터 안전장치 자동 테스트
//
// 이 앱은 "기록(라운드 데이터)"이 가장 중요합니다. 서버 저장이 전체 덮어쓰기라,
// 병합·대기(미동기화) 로직이 틀리면 스코어가 조용히 사라지거나 되살아납니다.
// 그 로직만 골라 실제 app.js 소스에서 뽑아와 검사합니다.
//
// 실행:  node tests/data-safety.test.js      (설치할 것 없음 · 프레임워크 없음)
// ============================================================

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const SRC = fs.readFileSync(path.join(__dirname, '..', 'app.js'), 'utf8');

// ── app.js 에서 최상위 함수 하나를 이름으로 잘라온다 (중괄호 짝 맞춰서) ──
function extractFn(name) {
  let start = SRC.indexOf(`function ${name}(`);
  if (start < 0) throw new Error(`app.js 에 function ${name} 이(가) 없습니다`);
  if (SRC.slice(start - 6, start) === 'async ') start -= 6;
  let i = SRC.indexOf('{', start), depth = 0;
  for (; i < SRC.length; i++) {
    if (SRC[i] === '{') depth++;
    else if (SRC[i] === '}') { depth--; if (depth === 0) return SRC.slice(start, i + 1); }
  }
  throw new Error(`function ${name} 의 끝을 못 찾았습니다`);
}

// ── localStorage 흉내 (브라우저 없이 돌리기 위함) ──
function makeStore() {
  const m = new Map();
  return {
    getItem: k => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => m.set(k, String(v)),
    removeItem: k => m.delete(k),
    _dump: () => Object.fromEntries(m),
  };
}

// 검사 대상 함수들을 실제 소스에서 뽑아 샌드박스에 올린다
const NAMES = ['findCourse', 'sameId', 'pendGet', 'pendSet', 'pendClear', 'markSaved', 'markDeleted', 'pendDrop', 'seenGet', 'seenSet', 'pendResolve', 'mergeRounds', 'lostRounds', 'pendPark', 'pendSwitchUser', 'healRoundLabels'];
const ctx = { localStorage: makeStore(), console, JSON, Object, Array, String, A: { rounds: [], official: [] } };
vm.createContext(ctx);
vm.runInContext(`const PEND_KEY = 'og_pending';\nconst SEEN_KEY = 'og_seen';\nconst PARK_PREFIX = 'og_park_', PEND_OWNER = 'og_pend_owner';\n` + NAMES.map(extractFn).join('\n'), ctx);
const { pendGet, pendClear, markSaved, markDeleted, pendResolve, mergeRounds, lostRounds, pendPark, pendSwitchUser, sameId, healRoundLabels } = ctx;

// ── 아주 작은 테스트 러너 ──
let pass = 0, fail = 0;
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);
function t(name, fn) {
  ctx.localStorage = makeStore();            // 테스트마다 저장소 초기화
  vm.runInContext('', ctx);
  try { fn(); console.log(`  ✅ ${name}`); pass++; }
  catch (e) { console.log(`  ❌ ${name}\n     → ${e.message}`); fail++; }
}
function assert(cond, msg) { if (!cond) throw new Error(msg || '조건이 거짓입니다'); }

// 라운드 한 건 만들기 (스코어·퍼팅·GIR·FIR·멀리건·TP 포함)
const R = (id, score, extra) => Object.assign({
  id, score, isDraft: false, courseName: '베르힐영종', courseLbl: '레이크+오션',
  layoutNames: ['레이크', '오션'], holePars: Array(18).fill(4),
  scores: Array(18).fill(5), puttsArr: Array(18).fill(2),
  girArr: Array(18).fill(false), firArr: Array(18).fill(true),
  mulliArr: Array(18).fill(0), tpArr: Array(18).fill(0),
}, extra || {});

console.log('\n🔍 라운드 데이터 안전장치 테스트\n');

console.log('[병합] 오프라인 변경이 서버 값에 덮이지 않는가');

t('오프라인 수정이 다음 로드에서 옛 값으로 되돌아가지 않는다', () => {
  const edited = R(1, 85);                       // 오프라인에서 90 → 85 로 고침
  markSaved(edited);
  const server = [R(1, 90)];                     // 서버엔 아직 옛 값(90)
  const { rounds } = mergeRounds(server, pendGet());
  assert(rounds.length === 1, `라운드 수가 1이어야 하는데 ${rounds.length}`);
  assert(rounds[0].score === 85, `수정한 85 가 남아야 하는데 ${rounds[0].score} 로 되돌아감`);
});

t('오프라인 삭제한 라운드가 되살아나지 않는다', () => {
  markDeleted(1);
  const server = [R(1, 90), R(2, 88)];           // 서버엔 아직 지운 라운드가 남아있음
  const { rounds } = mergeRounds(server, pendGet());
  assert(rounds.length === 1, `1건만 남아야 하는데 ${rounds.length}건`);
  assert(sameId(rounds[0].id, 2), '지우지 않은 라운드만 남아야 함');
});

t('오프라인 신규 라운드가 유실되지 않는다', () => {
  const fresh = R(99, 92);
  markSaved(fresh);
  const { rounds } = mergeRounds([R(1, 90)], pendGet());
  assert(rounds.some(r => sameId(r.id, 99)), '오프라인 신규 라운드가 사라짐');
  assert(rounds.some(r => sameId(r.id, 1)), '서버 라운드도 함께 있어야 함');
});

t('다른 기기에서 지운 라운드는 이 기기의 옛 목록에 있어도 되살아나지 않는다', () => {
  // 폰에서 9/21 라운드(921)를 지워 서버엔 1번만 남음. PC 는 대기분 없이 새로 불러온다.
  const { rounds, needSync } = mergeRounds([R(1, 90)], pendGet());
  assert(rounds.length === 1 && sameId(rounds[0].id, 1), '서버에 없는 라운드가 되살아나면 안 됨');
  assert(needSync === false, '지운 라운드를 서버에 다시 올리면 안 됨');
});

t('서버에서 본 적 있는 라운드의 옛 수정본은, 다른 기기에서 지워졌으면 되살리지 않는다', () => {
  markSaved(R(921, 93));                         // 이 기기의 옛 수정 대기분
  const { rounds, stale, needSync } = mergeRounds([R(1, 90)], pendGet(), [1, 921]);   // 921 은 전에 서버에 있었음
  assert(rounds.length === 1 && sameId(rounds[0].id, 1), '다른 기기에서 지운 921 이 되살아나면 안 됨');
  assert(stale.length === 1 && sameId(stale[0], 921), '버릴 대기표로 921 을 알려줘야 함');
  assert(needSync === false, '버릴 대기분 때문에 서버에 올릴 필요는 없음');
});

t('서버에 한 번도 안 올라간 새 라운드는 그대로 살린다', () => {
  markSaved(R(700, 89));
  const { rounds, stale } = mergeRounds([R(1, 90)], pendGet(), [1]);
  assert(rounds.some(r => sameId(r.id, 700)) && stale.length === 0, '새 라운드가 사라지면 안 됨');
});

t('대기분이 없으면 서버 값을 그대로 따른다 (정상 동기화)', () => {
  const server = [R(1, 90), R(2, 88)];
  const { rounds, needSync } = mergeRounds(server, pendGet());
  assert(rounds.length === 2, `서버의 2건이 그대로 와야 하는데 ${rounds.length}`);
  assert(needSync === false, '대기분이 없으면 재동기화가 필요 없어야 함');
});

t('서버가 id 를 문자열로 돌려줘도 중복 축적되지 않는다', () => {
  const edited = R(1, 85);
  markSaved(edited);
  const server = [{ ...R(1, 90), id: '1' }];      // 문자열 id
  const { rounds } = mergeRounds(server, pendGet());
  assert(rounds.length === 1, `중복 없이 1건이어야 하는데 ${rounds.length}건 (id 타입 불일치)`);
  assert(rounds[0].score === 85, '로컬 수정이 반영돼야 함');
});

t('삭제 후 다시 저장하면 삭제가 취소된다', () => {
  markDeleted(1);
  markSaved(R(1, 77));                            // 같은 id 를 다시 저장
  const { rounds } = mergeRounds([R(1, 90)], pendGet());
  assert(rounds.length === 1 && rounds[0].score === 77, '다시 저장한 값이 살아있어야 함');
});

console.log('\n[병합] 스코어·퍼팅·GIR·FIR·멀리건·TP 가 보존되는가');

t('병합해도 입력값이 하나도 바뀌지 않는다', () => {
  const mine = R(1, 85, {
    scores: [4,5,3,6,4,4,5,4,3, 5,4,4,6,3,5,4,4,5],
    puttsArr: [2,1,2,3,2,2,1,2,2, 2,2,3,2,1,2,2,2,2],
    girArr: Array(18).fill(true), firArr: Array(18).fill(false),
    mulliArr: [1,0,0,0,0,0,0,0,0, 0,0,0,0,0,0,0,0,1],
    tpArr: [0,0,1,0,0,0,0,0,0, 0,0,0,1,0,0,0,0,0],
  });
  markSaved(mine);
  const { rounds } = mergeRounds([R(1, 90)], pendGet());
  const got = rounds[0];
  ['scores', 'puttsArr', 'girArr', 'firArr', 'mulliArr', 'tpArr', 'holePars'].forEach(k => {
    assert(eq(got[k], mine[k]), `${k} 가 바뀌었습니다`);
  });
  assert(got.score === 85 && got.courseLbl === '레이크+오션', '점수·코스 라벨이 유지돼야 함');
});

console.log('\n[대기목록] 저장이 겹칠 때 변경이 유실되지 않는가');

t('먼저 보낸 저장이 성공해도, 그 뒤 새 변경의 대기표는 남는다', () => {
  const first = R(1, 85);
  markSaved(first);
  const snap = pendGet();                         // 1번 요청이 실어 보낸 대기분
  markSaved(R(2, 91));                            // 요청이 날아간 뒤 생긴 새 변경
  pendResolve(snap);                              // 1번 요청 성공 처리
  const p = pendGet();
  assert(p.edits['2'], '나중에 생긴 변경의 대기표가 지워지면 안 됨');
  assert(!p.edits['1'], '서버에 반영된 변경의 대기표는 지워져야 함');
});

t('보낸 뒤 같은 라운드를 또 고치면 대기표가 유지된다', () => {
  markSaved(R(1, 85));
  const snap = pendGet();
  markSaved(R(1, 80));                            // 전송 후 같은 라운드를 또 수정
  pendResolve(snap);
  const p = pendGet();
  assert(p.edits['1'] && p.edits['1'].score === 80, '최신 수정(80)의 대기표가 남아야 함');
});

t('서버 반영이 확인되면 대기목록이 비워진다', () => {
  markSaved(R(1, 85)); markDeleted(2);
  pendResolve(pendGet());
  const p = pendGet();
  assert(Object.keys(p.edits).length === 0 && p.dels.length === 0, '반영 확인 후엔 대기목록이 비어야 함');
});

console.log('\n[방어] 이상한 입력에도 안 깨지는가');

t('서버 응답에 빈 값·id 없는 항목이 섞여도 걸러낸다', () => {
  const { rounds } = mergeRounds([null, { score: 5 }, R(1, 90)], pendGet());
  assert(rounds.length === 1 && sameId(rounds[0].id, 1), '쓰레기 항목이 걸러져야 함');
});

t('대기목록이 깨져 있어도 서버 값으로 정상 동작한다', () => {
  ctx.localStorage.setItem('og_pending', '{잘못된 JSON');
  const { rounds } = mergeRounds([R(1, 90)], pendGet());
  assert(rounds.length === 1, '깨진 대기목록 때문에 기록이 사라지면 안 됨');
});

console.log('\n[자동저장] 앱이 갑자기 꺼져도 입력이 살아남는가');

t('서버 전송 전에 앱이 꺼져도 입력 중이던 라운드가 복원된다', () => {
  // 자동저장(stashSC)은 대기목록에만 기록하고, 무거운 전체 캐시 쓰기는 미룬다.
  // 그 사이 앱이 꺼지면 캐시엔 없지만 대기목록엔 있다 → 다음 실행에서 되살아나야 한다.
  const playing = R(1000, 41, { isDraft: true, scores: [4,5,3,6,4,4,5,4,3, 0,0,0,0,0,0,0,0,0] });
  markSaved(playing);                              // 자동저장이 한 일(캐시엔 아직 반영 안 됨)
  const { rounds } = mergeRounds([], pendGet());
  assert(rounds.length === 1, '입력 중이던 라운드가 복원돼야 함');
  assert(eq(rounds[0].scores, playing.scores), '홀별 점수가 그대로 살아야 함');
});

t('자동저장 뒤 정식 저장하면 임시저장 딱지가 떨어진다', () => {
  markSaved(R(1000, 41, { isDraft: true }));       // 치는 중(자동저장)
  markSaved(R(1000, 82, { isDraft: false }));      // 저장 버튼(정식 저장)
  const { rounds } = mergeRounds([], pendGet());
  assert(rounds.length === 1, '같은 라운드가 둘로 늘어나면 안 됨');
  assert(rounds[0].isDraft === false && rounds[0].score === 82, '정식 저장 상태로 남아야 함');
});

console.log('\n[유실 방지] 서버가 기록을 잃어버린 것처럼 보이면 이 기기가 지키는가 (10/13 사고)');

t('옛 서버가 목록을 텅 빈 채로 주면, 이 기기에 있던 라운드를 지킨다', () => {
  const local = [R(1, 90), R(2, 88), R(3, 95)];
  const got = lostRounds([], [1, 2, 3], pendGet(), undefined, local);
  assert(eq(got.map(r => r.id), [1, 2, 3]), `3건 모두 지켜야 하는데 [${got.map(r => r.id)}]`);
});

t('옛 서버에서 한 건만 빠진 건 다른 기기 삭제로 본다(되살리지 않음)', () => {
  const got = lostRounds([R(1, 90), R(2, 88)], [1, 2, 921], pendGet(), undefined, [R(1, 90), R(2, 88), R(921, 95)]);
  assert(got.length === 0, '한 건 삭제는 지키지 않음(다른 기기에서 지운 것)');
});

t('새 서버(삭제 표시 알려줌)는 삭제 표시된 건 놓아주고, 설명 없이 사라진 건 한 건이라도 지킨다', () => {
  const local = [R(1, 90), R(2, 88), R(3, 95)];
  assert(lostRounds([R(1, 90), R(3, 95)], [1, 2, 3], pendGet(), [2], local).length === 0, '서버가 지운 2번은 놓아줌');
  const got = lostRounds([R(1, 90), R(3, 95)], [1, 2, 3], pendGet(), [], local);
  assert(eq(got.map(r => r.id), [2]), '설명 없이 사라진 2번은 지킴');
});

t('이 기기에서 지운 라운드는 지키지 않는다', () => {
  markDeleted(2);
  assert(lostRounds([], [1, 2], pendGet(), undefined, [R(1, 90)]).every(r => r.id !== 2), '내가 지운 건 그대로 지워져야 함');
});

console.log('\n[로그아웃·토큰 만료] 못 올린 기록이 지워지지 않고 보관되는가');

t('로그아웃(또는 관리자 PIN 초기화로 튕김)해도 못 올린 기록은 보관됐다가 같은 이름으로 로그인하면 돌아온다', () => {
  pendSwitchUser('장재혁');
  markSaved(R(1, 85)); markDeleted(2);
  pendPark('장재혁');
  assert(Object.keys(pendGet().edits).length === 0, '로그아웃 뒤엔 대기목록이 비어 보여야 함(다른 사람과 안 섞이게)');
  pendSwitchUser('장재혁');
  const p = pendGet();
  assert(p.edits['1'] && p.edits['1'].score === 85 && p.dels.some(d => sameId(d, 2)), '같은 이름으로 들어오면 되찾아야 함');
});

t('다른 사람이 같은 폰으로 로그인해도 앞사람 기록이 섞이지 않고, 앞사람이 돌아오면 되찾는다', () => {
  pendSwitchUser('장재혁'); markSaved(R(1, 85));
  pendPark('장재혁');
  pendSwitchUser('박유림');
  assert(Object.keys(pendGet().edits).length === 0, '박유림에게 장재혁 기록이 보이면 안 됨');
  markSaved(R(9, 99));
  pendSwitchUser('장재혁');                       // (로그아웃 없이 바로 바뀐 경우도) 박유림 것은 박유림 앞으로 보관
  assert(pendGet().edits['1'] && !pendGet().edits['9'], '장재혁은 자기 것만');
  pendSwitchUser('박유림');
  assert(pendGet().edits['9'] && !pendGet().edits['1'], '박유림도 자기 것만 되찾음');
});

t('주인을 모를 때는 아무것도 지우지 않는다', () => {
  markSaved(R(1, 85));
  pendPark('');
  assert(pendGet().edits['1'], '이름 없이 호출돼도 대기목록이 남아야 함');
});

console.log('\n[라벨복구] 뒤바뀐 코스 조합이 스코어를 건드리지 않고 고쳐지는가');

// 베르힐영종: 나인마다 파 구성이 다름 (레이크/오션/스카이)
const LAKE  = [4,5,3,4,4,3,5,4,4];
const OCEAN = [4,3,4,5,4,4,3,5,4];
const SKY   = [5,4,4,3,4,5,4,4,3];
const BERHIL = { id: 'c1', name: '베르힐영종', layouts: [
  { name: '스카이', holes: SKY }, { name: '레이크', holes: LAKE }, { name: '오션', holes: OCEAN } ] };

t('뒤바뀐 라벨(스카이)이 실제 파 구성대로 레이크+오션으로 복구된다', () => {
  const r = R(1, 85, { courseId: 'c1', courseLbl: '스카이+레이크', holePars: [...LAKE, ...OCEAN] });
  delete r.layoutNames;                            // 옛 라운드엔 layoutNames 가 없음
  ctx.A.rounds = [r]; ctx.A.official = [BERHIL];
  const changed = healRoundLabels();
  assert(changed === true, '복구가 일어나야 함');
  assert(r.courseLbl === '레이크+오션', `레이크+오션 이어야 하는데 "${r.courseLbl}"`);
  assert(eq(r.layoutNames, ['레이크', '오션']), 'layoutNames 도 채워져야 함');
  assert(pendGet().edits['1'] && pendGet().edits['1'].courseLbl === '레이크+오션', '교정분이 대기목록에 올라가야 서버에 반영됨');
});

t('복구해도 스코어·퍼팅·GIR·FIR·멀리건·TP·파는 그대로다', () => {
  const r = R(1, 85, { courseId: 'c1', courseLbl: '스카이+레이크', holePars: [...LAKE, ...OCEAN],
    mulliArr: [1,0,0,0,0,0,0,0,0, 0,0,0,0,0,0,0,0,1], tpArr: [0,0,1,0,0,0,0,0,0, 0,0,0,1,0,0,0,0,0] });
  const before = JSON.parse(JSON.stringify(r));
  ctx.A.rounds = [r]; ctx.A.official = [BERHIL];
  healRoundLabels();
  ['score', 'scores', 'puttsArr', 'girArr', 'firArr', 'mulliArr', 'tpArr', 'holePars'].forEach(k => {
    assert(eq(r[k], before[k]), `${k} 가 바뀌었습니다 — 입력값은 절대 건드리면 안 됨`);
  });
});

t('두 나인의 파가 똑같아 구분이 안 되면 건드리지 않는다', () => {
  const SAME = { id: 'c2', name: '같은파CC', layouts: [
    { name: 'A', holes: [4,4,4,4,4,4,4,4,4] }, { name: 'B', holes: [4,4,4,4,4,4,4,4,4] } ] };
  const r = R(1, 85, { courseId: 'c2', courseLbl: 'A+B', holePars: Array(18).fill(4) });
  ctx.A.rounds = [r]; ctx.A.official = [SAME];
  assert(healRoundLabels() === false, '애매하면 추측하지 말고 그대로 둬야 함');
  assert(r.courseLbl === 'A+B', '라벨이 임의로 바뀌면 안 됨');
});

t('이미 올바른 라벨은 그대로 두고 불필요한 저장을 만들지 않는다', () => {
  const r = R(1, 85, { courseId: 'c1', courseLbl: '레이크+오션', layoutNames: ['레이크', '오션'], holePars: [...LAKE, ...OCEAN] });
  ctx.A.rounds = [r]; ctx.A.official = [BERHIL];
  assert(healRoundLabels() === false, '바꿀 게 없으면 false 여야 함(불필요한 서버 저장 방지)');
  assert(Object.keys(pendGet().edits).length === 0, '바꿀 게 없으면 대기목록도 비어 있어야 함');
});

t('공식 목록에 없는 골프장의 라운드는 건드리지 않는다', () => {
  const r = R(1, 85, { courseId: 'zzz', courseName: '없는CC', courseLbl: '어딘가+어딘가' });
  ctx.A.rounds = [r]; ctx.A.official = [BERHIL];
  assert(healRoundLabels() === false, '모르는 코스는 그대로 둬야 함');
});

// ── 두 기기(폰·PC) + 가짜 서버로 실제 저장 흐름(pushRounds)을 돌려본다 ──
// 서버 saveRounds 는 전체 덮어쓰기라, 기기마다 들고 있는 목록이 달라도 서버가 꼬이지 않아야 한다.
let makeServer = function (rounds) {
  const clone = x => JSON.parse(JSON.stringify(x));
  const srv = { rounds: clone(rounds), online: true, blankOnce: false };
  srv.API = {
    getRounds: async () => {
      if (!srv.online) throw new Error('offline');
      if (srv.blankOnce) { srv.blankOnce = false; return { ok: true, rounds: [] }; }   // 옛 서버: 다른 사람 저장 도중(시트 비운 순간) 조회
      return { ok: true, rounds: clone(srv.rounds) };
    },
    saveRounds: async rs => { if (!srv.online) throw new Error('offline'); srv.rounds = clone(rs); return { ok: true }; },
  };
  return srv;
}
// 새 서버(backend/Apps_Script.gs v13)를 가짜 시트 위에서 그대로 돌린다. srv.rounds 는 매번 서버에서 다시 읽은 값.
function makeRealServer(rounds) {
  const { makeBackend } = require('./gas-mock');
  const b = makeBackend(); b.api.login('테스터');
  const srv = { online: true, backend: b };
  if (rounds.length) b.api.post('테스터', { action: 'saveRounds', rounds });
  Object.defineProperty(srv, 'rounds', { get: () => b.api.get('테스터', 'getRounds').rounds });
  srv.API = {
    getRounds: async () => { if (!srv.online) throw new Error('offline'); return b.api.get('테스터', 'getRounds'); },
    saveRounds: async (rs, dels) => { if (!srv.online) throw new Error('offline'); b.tick(); return b.api.post('테스터', { action: 'saveRounds', rounds: rs, dels }); },
  };
  return srv;
}
function makeDevice(srv) {
  const dev = { localStorage: makeStore(), console, JSON, Object, Array, String, Promise, clearTimeout,
    A: { rounds: [], official: [], sc: { eid: null } }, API: srv.API,
    callAPI: async f => { try { return await f(); } catch (e) { return { ok: false, __net: true }; } },
    curPg: () => 'home', renderHome: () => {} };
  vm.createContext(dev);
  vm.runInContext(`const PEND_KEY = 'og_pending';\nconst SEEN_KEY = 'og_seen';\nconst PARK_PREFIX = 'og_park_', PEND_OWNER = 'og_pend_owner';\nlet _syncChain = Promise.resolve();\nlet _delHold = null;\n`
    + [...NAMES, 'saveRoundsCache', 'applyServerRounds', 'queueSync', 'fetchRounds', 'pushRounds', 'delHeld', 'delHoldStart', 'delUndo'].map(extractFn).join('\n'), dev);
  dev.A.sc = { eid: null };
  // loadAll·실시간 동기화의 라운드 부분과 같은 흐름: 서버 목록 + 이 기기 대기분 → 필요하면 곧바로 서버 반영
  dev.open = async () => {
    const f = await dev.fetchRounds();
    if (f.needSync) await dev.pushRounds();
  };
  dev.del = async id => { dev.A.rounds = dev.A.rounds.filter(r => !dev.sameId(r.id, id)); dev.markDeleted(id); return dev.pushRounds(); };
  dev.save = async rd => { dev.markSaved(rd); return dev.pushRounds(); };
  // 되돌리기 있는 삭제(confirmDel 과 같은 흐름): 지우고 5초 대기 → release(시간 끝·앱 가림) 또는 undo
  dev.delHold = id => dev.delHoldStart(id);
  dev.release = () => { vm.runInContext('_delHold = null', dev); return dev.pushRounds(); };
  dev.restart = () => { vm.runInContext('_delHold = null', dev); dev.A.rounds = []; };   // 앱이 꺼졌다 다시 켜짐(메모리만 초기화, 기기 저장소는 그대로)
  dev.ids = () => dev.A.rounds.map(r => r.id).sort((a, b) => a - b);
  return dev;
}
const ids = rs => rs.map(r => r.id).sort((a, b) => a - b);

// ── 진짜 새 서버 1대 + 사람마다 폰 1대 (관리자·사용자 섞임). 토큰·PIN 까지 실제처럼 ──
function makeWorld() {
  const { makeBackend } = require('./gas-mock');
  const b = makeBackend();
  const world = { b, online: {}, devs: {} };
  world.device = (user) => {
    const st = { user, pin: '1234', token: '', loggedIn: false };
    const API = {
      getRounds: async () => { if (!world.online[user]) throw new Error('offline'); return b.raw.get(user, st.token, 'getRounds'); },
      saveRounds: async (rs, dels) => { if (!world.online[user]) throw new Error('offline'); b.tick(); return b.raw.post(user, st.token, { action: 'saveRounds', rounds: rs, dels }); },
    };
    const dev = makeDevice({ API });
    dev.st = st; world.online[user] = true;
    dev.login = async () => {                       // doLogin 과 같은 순서: 토큰 받기 → 보관분 되찾기 → loadAll
      const r = b.raw.login(user, st.pin); if (!r.ok || r.wrongPin) throw new Error('로그인 실패 ' + JSON.stringify(r));
      st.token = r.token; st.loggedIn = true; dev.pendSwitchUser(user); dev.A.rounds = [];
      await dev.sync();
    };
    dev.logoutSilent = () => { dev.pendPark(user); st.loggedIn = false; st.token = ''; dev.A.rounds = []; dev.localStorage.removeItem('og_cache'); };
    dev.sync = async () => {                        // loadAll·syncRounds 와 같은 흐름(인증실패면 logoutSilent)
      if (!st.loggedIn) return;
      const f = await dev.fetchRounds();
      if (f.rr && f.rr.err === '인증실패') { dev.logoutSilent(); return; }
      if (f.needSync) await dev.pushRounds();
    };
    world.devs[user] = dev;
    return dev;
  };
  return world;
}

// 10/13 사고 재현(옛 서버) — 저장 직전 조회가 "0개"를 받아도 지난 기록을 덮지 않아야 한다
const accidentTests = [
  ['옛 서버가 저장 도중 잠깐 0개를 돌려줘도, 오늘 라운드 저장이 지난 기록을 덮지 않는다', async () => {
    const srv = makeServer([R(1, 90), R(2, 88), R(3, 95)]);
    const phone = makeDevice(srv);
    await phone.open();
    srv.blankOnce = true;                              // 동반자 저장과 겹친 순간
    await phone.save(R(4, 98));                        // 오늘 라운드 저장
    assert(eq(ids(srv.rounds), [1, 2, 3, 4]), `지난 기록이 지켜져야 하는데 서버 [${ids(srv.rounds)}]`);
    assert(eq(phone.ids(), [1, 2, 3, 4]), `화면에도 남아야 하는데 [${phone.ids()}]`);
  }],
];

const worldTests = [
  ['관리자가 PIN 을 초기화한 순간 사용자 폰에 못 올린 라운드가 있어도, 새 PIN 으로 들어오면 서버에 올라간다', async () => {
    const w = makeWorld();
    const phone = w.device('장재혁'); await phone.login();
    w.b.api.login('관리자1');
    w.online['장재혁'] = false;
    await phone.save(R(500, 88, { updatedAt: w.b.g.Date.now() }));   // 산속이라 인터넷 끊김
    w.b.api.post('관리자1', { action: 'resetUserPin', target: '장재혁', pin: '9999' });
    w.online['장재혁'] = true;
    await phone.sync();                                              // 인증실패 → 튕김
    assert(!phone.st.loggedIn, '토큰이 풀렸으니 로그아웃돼야 함');
    phone.st.pin = '9999'; await phone.login();
    assert(eq(ids(w.b.raw.get('장재혁', phone.st.token, 'getRounds').rounds), [500]), '보관했던 라운드가 서버에 올라가야 함');
  }],
  ['한 폰을 두 사람이 번갈아 써도 서로의 미동기화 기록이 안 섞이고 안 사라진다', async () => {
    const w = makeWorld();
    const ph = w.device('장재혁'); await ph.login();
    w.online['장재혁'] = false;
    await ph.save(R(1, 90, { updatedAt: w.b.g.Date.now() }));
    ph.logoutSilent();                                               // 로그아웃
    const other = w.device('박유림'); other.localStorage = ph.localStorage;   // 같은 폰(같은 저장소)
    await other.login();
    assert(eq(ids(w.b.api.get('박유림', 'getRounds').rounds), []), '박유림 서버에 장재혁 라운드가 올라가면 안 됨');
    other.logoutSilent();
    w.online['장재혁'] = true; await ph.login();
    assert(eq(ids(w.b.api.get('장재혁', 'getRounds').rounds), [1]), '장재혁이 돌아오면 자기 라운드가 올라가야 함');
  }],
  ['무작위 2,000번: 관리자 2명·사용자 2명이 저장·삭제·오프라인·서버 바쁨·PIN 초기화·로그아웃을 섞어도 의도한 기록이 정확히 남는다', async () => {
    let seed = 4242; const rnd = n => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed % n; };
    const w = makeWorld();
    const users = ['관리자1', '관리자2', '장재혁', '박유림'];
    const model = {}; users.forEach(u => { model[u] = {}; });
    for (const u of users) await w.device(u).login();
    let nextId = 1;
    for (let step = 0; step < 2000; step++) {
      const u = users[rnd(users.length)], dev = w.devs[u], op = rnd(12);
      w.b.tick(1000);
      if (!dev.st.loggedIn) { if (rnd(3) === 0) { w.online[u] = true; await dev.login(); } continue; }
      if (op === 0) w.online[u] = !w.online[u];                                  // 인터넷 끊김/연결
      else if (op <= 4) {                                                       // 새 라운드·수정
        const live = dev.A.rounds.filter(r => r && r.id != null);
        const id = (op === 1 || !live.length) ? nextId++ : live[rnd(live.length)].id;
        const rd = R(id, 70 + rnd(40), { updatedAt: w.b.g.Date.now() });
        dev.A.rounds = dev.A.rounds.filter(r => !dev.sameId(r.id, id)); dev.A.rounds.unshift(rd);
        if (rnd(6) === 0) w.b.setLockHeld(true);                                 // 다른 사람 저장 중이라 서버가 바쁨
        await dev.save(rd); w.b.setLockHeld(false);
        model[u][id] = rd;
      } else if (op === 5) {                                                    // 삭제
        const live = dev.A.rounds; if (!live.length) continue;
        const id = live[rnd(live.length)].id;
        if (rnd(6) === 0) w.b.setLockHeld(true);
        await dev.del(id); w.b.setLockHeld(false);
        delete model[u][id];
      } else if (op === 6 && u.indexOf('관리자') === 0) {                         // 관리자가 누군가의 PIN 초기화
        const target = users[rnd(users.length)], pin = String(1000 + rnd(9000));
        const tok = w.devs[u].st.token;
        const r = w.b.raw.post(u, tok, { action: 'resetUserPin', target, pin });
        if (r.ok) w.devs[target].st.pin = pin;                                   // 관리자가 새 PIN 을 알려줌
      } else if (op === 7) dev.logoutSilent();                                  // 로그아웃
      else await dev.sync();                                                    // 앱 켜기·20초 동기화
    }
    w.b.setLockHeld(false);
    for (let k = 0; k < 3; k++) for (const u of users) {                         // 모두 인터넷 연결 → 로그인 → 동기화
      w.online[u] = true; const d = w.devs[u];
      if (!d.st.loggedIn) await d.login(); else await d.sync();
    }
    for (const u of users) {
      const got = w.b.raw.get(u, w.devs[u].st.token, 'getRounds').rounds;
      const want = Object.keys(model[u]).map(Number).sort((a, c) => a - c);
      assert(eq(ids(got), want), `${u}: 서버 [${ids(got)}] ≠ 기대 [${want}]`);
      got.forEach(g0 => assert(g0.score === model[u][g0.id].score, `${u} 라운드 ${g0.id}: 점수 ${g0.score} ≠ 기대 ${model[u][g0.id].score}`));
    }
  }],
];

const asyncTests = [
  ['폰에서 지운 라운드가 PC 를 켰다 끄거나 폰을 다시 켜도 되살아나지 않는다', async () => {
    const srv = makeServer([R(1, 90), R(921, 95)]);
    const phone = makeDevice(srv), pc = makeDevice(srv);
    await phone.open(); await pc.open();               // 둘 다 921 을 들고 있음(PC 캐시에도 있음)
    await phone.del(921);
    assert(eq(ids(srv.rounds), [1]), `폰 삭제 후 서버엔 1번만 있어야 하는데 [${ids(srv.rounds)}]`);
    await pc.open();                                   // PC 새로고침 / 재로그인
    assert(eq(pc.ids(), [1]), `PC 에도 지워져야 하는데 [${pc.ids()}]`);
    assert(eq(ids(srv.rounds), [1]), `PC 가 지운 라운드를 서버에 다시 올리면 안 되는데 [${ids(srv.rounds)}]`);
    await phone.open();                                // 폰 앱 껐다 켜기
    assert(eq(phone.ids(), [1]), `폰에서 되살아나면 안 되는데 [${phone.ids()}]`);
  }],
  ['옛 목록을 들고 있던 PC 가 저장해도, 폰에서 지운 건 되살리지 않고 폰의 새 라운드는 지우지 않는다', async () => {
    const srv = makeServer([R(1, 90), R(921, 95)]);
    const phone = makeDevice(srv), pc = makeDevice(srv);
    await phone.open(); await pc.open();
    await phone.del(921);
    await phone.save(R(500, 88));                      // 폰에서 새 라운드
    await pc.save(R(1, 84));                           // PC 는 옛 목록(1, 921)인 채로 1번을 수정 저장
    assert(eq(ids(srv.rounds), [1, 500]), `서버는 [1,500] 이어야 하는데 [${ids(srv.rounds)}]`);
    assert(srv.rounds.find(r => r.id === 1).score === 84, 'PC 의 수정이 반영돼야 함');
    assert(eq(pc.ids(), [1, 500]), `PC 화면도 서버와 같아야 하는데 [${pc.ids()}]`);
  }],
  ['오프라인 삭제는 서버를 건드리지 않고 기다렸다가, 연결되면 반영된다', async () => {
    const srv = makeServer([R(1, 90), R(921, 95)]);
    const phone = makeDevice(srv);
    await phone.open();
    srv.online = false;
    const r = await phone.del(921);
    assert(!r.ok, '오프라인이면 실패로 알려야 함');
    assert(eq(ids(srv.rounds), [1, 921]), '서버는 그대로여야 함');
    assert(phone.pendGet().dels.some(d => phone.sameId(d, 921)), '삭제 대기표가 남아야 함');
    srv.online = true;
    await phone.open();                                // 다시 연결되어 앱을 열면 자동 반영
    assert(eq(ids(srv.rounds), [1]), `연결 후 서버에서도 지워져야 하는데 [${ids(srv.rounds)}]`);
    assert(phone.pendGet().dels.length === 0, '반영 후 대기표는 비워져야 함');
  }],
  ['PC 에 옛 수정 대기분이 남아 있어도, 폰에서 지운 라운드는 되살아나지 않는다', async () => {
    const srv = makeServer([R(1, 90), R(921, 95)]);
    const phone = makeDevice(srv), pc = makeDevice(srv);
    await phone.open(); await pc.open();
    srv.online = false;
    await pc.save(R(921, 93));                         // PC 가 오프라인에서 921 을 고쳐 둠(서버엔 못 올라감)
    srv.online = true;
    await phone.del(921);                              // 그 사이 폰에서 921 삭제
    await pc.open();                                   // PC 가 다시 연결됨
    assert(eq(ids(srv.rounds), [1]), `서버에 921 이 되살아나면 안 되는데 [${ids(srv.rounds)}]`);
    assert(eq(pc.ids(), [1]), `PC 화면에서도 사라져야 하는데 [${pc.ids()}]`);
    assert(!pc.pendGet().edits['921'], 'PC 의 옛 수정 대기표는 버려져야 함');
  }],
  ['오프라인에서 새로 만든 라운드는 연결되면 서버에 올라간다(다른 기기 삭제로 오인하지 않음)', async () => {
    const srv = makeServer([R(1, 90)]);
    const pc = makeDevice(srv);
    await pc.open();
    srv.online = false;
    await pc.save(R(700, 89));
    srv.online = true;
    await pc.open();
    assert(eq(ids(srv.rounds), [1, 700]), `새 라운드가 서버에 있어야 하는데 [${ids(srv.rounds)}]`);
  }],
  ['목록 받기와 저장이 겹쳐도 방금 저장한 라운드가 화면에서 사라지지 않는다', async () => {
    const srv = makeServer([R(1, 90)]);
    const pc = makeDevice(srv);
    await pc.open();
    const saving = pc.save(R(800, 87));                // 저장 요청이 날아가는 중에
    const fetching = pc.fetchRounds();                 // 실시간 동기화가 목록을 받음
    await Promise.all([saving, fetching]);
    assert(eq(pc.ids(), [1, 800]), `방금 저장한 800 이 보여야 하는데 [${pc.ids()}]`);
    assert(eq(ids(srv.rounds), [1, 800]), '서버에도 있어야 함');
  }],
];

// ── 라운드 삭제 되돌리기 (v12.66.0): 삭제는 5초 동안 서버에 안 보내고, 그 안에 되돌리면 서버는 삭제를 모른다 ──
const undoTests = [
  ['지우고 5초 안에 되돌리면 서버엔 삭제가 안 가고, 폰·PC 모두에 라운드가 그대로 있다', async () => {
    const srv = makeServer([R(1, 90), R(2, 88)]);
    const phone = makeDevice(srv), pc = makeDevice(srv);
    await phone.open(); await pc.open();
    assert(phone.delHold(2) === true, '되돌리기 대기가 시작돼야 함');
    assert(eq(phone.ids(), [1]), `화면에선 바로 지워져야 하는데 [${phone.ids()}]`);
    await phone.open();                                // 기다리는 사이 실시간 동기화가 돌아도
    assert(eq(phone.ids(), [1]), '대기 중엔 화면에 다시 나타나면 안 됨');
    assert(eq(ids(srv.rounds), [1, 2]), `대기 중엔 서버에 삭제가 가면 안 되는데 서버 [${ids(srv.rounds)}]`);
    assert(phone.delUndo() === true, '되돌리기가 돼야 함');
    assert(eq(phone.ids(), [1, 2]), `되돌리면 바로 보여야 하는데 [${phone.ids()}]`);
    await phone.open(); await pc.open();
    assert(eq(phone.ids(), [1, 2]) && eq(pc.ids(), [1, 2]) && eq(ids(srv.rounds), [1, 2]), `모두 [1,2] 여야 함: 폰 [${phone.ids()}] PC [${pc.ids()}] 서버 [${ids(srv.rounds)}]`);
    assert(!phone.pendGet().dels.length, '대기목록에 삭제 표시가 남으면 안 됨');
  }],
  ['되돌리지 않으면(5초 끝) 삭제가 서버로 가고, PC 에서도 사라지며 되살아나지 않는다', async () => {
    const srv = makeServer([R(1, 90), R(2, 88)]);
    const phone = makeDevice(srv), pc = makeDevice(srv);
    await phone.open(); await pc.open();
    phone.delHold(2);
    await phone.release();
    assert(eq(ids(srv.rounds), [1]), `서버에서 지워져야 하는데 [${ids(srv.rounds)}]`);
    await pc.open(); await pc.save(R(3, 85)); await phone.open();
    assert(eq(pc.ids(), [1, 3]) && eq(phone.ids(), [1, 3]) && eq(ids(srv.rounds), [1, 3]), `2 는 되살아나면 안 됨: 폰 [${phone.ids()}] PC [${pc.ids()}] 서버 [${ids(srv.rounds)}]`);
    assert(phone.delUndo() === false, '확정된 뒤엔 되돌리기가 안 돼야 함');
  }],
  ['기다리는 사이 다른 라운드를 저장해도 그 저장은 서버로 가고, 삭제만 기다린다', async () => {
    const srv = makeServer([R(1, 90), R(2, 88)]);
    const phone = makeDevice(srv); await phone.open();
    phone.delHold(2);
    await phone.save(R(3, 84));
    assert(eq(ids(srv.rounds), [1, 2, 3]), `3 은 올라가고 2 는 남아 있어야 하는데 [${ids(srv.rounds)}]`);
    phone.delUndo(); await phone.open();
    assert(eq(phone.ids(), [1, 2, 3]) && eq(ids(srv.rounds), [1, 2, 3]), `되돌린 뒤 [1,2,3]: 폰 [${phone.ids()}] 서버 [${ids(srv.rounds)}]`);
  }],
  ['기다리는 사이 앱이 꺼지면, 다시 켤 때 삭제가 그대로 서버로 간다(사라진 삭제가 되살아나지 않음)', async () => {
    const srv = makeServer([R(1, 90), R(2, 88)]);
    const phone = makeDevice(srv); await phone.open();
    phone.delHold(2);
    phone.restart(); await phone.open();
    assert(eq(phone.ids(), [1]) && eq(ids(srv.rounds), [1]), `삭제가 진행돼야 함: 폰 [${phone.ids()}] 서버 [${ids(srv.rounds)}]`);
  }],
  ['아직 못 올린 수정본이 있던 라운드를 지웠다 되돌리면 그 수정본까지 살아나 서버에 올라간다', async () => {
    const srv = makeServer([R(1, 90)]);
    const phone = makeDevice(srv); await phone.open();
    srv.online = false;
    await phone.save(R(1, 77)); await phone.save(R(2, 99));   // 오프라인: 1 수정 · 2 신규(서버에 없음)
    phone.A.rounds = [R(2, 99), R(1, 77)];             // 실제 앱(stashSC)처럼 저장 즉시 화면 목록에도 반영
    assert(phone.pendGet().edits[2] && phone.pendGet().edits[1], '두 수정본이 대기목록에 있어야 함');
    phone.delHold(1); phone.delUndo();
    phone.delHold(2); phone.delUndo();
    srv.online = true; await phone.open();
    const s = srv.rounds;
    assert(eq(ids(s), [1, 2]), `1·2 모두 서버에 있어야 하는데 [${ids(s)}]`);
    assert(s.find(r => r.id === 1).score === 77, '수정본(77)이 살아 있어야 함');
  }],
  ['오프라인에서 지우고 되돌리지 않으면, 연결된 뒤 삭제가 서버로 간다', async () => {
    const srv = makeServer([R(1, 90), R(2, 88)]);
    const phone = makeDevice(srv); await phone.open();
    srv.online = false;
    phone.delHold(2); await phone.release();
    assert(eq(ids(srv.rounds), [1, 2]), '오프라인이라 서버는 그대로');
    srv.online = true; await phone.open();
    assert(eq(phone.ids(), [1]) && eq(ids(srv.rounds), [1]), `연결 후 삭제 반영: 폰 [${phone.ids()}] 서버 [${ids(srv.rounds)}]`);
  }],
];
const undoWorldTests = [
  ['되돌리기 대기 중 로그아웃해도 삭제 표시는 보관되고, 다시 로그인하면 서버로 간다', async () => {
    const w = makeWorld();
    const ph = w.device('장재혁'); await ph.login();
    await ph.save(R(1, 90, { updatedAt: w.b.g.Date.now() })); await ph.save(R(2, 88, { updatedAt: w.b.g.Date.now() }));
    ph.delHold(2);
    vm.runInContext('_delHold = null', ph);            // logout 의 delDrop()
    ph.logoutSilent();
    await ph.login();
    assert(eq(ph.ids(), [1]) && eq(ids(w.b.api.get('장재혁', 'getRounds').rounds), [1]), `삭제 반영: 폰 [${ph.ids()}] 서버 [${ids(w.b.api.get('장재혁', 'getRounds').rounds)}]`);
  }],
];

// v12.83.0 — 저장 때 바뀐 라운드만 보내는가(예전엔 자동 저장마다 전체 목록)
const payloadTests = [
  ['저장할 때는 바뀐 라운드와 삭제만 보내고, 서버의 나머지 기록은 그대로 남는다', async () => {
    const srv = makeServer([R(1, 90), R(2, 88), R(3, 95)]);
    const sentLog = []; const orig = srv.API.saveRounds;
    srv.API.saveRounds = async (rs, dels) => { sentLog.push({ ids: rs.map(r => r.id), dels: (dels || []).slice() }); return orig(rs, dels); };
    const phone = makeDevice(srv);
    await phone.open();
    await phone.save(R(2, 80, { updatedAt: srv.backend.g.Date.now() + 1 }));
    assert(sentLog.length === 1 && eq(sentLog[0].ids, [2]), `2번만 보내야 하는데 ${JSON.stringify(sentLog)}`);
    assert(eq(ids(srv.rounds), [1, 2, 3]) && srv.rounds.find(r => r.id === 2).score === 80, `서버 [${ids(srv.rounds)}]`);
    await phone.save(R(4, 99, { updatedAt: srv.backend.g.Date.now() + 2 }));
    assert(eq(sentLog[1].ids, [4]), `새 라운드 4번만 보내야 하는데 ${JSON.stringify(sentLog[1])}`);
    await phone.del(1);
    assert(eq(sentLog[2].ids, []) && eq(sentLog[2].dels, [1]), `삭제만 보내야 하는데 ${JSON.stringify(sentLog[2])}`);
    assert(eq(ids(srv.rounds), [2, 3, 4]), `서버 [${ids(srv.rounds)}]`);
    assert(eq(phone.ids(), [2, 3, 4]), `화면 [${phone.ids()}]`);
  }],
];

(async () => {
  const run = async (list, tag) => {
    for (const [name, fn] of list) {
      try { await fn(); console.log(`  ✅ ${tag}${name}`); pass++; }
      catch (e) { console.log(`  ❌ ${tag}${name}\n     → ${e.message}`); fail++; }
    }
  };
  // v12.83.0 부터 앱은 바뀐 라운드만 보낸다 → "보낸 목록으로 전체 덮어쓰는" 옛 서버(v12 이하)는 API.VERSION 이 달라 통신 자체가 막힌다.
  //   그래서 두 기기 흐름은 진짜 서버(backend/Apps_Script.gs)로만 돌린다. 저장 직전 조회가 0개를 받는 사고 재현은 옛 서버 모형 그대로 유지.
  console.log('\n[두 기기] 서버가 잠깐 0개를 돌려준 사고(10/13) 재현');
  await run(accidentTests, '');
  console.log('\n[두 기기] 폰·PC 가 같은 기록을 보는가 — 진짜 서버(backend/Apps_Script.gs)');
  const realMakeServer = makeServer;
  makeServer = makeRealServer;
  await run(asyncTests, '');
  await run(payloadTests, '');
  makeServer = realMakeServer;
  console.log('\n[여러 사람] 관리자·사용자 + 진짜 새 서버(PIN·토큰 포함)');
  await run(worldTests, '');
  console.log('\n[삭제 되돌리기] 진짜 새 서버(v13+)');
  makeServer = makeRealServer;
  await run(undoTests, '');
  makeServer = realMakeServer;
  await run(undoWorldTests, '');
  console.log(`\n${fail === 0 ? '✅' : '❌'} 통과 ${pass} · 실패 ${fail}\n`);
  process.exit(fail === 0 ? 0 : 1);
})();
