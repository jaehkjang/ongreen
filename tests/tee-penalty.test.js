// ============================================================
// tests/tee-penalty.test.js — 티샷 해저드·OB 벌타 자동 반영(v12.82.0) 자동 테스트
//
//  · 해저드 +1 · OB +2 를 "온그린까지 타수"(og)에 더하고, 바꾸거나 풀면 차이만큼 되돌리는지(setTee)
//  · 입력 전 홀은 미리보기 기본값(ogDefault)에 벌타가 포함되고, 원터치 확정(confirmPar)·±조정(ogAdj)이 그 값에서 시작하는지
//  · 멀리건 뒤 다시 친 샷의 해저드·OB 도 같고, 멀리건 켜고 끄기·첫 샷 종류(mullhz/mullob)는 벌타를 바꾸지 않는지
//  · 1~10 범위 유지, 스코어(og+퍼트)·GIR 재계산, 읽기 전용(ro) 라운드는 안 바뀌는지
//
// 실행:  node tests/tee-penalty.test.js      (설치할 것 없음 · 프레임워크 없음)
// ============================================================

const fs = require('fs');
const path = require('path');
const vm = require('vm');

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
  'const MULL_HZ = 2, MULL_OB = 3;',
  'var toasts = []; function toast(m) { toasts.push(m); } function renderSC() {} function autoSaveSC() {}',
  extractFn(APP, 'getH'), extractFn(APP, 'teeState'), extractFn(APP, 'trbAllowed'), extractFn(APP, 'setTee'), extractFn(APP, 'teePenOf'), extractFn(APP, 'ogDefault'),
  extractFn(APP, 'recalcHole'), extractFn(APP, 'confirmPar'), extractFn(APP, 'ogAdj'),
  'var A = { sc: {} };',
  'this.setA = v => { A = v; toasts = []; }; this.getA = () => A; this.getToasts = () => toasts;',
  'this.setTee = setTee; this.ogDefault = ogDefault; this.teePenOf = teePenOf; this.confirmPar = confirmPar; this.ogAdj = ogAdj;',
].join('\n'), ctx);
const { setTee, ogDefault, teePenOf, confirmPar, ogAdj, setA, getA, getToasts } = ctx;

// 입력 화면 상태(A.sc) — 전반 파4·9홀, 후반 파5 1홀 + 파3 1홀 + 파4, 아무것도 입력 안 함
function SC(extra) {
  const back = Array(9).fill(4); back[0] = 5; back[1] = 3;
  return Object.assign({ course: { id: 1, name: 'A', layouts: [{ name: '동', holes: Array(9).fill(4) }, { name: '서', holes: back }] }, li: [0, 1],
    scores: Array(18).fill(0), putts: Array(18).fill(0), og: Array(18).fill(0), gir: Array(18).fill(false), fir: Array(18).fill(false), mulli: Array(18).fill(0),
    tp: Array(18).fill(0), miss: Array(18).fill(''), teeSel: Array(18).fill(null), xhz: Array(18).fill(0), xob: Array(18).fill(0), ap: Array(18).fill(''),
    trb: Array(18).fill(0), trbM: Array(18).fill(0) }, extra || {});
}
// 0번 홀(파4)을 온그린까지 og · 퍼트 putts 로 입력해 둔 상태
function entered(og, putts) { const sc = SC(); sc.og[0] = og; sc.putts[0] = putts; sc.scores[0] = og + putts; sc.gir[0] = og <= 2; setA({ sc }); return sc; }

let pass = 0, fail = 0;
function t(name, fn) {
  try { fn(); console.log(`  ✅ ${name}`); pass++; }
  catch (e) { console.log(`  ❌ ${name}\n     → ${e.message}`); fail++; }
}
function assert(cond, msg) { if (!cond) throw new Error(msg || '조건이 거짓입니다'); }

