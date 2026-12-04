const $ = s => document.querySelector(s);
const stage = $("#stage"), log = $("#log"), form = $("#form"), input = $("#q"), sendBtn = $("#send");
const LABEL = {PERSON:["👤","사람"], PHONE_NUMBER:["📞","전화"], EMAIL:["✉️","메일"], ADDRESS:["🏠","주소"],
  RESIDENT_REGISTRATION_NUMBER:["🪪","주민번호"], ACCOUNT_NUMBER:["🏦","계좌"], CARD_NUMBER:["💳","카드"]};
const REDUCED = matchMedia("(prefers-reduced-motion: reduce)").matches;
let DEMO = new URLSearchParams(location.search).has("demo") || location.protocol === "file:";
const EYE_ON = '<svg viewBox="0 0 24 24"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8S1 12 1 12z"/><circle cx="12" cy="12" r="3"/></svg>';
const EYE_OFF = '<svg viewBox="0 0 24 24"><path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94"/><path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19"/><path d="M14.12 14.12a3 3 0 1 1-4.24-4.24"/><line x1="1" y1="1" x2="23" y2="23"/></svg>';
document.querySelectorAll(".pw-toggle").forEach(btn => {
  btn.addEventListener("click", () => {
    const inp = document.getElementById(btn.dataset.target);
    const show = inp.type === "password";
    inp.type = show ? "text" : "password";
    btn.innerHTML = show ? EYE_OFF : EYE_ON;
    btn.setAttribute("aria-label", show ? "비밀번호 숨기기" : "비밀번호 보기");
  });
});
let idleTimer;
let ME = null;                                   // 로그인 사용자 (/api/me)
let selectedCategory = null;                     // 선택된 카테고리 (null = 전체 검색)

/* ---------- 시간 기준값 ---------- */
const MIN_THINK_MS = 500;                        // 생각하는 곰을 최소 이만큼은 보여 준다
const TYPE_MAX_MS = 1200;                        // 답변 출력에 쓰는 최대 시간 (길이와 상관없이, 3-6)
const SLOW_NOTICE_MS = 10000;                    // 이 시간이 지나면 '아직 찾는 중' 안내 (3-7, 실제 응답 시간을 재 보고 조정)
const ABORT_MS = 60000;                          // 이 시간이 지나면 요청을 끊고 '시간 초과' 안내 (3-7, 조정 필요)

/* ---------- 곰 상태 ---------- */
const MINI = {idle:"도장곰 주임", thinking:"서류 찾는 중…", found:"아하! 찾았어요", nollm:"아하! 찾았어요", sorry:"앗, 죄송해요…"};   // 모바일 작은 바 글자
function setState(s){ stage.className = "stage state-" + s; clearTimeout(idleTimer);
  $("#miniState").textContent = MINI[s] || "";                                  // 모바일에서 곰 옆에 보이는 글자
  if (s === "found" || s === "nollm" || s === "sorry") idleTimer = setTimeout(() => setState("idle"), 6000); }
