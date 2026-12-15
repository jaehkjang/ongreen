// ============================================================
// tests/trouble.test.js — 🌲 티샷 트러블(v12.80.0) 자동 테스트
//
//  · 저장 안전: buildRound 가 trbArr 를 저장하고, 다시 열 때(openSC) 복원하며,
//    새 라운드를 시작하는 모든 곳에서 trb 를 함께 초기화하는지(옛 라운드 값이 새 라운드로 새지 않게)
//  · 옛 기록(trbArr 없음)은 "트러블 없음"이 아니라 "기록 안 함"으로 빠지는지
//  · troubleStats 의 빈도·비교·회복력·패턴(파4/파5 · 전반/후반) 집계
//  · 멀리건 뒤 트러블(v12.81.0): 첫 티샷 트러블과 따로 저장(trbMulArr)·입력(setTee)·집계(troubleStats.mul)
//
// 실행:  node tests/trouble.test.js      (설치할 것 없음 · 프레임워크 없음)
// ============================================================

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const STAT = fs.readFileSync(path.join(__dirname, '..', 'stat.js'), 'utf8');
const APP = fs.readFileSync(path.join(__dirname, '..', 'app.js'), 'utf8');

function extractFn(src, name) {
  const start = src.indexOf(`function ${name}(`);
  if (start < 0) throw new Error(`function ${name} 이(가) 없습니다`);
  let i = src.indexOf('{', start), depth = 0;
  for (; i < src.length; i++) {
    if (src[i] === '{') depth++;
    else if (src[i] === '}') { depth--; if (depth === 0) return src.slice(start, i + 1); }
  }
  throw new Error(`function ${name} 의 끝을 못 찾았습니다`);
}

const ctx = { console, Math, Array, Object, Date, JSON };
vm.createContext(ctx);
vm.runInContext([
  'function roundPars(r) { return r.holePars; }',
  'const MULL_HZ = 2, MULL_OB = 3;',
  'function renderSC() {} function autoSaveSC() {} function toast() {}',
  extractFn(STAT, 'onRegOf'), extractFn(STAT, 'trbOf'), extractFn(STAT, 'trbMulOf'), extractFn(STAT, 'trbHoleCount'), extractFn(STAT, 'trbCountOf'), extractFn(STAT, 'trbMulCountOf'), extractFn(STAT, 'troubleStats'),
  extractFn(STAT, 'holeCountOf'), extractFn(STAT, 'girCountOf'), extractFn(STAT, 'firCountOf'), extractFn(STAT, 'girPctOf'), extractFn(STAT, 'firPctOf'),
  extractFn(APP, 'getH'), extractFn(APP, 'puttTotal'), extractFn(APP, 'buildRound'), extractFn(APP, 'teeState'), extractFn(APP, 'trbAllowed'), extractFn(APP, 'setTee'), extractFn(APP, 'teePenOf'), extractFn(APP, 'recalcHole'),
  'var A = { sc: {} };',
  'this.setA = v => { A = v; }; this.getA = () => A;',
  'this.troubleStats = troubleStats; this.trbCountOf = trbCountOf; this.trbMulCountOf = trbMulCountOf; this.buildRound = buildRound; this.setTee = setTee;',
].join('\n'), ctx);
const { troubleStats, trbCountOf, trbMulCountOf, buildRound, setTee, setA, getA } = ctx;
// 입력 화면 상태(A.sc) — 파4 18홀, 아무것도 안 고름
function SC(extra) {
  return Object.assign({ course: { id: 1, name: 'A', layouts: [{ name: '동', holes: Array(9).fill(4) }, { name: '서', holes: Array(9).fill(4) }] }, li: [0, 1],
    scores: Array(18).fill(4), putts: Array(18).fill(2), gir: Array(18).fill(true), fir: Array(18).fill(false), mulli: Array(18).fill(0),
    tp: Array(18).fill(0), miss: Array(18).fill(''), teeSel: Array(18).fill(null), xhz: Array(18).fill(0), xob: Array(18).fill(0), ap: Array(18).fill(''),
    trb: Array(18).fill(0), trbM: Array(18).fill(0) }, extra || {});
}

let pass = 0, fail = 0;
function t(name, fn) {
  try { fn(); console.log(`  ✅ ${name}`); pass++; }
  catch (e) { console.log(`  ❌ ${name}\n     → ${e.message}`); fail++; }
}
function assert(cond, msg) { if (!cond) throw new Error(msg || '조건이 거짓입니다'); }