console.log('\n이미 입력한 홀: 고르면 더하고, 바꾸거나 풀면 차이만큼');
t('og 2 · 2퍼트 → OB → og 4 · 스코어 6 · GIR 아님', () => {
  const sc = entered(2, 2); setTee(0, 'ob');
  assert(sc.og[0] === 4 && sc.scores[0] === 6 && sc.gir[0] === false, JSON.stringify([sc.og[0], sc.scores[0], sc.gir[0]]));
  assert(getToasts().length === 1 && getToasts()[0].includes('+2'), JSON.stringify(getToasts()));
});
t('og 2 → 해저드 → og 3 · 스코어 5', () => {
  const sc = entered(2, 2); setTee(0, 'hazard');
  assert(sc.og[0] === 3 && sc.scores[0] === 5, JSON.stringify([sc.og[0], sc.scores[0]]));
});
t('OB → 해저드로 바꾸면 −1 (og 4 → 3)', () => {
  const sc = entered(2, 2); setTee(0, 'ob'); setTee(0, 'hazard');
  assert(sc.og[0] === 3 && sc.scores[0] === 5, JSON.stringify([sc.og[0], sc.scores[0]]));
  assert(getToasts()[1].includes('-1'), JSON.stringify(getToasts()));
});
t('OB 다시 눌러 풀면 원래대로 (og 4 → 2) · GIR 다시 참', () => {
  const sc = entered(2, 2); setTee(0, 'ob'); setTee(0, 'ob');
  assert(sc.og[0] === 2 && sc.scores[0] === 4 && sc.gir[0] === true && sc.tp[0] === 0, JSON.stringify([sc.og[0], sc.scores[0], sc.gir[0]]));
});
t('OB → 페어웨이로 바꾸면 −2', () => {
  const sc = entered(2, 2); setTee(0, 'ob'); setTee(0, 'fw');
  assert(sc.og[0] === 2 && sc.fir[0] === true, JSON.stringify([sc.og[0], sc.fir[0]]));
});
t('벌타 없는 결과끼리 바꾸면 og 그대로 · 토스트 없음 (페어웨이 → 러프 → 벙커)', () => {
  const sc = entered(3, 2); setTee(0, 'fw'); setTee(0, 'rough'); setTee(0, 'bunker');
  assert(sc.og[0] === 3 && getToasts().length === 0, JSON.stringify([sc.og[0], getToasts()]));
});
t('상한 10 은 벌타 뺀 타수 기준: og 9 → OB → 11 → 풀면 9 (원래 값으로)', () => {
  const sc = entered(9, 2); setTee(0, 'ob');
  assert(sc.og[0] === 11 && sc.scores[0] === 13, JSON.stringify([sc.og[0], sc.scores[0]]));
  setTee(0, 'ob'); assert(sc.og[0] === 9, String(sc.og[0]));
});
t('상한: og 10 · OB → 12, + 눌러도 12 · 해저드로 바꾸면 11 · 풀면 10', () => {
  const sc = entered(10, 2); setTee(0, 'ob'); assert(sc.og[0] === 12);
  ogAdj(0, 1); assert(sc.og[0] === 12, String(sc.og[0]));
  setTee(0, 'hazard'); assert(sc.og[0] === 11, String(sc.og[0]));
  setTee(0, 'hazard'); assert(sc.og[0] === 10, String(sc.og[0]));
});
t('벌타 없으면 ± 조정 상한은 예전처럼 10', () => {
  const sc = entered(10, 2); ogAdj(0, 1); assert(sc.og[0] === 10, String(sc.og[0]));
});
t('범위 유지: og 1 → 해저드 → 2 → 풀면 1 (1 밑으로 안 감)', () => {
  const sc = entered(1, 1); setTee(0, 'hazard'); assert(sc.og[0] === 2); setTee(0, 'hazard');
  assert(sc.og[0] === 1, String(sc.og[0]));
});
t('읽기 전용(ro) 라운드는 og 도 결과도 안 바뀜', () => {
  const sc = entered(2, 2); sc.ro = true; setTee(0, 'ob');
  assert(sc.og[0] === 2 && sc.tp[0] === 0 && getToasts().length === 0);
});