setState("idle");
function esc(t){ return String(t).replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c])); }
function tokChip(lab, id){                                                      // 가명 토큰 → 칩 HTML
  const [ico, name] = LABEL[lab.toUpperCase()] || ["🔖", lab];
  return `<span class="tok" title="가명 토큰 ${lab}_${id}">${ico} ${name} <b>#${id.slice(0,4).toLowerCase()}</b></span>`;
}
function chipTokens(t){                                                         // 토큰만 칩으로 (문서 원문처럼 마크다운이 아닌 글)
  return esc(t || "").replace(/&lt;([A-Z_]+)_([0-9A-Za-z]+)&gt;/g, (m, lab, id) => tokChip(lab, id));
}
function chipify(t){
  let h = chipTokens(t);
  h = h.replace(/\*\*(.+?)\*\*/g, '<b>$1</b>');
  h = h.replace(/`([^`]+)`/g, '<code>$1</code>');
  const lines = h.split('\n');
  let out = '', olOpen = false, ulOpen = false, subOpen = false;
  function closeAll(){ if(subOpen){out+='</li></ul>';subOpen=false;} if(olOpen){out+='</li></ol>';olOpen=false;} if(ulOpen){out+='</li></ul>';ulOpen=false;} }
  for (const line of lines) {
    const olMatch = /^\d+\.\s+(.+)/.exec(line);
    const dashMatch = /^(\s*)- (.+)/.exec(line);
    const headMatch = /^(#{1,3})\s+(.+)/.exec(line);
    const hrMatch = /^---+$/.test(line.trim());
    if (!line.trim() && (olOpen || ulOpen)) continue;
    if (olMatch) {
      if (subOpen){ out += '</li></ul>'; subOpen = false; }
      if (ulOpen){ out += '</li></ul>'; ulOpen = false; }
      if (!olOpen){ out += '<ol>'; olOpen = true; } else { out += '</li>'; }
      out += `<li>${olMatch[1]}`;
    } else if (dashMatch && olOpen) {
      if (!subOpen){ out += '<ul>'; subOpen = true; } else { out += '</li>'; }
      out += `<li>${dashMatch[2]}`;
    } else if (dashMatch && !olOpen) {
      if (!ulOpen){ out += '<ul>'; ulOpen = true; } else { out += '</li>'; }
      out += `<li>${dashMatch[2]}`;
    } else {
      closeAll();
      if (headMatch) { out += `<h${headMatch[1].length+3} class="md-h">${headMatch[2]}</h${headMatch[1].length+3}>`; }
      else if (hrMatch) { out += '<hr class="md-hr">'; }
      else { out += (out && !/(<\/ul>|<\/ol>|<\/h[456]>|<hr[^>]*>)$/.test(out) ? '<br>' : '') + line; }
    }
  }
  closeAll();
  return out;
}
function addMsg(cls, html){ const d = document.createElement("div"); d.className = "msg " + cls; d.innerHTML = html;
  log.appendChild(d); log.scrollTop = log.scrollHeight; return d; }
function stamp(){ stage.classList.remove("stamping"); void stage.offsetWidth; stage.classList.add("stamping");
  setTimeout(() => stage.classList.remove("stamping"), 500); }
const sleep = ms => new Promise(r => setTimeout(r, ms));

/* ---------- 답변 출력 (3-6): 몇 글자씩 빠르게, 최대 TYPE_MAX_MS. 말풍선을 누르면 바로 전체 ---------- */
async function typeInto(el, text){
  if (REDUCED || !text){ el.innerHTML = chipify(text || ""); return; }         // 움직임 줄이기 설정이면 바로
  const units = [];                                                             // 출력 단위 (토큰은 통째로, 글자는 하나씩)
  for (const p of text.split(/(<[A-Za-z_]+_[0-9A-Za-z]+>)/)){
    if (/^<[A-Za-z_]+_[0-9A-Za-z]+>$/.test(p)) units.push(p); else for (const ch of p) units.push(ch);
  }
  const step = Math.max(2, Math.ceil(units.length / (TYPE_MAX_MS / 16)));      // 한 번에 늘릴 단위 수 (16ms 마다)
  let i = 0, skip = false;
  const bubble = el.closest(".msg");
  const onSkip = () => { skip = true; };                                        // 말풍선 클릭 = 건너뛰기
  bubble.addEventListener("click", onSkip, {once:true});
  bubble.setAttribute("aria-busy", "true");                                     // 출력 중에는 스크린리더가 읽지 않게
  while (i < units.length && !skip){
    i = Math.min(units.length, i + step);
    el.innerHTML = chipify(units.slice(0, i).join(""));
    log.scrollTop = log.scrollHeight;
    await sleep(16);
  }
  bubble.removeEventListener("click", onSkip);
  el.innerHTML = chipify(text);                                                 // 마지막은 항상 전체
  bubble.removeAttribute("aria-busy");                                          // 끝나면 한 번에 읽힘
}

function showToast(msg){ const t = document.createElement("div"); t.className = "toast"; t.setAttribute("role", "status"); t.textContent = msg; document.body.appendChild(t); requestAnimationFrame(() => t.classList.add("show")); setTimeout(() => { t.classList.remove("show"); setTimeout(() => t.remove(), 300); }, 2000); }

/* ---------- 모달 공통 (Esc·바깥 클릭·✕ 로 닫기, 닫으면 연 버튼으로 포커스, 1-4) ---------- */
const modalOpener = new Map();                                                  // 모달 → 연 버튼
function openModal(el, opener){ modalOpener.set(el, opener || document.activeElement); el.classList.add("open");
  setTimeout(() => (el.querySelector("input:not([type=radio]),button.x,button") || el).focus(), 50); }
function closeModal(el){ el.classList.remove("open"); const o = modalOpener.get(el); if (o && o.focus) o.focus(); }
document.querySelectorAll(".modal-overlay").forEach(m => {
  m.addEventListener("click", e => { if (e.target === m || e.target.closest("[data-close]")) closeModal(m); });
});
document.addEventListener("keydown", e => {
  if (e.key !== "Escape") return;
  const open = [...document.querySelectorAll(".modal-overlay.open")].pop();    // 가장 위에 열린 것
  if (open) { e.preventDefault(); closeModal(open); }
});

/* ---------- 대화 기록 (3-8 A): 이 탭에서만 유지. 원문 질문은 저장하지 않고 가명 질문만 ---------- */
const STORE_KEY = "dojang_chat";
let chatHistory = [];                                                               // [{q: 가명 질문, res: 서버 응답}]
function saveHistory(){ try { sessionStorage.setItem(STORE_KEY, JSON.stringify({uid: ME?.user_id || "demo", items: chatHistory.slice(-40)})); } catch {} }
function clearHistory(){ chatHistory = []; try { sessionStorage.removeItem(STORE_KEY); } catch {} }
function restoreHistory(){ clearHistory(); }

/* ---------- 질문 보내기 ---------- */
let pendingFollowUp = null;   // 직전 응답이 재질문이었으면 그 request_id (보충 질문에 한 번만 붙임)
async function ask(q, retryEl){
  setChips(false); document.body.classList.add("chatting");                    // 예시 칩은 접고, 모바일은 곰을 작게
  let bot, followUp;
  if (retryEl){                                                                 // 다시 시도: 오류 났던 말풍선을 그대로 쓴다
    bot = retryEl; bot.className = "msg bot"; followUp = bot.dataset.followUp || null;
  } else {
    addMsg("user", esc(q));
    followUp = pendingFollowUp; pendingFollowUp = null;                         // 보충 질문 id 는 한 번만 쓴다
    bot = addMsg("bot", "");
  }
  bot.innerHTML = `<div class="who">🐻 도장곰 주임</div><span class="typing"><span class="dot"></span><span class="dot"></span><span class="dot"></span><span class="typing-label">문서 검색 중…</span></span>`;
  setState("thinking"); stamp();
  const phaseTimer = setTimeout(() => { const lbl = bot.querySelector(".typing-label"); if (lbl) lbl.textContent = "답변 생성 중…"; }, 3000);
  const slowTimer = setTimeout(() => { const lbl = bot.querySelector(".typing-label"); if (lbl) lbl.textContent = "아직 찾는 중이에요… 조금만 기다려 주세요."; }, SLOW_NOTICE_MS);
  const started = performance.now();
  let res;
  try { res = DEMO ? await demoAnswer(q) : await callApi(q, followUp); }
  catch (e) { clearTimeout(phaseTimer); clearTimeout(slowTimer); showError(bot, q, followUp, e); return; }
  clearTimeout(phaseTimer); clearTimeout(slowTimer);
  const wait = MIN_THINK_MS - (performance.now() - started); if (wait > 0) await sleep(wait);
  pendingFollowUp = (res.need_more && res.request_id) ? res.request_id : null;   // 재질문이면 다음 질문 1번에 이 id 를 붙인다
  chatHistory.push({q: res.masked_query || (DEMO ? q : ""), res}); saveHistory();  // 가명 질문과 응답만 저장
  await renderAnswer(bot, res, true);
}

/* 오류 말풍선 (3-7): 종류별 안내 + 다시 시도 */
const ERRORS = {
  network: ["서버에 연결할 수 없어요. 인터넷이나 서버 상태를 확인해 주세요.", true],
  timeout: ["답변이 너무 오래 걸려서 멈췄어요. 잠시 후 다시 시도해 주세요.", true],
  server:  ["답변을 만드는 중 문제가 생겼어요. 잠시 후 다시 시도해 주세요.", true],
  invalid: ["질문은 500자까지 입력할 수 있어요. 줄여서 다시 보내 주세요.", false],
};
function showError(bot, q, followUp, e){
  const [msg, canRetry] = ERRORS[e && e.kind] || ERRORS.server;
  setState("sorry"); bot.className = "msg bot sorry";
  bot.dataset.followUp = followUp || "";                                        // 다시 시도할 때 보충 질문 연결 유지
  pendingFollowUp = followUp || null;                                           // 새로 질문해도 연결 유지
  bot.innerHTML = `<div class="who">🐻 도장곰 주임 · 오류</div>${esc(msg)}` + (canRetry ? `<br><button type="button" class="retry">↻ 다시 시도</button>` : "");
  const btn = bot.querySelector(".retry");
  if (btn) btn.addEventListener("click", () => { if (!sendBtn.disabled) { sendBtn.disabled = true; ask(q, bot).finally(() => { sendBtn.disabled = false; }); } });
  log.scrollTop = log.scrollHeight;
}

/* 답변 말풍선 그리기 (새 답변·새로고침 뒤 기록 모두) */
async function renderAnswer(bot, res, animate){
  if (animate) setState(res.state === "sorry" ? "sorry" : "found");
  bot.className = "msg bot" + (res.state === "sorry" ? " sorry" : "");
  if (res.request_id) bot.dataset.requestId = res.request_id;                   // 원복 요청에 함께 보낸다 (복원 기록 ↔ 질의 기록)
  bot._docs = res.docs || [];                                                   // 문서 팝업용
  const answer = res.answer || "참고 문서를 찾았어요. (LLM 키가 없어 문서 목록만 보여드려요)";
  const badge = (res.need_more ? "· 조건 확인 필요" : (res.state === "sorry" ? "· 확인 불가" : "· 아하!"))
              + (res.merged ? " · 이전 질문과 이어서 찾았어요" : "");
  bot.innerHTML = `<div class="who">🐻 도장곰 주임 ${badge}</div><div class="ans"></div>`;
  if (animate) await typeInto(bot.querySelector(".ans"), answer); else bot.querySelector(".ans").innerHTML = chipify(answer);
  const meta = document.createElement("div"); meta.className = "meta";
  if (res.expanded_query) meta.innerHTML += `<div class="mask-box" style="background:#eef5f4;border:1px solid #cfe3e1"><span class="label">🔍 검색어 확장</span>${esc(res.expanded_query)}</div>`;
  if (bot._docs.length) meta.innerHTML += `<div class="docs">${bot._docs.map((d, i) => `<button type="button" class="doc" data-i="${i}" title="눌러서 문서 조각 보기" aria-haspopup="dialog">📄 ${esc(d.doc_id)}</button>`).join("")}</div>`;
  if (res.state === "sorry" && !res.need_more && !res.blocked)                  // 재질문(3-2)·출력 재검사 차단(3-3)에는 붙이지 않는다
    meta.innerHTML += `<div class="sorry-box"><span class="label">📋 무응답 사유</span>조건에 맞는 문서를 찾지 못했어요. 질문을 더 구체적으로 바꿔 보시면 도움이 될 수 있어요.</div>`;
  if (res.state === "sorry" && selectedCategory)
    meta.innerHTML += `<div class="sorry-box"><span class="label">💡 카테고리 필터 안내</span>현재 <b>${esc(selectedCategory)}</b> 카테고리에서 검색 중이에요. <button type="button" class="cat-retry" style="font:inherit;font-size:12.5px;padding:4px 10px;border-radius:999px;border:1px solid var(--cap);background:#eef5f4;color:var(--cap);cursor:pointer;margin-left:4px">전체검색으로 다시 찾기</button></div>`;
  if (meta.innerHTML){
    bot.appendChild(meta); requestAnimationFrame(() => meta.querySelector(".seal")?.classList.add("on"));
    const retryBtn = meta.querySelector(".cat-retry");
    if (retryBtn) retryBtn.addEventListener("click", () => {
      selectCategory("");
      const q = res.masked_query || ""; if (q && !sendBtn.disabled){ input.value = q; sendBtn.click(); }
    });
  }
  if (res.suggestions && res.suggestions.length && !res.need_more) {
    const sg = document.createElement("div"); sg.className = "suggestions";
    sg.innerHTML = `<span style="font-size:12px;color:var(--ink2);width:100%">💬 이런 질문도 해보세요</span>` +
      res.suggestions.map(s => `<button type="button" data-q="${esc(s)}">${chipTokens(s)}</button>`).join("");   // 토큰은 답변처럼 칩으로 (원복 ON 이면 applyReveal 이 이름으로 바꾼다)
    sg.addEventListener("click", e => {
      const b = e.target.closest("button"); if (!b || sendBtn.disabled) return;
      let q = b.dataset.q;                                                      // 원래 문장 (토큰 그대로)
      b.querySelectorAll(".restored-tok").forEach(el => { q = q.split(el.dataset.token).join(el.textContent); });   // 원복된 이름만 이름으로 (부분 공개 '윤*영'은 토큰 유지)
      input.value = q; sendBtn.click();
    });
    bot.appendChild(sg);
  }
  if (!res.need_more) {
    const fb = document.createElement("div"); fb.className = "feedback";
    fb.innerHTML = `<button type="button" class="copy-btn" data-copy>📋 복사</button><button type="button" data-fb="good">👍 도움이 됐어요</button><button type="button" data-fb="bad" aria-expanded="false">🚨 틀린 답 신고</button>`;
    fb.addEventListener("click", e => {
      const cp = e.target.closest("[data-copy]");
      if (cp) { const ans = bot.querySelector(".ans"); if (ans) { try { navigator.clipboard.writeText(ans.innerText); cp.textContent = "✅ 복사됨"; setTimeout(() => cp.textContent = "📋 복사", 1500); } catch { /* 복사 실패 무시 */ } } return; }
      const b = e.target.closest("[data-fb]"); if (!b || b.disabled) return;
      if (b.dataset.fb === "good") { fb.querySelectorAll("button").forEach(x => x.disabled = true); sendFeedback(bot, "good", null); return; }   // 좋아요는 바로 보냄
      openFeedbackForm(bot, fb, b);                                             // 신고는 사유부터 고른다
    });
    bot.appendChild(fb);
  }
  if (reveal) applyCurrentReveal();
  log.scrollTop = log.scrollHeight;
}

/* 피드백 보내기 (good / bad + 사유) */
async function sendFeedback(bot, kind, comment){
  const rid = bot.dataset.requestId;
  if (rid && !DEMO){ try { await fetch("/api/feedback", {method:"POST", headers:{"Content-Type":"application/json"}, body:JSON.stringify({request_id:rid, kind, comment})}); } catch {} }
  showToast(kind === "good" ? "감사합니다! 피드백이 반영됐어요." : "신고가 접수됐어요. 확인 후 개선할게요.");
}

/* 틀린 답 신고 사유 (3-12): 사유를 고르고 메모를 남기면 comment 로 보낸다 → 관리실 피드백 화면의 '내용' 칸 */
const FB_REASONS = ["틀린 내용이에요", "있는 문서인데 못 찾았어요", "질문을 잘못 이해했어요", "기타"];
function openFeedbackForm(bot, fb, badBtn){
  if (bot.querySelector(".fb-form")) { bot.querySelector(".fb-form").remove(); badBtn.setAttribute("aria-expanded", "false"); return; }   // 다시 누르면 닫힘
  badBtn.setAttribute("aria-expanded", "true");
  const form = document.createElement("div"); form.className = "fb-form";
  form.innerHTML = `<p>어떤 점이 문제였나요?</p>
    <div class="fb-reasons" role="group" aria-label="신고 사유">${FB_REASONS.map(r => `<button type="button" aria-pressed="false">${r}</button>`).join("")}</div>
    <input type="text" maxlength="200" placeholder="메모 (선택, 기타는 필수)" aria-label="신고 메모">
    <div class="fb-err" role="alert"></div>
    <div class="fb-actions"><button type="button" class="fb-cancel">취소</button><button type="button" class="fb-send">신고하기</button></div>`;
  fb.after(form);
  let picked = "";
  form.querySelector(".fb-reasons").addEventListener("click", e => {          // 사유는 하나만 고른다
    const b = e.target.closest("button"); if (!b) return;
    form.querySelectorAll(".fb-reasons button").forEach(x => x.setAttribute("aria-pressed", String(x === b)));
    picked = b.textContent; form.querySelector(".fb-err").textContent = "";
  });
  form.querySelector(".fb-cancel").addEventListener("click", () => { form.remove(); badBtn.setAttribute("aria-expanded", "false"); badBtn.focus(); });
  form.querySelector(".fb-send").addEventListener("click", () => {
    const memo = form.querySelector("input").value.trim();
    if (!picked) { form.querySelector(".fb-err").textContent = "사유를 골라 주세요."; return; }
    if (picked === "기타" && !memo) { form.querySelector(".fb-err").textContent = "기타는 메모를 적어 주세요."; return; }
    fb.querySelectorAll("button").forEach(x => x.disabled = true);             // 한 번만 보낸다
    form.remove();
    sendFeedback(bot, "bad", memo ? `${picked} - ${memo}` : picked);           // 예: "틀린 내용이에요 - 날짜가 달라요"
  });
  log.scrollTop = log.scrollHeight;
}

async function callApi(q, followUp){
  const body = {query:q, k:3};                                                  // 기본 요청
  if (selectedCategory) body.category = selectedCategory;                        // 카테고리 필터
  if (followUp) body.follow_up_of = followUp;                                   // 보충 질문이면 재질문 id 를 붙인다
  if (chatHistory.length) body.history = chatHistory.slice(-2).map(h => ({query: h.q, answer: (h.res && h.res.answer) || ""}));
  const ctrl = new AbortController();                                           // 시간 초과용
  const timer = setTimeout(() => ctrl.abort(), ABORT_MS);
  let r;
  try { r = await fetch("/api/chat", {method:"POST", headers:{"Content-Type":"application/json"}, body:JSON.stringify(body), signal: ctrl.signal}); }
  catch (e) { throw {kind: e.name === "AbortError" ? "timeout" : "network"}; }  // 끊김 / 시간 초과
  finally { clearTimeout(timer); }
  if (r.status === 401){ clearHistory(); location.replace("/login?expired=1"); return new Promise(() => {}); }   // 로그인이 끝났으면 로그인 화면으로
  if (r.status === 422) throw {kind:"invalid"};                                 // 입력값 오류
  if (!r.ok) throw {kind:"server"};                                             // 서버 처리 오류
  return r.json();
}

/* ---------- 근거 문서 팝업 (3-5) ---------- */
log.addEventListener("click", e => {
  const b = e.target.closest("button.doc"); if (!b) return;
  const bot = b.closest(".msg.bot"); const d = (bot._docs || [])[+b.dataset.i]; if (!d) return;
  $("#docTitle").textContent = `📄 ${d.doc_id}`;
  const box = $("#docText");
  box.innerHTML = chipTokens(d.text || d.snippet || "") || '<span class="note">표시할 내용이 없어요. (보호가 필요한 정보가 있어 가렸을 수 있어요)</span>';
  if (bot.dataset.requestId) box.dataset.requestId = bot.dataset.requestId; else delete box.dataset.requestId;   // 원복 요청에 쓸 질문 번호
  openModal($("#docModal"), b);
  if (reveal) applyCurrentReveal();
});

/* 서버 없이 화면만 볼 때 쓰는 예시 답변 (가명 토큰만 사용) */
const DEMO_SET = [
  {k:/중구/, state:"sorry", need_more:true, masked_query:"중구 VOC 알려줘", docs:[],
   answer:"어느 지역의 중구인가요? 시·도를 함께 알려 주세요."},
  {k:/보이스피싱/, state:"found", masked_query:"보이스피싱 피해 접수 절차 알려줘", docs:[{doc_id:"H0154", snippet:"보이스피싱 피해 접수서", text:"[보이스피싱 피해 접수서]\n접수자: <PERSON_8a1f22c0d913>\n연락처: <PHONE_NUMBER_51c0aa7e9b22>\n피해 내용: 검찰 사칭 전화 후 계좌 이체\n처리: 지급정지 요청 완료"},{doc_id:"H0065", snippet:"접수 처리 내용"},{doc_id:"H0162", snippet:"접수 처리 내용"}],
   answer:"보이스피싱 피해 접수 문서가 여러 건 있어요.\n\n- **[H0154]** 피해 접수서가 가장 관련도가 높아요.\n- **[H0065]**, **[H0162]**에도 접수 처리 내용이 있어요."},
  {k:/법인카드/, state:"found", masked_query:"법인카드 사용 보고서 찾아줘", docs:[{doc_id:"H0024"},{doc_id:"H0095"}],
   answer:"법인카드 사용 보고서 2건을 찾았어요.\n\n- **[H0024]** 2026년 1분기 법인카드 사용 보고서\n- **[H0095]** 협력사 미팅 경비 정산 보고서"},
  {k:/자동이체/, state:"found", masked_query:"자동이체 신청서 조회", docs:[{doc_id:"H0125"}],
   answer:"자동이체 관련 문서 1건이에요. **[H0125]** 자동이체 신청서(2026-01-25 접수)에 신청 내역이 등록돼 있어요."},
  {k:/VOC|해결/, state:"found", masked_query:"고객 VOC 해결 완료 건", docs:[{doc_id:"H0088"},{doc_id:"H0112"}],
   answer:"VOC 해결 완료 건 2건이에요.\n\n- **[H0088]** 카드 배송 지연 VOC → 해결 완료\n- **[H0112]** 인터넷뱅킹 오류 VOC → 해결 완료"},
  {k:/출장/, state:"found", masked_query:"출장 결과 보고서 확인", docs:[{doc_id:"H0153"},{doc_id:"H0024"}],
   answer:"출장 결과 보고서 2건이에요.\n\n- **[H0153]** 협력사 점검 출장 결과 보고서\n- **[H0024]** 고객사 방문 출장 보고서"},
];
async function demoAnswer(q){
  await sleep(600);
  if (/오류/.test(q)) throw {kind:"server"};                                    // 데모: 오류 말풍선 확인용
  return DEMO_SET.find(d => d.k.test(q)) ||
    {state:"sorry", masked_query:q.replace(/[가-힣]{2,4}(?=\s*(고객|님|씨|직원))/g, "<PERSON_0000demo0000>"), docs:[],
     answer:"데모 모드에서는 예시 질문만 답할 수 있어요. 서버를 켜면 실제 문서에서 찾아드려요."};
}

async function health(){
  if (DEMO) return;
  try {
    const h = await (await fetch("/api/health")).json();
    if (!h.llm) { $("#srvPill").hidden = false; $("#srvDot").className = "dot demo"; $("#srvText").textContent = "LLM 키 없음"; }
  } catch { DEMO = true; }
}

async function loadDocCount(){
  if(DEMO) return;
  try { const r = await fetch("/api/doc-count"); if(r.ok){ const d = await r.json(); document.getElementById("docCountNum").textContent = d.count.toLocaleString(); } } catch{}
}

/* ---------- 원복·부분 공개 (3-10, 3-11): 상태는 서버 세션이 가진다 ---------- */
let reveal = null;                 // {mode: "full"|"partial", remaining: 초 또는 null(로그아웃까지)}
let revealDeadline = null;         // 끝나는 시각 (ms, null = 로그아웃까지)
let revealTimer = null;
function fmtSec(sec){ return `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, "0")}`; }
function renderRevealBtns(){
  const left = revealDeadline ? Math.max(0, Math.round((revealDeadline - Date.now()) / 1000)) : null;
  const until = left === null ? "로그아웃까지" : fmtSec(left);
  const rb = $("#restoreBtn"), pb = $("#partialBtn");
  rb.classList.toggle("on", reveal?.mode === "full");
  pb.classList.toggle("on", reveal?.mode === "partial");
  rb.textContent = reveal?.mode === "full" ? `🔓 원복 ON · ${until}` : "🔓 원복";
  pb.textContent = reveal?.mode === "partial" ? `🔍 부분 공개 ON · ${until}` : "🔍 부분 공개";
  if (left === 0) { setReveal(null); undoRestore(); showToast("원복 유지 시간이 끝나 다시 가렸어요."); }   // 시간 끝 → 자동 OFF
}
function setReveal(state){
  reveal = state || null;
  clearInterval(revealTimer);
  revealDeadline = (reveal && reveal.remaining != null) ? Date.now() + reveal.remaining * 1000 : null;
  renderRevealBtns();
  if (revealDeadline) revealTimer = setInterval(renderRevealBtns, 1000);        // 남은 시간 표시
}
async function revealOff(){
  try { if (!DEMO) await fetch("/api/reveal-off", {method:"POST"}); } catch {}  // 서버 상태도 끈다
  setReveal(null); undoRestore();
}
function applyCurrentReveal(){
  if (!reveal) return;
  return reveal.mode === "full" ? applyReveal("/api/restore-tokens", "restored-tok", false)
                                : applyReveal("/api/partial-tokens", "partial-tok", true);
}

/* ---------- 내 권한 팝업 (3-9) ---------- */
const LEVELS = [
  [0, "Lv0", ["챗봇 사용", "지정된 문서만 검색", "개인정보는 가명 토큰으로 표시"]],
  [1, "Lv1", ["담당 업무 문서 검색", "개인정보는 가명 토큰으로 표시", "이름 부분 공개 (예: 윤*영, 비밀번호 확인 후)"]],
  [2, "Lv2", ["업무 문서 전체 검색", "원문 복원 (비밀번호 확인 후, 기록이 남아요)", "관리실 사용"]],
];
$("#whoPill").addEventListener("click", e => {
  const my = ME?.access_level;
  $("#permBody").innerHTML = LEVELS.map(([lv, name, items]) =>
    `<div class="lv-row${lv === my ? " me" : ""}"><b>${name}</b>${lv === my ? " · 내 권한" : ""}<ul>${items.map(i => `<li>${esc(i)}</li>`).join("")}</ul></div>`).join("")
    + `<p class="note">권한 밖의 문서는 검색 결과에 나오지 않아요. 필요한 문서가 안 보이면 관리자에게 권한을 요청해 주세요.</p>`;
  openModal($("#permModal"), e.currentTarget);
});

/* ---------- 찾을 수 있는 문서 안내 (3-4 ①) ---------- */
let typesLoaded = false;
$("#guideBtn").addEventListener("click", async e => {
  openModal($("#guideModal"), e.currentTarget);
  if (typesLoaded) return;
  let items = [];
  if (DEMO) items = ["보이스피싱 피해 접수", "법인카드 사용 보고서", "자동이체 신청서", "VOC 요약", "출장 결과 보고서"].map(t => ({doc_type:t}));
  else { try { const r = await fetch("/api/doc-types"); if (r.ok) items = (await r.json()).items; } catch {} }
  $("#typeChips").innerHTML = items.length
    ? items.map(it => `<button type="button" data-type="${esc(it.doc_type)}">${esc(it.doc_type)}</button>`).join("")
    : '<span class="note">문서 종류를 불러오지 못했어요.</span>';
  typesLoaded = items.length > 0;
});
$("#typeChips").addEventListener("click", e => {
  const b = e.target.closest("[data-type]"); if (!b) return;
  input.value = `${b.dataset.type} 찾아줘`; autoGrow();                          // 예시 질문을 입력창에
  closeModal($("#guideModal")); input.focus();
});

/* ---------- 카테고리 선택 (채팅 영역 카드) ---------- */
const CAT_EXAMPLES = {
  "공개":    ["보이스피싱 피해 접수 절차 알려줘", "자동이체 신청서 양식 찾아줘", "사내 복리후생 안내 조회", "민원 처리 절차 안내해 줘"],
  "내부업무": ["법인카드 사용 보고서 찾아줘", "출장 결과 보고서 확인", "부서 회의록 조회"],
  "":        ["보이스피싱 피해 접수 절차 알려줘", "법인카드 사용 보고서 찾아줘", "고객 VOC 해결 완료 건"]
};
const CAT_TEXT_GUIDE = {
  "고객업무": ["홍길동 고객 카드 분실 상담 찾아줘", "010-1234-5678 고객 VOC 해결 완료 건", "C20240001 자동이체 해지 요청 건 조회"],
  "직원개인": ["홍길동 직원 인사 기록 조회", "EMP001 사번 급여 명세서 확인", "김영희 연차 사용 내역 찾아줘"]
};
const CAT_HINTS = {
  "고객업무": "💡 고객 이름·전화번호·고객번호 중 1개 이상을 함께 입력하면 정확히 찾아요.",
  "직원개인": "💡 직원 이름 또는 사번을 함께 입력해 주세요."
};
const CAT_PLACEHOLDERS = {
  "공개": "예) 보이스피싱 피해 접수 절차 알려줘",
  "고객업무": "예) 홍길동 고객 카드 분실 상담 찾아줘",
  "내부업무": "예) 법인카드 사용 보고서 찾아줘",
  "직원개인": "예) 홍길동 직원 인사 기록 조회",
  "": "예) 자동이체 해지 요청 건 찾아줘"
};

function selectCategory(cat){
  selectedCategory = cat || null;
  for (const b of $("#catCards").querySelectorAll("button")) b.classList.toggle("active", b.dataset.cat === (cat || ""));
  const badge = $("#catBadge");
  if (cat) {
    badge.innerHTML = `<span class="cat-badge">📂 ${esc(cat)} 검색 중<button type="button" class="cat-badge-x" title="전체검색으로 전환">✕</button></span>`;
    badge.hidden = false;
    badge.querySelector(".cat-badge-x").addEventListener("click", () => selectCategory(""));
  } else { badge.innerHTML = ""; badge.hidden = true; }
  const key = cat || "";
  const examples = CAT_EXAMPLES[key] || [];
  const hint = CAT_HINTS[key] || "";
  const textGuide = CAT_TEXT_GUIDE[key] || null;
  let html = "";
  if (hint) html += `<div class="cat-hint-msg">${esc(hint)}</div>`;
  if (textGuide){
    html += `<p>이렇게 질문해 보세요</p><ul class="ex-text">${textGuide.map(q => `<li>${esc(q)}</li>`).join("")}</ul>`;
  } else if (examples.length){
    html += `<p>${cat ? esc(cat) + " 관련 질문 예시" : "질문 예시"} — 눌러서 바로 질문</p>`;
    html += `<div class="ex-list">${examples.map(q => `<button type="button">${esc(q)}</button>`).join("")}</div>`;
  }
  $("#catExamples").innerHTML = html;
  $("#catExamples").className = "cat-examples";
  input.placeholder = CAT_PLACEHOLDERS[key] || CAT_PLACEHOLDERS[""];
  log.scrollTop = log.scrollHeight;
}
$("#catCards").addEventListener("click", e => { const b = e.target.closest("button[data-cat]"); if (b) selectCategory(b.dataset.cat); });
$("#catExamples").addEventListener("click", async e => {
  const b = e.target.closest("button"); if (!b || sendBtn.disabled) return;
  sendBtn.disabled = true;
  try { await ask(b.textContent); } finally { sendBtn.disabled = false; input.focus(); }
});

function showCategoryChips(){
  if (!ME) return;
  const level = ME.access_level, admin = ME.is_admin;
  for (const b of $("#catCards").querySelectorAll("button[data-cat]")){
    const cat = b.dataset.cat;
    if (cat === "" || cat === "공개") { b.hidden = false; continue; }
    if (cat === "직원개인") { b.hidden = !admin; continue; }
    b.hidden = level < 1;
  }
  if (level === 0) {
    selectCategory("공개");
    const note = document.createElement("div");
    note.className = "cat-hint-msg";
    note.style.marginTop = "10px";
    note.innerHTML = "현재 <b>공개 문서</b>만 검색할 수 있어요. 더 많은 문서가 필요하면 관리자에게 권한을 요청해 주세요.";
    $("#catExamples").after(note);
  }
}

function setChips(){}

/* ---------- 새 상담 (3-8) ---------- */
$("#newChatBtn").addEventListener("click", () => {
  log.querySelectorAll(".msg:not(#greeting):not(#categoryGuide)").forEach(m => m.remove());
  pendingFollowUp = null; clearHistory(); selectCategory("");
  setChips(true); document.body.classList.remove("chatting"); setState("idle");
  input.focus();
});

/* ---------- 로그인 사용자 ---------- */
async function loadMe(){
  if (DEMO) { restoreHistory(); return; }
  let r;
  try { r = await fetch("/api/me"); } catch { return; }
  if (r.status === 401){ clearHistory(); location.replace("/login"); return; }
  if (!r.ok) return;
  const me = await r.json(); ME = me.user;
  const user = ME;
  $("#whoText").textContent = `${user.user_id} · ${user.user_name} · Lv${user.access_level}`;
  $("#whoPill").hidden = false; $("#logoutBtn").hidden = false;
  $("#adminBtn").hidden = !(user.is_admin && user.access_level === 2);   // 관리실은 보안 관리자 전용 (2026-12-04 팀 결정)
  $("#restoreBtn").hidden = user.access_level !== 2;
  $("#partialBtn").hidden = user.access_level !== 1;   // Lv1 전용 (Lv2 도 쓰게 하려면 < 1, 서버·DB 함수도 함께)
  DojangSession.start(me.session_remaining, {timerEl: $("#sessionTimer"), pillEl: $("#timerPill"), extendBtn: $("#extendBtn"), onExpire: clearHistory});
  applyWatermark(user.user_id);
  showCategoryChips();                                 // 권한에 맞는 카테고리 칩 표시
  if (user.access_level === 0) {
    const guide = $("#categoryGuide");
    if (guide) { const who = guide.querySelector(".who"); if (who) who.nextSibling.textContent = "\n        아래 예시를 눌러서 바로 질문하거나, 궁금한 걸 입력해 보세요!\n        "; }
  }
  restoreHistory();                                    // 이 탭의 대화 기록 (같은 사용자일 때만)
  setReveal(me.reveal);                                // 새로고침 전에 켜 둔 원복이 있으면 그대로 (남은 시간 포함)
  if (reveal) applyCurrentReveal();
}
function applyWatermark(uid){
  if(!uid) return;
  const now = new Date();
  const ts = `${now.getFullYear()}.${String(now.getMonth()+1).padStart(2,"0")}.${String(now.getDate()).padStart(2,"0")} ${String(now.getHours()).padStart(2,"0")}:${String(now.getMinutes()).padStart(2,"0")}`;
  const wm = `${uid}  ${ts}    `.repeat(3);
  log.dataset.wm = wm;
}
setInterval(() => { if (ME) applyWatermark(ME.user_id); }, 60000);
$("#logoutBtn").addEventListener("click", e => openModal($("#logoutModal"), e.currentTarget));   // 바로 로그아웃하지 않고 확인 팝업
$("#logoutConfirm").addEventListener("click", async () => {                    // 팝업에서 '로그아웃'을 눌러야 로그아웃
  $("#logoutConfirm").disabled = true;                                           // 두 번 눌림 방지
  clearHistory();                                                                // 이 탭의 대화 기록 삭제
  try { await fetch("/api/logout", {method:"POST"}); } finally { location.replace("/login"); }
});
$("#adminBtn").addEventListener("click", () => { window.location.href = "/admin"; });

/* 모바일 메뉴 (☰) */
$("#menuBtn").addEventListener("click", e => {
  const open = $("#statusBar").classList.toggle("open");
  e.currentTarget.setAttribute("aria-expanded", String(open));
});
document.addEventListener("click", e => {
  if (!e.target.closest("#statusBar") && !e.target.closest("#menuBtn")) { $("#statusBar").classList.remove("open"); $("#menuBtn").setAttribute("aria-expanded", "false"); }
});

/* ---------- 원복: 화면의 토큰 칩을 서버가 돌려준 값으로 바꾼다 ---------- */
const restoreModal = $("#restoreModal");
const savedTokHtml = {};

// Lv2 원복(실명)과 Lv1 부분 공개(윤*영)가 함께 쓴다. 대화창과 문서 팝업의 칩을 모두 바꾼다.
//   url: 요청할 API, cls: 바꾼 글자의 class, onlyPerson: 이름 칩만 보낼지 (부분 공개)
async function applyReveal(url, cls, onlyPerson){
  if (DEMO) return;
  const groups = new Map();   // request_id → {chips:[[칩, 토큰]], tokens:Set}
  document.querySelectorAll("#log .tok, #docText .tok").forEach(el => {
    const t = el.getAttribute("title");
    const rid = el.closest("[data-request-id]")?.dataset.requestId;          // 답변 말풍선 또는 문서 팝업의 질문 번호
    if (!t || !rid) return;
    const token = "<" + t.replace("가명 토큰 ", "") + ">";
    if (onlyPerson && !/^<PERSON_/i.test(token)) return;
    if (!groups.has(rid)) groups.set(rid, {chips:[], tokens:new Set()});
    groups.get(rid).chips.push([el, token]);
    groups.get(rid).tokens.add(token);
  });
  for (const [rid, g] of groups) { try {
    const r = await fetch(url, {method:"POST", headers:{"Content-Type":"application/json"},
      body:JSON.stringify({request_id:rid, tokens:[...g.tokens]})});
    if (r.status === 403) { setReveal(null); undoRestore(); return; }        // 서버에서 유지 시간이 끝났으면 화면도 끈다
    if (!r.ok) continue;   // 기록 실패 등: 토큰 그대로 둔다
    const {map} = await r.json();
    g.chips.forEach(([el, token]) => {
      const value = map[token];
      if (!value) return;
      if (!savedTokHtml[token]) savedTokHtml[token] = el.outerHTML;
      const shown = document.createElement("b");
      shown.textContent = value;
      shown.className = cls;
      shown.dataset.token = token;
      el.replaceWith(shown);
    });
  } catch {} }
}

function undoRestore(){
  document.querySelectorAll(".restored-tok, .partial-tok").forEach(el => {
    const html = savedTokHtml[el.dataset.token];
    if (!html) return;
    const tmp = document.createElement("span");
    tmp.innerHTML = html;
    el.replaceWith(tmp.firstChild);
  });
}

// 2차 인증 모달은 Lv2 원복과 Lv1 부분 공개가 함께 쓴다. 유지 시간을 고르고 비밀번호를 넣으면 켜진다.
function openVerifyModal(mode, opener){
  $("#restoreMsg").textContent = mode === "partial"
    ? "이름 부분 공개 기능을 사용하려면 비밀번호를 다시 입력해 주세요."
    : "원문 복원 기능을 사용하려면 비밀번호를 다시 입력해 주세요. 복원한 기록은 남아요.";
  restoreModal.querySelector('input[name="dur"][value="30"]').checked = true;  // 기본값 30분
  $("#restorePw").value = "";
  $("#restoreErr").textContent = "";
  $("#restoreCaps").hidden = true;
  openModal(restoreModal, opener);
}
$("#restoreBtn").addEventListener("click", e => { if (reveal) revealOff(); else openVerifyModal("restore", e.currentTarget); });
$("#partialBtn").addEventListener("click", e => { if (reveal) revealOff(); else openVerifyModal("partial", e.currentTarget); });
$("#restoreCancel").addEventListener("click", () => closeModal(restoreModal));
$("#restorePw").addEventListener("keydown", e => { if (e.key === "Enter"){ e.preventDefault(); $("#restoreConfirm").click(); } });
["keydown", "keyup"].forEach(t => $("#restorePw").addEventListener(t, e => { if (e.getModifierState) $("#restoreCaps").hidden = !e.getModifierState("CapsLock"); }));
$("#restoreConfirm").addEventListener("click", async () => {
  const pw = $("#restorePw").value;
  if (!pw){ $("#restoreErr").textContent = "비밀번호를 입력해 주세요."; return; }
  const minutes = +restoreModal.querySelector('input[name="dur"]:checked').value;   // 0 = 로그아웃까지
  $("#restoreConfirm").disabled = true;
  try {
    const r = await fetch("/api/verify-password", {method:"POST", headers:{"Content-Type":"application/json"}, body:JSON.stringify({password: pw, minutes})});
    const body = await r.json().catch(() => ({}));
    if (!r.ok){ $("#restoreErr").textContent = typeof body.detail === "string" ? body.detail : "인증에 실패했습니다."; return; }
    closeModal(restoreModal);
    setReveal(body.reveal);
    applyCurrentReveal();
  } catch { $("#restoreErr").textContent = "서버에 연결할 수 없습니다."; }
  finally { $("#restoreConfirm").disabled = false; }
});

/* ---------- 입력창 (3-14): 줄이 넘어가면 높이가 늘고, Enter 전송 · Shift+Enter 줄바꿈 ---------- */
function autoGrow(){
  input.style.height = "auto";
  const h = input.scrollHeight + 3;                                             // 내용 높이 + 테두리(1.5px × 2)
  input.style.height = (h <= 50 ? 48 : h) + "px";                               // 한 줄이면 버튼과 같은 48px. 최대 높이는 CSS 가 막는다
}
const charCount = $("#charCount");
function updateCharCount(){ const len = input.value.length; charCount.textContent = `${len}/500`; charCount.classList.toggle("show", len > 30); charCount.classList.toggle("warn", len > 450); }
input.addEventListener("input", () => { autoGrow(); updateCharCount(); });
input.addEventListener("keydown", e => {
  if (e.key === "Enter" && !e.shiftKey && !e.isComposing){ e.preventDefault(); form.requestSubmit(); }   // 한글 조합 중 Enter 는 무시
});

form.addEventListener("submit", async e => {
  e.preventDefault(); const q = input.value.trim(); if (!q || sendBtn.disabled) return;
  input.value = ""; autoGrow(); updateCharCount(); sendBtn.disabled = true;
  try { await ask(q); } finally { sendBtn.disabled = false; input.focus(); }
});
health();
loadMe();
loadDocCount();
