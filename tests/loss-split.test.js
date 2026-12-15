// ============================================================
// tests/loss-split.test.js — 구간별 손실타수(analyze, stat.js) 자동 테스트
//
// 홀마다 (스코어 − 파)를 드라이버·아이언·숏게임·퍼팅에 겹치지 않게 나누는지 검사합니다.
//  · 네 구간 합 = 라운드 오버파
//  · 해저드·OB 드라이버 손실은 벌타 그대로(1타·2타) — 본인 기록으로 추정하지 않음
//  · 벌타 때문에만 그린을 놓친 홀은 칩 1타를 빼지 않음(아이언이 "이득"처럼 나오던 문제, v12.70.1)
//
// 실행:  node tests/loss-split.test.js      (설치할 것 없음 · 프레임워크 없음)
// ============================================================

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const SRC = fs.readFileSync(path.join(__dirname, '..', 'stat.js'), 'utf8');
const APP = fs.readFileSync(path.join(__dirname, '..', 'app.js'), 'utf8');

function grab(src, head, endTok) {
  const start = src.indexOf(head);
  if (start < 0) throw new Error(`${head} 를 못 찾았습니다`);
  return src.slice(start, src.indexOf(endTok, start) + endTok.length);
}
function extractFn(name) {
  const start = SRC.indexOf(`function ${name}(`);
  if (start < 0) throw new Error(`stat.js 에 function ${name} 이(가) 없습니다`);
  let i = SRC.indexOf('{', start), depth = 0;
  for (; i < SRC.length; i++) {
    if (SRC[i] === '{') depth++;
    else if (SRC[i] === '}') { depth--; if (depth === 0) return SRC.slice(start, i + 1); }
  }
  throw new Error(`function ${name} 의 끝을 못 찾았습니다`);
}

const ctx = { console, Math, Array, Object };
vm.createContext(ctx);
vm.runInContext([
  'function roundPars(r) { return r.holePars; }',
  grab(APP, 'const AP_OPTS =', '];'), grab(APP, 'const AP_NEAR =', '];'),
  grab(SRC, 'const MULL_HZ =', ';'), grab(SRC, 'const DRIVE_CATS =', '];'), grab(SRC, 'const DRIVE_K =', ';'),
  extractFn('onRegOf'), extractFn('trbOf'), extractFn('teeCatOf'), extractFn('analyze'),
  extractFn('holeCountOf'), extractFn('girCountOf'), extractFn('firCountOf'), extractFn('girPctOf'), extractFn('firPctOf'),
  'this.analyze = analyze; this.firPctOf = firPctOf; this.girPctOf = girPctOf; this.firCountOf = firCountOf;',
].join('\n'), ctx);
const { analyze, firPctOf, girPctOf, firCountOf } = ctx;

let pass = 0, fail = 0;
function t(name, fn) {
  try { fn(); console.log(`  ✅ ${name}`); pass++; }
  catch (e) { console.log(`  ❌ ${name}\n     → ${e.message}`); fail++; }
}
function assert(cond, msg) { if (!cond) throw new Error(msg || '조건이 거짓입니다'); }
const near = (a, b) => Math.abs(a - b) < 1e-9;
const sum4 = a => a.driveLossRound + a.ironLossRound + a.shortLossRound + a.puttLossRound;

// 18홀 모두 파4 · 페어웨이 · 레귤러온 · 2퍼트 파인 라운드에서 0번 홀만 바꾼다
function R(h) {
  const r = { holePars: Array(18).fill(4), scores: Array(18).fill(4), puttsArr: Array(18).fill(2), girArr: Array(18).fill(1),
    firArr: Array(18).fill(1), tpArr: Array(18).fill(0), mulliArr: Array(18).fill(0), missArr: Array(18).fill(''),
    xhzArr: Array(18).fill(0), xobArr: Array(18).fill(0), apArr: [], trbArr: Array(18).fill(0) };
  Object.entries(h).forEach(([k, v]) => { r[k][0] = v; });
  return r;
}