// 18홀 모두 파4 · 페어웨이 · 레귤러온 · 2퍼트 파 · 트러블 없음
function R(extra) {
  const r = { holePars: Array(18).fill(4), scores: Array(18).fill(4), puttsArr: Array(18).fill(2), girArr: Array(18).fill(1),
    firArr: Array(18).fill(1), tpArr: Array(18).fill(0), mulliArr: Array(18).fill(0), missArr: Array(18).fill(''),
    xhzArr: Array(18).fill(0), xobArr: Array(18).fill(0), apArr: [], trbArr: Array(18).fill(0),
    courseName: 'A골프장', layoutNames: ['동', '서'], weather: '☀️ 맑음' };
  return Object.assign(r, extra || {});
}

console.log('\n저장 안전 (트러블 값이 사라지거나 다른 라운드로 새지 않는지)');
t('buildRound 가 trbArr 를 그대로 저장', () => {
  const trb = Array(18).fill(0); trb[2] = 1; trb[15] = 1;
  setA({ sc: { course: { id: 1, name: 'A', layouts: [{ name: '동', holes: Array(9).fill(4) }, { name: '서', holes: Array(9).fill(4) }] }, li: [0, 1],
    scores: Array(18).fill(4), putts: Array(18).fill(2), gir: Array(18).fill(true), fir: Array(18).fill(true), mulli: Array(18).fill(0),
    tp: Array(18).fill(0), miss: Array(18).fill(''), xhz: Array(18).fill(0), xob: Array(18).fill(0), ap: Array(18).fill(''), trb } });
  const r = buildRound(false);
  assert(Array.isArray(r.trbArr) && r.trbArr.length === 18 && r.trbArr[2] === 1 && r.trbArr[15] === 1, JSON.stringify(r.trbArr));
  trb[2] = 0;
  assert(r.trbArr[2] === 1, '저장본은 입력 배열의 복사본이어야 함(나중 수정이 저장본을 바꾸면 안 됨)');
});
t('buildRound 가 멀리건 뒤 트러블(trbMulArr)을 첫 티샷 트러블과 따로 저장 (v12.81.0)', () => {
  const sc = SC(); sc.mulli[4] = 1; sc.trbM[4] = 1; sc.trb[2] = 1;
  setA({ sc });
  const r = buildRound(false);
  assert(r.trbMulArr.length === 18 && r.trbMulArr[4] === 1 && r.trbMulArr[2] === 0, JSON.stringify(r.trbMulArr));
  assert(r.trbArr[2] === 1 && r.trbArr[4] === 0, JSON.stringify(r.trbArr));
  sc.trbM[4] = 0; assert(r.trbMulArr[4] === 1, '저장본은 복사본이어야 함');
});
t('buildRound: A.sc.trb 가 없어도(옛 상태) 0 18칸으로 저장', () => {
  setA({ sc: { course: { id: 1, name: 'A', layouts: [{ name: '동', holes: Array(9).fill(4) }, { name: '서', holes: Array(9).fill(4) }] }, li: [0, 1],
    scores: Array(18).fill(4), putts: Array(18).fill(2), gir: Array(18).fill(true), fir: Array(18).fill(true), mulli: Array(18).fill(0), tp: Array(18).fill(0) } });
  const r = buildRound(false);
  assert(r.trbArr.length === 18 && r.trbArr.every(x => x === 0));
  assert(r.trbMulArr.length === 18 && r.trbMulArr.every(x => x === 0));
});
t('openSC 가 저장된 trbArr 를 복원(다시 저장해도 안 사라짐)', () => {
  const body = extractFn(APP, 'openSC');
  assert(/A\.sc\.trb = \[\.\.\.\(r\.trbArr \|\| Array\(18\)\.fill\(0\)\)\]/.test(body), 'openSC 에 A.sc.trb 복원 줄이 없습니다');
  assert(/A\.sc\.trbM = \[\.\.\.\(r\.trbMulArr \|\| Array\(18\)\.fill\(0\)\)\]/.test(body), 'openSC 에 A.sc.trbM 복원 줄이 없습니다');
});
t('새 라운드를 시작하는 모든 곳에서 홀 입력칸을 resetScHoles 한 곳으로 비움(trb·trbM 포함)', () => {
  // 새 라운드 시작 경로(goSelectCourse · 코스 확정)가 모두 resetScHoles() 를 부르고, 따로 칸을 비우는 줄이 남아 있지 않은지
  assert(/resetScHoles\(\)/.test(extractFn(APP, 'goSelectCourse')), 'goSelectCourse 가 resetScHoles 를 안 부름');
  assert((APP.match(/resetScHoles\(\);/g) || []).length >= 2, '코스 확정 경로가 resetScHoles 를 안 부름');
  assert(!/A\.sc\.scores = Array\(18\)/.test(APP), '홀 칸을 따로 비우는 줄이 남아 있음(누락 위험)');
  // 실제로 돌려서: 직전 라운드 값이 남은 상태 → 전부 빈 값
  const ctx2 = { Array, Object }; vm.createContext(ctx2);
  vm.runInContext(extractFn(APP, 'resetScHoles') + '\nvar A = { sc: {} }; this.A = A; this.reset = resetScHoles;', ctx2);
  const sc = ctx2.A.sc; ['scores', 'og', 'mulli', 'tp', 'xhz', 'xob', 'trb', 'trbM'].forEach(k => { sc[k] = Array(18).fill(1); });
  sc.miss = Array(18).fill('rough'); sc.ap = Array(18).fill('ok'); sc.teeSel = Array(18).fill('ob'); sc.gir = Array(18).fill(true); sc.fir = Array(18).fill(true); sc.putts = Array(18).fill(3);
  ctx2.reset();
  const want = { scores: 0, putts: 2, og: 0, gir: false, fir: false, mulli: 0, tp: 0, teeSel: null, miss: '', xhz: 0, xob: 0, ap: '', trb: 0, trbM: 0 };
  Object.entries(want).forEach(([k, v]) => assert(Array.isArray(sc[k]) && sc[k].length === 18 && sc[k].every(x => x === v), `${k} 가 안 비워짐: ${JSON.stringify(sc[k])}`));
  // buildRound 가 읽는 홀 칸이 모두 비워지는지(칸을 새로 늘리고 여기 빠뜨리면 실패)
  const used = new Set((extractFn(APP, 'buildRound').match(/A\.sc\.(\w+)/g) || []).map(x => x.slice(5)));
  ['course', 'li', 'date', 'wx', 'partner', 'memo', 'eid', 'holeEdits'].forEach(k => used.delete(k));
  used.forEach(k => assert(k in want, `buildRound 가 저장하는 A.sc.${k} 를 resetScHoles 가 안 비움`));
  assert(/sc: \{[\s\S]*?trb: Array\(18\)\.fill\(0\)/.test(APP), '앱 시작 상태(A.sc)에 trb 가 없습니다');
  assert(/sc: \{[\s\S]*?trbM: Array\(18\)\.fill\(0\)/.test(APP), '앱 시작 상태(A.sc)에 trbM 이 없습니다');
});

console.log('\n트러블 판정');
t('파3·해저드·OB·멀리건 홀은 trbArr 가 1이어도 트러블 아님(첫 티샷 기준)', () => {
  const r = R(); r.trbArr = Array(18).fill(1);
  r.holePars[0] = 3; r.tpArr[1] = 1; r.tpArr[2] = 2; r.mulliArr[3] = 1;
  assert(trbCountOf(r) === 14, String(trbCountOf(r)));
});
t('멀리건 뒤 트러블: 멀리건 홀에서만 · 다시 친 샷 해저드·OB·파3 는 아님 · 첫 티샷 트러블과 안 섞임', () => {
  const r = R(); r.trbMulArr = Array(18).fill(1);
  [0, 1, 2, 3].forEach(i => { r.mulliArr[i] = 1; });
  r.tpArr[1] = 2; r.holePars[2] = 3;
  assert(trbMulCountOf(r) === 2, String(trbMulCountOf(r)));   // 0·3번
  assert(trbCountOf(r) === 0, '첫 티샷 트러블은 0');
});
t('입력: 멀리건 없으면 트러블 버튼이 첫 티샷 트러블(trb)을 켜고 끔', () => {
  setA({ sc: SC() }); setTee(0, 'rough'); setTee(0, 'trb');
  const sc = getA().sc; assert(sc.trb[0] === 1 && sc.trbM[0] === 0);
  setTee(0, 'trb'); assert(sc.trb[0] === 0);
});
t('입력: 멀리건을 받으면 같은 버튼이 멀리건 뒤 트러블(trbM)을 따로 켬 (v12.81.0)', () => {
  setA({ sc: SC() }); setTee(0, 'mull'); setTee(0, 'fw'); setTee(0, 'trb');
  const sc = getA().sc; assert(sc.trbM[0] === 1 && sc.trb[0] === 0, JSON.stringify([sc.trb[0], sc.trbM[0]]));
  setTee(0, 'mullob'); assert(sc.trbM[0] === 1, '첫 샷 종류를 골라도 그대로');
});
t('입력: 멀리건을 켜면 첫 티샷 트러블, 끄면 멀리건 뒤 트러블이 지워짐(겹쳐 남지 않게)', () => {
  setA({ sc: SC() }); setTee(0, 'trb'); setTee(0, 'mull');
  const sc = getA().sc; assert(sc.trb[0] === 0, '멀리건 켤 때 trb 지움');
  setTee(0, 'trb'); assert(sc.trbM[0] === 1); setTee(0, 'mull'); assert(sc.trbM[0] === 0 && sc.trb[0] === 0, '멀리건 끌 때 trbM 지움');
});
t('입력: 해저드·OB·파3 에선 트러블을 못 켜고, 해저드·OB 를 고르면 두 트러블 모두 꺼짐', () => {
  setA({ sc: SC() }); setTee(0, 'hazard'); setTee(0, 'trb');
  let sc = getA().sc; assert(sc.trb[0] === 0, '해저드');
  setTee(1, 'trb'); setTee(1, 'ob'); assert(sc.trb[1] === 0, 'OB 고르면 trb 꺼짐');
  setTee(2, 'mull'); setTee(2, 'trb'); setTee(2, 'hazard'); assert(sc.trbM[2] === 0, '해저드 고르면 trbM 꺼짐');
  const sc3 = SC(); sc3.course.layouts[0].holes[3] = 3; setA({ sc: sc3 }); setTee(3, 'trb'); assert(getA().sc.trb[3] === 0, '파3');
});
t('옛 기록(trbArr 없음)은 troubleStats 에서 통째로 빠짐', () => {
  const old = R(); delete old.trbArr;
  const s = troubleStats([old, R()]);
  assert(s.rounds === 1 && s.par45 === 18, JSON.stringify([s.rounds, s.par45]));
  assert(troubleStats([old]).rounds === 0);
});
t('작성 중(isDraft) 라운드는 빠짐', () => {
  assert(troubleStats([R({ isDraft: true })]).rounds === 0);
});

console.log('\ntroubleStats 집계');
const r1 = R();
// 0번: 페어웨이+트러블 → 4온 2퍼트 더블(그린 놓침, 칩 → 2퍼트)
r1.trbArr[0] = 1; r1.scores[0] = 6; r1.girArr[0] = 0;
// 1번: 러프+트러블 → 3온 1퍼트 파(업앤다운 성공)
r1.trbArr[1] = 1; r1.firArr[1] = 0; r1.missArr[1] = 'rough'; r1.scores[1] = 4; r1.puttsArr[1] = 1; r1.girArr[1] = 0;
// 10번(후반): 벙커+트러블 → 티샷 외 OB 1회 → 8타(블로업)
r1.trbArr[10] = 1; r1.firArr[10] = 0; r1.missArr[10] = 'bunker'; r1.scores[10] = 8; r1.girArr[10] = 0; r1.xobArr[10] = 1;
// 5번: 티샷 해저드(일반 홀 비교군에서 빠져야 함)
r1.tpArr[5] = 1; r1.firArr[5] = 0; r1.scores[5] = 5; r1.girArr[5] = 0;
// 6번: 멀리건 + 트러블 표시(옛 입력) → 트러블 아님, 일반 홀에서도 빠짐
r1.mulliArr[6] = 1; r1.trbArr[6] = 1;
const s1 = troubleStats([r1]);
t('빈도: 트러블 3홀 / 파4·5 18홀, 유형 페어웨이1·러프1·벙커1', () => {
  assert(s1.trb === 3 && s1.par45 === 18, JSON.stringify([s1.trb, s1.par45]));
  assert(s1.type.fw === 1 && s1.type.rough === 1 && s1.type.bunker === 1 && s1.type.unsel === 0, JSON.stringify(s1.type));
});
t('실질 FIR = 페어웨이에서 트러블 뺀 것', () => {
  // 페어웨이(첫 샷 기준): 18 − 러프·벙커·해저드 3 − 멀리건 1 = 14, 그중 트러블 1 → 13
  assert(s1.fwHit === 14 && s1.fwReal === 13, JSON.stringify([s1.fwHit, s1.fwReal]));
});
t('비교군: 트러블 3홀 vs 일반 13홀(해저드·멀리건 홀 제외)', () => {
  assert(s1.T.n === 3 && s1.N.n === 13, JSON.stringify([s1.T.n, s1.N.n]));
  assert(s1.T.vs === 2 + 0 + 4 && s1.N.vs === 0, JSON.stringify([s1.T.vs, s1.N.vs]));
  assert(s1.T.gir === 0 && s1.N.gir === 13);
});
t('회복력: 파세이브1 · 보기이하1 · 블로업1 · 2차사고1 · 업앤다운 1/3', () => {
  const v = s1.sv;
  assert(v.par === 1 && v.bogey === 1 && v.blow === 1 && v.xpen === 1 && v.miss === 3 && v.upd === 1, JSON.stringify(v));
});
t('패턴: 전반 2/9 · 후반 1/9 · 파4 3/18 · 파5 0/0', () => {
  assert(s1.half[0].t === 2 && s1.half[0].n === 9 && s1.half[1].t === 1 && s1.half[1].n === 9, JSON.stringify(s1.half));
  assert(s1.byPar[4].t === 3 && s1.byPar[4].n === 18 && s1.byPar[5].n === 0, JSON.stringify(s1.byPar));
});
t('패턴: 파5 트러블은 파5 칸으로, 파3 는 분모에서도 빠짐', () => {
  const r = R(); r.holePars[2] = 5; r.scores[2] = 5; r.trbArr[2] = 1; r.holePars[3] = 3; r.scores[3] = 3;
  const s = troubleStats([r]);
  assert(s.byPar[5].n === 1 && s.byPar[5].t === 1 && s.byPar[4].n === 16 && s.par45 === 17, JSON.stringify([s.byPar, s.par45]));
});

t('멀리건 뒤 트러블 집계: 멀리건 홀 수 · 트러블 수 · 트러블/아님 비교(다시 친 샷 해저드·OB 제외)', () => {
  const r = R(); r.trbMulArr = Array(18).fill(0);
  r.mulliArr[0] = 1; r.trbMulArr[0] = 1; r.scores[0] = 6; r.girArr[0] = 0;   // 트러블 · 더블
  r.mulliArr[1] = 3; r.scores[1] = 5;                                         // 트러블 아님 · 보기
  r.mulliArr[2] = 2; r.tpArr[2] = 1; r.scores[2] = 6; r.girArr[2] = 0;        // 다시 친 샷 해저드 → 비교에서 빠짐
  r.trbArr[0] = 1;                                                            // 멀리건 홀의 첫 티샷 트러블 표시는 무시
  const s = troubleStats([r]);
  assert(s.mul.rounds === 1 && s.mul.n === 3 && s.mul.t === 1, JSON.stringify(s.mul));
  assert(s.mul.T.n === 1 && s.mul.T.vs === 2 && s.mul.N.n === 1 && s.mul.N.vs === 1, JSON.stringify([s.mul.T, s.mul.N]));
  assert(s.trb === 0, '첫 티샷 트러블에 섞이지 않음');
});
t('멀리건 뒤 트러블: trbMulArr 없는 라운드(v12.80)는 멀리건 집계에서 빠짐', () => {
  const r = R(); r.mulliArr[0] = 1;
  const s = troubleStats([r]);
  assert(s.rounds === 1 && s.mul.rounds === 0 && s.mul.n === 0, JSON.stringify(s.mul));
});

// ── 엑셀(CSV) 내보내기(v12.83.0): 필요한 값만 — 안 친 홀 빈칸 · 표 합계와 겹치는 요약 없음 · 한 번도 없던 항목 줄 없음 ──
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);
console.log('\n[내보내기] 엑셀(CSV)에 필요한 값만 나가는가');
function exportCSV(rounds) {
  const ex = { console, Math, Array, Object, Date, JSON, String, out: null };
  vm.createContext(ex);
  vm.runInContext([
    'function roundPars(r) { return r.holePars; }', 'const MULL_HZ = 2, MULL_OB = 3;', 'function toast() {}',
    'function vsL(v) { return v > 0 ? "+" + v : v === 0 ? "E" : String(v); }',
    extractFn(STAT, 'onRegOf'), extractFn(STAT, 'trbOf'), extractFn(STAT, 'trbMulOf'), extractFn(STAT, 'trbHoleCount'), extractFn(STAT, 'trbCountOf'), extractFn(STAT, 'trbMulCountOf'),
    extractFn(STAT, 'holeCountOf'), extractFn(STAT, 'girCountOf'), extractFn(STAT, 'firCountOf'), extractFn(STAT, 'girPctOf'), extractFn(STAT, 'firPctOf'),
    extractFn(APP, 'todayYMD'), extractFn(APP, 'puttTotal'), extractFn(APP, 'csvCell'), extractFn(APP, 'exportScorecards'),
    'function downloadCSV(text) { out = text; }',
  ].join('\n'), ex);
  ex.A = { u: '테스터', rounds };
  ex.exportScorecards();
  return ex.out.replace(/^﻿/, '').split('\r\n').map(l => l.split(','));
}
t('안 친 홀은 빈칸(퍼팅 기본값 2 가 새지 않음) · 퍼팅 합계는 친 홀만', () => {
  const P = [4, 3, 5, 4, 4, 3, 4, 5, 4, 4, 3, 5, 4, 4, 3, 4, 5, 4];
  const r = { id: 1, date: '2026.12.01', courseName: 'A', score: 36, vs: 0, par: 72, holePars: P,
    scores: [...P.slice(0, 9), ...Array(9).fill(0)], puttsArr: Array(18).fill(2), girArr: Array(18).fill(false), firArr: Array(18).fill(false),
    mulliArr: Array(18).fill(0), tpArr: Array(18).fill(0), trbArr: Array(18).fill(0), trbMulArr: Array(18).fill(0), putts: 18 };
  const rows = exportCSV([r]);
  const row = nm => rows.find(x => x[0] === nm);
  assert(eq(row('퍼팅').slice(10, 19), Array(9).fill('')) && row('퍼팅')[19] === '18', `퍼팅 ${row('퍼팅')}`);
  assert(eq(row('스코어').slice(10, 19), Array(9).fill('')), `스코어 ${row('스코어')}`);
  assert(eq(row('파').slice(1, 19), P.map(String)), '파는 18홀 모두(코스 구성)');
  ['총타수', '총퍼팅'].forEach(nm => assert(!rows.some(x => x.includes(nm)), `${nm} 요약은 표 합계와 겹쳐서 뺌`));
  ['멀리건', '티샷 해저드·OB', '티샷 트러블', '멀리건 뒤 트러블'].forEach(nm => assert(!row(nm), `한 번도 없던 ${nm} 줄은 뺌`));
  const sum = rows.find(x => x[0] === '오버파');
  assert(sum && sum[1] === 'E' && sum[2] === 'FIR(%)' && sum[4] === 'GIR(%)', `요약 ${sum}`);
});
t('있었던 항목(멀리건·OB·트러블)은 줄과 합계가 나온다', () => {
  const r = { id: 2, date: '2026.12.02', courseName: 'A', score: 80, vs: 8, par: 72, holePars: Array(18).fill(4),
    scores: Array(18).fill(5), puttsArr: Array(18).fill(2), girArr: Array(18).fill(false), firArr: Array(18).fill(false),
    mulliArr: [1, ...Array(17).fill(0)], tpArr: [0, 2, ...Array(16).fill(0)], trbArr: [0, 0, 1, ...Array(15).fill(0)], trbMulArr: [1, ...Array(17).fill(0)] };
  const rows = exportCSV([r]);
  const row = nm => rows.find(x => x[0] === nm);
  assert(row('멀리건') && row('멀리건')[19] === '1', `멀리건 ${row('멀리건')}`);
  assert(row('티샷 해저드·OB') && row('티샷 해저드·OB')[2] === 'OB' && row('티샷 해저드·OB')[19] === '1', `${row('티샷 해저드·OB')}`);
  assert(row('티샷 트러블') && row('티샷 트러블')[19] === '1', `${row('티샷 트러블')}`);
  assert(row('멀리건 뒤 트러블') && row('멀리건 뒤 트러블')[19] === '1', `${row('멀리건 뒤 트러블')}`);
});
console.log(`\n결과: ${pass}개 통과 · ${fail}개 실패`);
process.exit(fail ? 1 : 0);