console.log('\n입력 전 홀: 미리보기·확정에 벌타 포함');
t('입력 전 홀은 og 를 건드리지 않음(0 유지) — 미리보기 ogDefault 에 포함', () => {
  const sc = SC(); setA({ sc }); assert(ogDefault(0) === 2);
  setTee(0, 'ob');
  assert(sc.og[0] === 0 && sc.scores[0] === 0, JSON.stringify([sc.og[0], sc.scores[0]]));
  assert(ogDefault(0) === 4 && teePenOf(0) === 2, String(ogDefault(0)));
});
t('원터치 확정: 파4 OB → og 4 · 2퍼트 · 스코어 6 (더블)', () => {
  const sc = SC(); setA({ sc }); setTee(0, 'ob'); confirmPar(0);
  assert(sc.og[0] === 4 && sc.putts[0] === 2 && sc.scores[0] === 6 && sc.gir[0] === false, JSON.stringify([sc.og[0], sc.scores[0]]));
});
t('원터치 확정: 파5 해저드 → og 4 · 스코어 6 (보기)', () => {
  const sc = SC(); setA({ sc }); setTee(9, 'hazard'); confirmPar(9);
  assert(sc.og[9] === 4 && sc.scores[9] === 6, JSON.stringify([sc.og[9], sc.scores[9]]));
});
t('원터치 확정: 파3 OB → og 3 (1 + 2) · 스코어 5', () => {
  const sc = SC(); setA({ sc }); setTee(10, 'ob'); confirmPar(10);
  assert(sc.og[10] === 3 && sc.scores[10] === 5, JSON.stringify([sc.og[10], sc.scores[10]]));
});
t('벌타 없으면 원터치 확정은 예전처럼 파 (파4 → og 2 · 스코어 4)', () => {
  const sc = SC(); setA({ sc }); setTee(0, 'rough'); confirmPar(0);
  assert(sc.og[0] === 2 && sc.scores[0] === 4);
});
t('입력 전 홀에서 ± 조정은 벌타 포함 값에서 시작 (해저드 → +1 → og 4)', () => {
  const sc = SC(); setA({ sc }); setTee(0, 'hazard'); ogAdj(0, 1);
  assert(sc.og[0] === 4, String(sc.og[0]));
});
t('입력 전 홀: 확정 전에 OB 를 풀면 미리보기도 원래대로', () => {
  const sc = SC(); setA({ sc }); setTee(0, 'ob'); setTee(0, 'ob');
  assert(ogDefault(0) === 2 && sc.og[0] === 0);
});

console.log('\n멀리건');
t('멀리건 뒤 다시 친 샷 OB → +2 (og 2 → 4)', () => {
  const sc = entered(2, 2); setTee(0, 'mull'); setTee(0, 'ob');
  assert(sc.mulli[0] === 1 && sc.og[0] === 4, JSON.stringify([sc.mulli[0], sc.og[0]]));
});
t('멀리건 켜기·끄기, 첫 샷 종류(해저드/OB) 고르기는 벌타를 바꾸지 않음', () => {
  const sc = entered(2, 2); setTee(0, 'mull'); setTee(0, 'mullob'); setTee(0, 'mullhz'); setTee(0, 'mull');
  assert(sc.og[0] === 2 && getToasts().length === 0, JSON.stringify([sc.og[0], getToasts()]));
});
t('멀리건 + 다시 친 샷 해저드에서 멀리건을 꺼도 해저드 벌타는 그대로 (+1 유지)', () => {
  const sc = entered(2, 2); setTee(0, 'mull'); setTee(0, 'hazard'); setTee(0, 'mull');
  assert(sc.og[0] === 3 && sc.tp[0] === 1, JSON.stringify([sc.og[0], sc.tp[0]]));
});