console.log('\n구간별 손실타수 (analyze)');
t('전부 파 → 네 구간 모두 0', () => {
  const a = analyze([R({})]);
  assert(near(sum4(a), 0) && near(a.ironLossRound, 0), JSON.stringify([a.driveLossRound, a.ironLossRound]));
});
t('파4 티샷 해저드 → 3온 2퍼트 보기 → 드라이버 +1 · 아이언 0 · 숏게임 0 · 퍼팅 0', () => {
  const a = analyze([R({ scores: 5, girArr: 0, firArr: 0, tpArr: 1 })]);
  assert(near(a.driveLossRound, 1) && near(a.ironLossRound, 0) && near(a.shortLossRound, 0) && near(a.puttLossRound, 0),
    JSON.stringify([a.driveLossRound, a.ironLossRound, a.shortLossRound, a.puttLossRound]));
});
t('파4 티샷 OB → 4온 3퍼트 트리플 → 드라이버 +2 · 아이언 0 · 퍼팅 +1', () => {
  const a = analyze([R({ scores: 7, puttsArr: 3, girArr: 0, firArr: 0, tpArr: 2 })]);
  assert(near(a.driveLossRound, 2) && near(a.ironLossRound, 0) && near(a.puttLossRound, 1) && near(a.shortLossRound, 0),
    JSON.stringify([a.driveLossRound, a.ironLossRound, a.shortLossRound, a.puttLossRound]));
});
t('파4 티샷 해저드 → 4온(칩 온) 1퍼트 보기 → 드라이버 +1 · 아이언 0 · 숏게임 0', () => {
  const a = analyze([R({ scores: 5, puttsArr: 1, girArr: 0, firArr: 0, tpArr: 1 })]);
  assert(near(a.driveLossRound, 1) && near(a.ironLossRound, 0) && near(a.shortLossRound, 0),
    JSON.stringify([a.driveLossRound, a.ironLossRound, a.shortLossRound]));
});
t('해저드·OB 1회당 손실은 기록과 상관없이 1타·2타 고정', () => {
  const a = analyze([R({ scores: 9, puttsArr: 2, girArr: 0, firArr: 0, tpArr: 1 })]);
  const hz = a.driveCats.find(c => c.k === 'hazard');
  assert(hz.cost === 1 && hz.exact && !hz.approx, JSON.stringify(hz));
  assert(near(a.driveLossRound, 1) && near(a.ironLossRound, 3), JSON.stringify([a.driveLossRound, a.ironLossRound]));
});
t('멀리건 뒤 다시 친 샷 OB → 4온 2퍼트 → 일반 OB 와 같게 드라이버 +2 · 아이언 0', () => {
  for (const m of [1, 2, 3]) {   // 첫 샷 종류(모름·해저드·OB)와 상관없이
    const a = analyze([R({ scores: 6, girArr: 0, firArr: 0, tpArr: 2, mulliArr: m })]);
    assert(near(a.driveLossRound, 2) && near(a.ironLossRound, 0), JSON.stringify([m, a.driveLossRound, a.ironLossRound]));
  }
});
t('멀리건 첫 샷 종류 집계(모름·해저드·OB)', () => {
  const r = R({ mulliArr: 3 }); r.mulliArr[1] = 2; r.mulliArr[2] = 1; r.mulliArr[3] = 3;
  const a = analyze([r]);
  assert(a.mullCount === 4 && a.mulFirst.ob === 2 && a.mulFirst.hz === 1 && a.mulFirst.unk === 1, JSON.stringify(a.mulFirst));
});
t('② 파3 티샷 해저드 → 아이언에 남고, 아이언 벌타 분해에 잡힘', () => {
  const r = R({ scores: 5, girArr: 0, tpArr: 1 }); r.holePars[0] = 3;   // 파3 해저드 → 3온 2퍼트
  const a = analyze([r]);
  assert(near(a.driveLossRound, 0) && near(a.ironLossRound, 1) && near(a.ironPenaltyLossRound, 1) && a.ironPenHoles === 1,
    JSON.stringify([a.driveLossRound, a.ironLossRound, a.ironPenaltyLossRound, a.ironPenHoles]));
});
t('④ 벌타 때문에만 늦은 홀(파4 해저드 → 3온 1퍼트 파)은 업앤다운·거리별 표에서 빠짐', () => {
  const a = analyze([R({ scores: 4, puttsArr: 1, girArr: 0, firArr: 0, tpArr: 1, apArr: 's5' })]);
  assert(a.missGreen === 0 && a.scrPct === null && a.apN === 0, JSON.stringify([a.missGreen, a.scrPct, a.apN]));
});
t('④ 칩을 친 홀(페어웨이 → 3온 1퍼트)은 업앤다운에 그대로', () => {
  const a = analyze([R({ scores: 4, puttsArr: 1, girArr: 0 })]);
  assert(a.missGreen === 1 && a.scrPct === 100, JSON.stringify([a.missGreen, a.scrPct]));
});
t('⑤ 파4 세컨샷 홀인(이글) → 아이언 −2 · 퍼팅 0', () => {
  const a = analyze([R({ scores: 2, puttsArr: 0 })]);
  assert(near(a.ironLossRound, -2) && near(a.puttLossRound, 0), JSON.stringify([a.ironLossRound, a.puttLossRound]));
});
t('⑤ 파3 홀인원 → 아이언 −2', () => {
  const r = R({ scores: 1, puttsArr: 0 }); r.holePars[0] = 3;
  const a = analyze([r]);
  assert(near(a.ironLossRound, -2) && near(a.puttLossRound, 0), JSON.stringify([a.ironLossRound, a.puttLossRound]));
});
t('⑤ 1온 1퍼트 이글은 그대로(아이언 −1 · 퍼팅 −1)', () => {
  const a = analyze([R({ scores: 2, puttsArr: 1 })]);
  assert(near(a.ironLossRound, -1) && near(a.puttLossRound, -1), JSON.stringify([a.ironLossRound, a.puttLossRound]));
});
t('⑥ 옛 기록(missArr 없음)의 티샷 미스는 러프로 드라이버 계산에 들어감', () => {
  const r = R({ scores: 5, girArr: 0, firArr: 0 }); delete r.missArr;
  const a = analyze([r]);
  const rough = a.driveCats.find(c => c.k === 'rough');
  assert(rough.n === 1 && a.driveKnown === 18, JSON.stringify([rough.n, a.driveKnown]));
  assert(a.roughCount === 0, '티샷 안정성의 러프 개수는 그대로(구분 불가)');
});
t('⑥ 새 기록에서 결과를 안 고른 티샷은 그대로 제외', () => {
  const a = analyze([R({ scores: 5, girArr: 0, firArr: 0 })]);
  assert(a.driveCats.find(c => c.k === 'rough').n === 0 && a.driveKnown === 17);
});
t('티샷 안정성: 결과를 안 고른 홀은 안전 미스가 아니라 미선택으로 센다 (v12.76.0)', () => {
  const r = R({ firArr: 0 });                                         // 파4 · 아무것도 안 고름
  r.firArr[1] = 0; r.missArr[1] = 'rough';                            // 러프 고름
  r.firArr[2] = 0; r.missArr[2] = 'bunker';                           // 벙커 고름
  r.holePars[3] = 3; r.scores[3] = 4; r.girArr[3] = 0; r.firArr[3] = 0;   // 파3 그린 놓침 · 러프·벙커 안 고름
  r.holePars[4] = 3; r.scores[4] = 3; r.girArr[4] = 1; r.firArr[4] = 0;   // 파3 온그린(칩 없어도 GIR 이면 성공)
  const a = analyze([r]);
  assert(a.safeMissCount === 2 && a.roughCount === 1 && a.bunkerCount === 1, `안전 미스 2(러프1·벙커1): ${a.safeMissCount}/${a.roughCount}/${a.bunkerCount}`);
  assert(a.teeUnsel === 2, `미선택 2홀: ${a.teeUnsel}`);
  assert(a.fwCount === 14, `성공 14홀(파4 페어웨이 13 + 파3 온그린 1): ${a.fwCount}`);
});

