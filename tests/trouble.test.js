// ============================================================
// tests/trouble.test.js — 🌲 티샷 트러블(v12.80.0) 자동 테스트
//
//  · 저장 안전: buildRound 가 trbArr 를 저장하고, 다시 열 때(openSC) 복원하며,
//    새 라운드를 시작하는 모든 곳에서 trb 를 함께 초기화하는지(옛 라운드 값이 새 라운드로 새지 않게)
//  · 옛 기록(trbArr 없음)은 "트러블 없음"이 아니라 "기록 안 함"으로 빠지는지
//  · troubleStats 의 빈도·비교·회복력·패턴(파4/파5 · 전반/후반) 집계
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
  extractFn(STAT, 'onRegOf'), extractFn(STAT, 'trbOf'), extractFn(STAT, 'trbCountOf'), extractFn(STAT, 'troubleStats'),
  extractFn(APP, 'getH'), extractFn(APP, 'puttTotal'), extractFn(APP, 'buildRound'),
  'var A = { sc: {} };',
  'this.setA = v => { A = v; };',
  'this.troubleStats = troubleStats; this.trbCountOf = trbCountOf; this.buildRound = buildRound;',
].join('\n'), ctx);
const { troubleStats, trbCountOf, buildRound, setA } = ctx;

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
t('buildRound: A.sc.trb 가 없어도(옛 상태) 0 18칸으로 저장', () => {
  setA({ sc: { course: { id: 1, name: 'A', layouts: [{ name: '동', holes: Array(9).fill(4) }, { name: '서', holes: Array(9).fill(4) }] }, li: [0, 1],
    scores: Array(18).fill(4), putts: Array(18).fill(2), gir: Array(18).fill(true), fir: Array(18).fill(true), mulli: Array(18).fill(0), tp: Array(18).fill(0) } });
  const r = buildRound(false);
  assert(r.trbArr.length === 18 && r.trbArr.every(x => x === 0));
});
t('openSC 가 저장된 trbArr 를 복원(다시 저장해도 안 사라짐)', () => {
  const body = extractFn(APP, 'openSC');
  assert(/A\.sc\.trb = \[\.\.\.\(r\.trbArr \|\| Array\(18\)\.fill\(0\)\)\]/.test(body), 'openSC 에 A.sc.trb 복원 줄이 없습니다');
});
t('새 라운드를 시작하는 모든 곳에서 trb 도 초기화', () => {
  const missResets = (APP.match(/A\.sc\.miss = Array\(18\)\.fill\(''\)/g) || []).length;
  const trbResets = (APP.match(/A\.sc\.trb = Array\(18\)\.fill\(0\)/g) || []).length;
  assert(missResets > 0 && trbResets === missResets, `miss 초기화 ${missResets}곳 · trb 초기화 ${trbResets}곳`);
  assert(/sc: \{[\s\S]*?trb: Array\(18\)\.fill\(0\)/.test(APP), '앱 시작 상태(A.sc)에 trb 가 없습니다');
});

console.log('\n트러블 판정');
t('파3·해저드·OB·멀리건 홀은 trbArr 가 1이어도 트러블 아님(첫 티샷 기준)', () => {
  const r = R(); r.trbArr = Array(18).fill(1);
  r.holePars[0] = 3; r.tpArr[1] = 1; r.tpArr[2] = 2; r.mulliArr[3] = 1;
  assert(trbCountOf(r) === 14, String(trbCountOf(r)));
});
t('입력 화면도 같은 기준: 멀리건·해저드·OB·파3 에선 트러블을 못 켜고, 멀리건을 켜면 트러블이 꺼짐', () => {
  const body = extractFn(APP, 'setTee');
  assert(/if \(getH\(\)\[i\] === 3 \|\| A\.sc\.mulli\[i\]\) return;/.test(body), 'setTee 트러블: 파3·멀리건 막기 없음');
  assert(/ts === 'hazard' \|\| ts === 'ob'\) return;/.test(body), 'setTee 트러블: 해저드·OB 막기 없음');
  assert(/if \(A\.sc\.mulli\[i\] && A\.sc\.trb\) A\.sc\.trb\[i\] = 0;/.test(body), '멀리건 켤 때 트러블 끄기 없음');
  assert(/\(next === 'hazard' \|\| next === 'ob'\) && A\.sc\.trb\) A\.sc\.trb\[i\] = 0;/.test(body), '해저드·OB 고를 때 트러블 끄기 없음');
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

console.log(`\n결과: ${pass}개 통과 · ${fail}개 실패`);
process.exit(fail ? 1 : 0);