console.log('\n이어서 입력하는 라운드(임시저장·수정)');
// openSC 를 실제로 돌린다(화면 함수는 빈 껍데기). 입력 전 홀의 og 가 0(미입력)으로 복원돼야
// 해저드·OB 를 골라도 그 홀이 스코어가 들어간 홀로 바뀌지 않는다.
const oc = { console, Math, Array, Object, JSON, clearTimeout };
vm.createContext(oc);
vm.runInContext([
  'const MULL_HZ = 2, MULL_OB = 3; let _asTimer = null;',
  'const el = () => ({ style: {}, textContent: "", innerHTML: "", scrollTop: 0 });',
  'function Q() { return el(); } function setSaveHint() {} function halfSegHTML() { return ""; } function renderSC() {} function autoSaveSC() {} function showPg() {} function toast() {}',
  'function findCourse() { return null; } function roundPars(r) { return r.holePars; }',
  extractFn(APP, 'sameId'),
  extractFn(APP, 'openSC'), extractFn(APP, 'deriveTeeSel'), extractFn(APP, 'getH'), extractFn(APP, 'teeState'), extractFn(APP, 'trbAllowed'), extractFn(APP, 'setTee'),
  extractFn(APP, 'teePenOf'), extractFn(APP, 'ogDefault'), extractFn(APP, 'recalcHole'),
  'var A = { sc: {}, official: [], allCourses: () => [], rounds: [] };',
  'this.A = A; this.openSC = openSC; this.setTee = setTee; this.ogDefault = ogDefault;',
].join('\n'), oc);
function draft() {   // 1~3번 홀만 입력한 임시저장 라운드(파4)
  const sc = Array(18).fill(0); sc[0] = 4; sc[1] = 5; sc[2] = 6;
  const pu = Array(18).fill(2);
  return { id: 7, isDraft: true, date: '2026.12.15', courseId: 1, courseName: 'A', layoutNames: ['동', '서'], holePars: Array(18).fill(4),
    scores: sc, puttsArr: pu, girArr: sc.map((s, i) => i === 0), firArr: Array(18).fill(false), mulliArr: Array(18).fill(0), tpArr: Array(18).fill(0) };
}
t('openSC: 입력한 홀은 og = 스코어 − 퍼트, 입력 전 홀은 0', () => {
  oc.A.rounds = [draft()]; oc.openSC(7, false);
  const og = oc.A.sc.og;
  assert(og[0] === 2 && og[1] === 3 && og[2] === 4 && og.slice(3).every(x => x === 0), JSON.stringify(og));
});
t('이어서 입력: 입력 전 홀에서 OB 를 골라도 스코어가 생기지 않고 미리보기만 +2', () => {
  oc.A.rounds = [draft()]; oc.openSC(7, false);
  oc.setTee(5, 'ob');
  assert(oc.A.sc.scores[5] === 0 && oc.A.sc.og[5] === 0, JSON.stringify([oc.A.sc.scores[5], oc.A.sc.og[5]]));
  assert(oc.ogDefault(5) === 4, String(oc.ogDefault(5)));
});
t('이어서 입력: 입력한 홀에서 OB 를 고르면 +2 (og 2 → 4 · 스코어 6)', () => {
  oc.A.rounds = [draft()]; oc.openSC(7, false);
  oc.setTee(0, 'ob');
  assert(oc.A.sc.og[0] === 4 && oc.A.sc.scores[0] === 6, JSON.stringify([oc.A.sc.og[0], oc.A.sc.scores[0]]));
});

console.log('\n하단 합계·파 수정 (v12.82.1)');
{
  const els = {};
  const fc = { console, Math, Array, Object, JSON, Promise };
  vm.createContext(fc);
  vm.runInContext([
    'const els = {}; function Q(id) { return els[id] || (els[id] = { style: {}, textContent: "", className: "" }); }',
    'function renderSC() {} function autoSaveSC() {} function toast() {} function cm() {} function masterParsFor() { return null; }',
    'function persistParsToOfficial() { return Promise.resolve({ unchanged: true }); }',
    'const vsL = v => v === 0 ? "E" : v > 0 ? "+" + v : String(v);',
    extractFn(APP, 'getH'), extractFn(APP, 'puttTotal'), extractFn(APP, 'updFt'), extractFn(APP, 'recalcHole'), 'async ' + extractFn(APP, 'applyEditHoles'),
    'var A = { isAdm: true, sc: {} };',
    'this.A = A; this.els = els; this.updFt = updFt; this.applyEditHoles = applyEditHoles;',
  ].join('\n'), fc);
  t('10번 홀부터 시작: 10번(파5)에서 파 → 하단 오버파 E (예전엔 1번 홀 파4 로 계산해 +1)', () => {
    const sc = SC(); fc.A.sc = sc;   // 후반 10번 = 파5
    sc.scores[9] = 5; sc.putts[9] = 2;
    fc.updFt();
    assert(fc.els['f-tot'].textContent === 5 && fc.els['f-vs'].textContent === 'E', JSON.stringify([fc.els['f-tot'].textContent, fc.els['f-vs'].textContent]));
  });
  t('코스 수정으로 파를 바꾸면 입력한 홀의 GIR 을 새 파로 다시 계산 (파4 3온 → 파5 로 바꾸면 GIR)', () => {   // 파 반영·재계산은 서버 저장(await) 전에 끝남
    const sc = SC(); fc.A.sc = sc;
    sc.og[0] = 3; sc.putts[0] = 2; sc.scores[0] = 5; sc.gir[0] = false;   // 파4 3온 = GIR 아님
    const pars = [].concat(sc.course.layouts[0].holes, sc.course.layouts[1].holes); pars[0] = 5;
    pars.forEach((p, i) => { fc.els['eh-' + i] = { textContent: String(p), style: {} }; });
    fc.applyEditHoles();
    assert(sc.gir[0] === true && sc.scores[0] === 5, JSON.stringify([sc.gir[0], sc.scores[0]]));
    assert(sc.scores[1] === 0 && sc.og[1] === 0, '입력 전 홀은 그대로');
  });
}

console.log(`\n결과: ${pass}개 통과 · ${fail}개 실패`);
process.exit(fail ? 1 : 0);