t('티샷 안정성: 옛 기록(missArr 없음)의 미스는 지금처럼 안전 미스(미상)', () => {
  const r = R({ firArr: 0 }); delete r.missArr;
  const a = analyze([r]);
  assert(a.safeMissCount === 1 && a.teeUnsel === 0, `옛 기록: 안전 미스 ${a.safeMissCount} · 미선택 ${a.teeUnsel}`);
});

t('그린 미스 후 칩 온 2퍼트(페어웨이) → 아이언 0 · 숏게임 +1 (기존 규칙 유지)', () => {
  const a = analyze([R({ scores: 5, girArr: 0 })]);
  assert(near(a.ironLossRound, 0) && near(a.shortLossRound, 1), JSON.stringify([a.ironLossRound, a.shortLossRound]));
});
t('🌲 트러블(러프+트러블) 홀은 러프가 아니라 트러블 칸으로 (v12.80.0)', () => {
  const a = analyze([R({ scores: 5, girArr: 0, firArr: 0, missArr: 'rough', trbArr: 1 })]);
  const c = k => a.driveCats.find(x => x.k === k);
  assert(c('trb').n === 1 && c('rough').n === 0 && a.driveKnown === 18, JSON.stringify([c('trb').n, c('rough').n, a.driveKnown]));
  assert(a.roughCount === 1, '티샷 안정성의 러프 개수는 그대로');
});
t('🌲 페어웨이+트러블 홀은 페어웨이 기준(fw)에서 빠지고 FIR 은 그대로', () => {
  const a = analyze([R({ scores: 5, girArr: 0, trbArr: 1 })]);
  assert(a.driveCats.find(x => x.k === 'trb').n === 1 && a.fwN === 17 && a.fwHit === 18, JSON.stringify([a.fwN, a.fwHit]));
});
t('🌲 해저드·OB·멀리건·파3 이 우선(트러블 표시는 무시)', () => {
  for (const h of [{ tpArr: 1 }, { tpArr: 2 }, { mulliArr: 1 }]) {
    const a = analyze([R(Object.assign({ scores: 6, girArr: 0, firArr: 0, trbArr: 1 }, h))]);
    assert(a.driveCats.find(x => x.k === 'trb').n === 0, JSON.stringify(h));
  }
  const r = R({ scores: 4, girArr: 0, trbArr: 1 }); r.holePars[0] = 3;
  assert(analyze([r]).driveCats.find(x => x.k === 'trb').n === 0, '파3');
});
t('🌲 트러블이 섞여도 네 구간 합 = 라운드 오버파', () => {
  for (let s = 3; s <= 10; s++) for (let putt = 0; putt <= 3 && putt < s; putt++) for (const miss of ['', 'rough', 'bunker']) {
    const r = R({ scores: s, puttsArr: putt, girArr: s - putt <= 2 ? 1 : 0, firArr: miss ? 0 : 1, missArr: miss, trbArr: 1 });
    r.trbArr[1] = 1; r.scores[1] = 6; r.girArr[1] = 0;
    const a = analyze([r]);
    if (!near(sum4(a), s - 4 + 2)) throw new Error(`s${s} putt${putt} ${miss}: 합 ${sum4(a)}`);
  }
});
t('여러 조합에서 네 구간 합 = 라운드 오버파', () => {
  let n = 0;
  for (const par of [3, 4, 5]) for (let s = 2; s <= par + 5; s++) for (let putt = 0; putt <= 4 && putt < s; putt++)
    for (const tp of [0, 1, 2]) for (const xo of [0, 1]) for (const xh of [0, 1]) for (const miss of ['', 'rough']) {
      const og = s - putt, gir = og <= par - 2 ? 1 : 0;
      const r = R({ scores: s, puttsArr: putt, girArr: gir, firArr: miss ? 0 : 1, missArr: miss, tpArr: tp, xobArr: xo, xhzArr: xh });
      r.holePars[0] = par;
      const a = analyze([r]);
      if (!near(sum4(a), s - par)) throw new Error(`par${par} s${s} putt${putt} tp${tp} xo${xo} xh${xh} ${miss}: 합 ${sum4(a)} ≠ ${s - par}`);
      n++;
    }
  assert(n > 300);
});

console.log('\n라운드 FIR·GIR(%) 가 통계 화면(analyze)과 같은 기준인지 (v12.82.1)');
// 파3 4개 · 파5 4개 · 파4 10개 코스. 화면 곳곳(홈 카드·상세·추세·트로피·공유·내보내기)이 firPctOf/girPctOf 를 쓴다.
function course18() { const p = [4, 3, 5, 4, 4, 3, 5, 4, 4, 4, 3, 5, 4, 4, 3, 5, 4, 4]; return p; }
t('파3 는 FIR 분모에서 빠짐 — 파4·5 14홀 중 페어웨이 7홀 = 50% (예전 저장식은 7/18 = 39%)', () => {
  const r = R({}); r.holePars = course18(); r.scores = r.holePars.slice(); r.firArr = r.holePars.map((p, i) => p > 3 && i % 2 === 0 ? 1 : 0);
  const a = analyze([r]);
  assert(firCountOf(r) === a.fwHit && firPctOf(r) === a.firPct, JSON.stringify([firCountOf(r), a.fwHit, firPctOf(r), a.firPct]));
  assert(firPctOf(r) === Math.round(a.fwHit / 14 * 100), String(firPctOf(r)));
});
t('멀리건·티샷 벌타 홀은 페어웨이여도 FIR 아님(analyze 와 같음)', () => {
  const r = R({}); r.mulliArr[0] = 1; r.tpArr[1] = 1;
  const a = analyze([r]);
  assert(firCountOf(r) === 16 && a.fwHit === 16 && firPctOf(r) === a.firPct, JSON.stringify([firCountOf(r), a.fwHit, firPctOf(r), a.firPct]));
});
t('9홀만 친 라운드: 친 홀이 분모 (GIR 9/9 = 100%, 예전 저장식은 50%)', () => {
  const r = R({}); for (let i = 9; i < 18; i++) { r.scores[i] = 0; r.girArr[i] = 0; r.firArr[i] = 0; }
  const a = analyze([r]);
  assert(girPctOf(r) === 100 && firPctOf(r) === 100 && a.girPct === 100, JSON.stringify([girPctOf(r), firPctOf(r), a.girPct]));
});
t('홀 기록이 없는 아주 옛 라운드는 저장값 그대로', () => {
  assert(firPctOf({ fir: 42, scores: [] }) === 42 && girPctOf({ gir: 33, scores: [] }) === 33);
});

console.log(`\n결과: ${pass}개 통과 · ${fail}개 실패`);
process.exit(fail ? 1 : 0);
