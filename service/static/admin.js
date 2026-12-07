let EMPLOYEE_ID = "";
function esc(s){ return String(s).replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;").replace(/'/g,"&#39;"); }
function skeletonRows(cols, n){
  const widths = ["60%","45%","30%","55%","40%","35%"];
  let html = "";
  for(let i = 0; i < (n || 5); i++){
    html += '<tr class="skeleton-row">';
    for(let c = 0; c < cols; c++) html += `<td><span class="sk-bar" style="width:${widths[(i + c) % widths.length]}"></span></td>`;
    html += "</tr>";
  }
  return html;
}
const EYE_ON = '<svg viewBox="0 0 24 24"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8S1 12 1 12z"/><circle cx="12" cy="12" r="3"/></svg>';
const EYE_OFF = '<svg viewBox="0 0 24 24"><path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94"/><path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19"/><path d="M14.12 14.12a3 3 0 1 1-4.24-4.24"/><line x1="1" y1="1" x2="23" y2="23"/></svg>';
document.querySelectorAll(".pw-toggle").forEach(btn => {
  btn.addEventListener("click", () => {
    const inp = document.getElementById(btn.dataset.target);
    const show = inp.type === "password";
    inp.type = show ? "text" : "password";
    if (show) inp.classList.add("pw-input"); else inp.classList.remove("pw-input");
    btn.innerHTML = show ? EYE_OFF : EYE_ON;
    btn.setAttribute("aria-label", show ? "비밀번호 숨기기" : "비밀번호 보기");
  });
});

/* ── 워터마크 ── */
function applyWatermark(){
  const now = new Date();
  const ts = `${now.getFullYear()}.${String(now.getMonth()+1).padStart(2,"0")}.${String(now.getDate()).padStart(2,"0")} ${String(now.getHours()).padStart(2,"0")}:${String(now.getMinutes()).padStart(2,"0")}`;
  const wm = `${EMPLOYEE_ID}  ${ts}    `.repeat(3);
  document.querySelectorAll("[data-wm]").forEach(el => el.dataset.wm = wm);
}
applyWatermark();
setInterval(applyWatermark, 60000);

/* ── 세션 타이머: 남은 시간은 서버가 정한다 (static/session.js, 아래 사용자 로드에서 시작) ── */

/* ── 페이지 전환 ── */
function showPage(id){
  document.querySelectorAll(".page-section").forEach(s => s.classList.remove("active"));
  const el = document.getElementById("page-" + id);
  if(el) el.classList.add("active");
  if(id === "dashboard"){ applyNums(); loadStats(); }
  if(id === "docs") loadDocs(1);
  if(id === "tokens"){ searchTokens(1); pqTabCount(); }                              // 인물 정리 탭 옆 남은 수도 같이
  if(id === "logs"){                                                         // 다시 들어오면 선택돼 있던 로그 탭을 새로 불러온다
    const tab = document.querySelector("#page-logs .log-tab.active");
    if(tab) tab.click(); else loadQueryLogs(1);
  }
  if(id === "users") loadUsers(1);
  if(id === "feedback") loadFeedback(1);
  if(id === "detection-review") loadDetectionReview(1);
  if(id === "keys") loadKeys();
  if(id === "doctypes") loadDocTypes();
  if(id === "users") loadAccessMap(document.getElementById("amUser").value);   // 사용자 권한 위쪽: 레벨별 열람 범위
  const sidebarId = (id === "upload" || id === "doctypes") ? "docs" : id;   // 업로드·문서 종류는 문서 관리 아래 화면
  document.querySelectorAll(".sidebar nav a").forEach(a => {
    a.classList.toggle("active", a.getAttribute("href") === "#" + sidebarId);
  });
  document.querySelector("main").scrollTop = 0;
}

/* ── 사이드바 네비게이션 ── */
document.querySelectorAll(".sidebar nav a").forEach(a => {
  a.addEventListener("click", e => {
    e.preventDefault();
    showPage(a.getAttribute("href").slice(1));
  });
});

/* ── 대시보드 링크 연동 ── */
document.addEventListener("click", e => {
  const link = e.target.closest("a.link[href^='#']");
  if(link){ e.preventDefault(); showPage(link.getAttribute("href").slice(1)); }
});

/* ── 로그아웃 ── */
const logoutModal = document.getElementById("logoutModal");
function closeLogoutModal(){                                                   // 닫고 로그아웃 버튼으로 포커스
  logoutModal.style.display = "none";
  document.getElementById("logoutBtn").focus();
}
document.getElementById("logoutBtn").addEventListener("click", () => {        // 브라우저 기본 confirm 대신 팝업
  logoutModal.style.display = "flex";
  document.getElementById("logoutConfirm").focus();
});
document.getElementById("logoutCancel").addEventListener("click", closeLogoutModal);
logoutModal.addEventListener("click", e => { if(e.target === logoutModal) closeLogoutModal(); });   // 바깥 클릭으로 닫기
document.getElementById("logoutConfirm").addEventListener("click", async () => {
  document.getElementById("logoutConfirm").disabled = true;                    // 두 번 눌림 방지
  try { sessionStorage.removeItem("dojang_chat"); } catch(e){}                   // 챗봇 화면의 이 탭 대화 기록도 같이 지움
  try { await fetch("/api/logout", {method:"POST"}); } catch(e){}
  window.location.href = "/login";
});

/* ── 모바일 메뉴 ── */
(function(){
  const toggle = document.getElementById("menuToggle");
  const sidebar = document.querySelector(".sidebar");
  const overlay = document.getElementById("sidebarOverlay");
  function openMenu(){ sidebar.classList.add("open"); overlay.classList.add("open"); }
  function closeMenu(){ sidebar.classList.remove("open"); overlay.classList.remove("open"); }
  toggle.addEventListener("click", () => sidebar.classList.contains("open") ? closeMenu() : openMenu());
  overlay.addEventListener("click", closeMenu);
  sidebar.querySelectorAll("nav a").forEach(a => a.addEventListener("click", closeMenu));
})();

/* ── 문서 관리: API 연동 ── */
const _TOKEN_RE = /<([A-Z_]+)_[0-9A-Za-z]+>/g;
const _TOKEN_CLASS = {PERSON:"person",ACCOUNT:"account",PHONE_NUMBER:"phone",EMAIL:"email",ADDRESS:"address",CARD_NUMBER:"card"};
let _docsPage = 1;
let _openDocId = null;
let _docsSort = "created_at";
let _docsOrder = "desc";

function highlightTokens(text){
  return text.replace(/</g,"&lt;").replace(/>/g,"&gt;")
    .replace(/&lt;([A-Z_]+)_([0-9A-Za-z]+)&gt;/g, (m, label, hash) => {
      const cls = _TOKEN_CLASS[label] || "person";
      return `<span class="tok ${cls}">&lt;${label}_${hash}&gt;</span>`;
    });
}

async function loadDocs(page){
  _docsPage = page || 1;
  document.getElementById("docsBody").innerHTML = skeletonRows(6);
  const docType = document.getElementById("filterDocType").value;
  const params = new URLSearchParams({page: _docsPage, size: 20});
  if(docType) params.set("doc_type", docType);
  const dateFrom = document.getElementById("filterDateFrom").value;
  const dateTo = document.getElementById("filterDateTo").value;
  if(dateFrom) params.set("date_from", dateFrom);
  if(dateTo) params.set("date_to", dateTo);
  if(_docsSort) params.set("sort", _docsSort);
  if(_docsOrder) params.set("order", _docsOrder);
  try {
    const res = await fetch("/api/admin/docs?" + params);
    if(!res.ok) throw new Error(res.status);
    const data = await res.json();

    document.getElementById("docsTotal").textContent = data.total.toLocaleString();

    const sel = document.getElementById("filterDocType");
    const curVal = sel.value;
    while(sel.options.length > 1) sel.remove(1);
    data.doc_types.forEach(t => {
      const o = document.createElement("option");
      o.value = t; o.textContent = t;
      sel.appendChild(o);
    });
    sel.value = curVal;

    closeDocDetail();
    const tbody = document.getElementById("docsBody");
    tbody.innerHTML = "";
    if(!data.docs.length){
      tbody.innerHTML = '<tr><td colspan="6" style="text-align:center;color:var(--ink2);padding:32px">조건에 맞는 문서가 없어요.</td></tr>';
    }
    data.docs.forEach(d => {
      const tr = document.createElement("tr");
      tr.innerHTML = `<td><b>${esc(d.doc_id)}</b></td><td>${esc(d.doc_type)}</td><td><span class="badge badge-ok">완료</span></td><td>${esc(d.created_time || d.created_at)}</td><td>${d.chunk_count}</td><td><button class="action-link" onclick="loadDocDetail('${esc(d.doc_id)}',this)">상세 보기</button></td>`;
      tbody.appendChild(tr);
    });

    renderPagination(data.total, data.page, data.size);

  } catch(e){
    document.getElementById("docsBody").innerHTML = '<tr><td colspan="6" style="text-align:center;color:var(--ink-red);padding:32px">문서 목록을 불러오지 못했어요.</td></tr>';
    showAdminToast("문서 목록 조회에 실패했어요.", "fail", () => loadDocs(_docsPage));
  }
  loadUploadHistory(1);
}

function renderPagination(total, page, size){
  const pages = Math.ceil(total / size);
  const el = document.getElementById("docsPagination");
  if(pages <= 1){ el.innerHTML = ""; return; }
  let html = `<button ${page<=1?"disabled":""} onclick="loadDocs(${page-1})">◀ 이전</button>`;
  html += `<span class="page-info">${page} / ${pages}</span>`;
  html += `<button ${page>=pages?"disabled":""} onclick="loadDocs(${page+1})">다음 ▶</button>`;
  el.innerHTML = html;
}

async function loadUploadHistory(page){
  page = page || 1;
  const tbody = document.getElementById("uploadHistoryBody");
  tbody.innerHTML = skeletonRows(6, 3);
  try {
    const res = await fetch(`/api/admin/upload/history?page=${page}&size=10`);
    if(!res.ok) throw new Error(res.status);
    const data = await res.json();
    tbody.innerHTML = "";
    if(!data.items.length){
      tbody.innerHTML = '<tr><td colspan="6" style="text-align:center;color:var(--ink2);padding:20px">업로드 이력이 없습니다.</td></tr>';
    } else {
      data.items.forEach(r => {
        const st = r.status === "done" ? '<span class="badge badge-ok">완료</span>'
                 : r.status === "failed" && r.recovered ? '<span class="badge badge-wait" title="이 업로드의 문서들은 나중에 다시 올려서 모두 적재됐어요">실패 → 재적재됨</span>'
                 : r.status === "failed" ? '<span class="badge badge-fail">실패</span>'
                 : '<span class="badge badge-wait">처리중</span>';
        const ids = r.doc_ids.length <= 3
          ? r.doc_ids.map(d => esc(d)).join(", ")
          : r.doc_ids.slice(0,2).map(d => esc(d)).join(", ") + ` 외 ${r.doc_ids.length - 2}건`;
        const tr = document.createElement("tr");
        tr.innerHTML = `<td>${esc(r.created_at_kst || r.created_at)}</td><td>${esc(r.user_id)}</td><td>${r.doc_count}</td><td title="${r.doc_ids.map(d=>esc(d)).join('\n')}">${ids}</td><td>${st}</td><td>${esc(r.data_file)}</td>`;
        tbody.appendChild(tr);
      });
    }
    renderLogPagination("uploadHistoryPagination", data.total, data.page, data.size, "loadUploadHistory");
  } catch(e){
    tbody.innerHTML = '<tr><td colspan="6" style="text-align:center;color:var(--ink-red);padding:20px">업로드 이력을 불러오지 못했어요.</td></tr>';
    showAdminToast("업로드 이력 조회에 실패했어요.", "fail", () => loadUploadHistory(1));
  }
}

function closeDocDetail(){
  const old = document.getElementById("doc-detail-row");
  if(old) old.remove();
  _openDocId = null;
}

async function loadDocDetail(docId, btn){
  if(_openDocId === docId){ closeDocDetail(); return; }
  closeDocDetail();
  _openDocId = docId;

  const parentTr = btn.closest("tr");
  const detailTr = document.createElement("tr");
  detailTr.id = "doc-detail-row";
  detailTr.innerHTML = '<td colspan="6" style="padding:0;border-bottom:none"><div class="doc-detail" style="margin:0;border-radius:0;border:none;border-top:2px solid var(--cap);padding:24px 28px"><span class="sk-bar" style="width:40%;display:block;margin-bottom:12px"></span><span class="sk-bar" style="width:90%;height:60px;display:block;margin-bottom:10px"></span><span class="sk-bar" style="width:25%;display:block"></span></div></td>';
  parentTr.after(detailTr);

  try {
    const res = await fetch("/api/admin/docs/" + encodeURIComponent(docId));
    if(!res.ok) throw new Error(res.status);
    const d = await res.json();
    const badges = d.token_labels.map(l => {
      const key = l.split(" ")[0].toLowerCase();
      const cls = _TOKEN_CLASS[Object.keys(_TOKEN_CLASS).find(k => k.startsWith(key.toUpperCase()))] || "person";
      return `<span class="token-badge ${cls}">${l}</span>`;
    }).join("");
    const bodyHtml = d.chunks.map(c => highlightTokens(c.masked_text)).join("<hr style='border:none;border-top:1px dashed var(--line);margin:12px 0'>");
    const allTokens = new Set();
    d.chunks.forEach(c => { if(c.tokens) c.tokens.forEach(t => allTokens.add(t)); });
    const modeLabel = _restoreMode
      ? `<span style="font-size:12.5px;color:var(--wood);font-weight:600">🔓 원문 복원 모드</span>`
      : '';
    detailTr.querySelector("td").innerHTML = `
      <div class="doc-detail" data-wm="" style="margin:0;border-radius:0;border:none;border-top:2px solid var(--cap)">
        <div class="doc-detail-header">
          <h3>문서 상세 · ${esc(d.doc_id)} ${esc(d.doc_type)}</h3>
          <div style="display:flex;align-items:center;gap:12px">
            ${modeLabel}
            <div class="token-badges">${badges}</div>
          </div>
        </div>
        <div class="doc-detail-body" id="docDetailBody" data-wm="">${bodyHtml}</div>
        <div class="doc-detail-foot">청크 ${d.chunks.length}개 · 토큰 ${allTokens.size}개${_restoreMode ? ' · 원문 복원됨' : ''}</div>
      </div>`;

    if(_restoreMode && allTokens.size > 0){
      restoreDetailTokens(d.doc_id, allTokens);
    }
    applyWatermark();
  } catch(e){
    detailTr.querySelector("td").innerHTML = '<div class="doc-detail" style="margin:0;border-radius:0;border:none;border-top:2px solid var(--cap)"><p style="color:var(--ink-red)">문서 상세를 불러오지 못했어요.</p></div>';
    detailTr.querySelector("td").setAttribute("colspan","6");
    showAdminToast("문서 상세 조회에 실패했어요.", "fail");
  }
}

function filterDocs(){ loadDocs(1); }

/* ── 문서 정렬 ── */
function pickDocSort(v){                                                           // 정렬 선택 상자 → 머리글 화살표도 같이
  const [col, order] = v.split("|");
  _docsSort = col; _docsOrder = order;
  docSortArrows();
  loadDocs(1);
}
function docSortArrows(){
  document.querySelectorAll("#docsTable .sortable").forEach(h => {
    const on = h.dataset.sort === _docsSort;
    h.classList.toggle("asc", on && _docsOrder === "asc"); h.classList.toggle("desc", on && _docsOrder === "desc");
    h.querySelector(".sort-arrow").textContent = on ? (_docsOrder === "asc" ? "↑" : "↓") : "↕";
  });
  const sel = document.getElementById("docSortSel"), v = `${_docsSort}|${_docsOrder}`;
  sel.value = [...sel.options].some(o => o.value === v) ? v : "";                    // 목록에 없는 조합(청크 수 등)이면 비움
}

function sortDocs(th){
  const col = th.dataset.sort;
  if(_docsSort === col){
    _docsOrder = _docsOrder === "asc" ? "desc" : "asc";
  } else {
    _docsSort = col;
    _docsOrder = "asc";
  }
  document.querySelectorAll("#docsTable .sortable").forEach(h => {
    h.classList.remove("asc","desc");
    h.querySelector(".sort-arrow").textContent = "↕";
  });
  docSortArrows();                                                                   // 선택 상자도 같이 맞춘다
  loadDocs(1);
}

/* ── 원문 복원 모드 ── */
let _restoreMode = false;

function setRestoreModeUI(on){                                            // 버튼·상태만 바꾼다
  _restoreMode = on;
  const btn = document.getElementById("restoreModeBtn");
  btn.classList.toggle("active", on);
  btn.textContent = on ? "🔒 원문 보기 ON" : "🔓 원문 보기";
}

function refreshCurrentPage(){                                            // 원문 보기를 켜고 끈 뒤 지금 화면의 목록을 다시 불러온다
  closeDocDetail();
  const cur = document.querySelector(".page-section.active");
  if(!cur) return;
  const id = cur.id.replace(/^page-/, "");
  if(id !== "tokens"){ showPage(id); return; }
  const name = (document.querySelector("#page-tokens .log-tab.active") || {}).textContent || "";
  const key = name.includes("인물 사전") ? "person"
            : name.includes("인물 정리") ? "desk" : name.includes("정리 기록") ? "history" : "search";
  switchTokenTab((key === "desk" || key === "history") && !_restoreMode ? "search" : key);   // 꺼지면 원문 전용 탭에서 나온다
}

function toggleRestoreMode(){
  if(_restoreMode){
    fetch("/api/reveal-off", {method: "POST"}).catch(() => {})              // 서버 상태도 끈다
      .finally(() => refreshCurrentPage());                                 // 끈 뒤 다시 불러와 원문을 가린다
    setRestoreModeUI(false);
    return;
  }
  openSecurityModal(
    "원문 보기를 켭니다. 관리실 모든 화면(문서 상세·토큰·인물·탐지 검수)에서 원문이 보이고, 문서 상세의 복원은 사유와 함께 감사 로그에 기록됩니다.",
    () => {
      setRestoreModeUI(true);
      refreshCurrentPage();                                                 // 가려져 있던 목록을 원문으로 다시 불러온다
    },
    null,
    {restore: true}
  );
}

async function restoreDetailTokens(docId, tokenSet){
  const body = document.getElementById("docDetailBody");
  if(!body) return;
  try {
    const res = await fetch("/api/admin/restore-doc-tokens", {              // 문서 번호와 함께 보낸다 (사유는 서버 세션에 있음)
      method: "POST", headers: {"Content-Type":"application/json"},
      body: JSON.stringify({doc_id: docId, tokens: Array.from(tokenSet)}),
    });
    if(res.status === 403 || res.status === 400){                           // 유지 시간이 끝났거나 사유가 없으면
      setRestoreModeUI(false);
      showAdminToast("복원 모드가 끝났어요. 다시 켜 주세요.");
      return;
    }
    if(!res.ok) return;
    const data = await res.json();
    const map = data.map || {};
    if(!Object.keys(map).length) return;
    let html = body.innerHTML;
    for(const [token, orig] of Object.entries(map)){
      const escaped = token.replace(/[<>]/g, c => c === "<" ? "&lt;" : "&gt;");
      const spanRe = new RegExp(`<span class="tok [^"]*">${escaped.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')}</span>`, "g");
      html = html.replace(spanRe, () => `<span class="restored-text" title="${escaped}">${esc(orig)}</span>`);   // 원문은 이스케이프 (함수로 넘겨 $ 치환 방지)
    }
    body.innerHTML = html;
    applyWatermark();
  } catch(e){
    showAdminToast("자동 원복에 실패했어요.", "fail");
  }
}

/* ── 인물 검수: API 연동 ── */
const _STATUS_BADGE = {pending:"badge-wait", resolved:"badge-ok", unresolved:"badge-fail"};
const _STATUS_LABEL = {pending:"미결", resolved:"해결", unresolved:"미해결"};
const _ROLE_KR = {employee:"직원", customer:"고객", agent:"상담원", guardian:"법정대리인", unknown:"미확인"};
// (2026-12-07) '인물 검수' 탭을 없애고 '인물 정리'로 합쳤다. 판정 API(/api/admin/reviews)는 서버에 그대로 남아 있다.

/* ── 문서 업로드 ── */
function showUpload(){ showPage("upload"); resetUpload(); }
function backToDocs(){ showPage("docs"); }
function resetUpload(){
  _pendingFiles = [];
  if(_pollTimer){ clearInterval(_pollTimer); _pollTimer = null; }
  ["uploadStep1","uploadStep2","uploadStep3"].forEach(id => {
    document.getElementById(id).className = "step";
  });
  document.getElementById("uploadStep1").classList.add("active");
  document.getElementById("selectedFiles").style.display = "none";
  document.getElementById("processSection").style.display = "none";
  document.getElementById("processCards").innerHTML = "";
  document.getElementById("fileListBody").innerHTML = "";
}
function resetUploadFull(){
  resetUpload();
  _currentJobId = null;
  document.getElementById("dropZone").style.pointerEvents = "";
  document.getElementById("dropZone").style.opacity = "";
  document.getElementById("fileInput").disabled = false;
  document.getElementById("uploadStartBtn").disabled = true;
  document.getElementById("uploadCountBtn").textContent = "0";
  const warnEl = document.getElementById("uploadWarnings");
  if(warnEl) warnEl.style.display = "none";
  const checkAll = document.getElementById("uploadCheckAll");
  if(checkAll) checkAll.checked = true;
}
let DOC_TYPES = ["상담기록","메일","민원","회의록"];
(async function loadDocTypes(){
  try {
    const res = await fetch("/api/admin/doc-types");
    if(res.ok){ const data = await res.json(); if(data.doc_types.length) DOC_TYPES = data.doc_types; }
  } catch{}
})();
function buildTypeOpts(selected){
  let html = '<option value="">-- 선택 --</option>';
  DOC_TYPES.forEach(t => { html += `<option${t===selected?" selected":""}>${esc(t)}</option>`; });
  html += '<option value="__custom__">직접 입력…</option>';
  return html;
}
function handleTypeChange(sel){
  if(sel.value !== "__custom__") return;
  const inp = document.createElement("input");
  inp.type = "text"; inp.className = "upload-type-input";
  inp.placeholder = "문서 유형 입력";
  inp.style.cssText = "font:inherit;padding:6px 10px;border:1px solid var(--line);border-radius:6px;width:120px";
  inp.addEventListener("input", () => validateUpload());
  sel.replaceWith(inp);
  inp.focus();
  validateUpload();
}
let _pendingFiles = [];
(function(){
  const dz = document.getElementById("dropZone");
  const fi = document.getElementById("fileInput");
  if(!dz) return;
  dz.addEventListener("click", () => fi.click());
  dz.addEventListener("dragover", e => { e.preventDefault(); dz.classList.add("dragover"); });
  dz.addEventListener("dragleave", () => dz.classList.remove("dragover"));
  dz.addEventListener("drop", e => { e.preventDefault(); dz.classList.remove("dragover"); addFiles(e.dataTransfer.files); });
  fi.addEventListener("change", () => { addFiles(fi.files); fi.value = ""; });
})();
function addFiles(files){
  if(!files.length) return;
  document.getElementById("uploadStep1").className = "step done";
  document.getElementById("uploadStep2").className = "step active";
  document.getElementById("selectedFiles").style.display = "block";
  const tbody = document.getElementById("fileListBody");
  const opts = buildTypeOpts("");
  Array.from(files).forEach(f => {
    const ext = f.name.split(".").pop().toLowerCase();
    if(!["txt","json","jsonl"].includes(ext)){
      showAdminToast(f.name + ": 지원하지 않는 형식입니다. (txt, json, jsonl만 가능)", "fail");
      return;
    }
    const idx = _pendingFiles.length;
    _pendingFiles.push(f);
    if(ext === "txt"){
      const tr = document.createElement("tr");
      tr.dataset.fileIdx = idx;
      tr.dataset.fileType = "txt";
      const guess = DOC_TYPES.find(t => f.name.includes(t)) || "";
      tr.innerHTML = "<td><input type='checkbox' class='upload-check' checked onchange='validateUpload()'></td>"
        + "<td>" + esc(f.name) + "</td>"
        + '<td><input type="text" class="upload-id-input" placeholder="문서 ID 입력" style="font:inherit;padding:6px 10px;border:1px solid var(--line);border-radius:6px;width:120px" oninput="validateUpload()"></td>'
        + "<td><select class='upload-type-sel' style='font:inherit;padding:6px 10px;border:1px solid var(--line);border-radius:6px' onchange='handleTypeChange(this);validateUpload()'>" + buildTypeOpts(guess) + "</select></td>"
        + "<td><span class='upload-status'></span></td>"
        + "<td><button class='action-link' onclick='removeFile(this)'>빼기</button></td>";
      tbody.appendChild(tr);
    } else {
      const tr = document.createElement("tr");
      tr.dataset.fileIdx = idx;
      tr.dataset.fileType = "jsonl";
      tr.innerHTML = "<td><input type='checkbox' class='upload-check' checked onchange='validateUpload()'></td><td>" + esc(f.name) + "</td><td class='jsonl-id-summary' style='font-size:13px'>검증 중…</td><td class='jsonl-type-summary' style='font-size:13px'></td><td><span class='upload-status'></span></td><td><button class='action-link' onclick='removeFile(this)'>빼기</button></td>";
      tbody.appendChild(tr);
      f.text().then(async text => {
        const lines = text.trim().split("\n").filter(l => l.trim());
        const missing = [];
        const seenIds = new Set();
        const validIds = [];
        lines.forEach((l, i) => {
          try {
            const obj = JSON.parse(l.trim());
            const lacks = ["id","text","doc_type"].filter(k => !obj[k]);
            if(lacks.length) missing.push("line " + (i+1) + ": " + lacks.join(", ") + " 누락");
            if(obj.id && seenIds.has(obj.id)) missing.push("line " + (i+1) + ": " + obj.id + " 중복 ID");
            if(obj.id){ seenIds.add(obj.id); validIds.push(obj.id); }
          } catch(e){ missing.push("line " + (i+1) + ": JSON 파싱 실패"); }
        });
        if(!missing.length && validIds.length){
          try {
            const res = await fetch("/api/admin/upload/check-ids", {
              method:"POST", headers:{"Content-Type":"application/json"},
              body: JSON.stringify({ids: validIds})
            });
            if(res.ok){
              const data = await res.json();
              data.duplicates.forEach(did => missing.push(did + ": 이미 적재된 문서 ID"));
            } else {
              console.warn("check-ids 응답 오류:", res.status);
            }
          } catch(e){ console.warn("check-ids 호출 실패:", e); }
        }
        if(missing.length){
          tr.querySelector(".jsonl-id-summary").innerHTML = '<span style="color:var(--ink-red);font-size:12px">' + missing.slice(0,5).map(m => esc(m)).join("<br>") + (missing.length > 5 ? "<br>… 외 " + (missing.length-5) + "건" : "") + '</span>';
          tr.querySelector(".jsonl-type-summary").textContent = "";
          const hasMissing = missing.some(m => m.includes("누락") || m.includes("파싱"));
          const cb = tr.querySelector(".upload-check");
          if(hasMissing){
            tr.querySelector(".upload-status").innerHTML = '<span style="color:var(--ink-red)">누락 있음</span>';
            tr.dataset.valid = "false";
            cb.checked = false;
            cb.disabled = true;
          } else {
            tr.querySelector(".upload-status").innerHTML = '<span style="color:var(--warn)">중복 제외 적재</span>';
            tr.dataset.valid = "true";
          }
        } else {
          const ids = [];
          const types = new Set();
          lines.forEach(l => { try { const o = JSON.parse(l.trim()); ids.push(o.id); types.add(o.doc_type); } catch(e){} });
          const idSummary = ids.length <= 2 ? ids.join(", ") : ids[0] + " 외 " + (ids.length-1) + "건";
          const typeSummary = [...types].join(", ");
          tr.querySelector(".jsonl-id-summary").textContent = idSummary;
          tr.querySelector(".jsonl-type-summary").textContent = typeSummary;
          tr.querySelector(".upload-status").innerHTML = '<span style="color:var(--ok)">OK</span>';
          tr.dataset.valid = "true";
        }
        validateUpload();
      });
    }
  });
  validateUpload();
}
function removeFile(btn){ const tr = btn.closest("tr"); _pendingFiles[parseInt(tr.dataset.fileIdx)] = null; tr.remove(); updateFileCount(); validateUpload(); }
function updateFileCount(){
  const n = document.getElementById("fileListBody").children.length;
  document.getElementById("uploadCountBtn").textContent = n;
  if(!n) resetUpload();
}
function validateUpload(){
  const rows = Array.from(document.getElementById("fileListBody").children);
  if(!rows.length){ document.getElementById("uploadStartBtn").disabled = true; document.getElementById("uploadCountBtn").textContent = 0; return; }
  let checkedCount = 0;
  let checkedValid = true;
  rows.forEach(tr => {
    const cb = tr.querySelector(".upload-check");
    if(!cb || !cb.checked) return;
    checkedCount++;
    if(tr.dataset.fileType === "txt"){
      const idInput = tr.querySelector(".upload-id-input");
      const typeSel = tr.querySelector(".upload-type-sel") || tr.querySelector(".upload-type-input");
      const status = tr.querySelector(".upload-status");
      const msgs = [];
      if(!idInput || !idInput.value.trim()) msgs.push("id");
      if(!typeSel || !typeSel.value || typeSel.value === "__custom__") msgs.push("doc_type");
      if(msgs.length){
        status.innerHTML = '<span style="color:var(--ink-red)">' + msgs.join(", ") + ' 필요</span>';
        checkedValid = false;
      } else {
        status.innerHTML = '<span style="color:var(--ok)">OK</span>';
      }
    } else if(tr.dataset.fileType === "jsonl"){
      if(tr.dataset.valid !== "true") checkedValid = false;
    }
  });
  document.getElementById("uploadCountBtn").textContent = checkedCount;
  document.getElementById("uploadStartBtn").disabled = !checkedCount || !checkedValid;
  const warnEl = document.getElementById("uploadWarnings");
  const hasDisabled = rows.some(tr => { const cb = tr.querySelector(".upload-check"); return cb && cb.disabled; });
  const hasDup = rows.some(tr => tr.dataset.valid === "true" && tr.querySelector(".upload-status")?.textContent.includes("중복"));
  const msgs = [];
  if(hasDisabled) msgs.push('⛔ 필수 항목(id, text, doc_type)이 누락된 파일은 업로드할 수 없습니다. 문서를 수정 후 다시 시도해주세요.');
  if(hasDup) msgs.push('⚠ 이미 적재된 문서 ID는 중복으로 처리되어 DB에 저장되지 않습니다.');
  if(checkedCount && !checkedValid) msgs.push('⛔ 선택한 파일의 id와 doc_type을 입력해주세요.');
  if(msgs.length){
    warnEl.style.display = "block";
    warnEl.innerHTML = msgs.map(m => {
      const isError = m.startsWith("⛔");
      return '<div style="padding:4px 0;color:' + (isError ? 'var(--ink-red)' : 'var(--warn)') + '">' + m + '</div>';
    }).join("");
  } else {
    warnEl.style.display = "none";
  }
}
function toggleAllUpload(master){
  document.querySelectorAll("#fileListBody .upload-check").forEach(cb => {
    if(!cb.disabled){ cb.checked = master.checked; }
  });
  validateUpload();
}
let _currentJobId = null;
let _pollTimer = null;

async function startUpload(){
  const rows = Array.from(document.getElementById("fileListBody").children);
  if(!rows.length) return;

  const formData = new FormData();
  const docTypes = [];
  const docIds = [];
  rows.forEach(tr => {
    const cb = tr.querySelector(".upload-check");
    if(!cb || !cb.checked) return;
    const idx = parseInt(tr.dataset.fileIdx);
    const file = _pendingFiles[idx];
    if(!file) return;
    if(tr.dataset.fileType === "txt"){
      const idInput = tr.querySelector(".upload-id-input");
      const typeSel = tr.querySelector(".upload-type-sel") || tr.querySelector(".upload-type-input");
      docIds.push(idInput ? idInput.value.trim() : "");
      docTypes.push(typeSel ? typeSel.value : "");
    } else {
      docIds.push("");
      docTypes.push("");
    }
    formData.append("files", file);
  });
  formData.append("doc_types", docTypes.join(","));
  formData.append("doc_ids_str", docIds.join(","));

  document.getElementById("uploadStep2").className = "step done";
  document.getElementById("uploadStep3").className = "step active";
  document.getElementById("selectedFiles").style.display = "none";
  document.getElementById("processSection").style.display = "block";
  document.getElementById("processCards").innerHTML = '<p style="color:var(--ink2);text-align:center;padding:32px">업로드 중…</p>';

  try {
    const res = await fetch("/api/admin/upload", {method:"POST", body: formData});
    if(!res.ok){
      const err = await res.json().catch(()=>({}));
      throw new Error(err.detail || "업로드 실패");
    }
    const data = await res.json();
    _currentJobId = data.job_id;
    if(data.errors && data.errors.length){
      document.getElementById("processCards").insertAdjacentHTML("afterbegin",
        '<div class="process-note" style="margin-bottom:14px;color:var(--warn)">⚠ ' + data.errors.map(e => esc(e)).join("<br>") + '</div>');
    }
    startPolling();
  } catch(e){
    document.getElementById("processCards").innerHTML = '<div class="process-note" style="color:var(--ink-red)">업로드 실패: ' + esc(e.message) + '</div>';
  }
}

function startPolling(){
  if(!_currentJobId) return;
  pollOnce();
  _pollTimer = setInterval(pollOnce, 1500);
}

async function pollOnce(){
  if(!_currentJobId) return;
  try {
    const res = await fetch("/api/admin/upload/jobs/" + _currentJobId);
    if(!res.ok) return;
    const job = await res.json();
    renderJobProgress(job);
    if(job.status !== "processing"){
      clearInterval(_pollTimer);
      _pollTimer = null;
    }
  } catch(e){}
}

function renderJobProgress(job){
  const container = document.getElementById("processCards");
  const isDone = job.status === "done";
  const isFail = job.status === "failed";
  const isRunning = job.status === "processing";

  const STEPS = ["파일 저장","탐지·가명처리","임베딩","적재"];
  const step = job.current_step || "";
  let activeIdx = 0;
  if(step.includes("ingest")) activeIdx = 1;
  if(step.includes("임베딩")) activeIdx = 2;
  if(step.includes("적재") && !isDone) activeIdx = 3;

  let html = '<div class="process-card' + (isRunning ? " pending" : "") + '">';
  html += '<div class="process-header">';
  html += '<strong>' + esc(job.data_file || "upload") + ' · ' + job.total_docs + '건</strong>';
  const statusCls = isDone ? "ok" : (isFail ? "" : "wait");
  const statusText = isDone ? "적재 완료" : (isFail ? "실패" : "처리 중");
  html += '<span class="status-text ' + statusCls + '"' + (isFail ? ' style="color:var(--ink-red)"' : '') + '>' + statusText + '</span>';
  html += '</div>';

  html += '<div class="process-steps">';
  for(let i = 0; i < STEPS.length; i++){
    let cls = "";
    if(isDone) cls = "done";
    else if(isFail && i > activeIdx) cls = "";
    else if(i < activeIdx) cls = "done";
    else if(i === activeIdx && isRunning) cls = "current";
    html += '<span class="ps ' + cls + '">' + STEPS[i] + '</span>';
  }
  html += '</div>';

  if(isRunning){
    html += '<div style="margin-top:10px;font-size:13px;color:var(--ink2)">📋 ' + esc(step) + '</div>';
  }
  if(isDone){
    html += '<div style="margin-top:10px;font-size:13px;color:var(--ok)">문서 ' + job.total_docs + '건 적재가 완료되었습니다.</div>';
  }
  if(isFail){
    html += '<div style="margin-top:10px;font-size:13px;color:var(--ink-red)">' + esc(step) + '</div>';
    if(job.output) html += '<pre style="margin-top:8px;font-size:12px;color:var(--ink2);background:var(--bg);padding:12px;border-radius:8px;overflow-x:auto;white-space:pre-wrap">' + esc(job.output.slice(-500)) + '</pre>';
  }
  html += '</div>';

  if(!isRunning){
    html += '<div class="process-note" style="display:flex;gap:16px;align-items:center;flex-wrap:wrap">';
    html += '<a href="#" onclick="event.preventDefault();showPage(\'docs\')" style="color:var(--cap);font-weight:600">문서 관리에서 확인 →</a>';
    html += '<button class="btn-primary" style="font-size:13px;padding:6px 16px" onclick="resetUploadFull()">새 업로드</button>';
    html += '</div>';
    document.getElementById("dropZone").style.pointerEvents = "none";
    document.getElementById("dropZone").style.opacity = "0.4";
    document.getElementById("fileInput").disabled = true;
  }
  container.innerHTML = html;
}

/* ── 대시보드 통계 조회 ── */
/* ── 대시보드: 남은 건수 가리기 ── */
function numsHidden(){ try { return localStorage.getItem("dash_show_nums") !== "1"; } catch(e){ return true; } }   // 기본은 가림
function applyNums(){
  const hide = numsHidden();
  document.getElementById("page-dashboard").classList.toggle("hide-nums", hide);
  document.getElementById("numToggle").textContent = hide ? "👁 남은 건수 보기" : "🙈 남은 건수 가리기";
}
function toggleNums(){
  try { localStorage.setItem("dash_show_nums", numsHidden() ? "1" : "0"); } catch(e){}   // 이 브라우저에만 기억
  applyNums();
}

/* ── 대시보드: 사용 현황 그래프 (외부 라이브러리 없이 SVG) ── */
let _actTimer = null;
async function loadActivity(){
  clearTimeout(_actTimer);
  try {
    const res = await fetch("/api/admin/dashboard-activity?days=14");
    if(!res.ok) throw new Error(res.status);
    const a = await res.json();
    document.getElementById("kpiOnline").innerHTML = `${a.online}<small>명</small>`;
    const lv = Object.entries(a.online_by_level || {}).map(([k, v]) => `${k} ${v}`).join(" · ");
    document.getElementById("kpiOnlineSub").textContent = `최근 ${a.online_window_min}분 안에 활동` + (lv ? ` · ${lv}` : "");
    document.getElementById("kpiQueries").innerHTML = `${a.queries_today.toLocaleString()}<small>건</small>`;
    document.getElementById("kpiUsers").innerHTML = `${a.users_today.toLocaleString()}<small>명</small>`;
    document.getElementById("kpiRestores").innerHTML = `${a.restores_today.toLocaleString()}<small>건</small>`;
    const md = d => d.slice(5).replace("-", "/");                                     // '12/01'
    barChart("chartQueries", a.queries_by_day.map(x => ({label: md(x.day), value: x.count, tip: `${x.day} · 질의 ${x.count}건`})), {labelEvery: 2, lastStrong: true, strongLabel: "오늘"});
    const nowH = a.now_hour ?? new Date().getHours();                               // 서버가 알려 준 한국 시각
    barChart("chartHours", a.queries_today_by_hour.map(x => ({label: String(x.hour), value: x.count, tip: `${x.hour}시 · 질의 ${x.count}건`,
                                                                dim: x.hour > nowH, strong: x.hour === nowH})), {labelEvery: 3, empty: "오늘은 아직 질의가 없어요"});   // 지금 시각 막대는 숫자 표시
    barChart("chartDocsDay", a.docs_by_day.map(x => ({label: md(x.day), value: x.count, tip: `${x.day} · 문서 ${x.count}건`})), {labelEvery: 2, lastStrong: true, strongLabel: "오늘"});
    hbarChart("chartDocsType", a.docs_by_type.map(x => ({label: x.doc_type, value: x.count, tip: `${x.doc_type} · 문서 ${x.count}건`})));
    const t = new Date();
    document.getElementById("actUpdated").textContent = `${String(t.getHours()).padStart(2,"0")}:${String(t.getMinutes()).padStart(2,"0")} 기준 · 1분마다 새로 고침`;
    loadSummary();                                                                   // 위쪽 '창구 한눈에' (어제 대비·요일·결과·복원·할 일)
  } catch(e){
    console.warn("사용 현황 조회 실패:", e);
    document.getElementById("actUpdated").textContent = "불러오지 못했어요";
  }
  if(document.getElementById("page-dashboard").classList.contains("active"))           // 대시보드를 보고 있을 때만 1분마다
    _actTimer = setTimeout(loadActivity, 60000);
}

function niceMax(v){                                                              // 축 최댓값을 보기 좋은 수로 (1·2·5 단위)
  if(v <= 4) return 4;
  const p = Math.pow(10, Math.floor(Math.log10(v))), n = v / p;
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10) * p;
}
function chartTip(e, text){
  const tip = document.getElementById("chartTip");
  if(!text){ tip.style.display = "none"; return; }
  tip.textContent = text; tip.style.display = "block";
  tip.style.left = (e.clientX + 12) + "px"; tip.style.top = (e.clientY - 34) + "px";
}

const HATCH = (id) => `<defs><pattern id="${id}" width="7" height="7" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
  <rect width="7" height="7" fill="#d9e7dd"/><line x1="0" y1="0" x2="0" y2="7" stroke="#9fbfaa" stroke-width="3"/></pattern></defs>`;   // 세이지 빗금 무늬

function chartSum(el, text){                                                      // 카드 오른쪽 위 합계 (예: '합계 102건')
  const card = el.closest(".chart-card");                                         // 그래프가 들어 있는 카드
  if(!card) return;                                                               // 카드 밖이면 건너뜀
  let sum = card.querySelector(".chart-sum");                                     // 이미 만든 합계 칸 찾기
  if(!sum){ sum = document.createElement("div"); sum.className = "chart-sum"; card.prepend(sum); }   // 없으면 새로 만들어 맨 앞에
  sum.innerHTML = text;                                                           // 합계 글자 넣기
}

function barChart(id, data, opt = {}){                                            // 세로 막대 (빗금 막대 + 강조 막대는 진하게)
  const el = document.getElementById(id);                                         // 그래프를 그릴 칸
  const total = data.reduce((a, d) => a + d.value, 0);                            // 전체 합계
  chartSum(el, total ? `<b>${total.toLocaleString()}</b><small>${opt.unit || "건"}</small>` : "");   // 카드 오른쪽 위에 합계
  if(!data.length || !total){                                                     // 기록이 하나도 없으면
    el.innerHTML = `<div class="chart-empty"><span>📭</span>${opt.empty || "아직 기록이 없어요"}</div>`; return;   // 빈 상태 안내
  }
  const W = 520, H = 180, L = 34, R = 6, T = 18, B = 24;                          // 그림 크기와 여백
  const max = niceMax(Math.max(...data.map(d => d.value)));                       // 축 최댓값 (보기 좋은 수)
  const step = (W - L - R) / data.length;                                         // 막대 한 칸 너비
  const bw = Math.max(5, Math.min(26, step * 0.68));                              // 막대 너비 (칸의 68%)
  const rad = Math.min(bw / 2, 7);                                                // 막대 모서리 둥글기
  const y = v => T + (H - T - B) * (1 - v / max);                                 // 값 → 세로 위치
  const hid = `hatch_${id}`;                                                      // 이 그래프 전용 빗금 무늬 id
  const peak = Math.max(...data.map(d => d.value));                               // 가장 큰 값 (숫자 표시용)
  let g = HATCH(hid);                                                             // 무늬 정의부터
  for(let i = 0; i <= 2; i++){                                                    // 가로 눈금 3줄 (0, 절반, 최대)
    const v = max * i / 2, yy = y(v);                                             // 눈금 값과 위치
    g += `<line class="gl" x1="${L}" x2="${W - R}" y1="${yy}" y2="${yy}"/><text class="ax" x="${L - 8}" y="${yy + 3.5}" text-anchor="end">${Math.round(v).toLocaleString()}</text>`;
  }
  data.forEach((d, i) => {
    const x = L + step * i + (step - bw) / 2, base = y(0);                         // 막대 왼쪽 위치와 기준선
    let h = base - y(d.value);                                                    // 막대 높이
    if(d.value > 0 && h < 4) h = 4;                                               // 1건이어도 보이게 최소 4px
    const strong = (opt.lastStrong && i === data.length - 1) || d.strong;         // 오늘·지금 막대인지
    const fill = strong ? 'fill="#4f7d63"' : `fill="url(#${hid})" stroke="#9fbfaa" stroke-width="1"`;   // 강조는 진하게, 나머지는 빗금
    const track = `<rect x="${x}" y="${T}" width="${bw}" height="${base - T}" rx="${rad}" class="${d.dim ? "trk dim" : "trk"}"/>`;   // 막대 뒤 옅은 바탕
    const bar = d.value ? `<rect x="${x}" y="${base - h}" width="${bw}" height="${h}" rx="${Math.min(rad, h / 2)}" ${fill}/>` : "";   // 실제 값 막대
    const showNum = d.value && (strong || d.value === peak);                       // 강조 막대와 가장 큰 막대만 숫자
    const num = showNum ? `<text class="lbl${strong ? " strong" : ""}" x="${x + bw / 2}" y="${base - h - 5}" text-anchor="middle">${d.value.toLocaleString()}</text>` : "";
    g += `<g class="b" onmousemove="chartTip(event,'${esc(d.tip)}')" onmouseleave="chartTip(event,null)">
            <rect class="hit" x="${L + step * i}" y="${T}" width="${step}" height="${H - T - B}"/>${track}${bar}${num}</g>`;   // 마우스 영역은 막대보다 넓게
    if(i % (opt.labelEvery || 1) === 0 || i === data.length - 1)                  // 아래 날짜·시간 글자 (건너뛰며)
      g += `<text class="ax${strong ? " strong" : ""}" x="${x + bw / 2}" y="${H - 6}" text-anchor="middle">${esc(strong && opt.strongLabel ? opt.strongLabel : d.label)}</text>`;
  });
  el.innerHTML = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(el.previousElementSibling?.textContent || "")}">${g}</svg>`;   // 그림 넣기
}

function hbarChart(id, data){                                                     // 가로 막대 (종류별 비교, 값은 막대 끝에)
  const el = document.getElementById(id);                                         // 그래프를 그릴 칸
  const total = data.reduce((a, d) => a + d.value, 0);                            // 전체 문서 수
  chartSum(el, total ? `<b>${data.length}</b><small>종</small> · <b>${total.toLocaleString()}</b><small>건</small>` : "");   // 종류 수 · 문서 수
  if(!data.length){ el.innerHTML = '<div class="chart-empty"><span>📭</span>아직 기록이 없어요</div>'; return; }   // 빈 상태 안내
  const top = data.slice(0, 8);                                                   // 8개까지 보이고 나머지는 '기타'
  if(data.length > 8) top.push({label: "기타", value: data.slice(8).reduce((s, d) => s + d.value, 0), tip: `기타 ${data.length - 8}종`, other: true});
  const W = 520, rowH = 22, L = 96, R = 44, H = top.length * rowH + 2;            // 그림 크기와 여백
  const max = Math.max(...top.map(d => d.value));                                 // 가장 긴 막대 기준
  const hid = `hatch_${id}`;                                                      // 이 그래프 전용 빗금 무늬 id
  let g = HATCH(hid);                                                             // 무늬 정의부터
  top.forEach((d, i) => {
    const yy = 2 + i * rowH, bh = rowH - 8, w = Math.max(bh, (W - L - R) * d.value / max);   // 줄 위치·막대 두께·길이
    const fill = d.other ? `fill="url(#${hid})" stroke="#9fbfaa" stroke-width="1"` : i === 0 ? 'fill="#4f7d63"' : 'fill="#8fb39b"';   // 1등은 진하게, 기타는 빗금
    g += `<g class="b" onmousemove="chartTip(event,'${esc(d.tip || d.label)}')" onmouseleave="chartTip(event,null)">
            <rect class="hit" x="0" y="${yy - 3}" width="${W}" height="${rowH}"/>
            <text class="ax" x="${L - 10}" y="${yy + bh - 3}" text-anchor="end">${esc(d.label.length > 9 ? d.label.slice(0, 8) + "…" : d.label)}</text>
            <rect class="trk" x="${L}" y="${yy}" width="${W - L - R}" height="${bh}" rx="${bh / 2}"/>
            <rect x="${L}" y="${yy}" width="${w}" height="${bh}" rx="${bh / 2}" ${fill}/>
            <text class="lbl" x="${L + w + 7}" y="${yy + bh - 3}">${d.value.toLocaleString()}</text></g>`;   // 막대 끝에 숫자
  });
  el.innerHTML = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="문서 종류별 적재">${g}</svg>`;   // 그림 넣기
}

async function loadStats(){
  try {
    const res = await fetch("/api/admin/stats");
    if(!res.ok) throw new Error(res.status);
    const s = await res.json();

    document.getElementById("totalDocs").innerHTML = `${s.total_docs.toLocaleString()}<small>건</small>`;
    document.getElementById("todayDocs").innerHTML = `${(s.today_docs_kst ?? s.today_docs).toLocaleString()}<small>건</small>`;   // 한국 날짜 기준
    const failOpen = s.fail_docs_open ?? s.fail_docs;                                  // 아직 적재 안 된 실패 문서만
    document.getElementById("failDocs").innerHTML = `${failOpen.toLocaleString()}<small>건</small>`;
    const failLink = document.querySelector("#failDocs + .link");
    if(failLink) failLink.textContent = failOpen ? "실패 사유 확인 →"
      : (s.fail_docs ? `실패 기록 ${s.fail_docs}건은 모두 다시 적재됨 →` : "실패 없음 →");

    const reviewTotal = s.review_pending + s.review_unresolved;                        // 남은 인물 검수
    const reviewAll = reviewTotal + s.review_resolved;
    const rPct = reviewAll ? Math.floor(s.review_resolved / reviewAll * 100) : 100;     // 처리한 비율 (내림: 100%는 다 끝났을 때만)
    document.getElementById("reviewCount").innerHTML = `${rPct}<small>% 처리</small>`;
    document.getElementById("reviewBar").style.width = rPct + "%";
    document.getElementById("reviewSub").innerHTML = reviewTotal
      ? `확정 전 <b class="mask-num">${reviewTotal.toLocaleString()}</b>건 · 확정 <span class="mask-num">${s.review_resolved.toLocaleString()}</span>건`
      : "모든 인물 검수 완료";
    const drCount = s.detection_unreviewed || 0, drAll = s.detection_total || 0;       // 탐지 검수
    const dPct = drAll ? Math.floor((drAll - drCount) / drAll * 100) : 100;
    document.getElementById("detectionReviewCount").innerHTML = `${dPct}<small>% 처리</small>`;
    document.getElementById("detectionBar").style.width = dPct + "%";
    document.getElementById("detectionReviewSub").innerHTML = drCount > 0
      ? `남은 토큰 <b class="mask-num">${drCount.toLocaleString()}</b>개` : "모든 토큰 검수 완료";
    loadActivity();                                                                    // 아래 사용 현황 그래프
    document.getElementById("feedbackGoodCount").innerHTML = `${(s.feedback_good || 0).toLocaleString()}<small>건</small>`;
    document.getElementById("feedbackBadCount").innerHTML = `${(s.feedback_bad || 0).toLocaleString()}<small>건</small>`;
    document.getElementById("feedbackGoodSub").textContent = "도움 됨";
    document.getElementById("feedbackBadSub").textContent = (s.feedback_bad || 0) > 0 ? "확인이 필요해요" : "신고 없음";
  } catch(e) {
    document.getElementById("totalDocs").innerHTML = `?<small>건</small>`;
    document.getElementById("todayDocs").innerHTML = `?<small>건</small>`;
    document.getElementById("failDocs").innerHTML = `?<small>건</small>`;
    document.getElementById("reviewCount").innerHTML = `?<small>%</small>`;
    document.getElementById("reviewSub").textContent = "서버 연결 실패";
    showAdminToast("대시보드 통계 조회에 실패했어요.", "fail", () => loadStats());
    document.getElementById("detectionReviewCount").innerHTML = `?<small>%</small>`;
    document.getElementById("detectionReviewSub").textContent = "서버 연결 실패";
  }
}
/* ── 질의·감사 로그 ── */
let _currentLogTab = "query";

function switchLogTab(tab, btn){
  _currentLogTab = tab;
  document.querySelectorAll("#page-logs .log-tab").forEach(b => b.classList.remove("active"));
  btn.classList.add("active");
  ["query","restore","policy"].forEach(t => {
    document.getElementById("logTab-" + t).style.display = t === tab ? "" : "none";
  });
  if(tab === "query"){ loadQueryLogs(1); loadQueryStats(); }                     // 질의 로그 + 위쪽 결과 그래프
  else if(tab === "restore"){ loadRestoreLogs(1); loadRestoreStats(); }          // 복원 로그 + 위쪽 복원 현황 그래프
  else loadPolicyLogs(1);
}

const _STATE_LABEL = {answered:"응답",no_result:"결과없음",withheld:"보류",search_only:"검색만",clarify:"확인요청",error:"오류"};
const _STATE_BADGE_CLS = {answered:"badge-ok",no_result:"badge-wait",withheld:"badge-fail",error:"badge-fail"};

function fmtTime(iso){
  if(!iso) return "-";
  const d = new Date(iso);
  return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}-${String(d.getDate()).padStart(2,"0")} ${String(d.getHours()).padStart(2,"0")}:${String(d.getMinutes()).padStart(2,"0")}`;
}

async function loadQueryLogs(page){
  document.getElementById("queryLogBody").innerHTML = skeletonRows(7);
  const params = new URLSearchParams({page, size: 20});
  const uid = document.getElementById("logQueryUser").value.trim();
  const state = document.getElementById("logQueryState").value;
  const df = document.getElementById("logQueryDateFrom").value;
  const dt = document.getElementById("logQueryDateTo").value;
  if(uid) params.set("user_id", uid);
  if(state) params.set("state", state);
  if(df) params.set("date_from", df);
  if(dt) params.set("date_to", dt);
  try {
    const res = await fetch("/api/admin/logs/query?" + params);
    if(!res.ok) throw new Error(res.status);
    const data = await res.json();
    document.getElementById("logsTotal").textContent = data.total.toLocaleString();
    const tbody = document.getElementById("queryLogBody");
    tbody.innerHTML = "";
    if(!data.items.length){
      tbody.innerHTML = '<tr><td colspan="7" style="text-align:center;color:var(--ink2);padding:32px">질의 로그가 없어요.</td></tr>';
    }
    data.items.forEach(r => {
      const tr = document.createElement("tr");
      const badgeCls = _STATE_BADGE_CLS[r.state] || "badge-wait";
      const stateText = _STATE_LABEL[r.state] || r.state;
      const docs = r.returned_doc_ids.length ? r.returned_doc_ids.map(d => esc(d)).join(", ") : "-";
      const query = r.masked_query.length > 60 ? r.masked_query.slice(0,60) + "…" : r.masked_query;
      tr.innerHTML = `<td style="white-space:nowrap;font-size:12.5px">${fmtTime(r.created_at)}</td><td>${esc(r.user_id)}</td><td>Lv${r.level}</td><td title="${esc(r.masked_query)}">${esc(query)}</td><td><span class="badge ${badgeCls}">${stateText}</span></td><td style="font-size:12.5px">${docs}</td><td>${r.latency_ms != null ? r.latency_ms : "-"}</td>`;
      tbody.appendChild(tr);
    });
    renderLogPagination("queryLogPagination", data.total, data.page, data.size, "loadQueryLogs");
  } catch(e){
    document.getElementById("queryLogBody").innerHTML = '<tr><td colspan="7" style="text-align:center;color:var(--ink-red);padding:32px">질의 로그를 불러오지 못했어요.</td></tr>';
    showAdminToast("질의 로그 조회에 실패했어요.", "fail", () => loadQueryLogs(1));
  }
}

async function loadRestoreLogs(page){
  document.getElementById("restoreLogBody").innerHTML = skeletonRows(9);
  const params = new URLSearchParams({page, size: 20});
  const uid = document.getElementById("logRestoreUser").value.trim();
  const df = document.getElementById("logRestoreDateFrom").value;
  const dt = document.getElementById("logRestoreDateTo").value;
  if(uid) params.set("user_id", uid);
  if(df) params.set("date_from", df);
  if(dt) params.set("date_to", dt);
  try {
    const res = await fetch("/api/admin/logs/restore?" + params);
    if(!res.ok) throw new Error(res.status);
    const data = await res.json();
    document.getElementById("logsTotal").textContent = data.total.toLocaleString();
    const tbody = document.getElementById("restoreLogBody");
    tbody.innerHTML = "";
    if(!data.items.length){
      tbody.innerHTML = '<tr><td colspan="9" style="text-align:center;color:var(--ink2);padding:32px">복원 로그가 없어요.</td></tr>';
    }
    data.items.forEach(r => {
      const tr = document.createElement("tr");
      tr.innerHTML = `<td style="white-space:nowrap;font-size:12.5px">${fmtTime(r.created_at)}</td><td>${esc(r.user_id)}</td><td>Lv${r.level}</td><td style="font-family:monospace;font-size:12.5px">${esc(r.token || "-")}</td><td>${esc(r.label || "-")}</td><td>${r.mode === "reveal" ? "원문 보기 켜기" : esc(r.mode)}</td><td style="font-size:12.5px">${esc(r.reason || "-")}</td><td>${esc(r.doc_id || "-")}</td><td style="font-size:12px;color:var(--ink2)">${esc(r.request_id)}</td>`;
      tbody.appendChild(tr);
    });
    renderLogPagination("restoreLogPagination", data.total, data.page, data.size, "loadRestoreLogs");
  } catch(e){
    document.getElementById("restoreLogBody").innerHTML = '<tr><td colspan="9" style="text-align:center;color:var(--ink-red);padding:32px">복원 로그를 불러오지 못했어요.</td></tr>';
    showAdminToast("복원 로그 조회에 실패했어요.", "fail", () => loadRestoreLogs(1));
  }
}

async function loadPolicyLogs(page){
  document.getElementById("policyLogBody").innerHTML = skeletonRows(6);
  const params = new URLSearchParams({page, size: 20});
  const df = document.getElementById("logPolicyDateFrom").value;
  const dt = document.getElementById("logPolicyDateTo").value;
  if(df) params.set("date_from", df);
  if(dt) params.set("date_to", dt);
  try {
    const res = await fetch("/api/admin/logs/policy?" + params);
    if(!res.ok) throw new Error(res.status);
    const data = await res.json();
    document.getElementById("logsTotal").textContent = data.total.toLocaleString();
    const tbody = document.getElementById("policyLogBody");
    tbody.innerHTML = "";
    if(!data.items.length){
      tbody.innerHTML = '<tr><td colspan="6" style="text-align:center;color:var(--ink2);padding:32px">정책 변경 로그가 없어요.</td></tr>';
    }
    const actionLabel = {insert:"추가",update:"수정",delete:"삭제"};
    const actionBadge = {insert:"badge-ok",update:"badge-wait",delete:"badge-fail"};
    data.items.forEach(r => {
      const tr = document.createElement("tr");
      const a = actionLabel[r.action] || r.action;
      const cls = actionBadge[r.action] || "badge-wait";
      const detail = r.action === "delete" ? JSON.stringify(r.old_value) : JSON.stringify(r.new_value);
      const shortDetail = detail && detail.length > 80 ? detail.slice(0,80) + "…" : (detail || "-");
      tr.innerHTML = `<td style="white-space:nowrap;font-size:12.5px">${fmtTime(r.created_at)}</td><td>${esc(r.user_id)}</td><td style="font-size:12.5px">${esc(r.entity)}</td><td><span class="badge ${cls}">${a}</span></td><td>v${r.policy_version}</td><td style="font-size:12px;color:var(--ink2)" title="${esc(detail)}">${esc(shortDetail)}</td>`;
      tbody.appendChild(tr);
    });
    renderLogPagination("policyLogPagination", data.total, data.page, data.size, "loadPolicyLogs");
  } catch(e){
    document.getElementById("policyLogBody").innerHTML = '<tr><td colspan="6" style="text-align:center;color:var(--ink-red);padding:32px">정책 변경 로그를 불러오지 못했어요.</td></tr>';
    showAdminToast("정책 변경 로그 조회에 실패했어요.", "fail", () => loadPolicyLogs(1));
  }
}

function renderLogPagination(elId, total, page, size, fnName){
  const pages = Math.ceil(total / size);
  const el = document.getElementById(elId);
  if(pages <= 1){ el.innerHTML = ""; return; }
  el.innerHTML = `<button ${page<=1?"disabled":""} onclick="${fnName}(${page-1})">◀ 이전</button><span class="page-info">${page} / ${pages}</span><button ${page>=pages?"disabled":""} onclick="${fnName}(${page+1})">다음 ▶</button>`;
}

/* ── 토큰·인물 관리 ── */
function switchTokenTab(tab, btn){
  document.querySelectorAll("#page-tokens .log-tab").forEach(b => b.classList.remove("active"));
  if(btn) btn.classList.add("active");
  else document.querySelectorAll("#page-tokens .log-tab").forEach(b => {
    if(b.textContent.includes(tab === "search" ? "토큰" : tab === "person" ? "인물 사전" : tab === "desk" ? "인물 정리"
                              : "정리 기록")) b.classList.add("active");
  });
  ["search","person","desk","history"].forEach(t => {
    document.getElementById("tokenTab-" + t).style.display = t === tab ? "" : "none";
  });
  if(tab === "search") searchTokens(1);
  if(tab === "person"){ searchPersons(1); loadPersonStats(); }                    // 목록 + 위쪽 인물 한눈에
  if(tab === "desk") openDesk();
  if(tab === "history") openHistory();
}


/* ══ 인물 정리 (로컬 실험) ══
   들어올 때 2차 인증(비밀번호 + 복원 사유)을 받는다. 원문은 문서마다 /api/admin/restore-doc-tokens 로 복원하고
   그때 사유와 함께 감사 로그에 남는다. API(/api/admin/person-desk/*)는 토큰만 돌려준다. */
const DESK_COLORS = ["#2f5d62","#b97a4a","#7b5ea7","#3f8f6b","#c0733a","#5b7fa6","#a65b7f","#6b8e23"];
const DESK_LABEL = {PHONE_NUMBER:"전화", RESIDENT_REGISTRATION_NUMBER:"주민번호", ACCOUNT_NUMBER:"계좌",
  CARD_NUMBER:"카드", EMAIL:"이메일", ADDRESS:"주소", DRIVER_LICENSE:"면허", PASSPORT_NUMBER:"여권", PERSON:"이름"};
const DESK_SLOTS = ["RESIDENT_REGISTRATION_NUMBER","PHONE_NUMBER","EMAIL","ADDRESS","ACCOUNT_NUMBER","CARD_NUMBER"];   // 후보 카드에 늘 보여 줄 칸 (빈칸이면 '없음')
const DESK_ROLE = {customer:"고객", employee:"직원", unknown:"미확인", manager:"관리자", agent:"상담원"};
let _deskNames = [], _deskCur = null, _deskData = null, _deskRaw = {}, _deskPick = null, _deskJust = null;
const _deskOpen = new Set();                                                      // 직접 펼친 문서
const _deskSel = new Set();
let _deskBulkUndo = false;
let _deskShowDone = false, _deskShowDocs = false;
let _deskDocIdx = 0, _deskDocId = null, _deskShowOther = false;                 // 문서 보기: 지금 문서, 다른 사람 식별자 펼침
const _deskBoxOpen = new Set();                                                   // '주인 바꾸기'를 연 상자                                // 확정 후보 카드·정리 끝난 문서 펼침 여부                                                        // 방금 일괄 확정을 했는지                                                       // 한 번에 확정하려고 고른 이름 토큰
let _deskConfirmKey = null;                                                       // 별개 확정 메모칸을 연 후보   // _deskJust: 방금 붙인 칩

function deskLabel(t){ const m = /^<([A-Z_]+)_[0-9a-f]+>$/.exec(t||""); return m ? m[1] : ""; }
function deskColor(letter){ const i = letter.charCodeAt(0) - 65; return DESK_COLORS[(i >= 0 ? i : 0) % DESK_COLORS.length]; }
function deskCand(key, short){                                                  // 후보 이름표: '권도하 · 직원(여신심사팀) · IT0064'
  const c = _deskData.cards.find(x => x.key === key); if(!c) return "?";
  const role = c.roles.map(r => DESK_ROLE[r]||r).join("·") + (c.depts.length ? `(${c.depts.join(", ")})` : "");
  const phone = c.identifiers.find(i => i.label === "PHONE_NUMBER");
  const tail = phone && _deskRaw[phone.token] ? " · " + String(_deskRaw[phone.token]).replace(/\D/g, "").slice(-4) : "";
  const docs = c.docs.length > 2 ? `${c.docs[0]} 외 ${c.docs.length - 1}건` : c.docs.join(", ");
  return short ? `${_deskData.name} ${role}${tail}` : `${_deskData.name} · ${role}${tail} · ${docs}`;
}
function deskDot(key){                                                          // 색 동그라미 + 이름표
  const c = _deskData.cards.find(x => x.key === key);
  return `<span class="desk-letter" style="background:${deskColor(c.letter)}">${c.letter}</span> ${esc(deskCand(key, true))}`;
}
function deskState(c){                                                         // 판정 코드 대신 쉬운 말 (코드는 마우스를 올리면)
  if(c.manual) return {confirm:"관리자가 별개 인물로 확정", merge:"관리자가 합침", attach:"관리자가 식별자로 이음",
                       confirm_bulk:"관리자가 한 번에 확정"}[c.manual] || "관리자 결정";
  if(c.reg_id) return "규칙으로 자동 연결됨";
  return "아직 아무와도 연결 안 됨";
}
function deskPerson(p){                                                         // 같은 문서의 다른 사람: '예서윤② 고객 · 1408'
  const raw = p.phone && _deskRaw[p.phone] ? String(_deskRaw[p.phone]).replace(/\D/g, "").slice(-4) : "";
  return `${p.name}${p.dup ? "①②③④⑤⑥⑦⑧⑨"[p.nth-1] || p.nth : ""} ${DESK_ROLE[p.role]||p.role}${raw ? " · " + raw : ""}`;
}
function deskVal(t){ return _deskRaw[t] ? esc(_deskRaw[t]) : `<span class="missing">${esc(DESK_LABEL[deskLabel(t)]||deskLabel(t))} (가림)</span>`; }

function openDesk(){
  if(_restoreMode){                                                              // 이미 원문 보기가 켜져 있으면 바로
    if(!_deskCur) document.getElementById("deskRight").innerHTML =               // 꺼져 있을 때 그린 인증 안내가 남아 있으면 지운다
      '<div class="desk-empty">왼쪽에서 이름을 고르세요. 후보별 식별자와 관련 문서가 여기에 모여요.</div>';
    loadDeskNames(); pqStart(); return;
  }
  document.getElementById("deskNames").innerHTML = "";
  document.getElementById("deskRight").innerHTML =
    '<div class="desk-empty">이 화면은 2차 인증 후에 열려요. <button class="btn-primary" onclick="openDesk()">비밀번호 입력</button></div>';
  openSecurityModal(
    "인물 정리 화면은 후보를 구분하려고 식별자 원문을 보여 줍니다. 비밀번호와 사유를 입력하면 열리고, 문서마다 복원한 내역이 사유와 함께 감사 로그에 남습니다.",
    () => {
      setRestoreModeUI(true);
      document.getElementById("deskRight").innerHTML =                           // 인증 안내를 지우고 기본 안내로
        '<div class="desk-empty">왼쪽에서 이름을 고르세요. 후보별 식별자와 관련 문서가 여기에 모여요.</div>';
      loadDeskNames(); pqStart();
    },
    null,                                                                         // 취소하면 아래 안내만 남긴다
    {restore: true}
  );
}

async function loadDeskNames(){
  const view = document.getElementById("deskView").value;                         // 보기 방식
  document.getElementById("deskNames").innerHTML = '<div style="color:var(--ink2);padding:12px">불러오는 중…</div>';
  const res = await fetch("/api/admin/person-desk/names?view=" + view);
  if(!res.ok){ document.getElementById("deskNames").textContent = "목록을 불러오지 못했어요."; return; }
  _deskNames = (await res.json()).items || [];
  _deskSel.clear();                                                               // 목록이 바뀌면 고른 것 초기화
  renderDeskNames();
}

/* ══ 정리 기록: 인물 정리에서 내린 결정 보기·취소 ══ */
let _hist = [];
const HIST_ACTION = {confirm:"별개 인물로 확정", confirm_bulk:"한 번에 확정", merge:"후보 합치기", attach:"식별자 붙이기"};

function openHistory(){
  if(_restoreMode){ loadHistory(); return; }                                      // 인물 정리와 같은 2차 인증
  document.getElementById("histBody").innerHTML =
    '<tr><td colspan="6" style="text-align:center;color:var(--ink2);padding:30px">2차 인증 후에 보여요.</td></tr>';
  openSecurityModal(
    "정리 기록은 인물 정리에서 내린 결정(이름 포함)을 보여 주고 취소할 수 있습니다. 비밀번호와 사유를 입력하면 열리고 감사 로그에 남습니다.",
    () => { setRestoreModeUI(true); loadHistory(); }, null, {restore: true});
}

async function loadHistory(){
  document.getElementById("histBody").innerHTML = '<tr><td colspan="6" style="text-align:center;color:var(--ink2);padding:30px">불러오는 중…</td></tr>';
  const res = await fetch("/api/admin/person-desk/history");
  const data = await res.json().catch(() => ({}));
  if(!res.ok){ document.getElementById("histBody").innerHTML = `<tr><td colspan="6">${esc(deskErr(data, "불러오지 못했어요."))}</td></tr>`; return; }
  const groups = [], batches = {};                                                // 일괄 확정은 한 줄로 묶는다
  for(const g of data.items){
    if(g.batch){
      if(!batches[g.batch]){ batches[g.batch] = {...g, id: null, parts: [], names: [], rows: 0, docs: []}; groups.push(batches[g.batch]); }
      const b = batches[g.batch];
      b.parts.push(g); b.names.push(...g.names.map(n => ({...n, id: g.id}))); b.rows += g.rows; b.docs.push(...g.docs);
      b.can_restore = b.can_restore && g.can_restore;
    } else groups.push(g);
  }
  _hist = groups;
  renderHistory();
}

function histTime(at){                                                            // '12-01 21:05'
  if(!at) return "-";
  const d = new Date(at), z = n => String(n).padStart(2, "0");
  return `${z(d.getMonth()+1)}-${z(d.getDate())} ${z(d.getHours())}:${z(d.getMinutes())}`;
}

function histWhat(g){                                                             // 내용 칸
  const docs = [...new Set(g.docs)];
  if(g.action === "confirm_bulk") return `${g.names.length}명을 각각 확정 인물로`;
  if(g.action === "merge") return `후보 행 ${g.rows}개를 한 사람으로 · 문서 ${docs.length}건`;
  if(g.action === "attach") return `${esc(DESK_LABEL[g.label]||g.label||"식별자")}를 ${esc(g.origin_doc||"")}에서 붙임 · 행 ${g.rows}개`;
  return `같은 이름의 다른 후보와 다른 사람 · 문서 ${docs.length}건`;
}

function renderHistory(){
  const f = document.getElementById("histFilter").value.trim();
  const a = document.getElementById("histAction").value;
  const list = _hist.filter(g => (!a || g.action === a) && (!f || g.names.some(n => n.name.includes(f))));
  document.getElementById("histCount").innerHTML = `지금 적용 중인 결정 <b>${list.length}</b>건 (최신순) · 취소하면 그 결정 바로 전 상태로 돌아가요`;
  document.getElementById("histBody").innerHTML = list.length ? list.map((g, i) => {
    const key = g.batch ? `b:${g.batch}` : `d:${g.id}`;
    const names = g.action === "confirm_bulk"
      ? g.names.slice(0, 12).map(n => `<span class="pp-h" onclick="histOpen('${esc(n.token)}')" title="인물 정리에서 열기">${esc(n.name)}
          <button class="pp-x" title="이 이름만 취소" onclick="event.stopPropagation();histCancel('d:${esc(n.id)}',this)">✕</button></span>`).join("")
        + (g.names.length > 12 ? ` <span style="color:var(--ink2)">외 ${g.names.length-12}명</span>` : "")
      : g.names.map(n => `<span class="pp-h" onclick="histOpen('${esc(n.token)}')" title="인물 정리에서 열기">${esc(n.name)}</span>`).join("");
    return `<tr>
      <td style="white-space:nowrap;color:var(--ink2)">${histTime(g.at)}</td>
      <td style="white-space:nowrap"><b>${esc(HIST_ACTION[g.action]||g.action||"-")}</b>${g.can_restore ? "" : '<div style="font-size:11.5px;color:#8a5a00">예전 결정 · 취소하면 미정으로</div>'}</td>
      <td>${names}</td>
      <td style="color:var(--ink2)">${histWhat(g)}</td>
      <td style="color:var(--ink2)">${esc(g.note || "")}</td>
      <td style="text-align:right;white-space:nowrap">
        ${g.names.length === 1 ? `<button class="btn-reset" style="padding:4px 10px" onclick="histOpen('${esc(g.names[0].token)}')">열기</button>` : ""}
        <button class="btn-reset" style="padding:4px 10px" onclick="histCancel('${esc(key)}',this)">${g.batch ? "묶음 전체 취소" : "결정 취소"}</button></td></tr>`;
  }).join("") : '<tr><td colspan="6" style="text-align:center;color:var(--ink2);padding:30px">아직 내린 결정이 없어요.</td></tr>';
}

async function histCancel(key, btn){
  if(btn.dataset.sure !== "1"){                                                    // 한 번 더 눌러야 실행 (실수 방지)
    btn.dataset.sure = "1"; btn.dataset.old = btn.textContent; btn.textContent = "한 번 더 누르면 취소";
    btn.style.borderColor = "#e3a29b"; btn.style.color = "#b03a2e";
    setTimeout(() => { if(btn.isConnected && btn.dataset.sure === "1"){                // 4초 안에 다시 안 누르면 원래대로
      btn.dataset.sure = ""; btn.textContent = btn.dataset.old; btn.style.borderColor = ""; btn.style.color = ""; } }, 4000);
    return;
  }
  const body = key.startsWith("b:") ? {batch: key.slice(2)} : {decision_id: key.slice(2)};
  const res = await fetch("/api/admin/person-desk/history/cancel", {method: "POST", headers: {"Content-Type": "application/json"}, body: JSON.stringify(body)});
  const data = await res.json().catch(() => ({}));
  if(!res.ok){ showAdminToast(deskErr(data, "취소하지 못했어요.")); return; }
  showAdminToast(data.exact ? `취소했어요. 행 ${data.restored}개가 결정 전 상태로 돌아갔어요.`
                            : `취소했어요. 행 ${data.restored}개를 '미정'으로 풀었어요. 인물 정리에서 다시 정하면 돼요.`);
  _deskBulkUndo = false;
  loadHistory();
}

async function histOpen(token){                                                   // 인물 정리 탭에서 그 이름 열기
  document.getElementById("deskView").value = "all";                              // 정리 끝난 이름도 보이게
  document.getElementById("deskFilter").value = "";
  switchTokenTab("desk");
  await loadDeskNames();
  openDeskName(token);
}

function deskBulkOn(){ return document.getElementById("deskView").value !== "ambiguous"; }   // 헷갈리는 이름 보기에선 일괄 확정 없음
function deskVisible(){
  const f = document.getElementById("deskFilter").value.trim();
  return _deskNames.filter(n => !f || n.name.includes(f));
}

function renderDeskNames(){
  const list = deskVisible();                                                     // 이름 찾기로 걸러진 목록
  const bulk = deskBulkOn();
  document.getElementById("deskCount").innerHTML = `이름 <b>${list.length}</b>개 (가나다순)`;
  document.getElementById("deskNames").innerHTML = list.map(n => {
    const box = bulk && n.bulk_ok                                                 // 후보 1명·비슷한 이름 없음일 때만 체크박스
      ? `<input type="checkbox" ${_deskSel.has(n.token)?"checked":""} onclick="event.stopPropagation();deskSelOne('${esc(n.token)}',this.checked)">` : "";
    const sim = n.similar && n.similar.length
      ? `<span class="desk-sim" title="같은 사람일 수 있어 직접 확인해야 해요">≈ ${esc(n.similar.join(", "))}</span>` : "";
    return `<div class="desk-name${_deskCur===n.token?' on':''}" onclick="openDeskName('${esc(n.token)}')">
       <span class="desk-nm">${box}<span>${esc(n.name)}</span>${sim}</span>
       <small>${n.open_rows ? `후보 ${n.candidates} · 남은 ${n.open_rows}` : `후보 ${n.candidates} · ✓ 정리됨`}</small></div>`;
  }).join("");
  renderDeskBulk();
}

function renderDeskBulk(){                                                        // 전체 선택 줄 + 확정 바
  const el = document.getElementById("deskBulk");
  const undo = _deskBulkUndo ? `<button class="btn-reset" style="width:100%;margin:4px 0 6px" onclick="deskUndo()">↶ 방금 일괄 확정 되돌리기</button>` : "";
  if(!deskBulkOn()){ el.innerHTML = undo; return; }
  const can = deskVisible().filter(n => n.bulk_ok);                               // 지금 보이는 것 중 고를 수 있는 이름
  if(!can.length){ el.innerHTML = undo; return; }
  const all = can.every(n => _deskSel.has(n.token));
  el.innerHTML = undo + `<div class="desk-bulk"><label><input type="checkbox" ${all?"checked":""} onchange="deskSelAll(this.checked)">
      후보 1명인 이름 전체 선택 (${can.length})</label></div>` +
    (_deskSel.size ? `<div class="desk-bulkbar"><b>${_deskSel.size}명</b>을 각각 확정 인물로 넣습니다.
      <input type="text" id="deskBulkNote" placeholder="메모 (선택, 감사 기록에 남아요)">
      <button class="btn-primary" onclick="deskConfirmBulk()">선택한 ${_deskSel.size}명 확정</button></div>` : "");
}

function deskSelOne(token, on){ on ? _deskSel.add(token) : _deskSel.delete(token); renderDeskBulk(); }
function deskSelAll(on){
  for(const n of deskVisible().filter(n => n.bulk_ok)) on ? _deskSel.add(n.token) : _deskSel.delete(n.token);
  renderDeskNames();
}

async function deskConfirmBulk(){
  const tokens = [..._deskSel];
  if(!tokens.length) return;
  const note = (document.getElementById("deskBulkNote")?.value || "").trim();
  const body = {name_tokens: tokens}; if(note) body.note = note;
  const res = await fetch("/api/admin/person-desk/confirm-bulk", {method: "POST", headers: {"Content-Type": "application/json"},
                                                                 body: JSON.stringify(body)});
  const data = await res.json().catch(() => ({}));
  if(!res.ok){ showAdminToast("확정하지 못했어요: " + deskErr(data, "서버 오류")); return; }
  let msg = `${data.done}명을 확정했어요.`;
  if(data.skipped && data.skipped.length)
    msg += ` 건너뜀 ${data.skipped.length}명 (${data.skipped.slice(0,3).map(x => `${x.name}: ${x.why}`).join(", ")}${data.skipped.length>3?" …":""})`;
  showAdminToast(msg);
  await loadDeskNames();
  _deskBulkUndo = data.done > 0;                                                  // 왼쪽에 '방금 일괄 확정 되돌리기' 버튼
  renderDeskBulk();
  if(_deskCur && _deskData) await openDeskName(_deskCur);                          // 열려 있던 이름도 새로 고침
}

async function openDeskName(token){
  if(token !== _deskCur){ _deskShowDone = false; _deskShowDocs = false;           // 다른 이름이면 접힌 상태로 시작
    _deskDocId = null; _deskDocIdx = -1; _deskShowOther = false; _deskBoxOpen.clear(); }   // 문서 보기는 판단 남은 첫 문서부터
  _deskCur = token; _deskPick = null; _deskJust = null; _deskConfirmKey = null; _deskOpen.clear(); renderDeskNames();        // 다른 이름을 열면 표시 초기화
  const right = document.getElementById("deskRight");
  right.innerHTML = '<div class="desk-empty">불러오는 중…</div>';
  const res = await fetch("/api/admin/person-desk/name?token=" + encodeURIComponent(token));
  if(!res.ok){ right.innerHTML = '<div class="desk-empty">불러오지 못했어요.</div>'; return; }
  _deskData = await res.json();
  _deskRaw = {};
  renderDesk();
  await deskRestoreAll();                                                         // 문서마다 원문 복원 (감사 로그)
  renderDesk();
}

async function deskRestoreAll(){
  for(const d of _deskData.docs){
    const toks = new Set([...d.person_tokens, ...d.identifiers.map(i => i.token)]);
    const need = [...toks].filter(t => !_deskRaw[t]);
    if(!need.length) continue;
    try{
      const res = await fetch("/api/admin/restore-doc-tokens", {method:"POST", headers:{"Content-Type":"application/json"},
        body: JSON.stringify({doc_id: d.doc_id, tokens: need})});
      if(res.status === 403 || res.status === 400){ setRestoreModeUI(false); showAdminToast("복원 모드가 끝났어요. 탭을 다시 열어 주세요."); return; }
      if(res.ok) Object.assign(_deskRaw, (await res.json()).map || {});
    }catch(e){ console.warn(e); }
  }
}

function deskText(d){                                                             // 가명 본문 → 원문(복원된 것만) + 강조
  const me = _deskData.token;
  const ids = new Set(d.identifiers.map(i => i.token));
  return esc(d.text).replace(/&lt;([A-Z_]+_[0-9a-f]+)&gt;/g, (m, inner) => {
    const t = `<${inner}>`;
    const v = _deskRaw[t] ? esc(_deskRaw[t]) : `<span class="tk">${esc(t)}</span>`;
    if(t === me) return `<span class="me">${v}</span>`;
    if(ids.has(t)) return `<span class="id" data-tok="${esc(t)}">${v}</span>`;
    return v;
  });
}

function deskDocInfo(d){                                                         // 문서 한 건: 이 이름과 이어진 식별자 / 다른 사람 식별자 / 판단 남은 것
  const me = _deskData.token, mine = [], other = [], pending = [];
  const lone = d.people.length === 0;                                             // 문서에 이 이름 말고 다른 사람이 없음
  for(const i of d.identifiers){
    if(i.clue === false) continue;                                                // 주소 등 참고용은 상자로 만들지 않음
    const line = (d.text.split("\n").find(l => l.includes(i.token)) || "");
    const names = line.match(/<PERSON_[0-9a-f]+>/g) || [];
    const related = names.includes(me) || i.owner_letters.length > 0 || (lone && !names.length);
    (related ? mine : other).push(i);
    if(related && !deskSettled(d, i)) pending.push(i);
  }
  return {mine, other, pending};
}

function deskLinesMark(d){                                                       // 본문을 줄 단위로: 이 이름이 나온 줄은 노랗게
  const me = _deskData.token;
  const raw = d.text.split("\n");
  return deskText(d).split("\n").map((html, k) =>
    `<div class="dv-line${(raw[k] || "").includes(me) ? " me" : ""}">${html || "&nbsp;"}</div>`).join("");
}

function deskBox(d, i, mine){                                                    // 오른쪽 판단 상자 하나
  const D = _deskData;
  const done = deskSettled(d, i);
  const flat = x => String(x).replace(/\s+/g, "");
  const lineNames = deskLineNames(d, i.token).map(flat);
  const inDoc = new Set(d.rows.map(r => r.letter));                               // 이 문서에 나온 후보
  const cands = [...D.cards].sort((a, b) => (inDoc.has(b.letter) - inDoc.has(a.letter)));
  const btns = cands.map(c => `<button class="dv-pick${i.owner_letters.includes(c.letter) ? " cur" : ""}${inDoc.has(c.letter) ? " here" : ""}"
        onclick="deskPickTo('${esc(d.doc_id)}','${esc(i.token)}','${esc(D.token)}|${esc(c.key)}',this.dataset.l)" data-l="${esc(c.letter + ". " + deskCand(c.key, false))}">
        <span class="desk-letter" style="background:${deskColor(c.letter)}">${c.letter}</span>${esc(deskCand(c.key, false).replace(D.name + " · ", ""))}</button>`).join("");
  const others = d.people.filter(p => lineNames.includes(flat(p.name)))           // 같은 줄에 있는 다른 이름 사람만 버튼으로
    .map(p => `<button class="dv-pick other" onclick="deskPickTo('${esc(d.doc_id)}','${esc(i.token)}','${esc(p.name_token)}|${esc(p.key)}',this.dataset.l)"
        data-l="${esc(deskPerson(p))}">${esc(deskPerson(p))}</button>`).join("");
  const owner = i.owner_letters.length ? `주인 ${i.owner_letters.map(l => deskDot(D.cards.find(x => x.letter === l).key)).join(", ")}`
              : i.other_owners.length ? `주인: ${esc(i.other_owners.join("·"))} (다른 사람)` : "주인 없음";
  const just = _deskJust && _deskJust.doc === d.doc_id && _deskJust.token === i.token;
  const open = !done || _deskBoxOpen.has(i.token);
  return `<div class="dv-box${done ? " ok" : " todo"}${just ? " just" : ""}" onmouseenter="deskFlash('${esc(i.token)}',true)" onmouseleave="deskFlash('${esc(i.token)}',false)">
    <div class="dv-box-h"><span>${esc(DESK_LABEL[i.label]||i.label)}</span>${done ? '<span class="dv-ok">✓ 정리됨</span>' : '<span class="dv-todo">판단 필요</span>'}</div>
    <div class="dv-val">${deskVal(i.token)}</div>
    <div class="dv-meta">${owner}${lineNames.length ? ` · 같은 줄: ${esc(deskLineNames(d, i.token).join(", "))}` : ""}${just ? " · ✓ 방금 붙임" : ""}</div>
    ${open ? `<div class="dv-picks">${btns}${others}</div>` : `<button class="desk-link" onclick="_deskBoxOpen.add('${esc(i.token)}');renderDesk()">주인 바꾸기</button>`}
  </div>`;
}

function deskFlash(tok, on){                                                     // 상자에 마우스를 올리면 본문에서 그 값을 표시
  document.querySelectorAll(`.dv-txt [data-tok="${CSS.escape(tok)}"]`).forEach(el => {
    el.classList.toggle("flash", on);
    if(on) el.scrollIntoView({block: "nearest", behavior: "smooth"});
  });
}

function deskGo(k){                                                               // 문서 넘기기
  if(!_deskData) return;
  const n = _deskData.docs.length;
  if(k < 0 || k >= n) return;
  _deskDocIdx = k; _deskDocId = _deskData.docs[k].doc_id; _deskShowOther = false; _deskBoxOpen.clear();
  _deskPick = null;
  renderDesk();
}

function deskGoNextTodo(){                                                        // 판단 남은 다음 문서 (없으면 처음부터 찾음)
  const D = _deskData; if(!D) return;
  const n = D.docs.length;
  for(let s = 1; s <= n; s++){
    const k = (_deskDocIdx + s) % n;
    if(deskDocInfo(D.docs[k]).pending.length){ deskGo(k); return; }
  }
}

document.addEventListener("keydown", e => {                                       // ← → 로 문서 넘기기 (입력 중이 아닐 때만)
  const desk = document.getElementById("tokenTab-desk");
  if(!_deskData || !desk || desk.style.display === "none") return;
  if(/^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName || "")) return;
  if(e.key === "ArrowLeft"){ deskGo(_deskDocIdx - 1); e.preventDefault(); }
  if(e.key === "ArrowRight"){ deskGo(_deskDocIdx + 1); e.preventDefault(); }
});

function renderDesk(){
  const D = _deskData; if(!D) return;
  const checked = new Set([...document.querySelectorAll(".desk-mergeck:checked")].map(x => x.value));   // 다시 그려도 합치기 체크 유지
  const oldStrip = document.getElementById("deskStrip");                          // 다시 그리기 전 슬라이드 위치 기억
  const keepX = oldStrip && _deskStripDoc === _deskDocId ? oldStrip.scrollLeft : null;   // 같은 문서면 위치 유지, 문서가 바뀌면 그 문서 후보로
  if(_deskDocId) _deskDocIdx = Math.max(0, D.docs.findIndex(x => x.doc_id === _deskDocId));   // 지금 문서 (아래 문서 보기와 같은 값)
  else if(_deskDocIdx < 0) _deskDocIdx = Math.max(0, D.docs.findIndex(x => deskDocInfo(x).pending.length));   // 처음 열면 판단 남은 첫 문서
  const curDoc = D.docs[Math.min(Math.max(_deskDocIdx, 0), D.docs.length - 1)];
  const curLetters = new Set(curDoc ? curDoc.rows.map(r => r.letter) : []);       // 지금 문서에 나온 후보 글자
  const cardHtml = c => {
    const byLab = {}; c.identifiers.forEach(i => (byLab[i.label] = byLab[i.label] || []).push(i.token));
    const labs = [...new Set([...DESK_SLOTS, ...Object.keys(byLab)])];
    const here = curLetters.has(c.letter);                                        // 지금 보는 문서에 나온 후보인가
    return `<div class="desk-card${here ? " here" : ""}" data-letter="${c.letter}" style="border-color:${deskColor(c.letter)}">
      ${here ? `<div class="here-tag">지금 문서에 나옴</div>` : ""}
      <h4><span class="desk-letter" style="background:${deskColor(c.letter)}">${c.letter}</span>
          <span class="ttl">${esc(deskCand(c.key, true))}</span>
          <span class="own" style="margin-left:auto;white-space:nowrap;flex-shrink:0;align-self:flex-start;${c.reg_id ? 'background:#e6f4ed;color:#2d7a50' : 'background:#fff3d6;color:#8a5a00'}">${c.reg_id ? "✓ 확정" : "미정"}</span></h4>
      ${labs.filter(l => (byLab[l]||[]).length).map(l => `<div class="row"><b>${esc(DESK_LABEL[l]||l)}</b><span>${byLab[l].map(deskVal).join(", ")}</span></div>`).join("")}
      ${labs.some(l => !(byLab[l]||[]).length) ? `<div class="gone">없음: ${labs.filter(l => !(byLab[l]||[]).length).map(l => esc(DESK_LABEL[l]||l)).join(" · ")}</div>` : ""}
      <div class="row"><b>문서</b><span>${c.docs.slice(0,4).map(x => `<button class="doc-jump" onclick="deskJumpDoc('${esc(x)}')" title="이 문서를 아래에서 열기">${esc(x)}</button>`).join(" ")}${c.docs.length > 4 ? ` 외 ${c.docs.length-4}건` : ""}</span></div>
      <div class="state" title="규칙 판정: ${esc((c.rules||[]).join(", ") || "-")}">${deskState(c)}</div>
      <div style="display:flex;gap:8px;align-items:center;margin-top:8px;flex-wrap:wrap">
        <label style="font-size:12.5px;display:flex;gap:4px;align-items:center"><input type="checkbox" class="desk-mergeck" value="${esc(c.key)}" onchange="deskMergeBar()" style="width:auto;margin:0"${checked.has(c.key) ? " checked" : ""}> 합치기 선택</label>
        ${c.reg_id ? "" : `<button class="btn-reset" style="padding:4px 10px" onclick="deskConfirmAsk('${esc(c.key)}')">별개 인물로 확정</button>`}
      </div>
      ${_deskConfirmKey === c.key ? `<div style="margin-top:8px;padding:8px;border:1px dashed var(--line);border-radius:8px;background:var(--bg)">
        <div style="font-size:12.5px;color:var(--ink2);margin-bottom:6px">같은 이름의 다른 후보와 <b>다른 사람</b>으로 확정해요. 메모는 선택이에요.</div>
        <input type="text" id="deskConfirmNote" placeholder="예: 소속이 IT운영팀이라 여신심사팀 박도윤과 다른 사람" style="width:100%;margin-bottom:6px">
        <div style="display:flex;gap:6px;justify-content:flex-end">
          <button class="btn-reset" style="padding:4px 10px" onclick="deskConfirmAsk(null)">취소</button>
          <button class="btn-primary" style="padding:4px 12px" onclick="deskConfirm('${esc(c.key)}')">확정</button>
        </div></div>` : ""}
    </div>`;
  };
  const todo = D.cards.filter(c => !c.reg_id), done = D.cards.filter(c => c.reg_id);   // 정할 후보 / 확정된 후보
  const doneChips = done.map(c => `<label class="done-chip" title="합치기에 넣으려면 체크">
      <input type="checkbox" class="desk-mergeck" value="${esc(c.key)}" onchange="deskMergeBar()"${checked.has(c.key) ? " checked" : ""}>
      <span class="desk-letter" style="background:${deskColor(c.letter)}">${c.letter}</span>${esc(deskCand(c.key, false))}</label>`).join("");
  const cards = (todo.length ? `<div class="desk-sec todo">정할 후보 ${todo.length}명
        <span class="strip-count" id="deskStripCount"></span>
        <span class="strip-nav"><button class="btn-reset strip-btn" onclick="deskStrip(-1)" aria-label="이전 후보">◀</button><button class="btn-reset strip-btn" onclick="deskStrip(1)" aria-label="다음 후보">▶</button></span></div>
      <div class="desk-strip" id="deskStrip" onscroll="deskStripCount()">${todo.map(cardHtml).join("")}</div>`
                             : `<div class="desk-sec ok">정할 후보가 없어요. 모두 확정됐어요.</div>`)
    + (done.length ? `<div class="desk-sec">확정됨 ${done.length}명
          <button class="desk-link" onclick="_deskShowDone=!_deskShowDone;renderDesk()">${_deskShowDone ? "카드 접기" : "카드로 펼치기"}</button></div>
        ${_deskShowDone ? `<div class="desk-cards">${done.map(cardHtml).join("")}</div>` : `<div class="done-chips">${doneChips}</div>`}` : "");
  const opts = (i) => D.cards.map(c => `<option value="${esc(D.token)}|${esc(c.key)}"${i.owner_letters.length === 1 && i.owner_letters[0] === c.letter ? " selected" : ""}>${c.letter}. ${esc(deskCand(c.key, false))}</option>`).join("");   // 이미 주인이 있으면 그 후보가 선택된 채로
  const otherOpts = d => d.people.length                                         // 같은 문서에 나온 다른 이름의 사람
    ? `<optgroup label="이 문서의 다른 사람">${d.people.map(p =>
        `<option value="${esc(p.name_token)}|${esc(p.key)}">${esc(deskPerson(p))} · ${esc(d.doc_id)}</option>`).join("")}</optgroup>` : "";
  // ── 문서 보기: 가운데 문서 한 건 + 오른쪽 판단 상자 ──
  const info = D.docs.map(d => deskDocInfo(d));                                   // 문서마다 판단할 식별자 계산
  const pendingIds = info.reduce((n, x) => n + x.pending.length, 0);
  if(_deskDocId) _deskDocIdx = Math.max(0, D.docs.findIndex(d => d.doc_id === _deskDocId));   // 다시 그려도 같은 문서
  else if(_deskDocIdx < 0) _deskDocIdx = Math.max(0, info.findIndex(x => x.pending.length));    // 처음 열면 판단 남은 첫 문서
  if(_deskDocIdx >= D.docs.length) _deskDocIdx = 0;
  const d = D.docs[_deskDocIdx], cur = info[_deskDocIdx];
  _deskDocId = d ? d.doc_id : null;
  const dots = info.map((x, k) => `<button class="dv-dot${x.pending.length ? " todo" : " ok"}${k === _deskDocIdx ? " on" : ""}"
      title="${esc(D.docs[k].doc_id)} · ${x.pending.length ? "판단 " + x.pending.length + "개" : "정리됨"}" onclick="deskGo(${k})"></button>`).join("");
  const box = (i, mine) => deskBox(d, i, mine);
  const viewer = !d ? "" : `<div class="dv">
    <div class="dv-doc${cur.pending.length ? " todo" : ""}">
      <div class="dv-nav">
        <button class="btn-reset dv-arrow" onclick="deskGo(_deskDocIdx-1)" ${_deskDocIdx ? "" : "disabled"} aria-label="이전 문서">◀</button>
        <div class="dv-title"><b>${esc(d.doc_id)}</b> <span>${esc(d.doc_type)}</span>
          <small>문서 ${_deskDocIdx + 1} / ${D.docs.length} · ${cur.pending.length ? `<span class="dv-todo-txt">판단 <b>${cur.pending.length}</b>개 남음</span>` : "✓ 정리됨"} · 전체 판단 ${pendingIds}개 남음</small></div>
        <button class="btn-reset dv-arrow" onclick="deskGo(_deskDocIdx+1)" ${_deskDocIdx < D.docs.length - 1 ? "" : "disabled"} aria-label="다음 문서">▶</button>
      </div>
      <div class="dv-people">함께 나온 사람 ${d.rows.map(r => deskDot(D.cards.find(x => x.letter === r.letter).key)).join(" ")}
        ${d.people.map(p => `<span class="pp">${esc(deskPerson(p))}</span>`).join("")}</div>
      <div class="txt dv-txt">${deskLinesMark(d)}</div>
      <div class="dv-dots">${dots}</div>
      <div class="dv-help">← → 키로도 넘길 수 있어요 · 노란 줄 = ${esc(D.name)}이(가) 나온 줄</div>
    </div>
    <div class="dv-side">
      <div class="dv-side-h">이 문서에서 정할 것</div>
      <div id="deskBar"></div>
      ${cur.mine.length ? cur.mine.map(i => box(i, true)).join("") : '<div class="dv-empty">이 이름과 이어진 식별자가 없어요.</div>'}
      ${cur.other.length ? `<button class="desk-link" style="margin:4px 2px" onclick="_deskShowOther=!_deskShowOther;renderDesk()">${_deskShowOther ? "다른 사람 식별자 접기" : `다른 사람 식별자 ${cur.other.length}개 보기`}</button>
        ${_deskShowOther ? cur.other.map(i => box(i, false)).join("") : ""}` : ""}
      ${cur.pending.length === 0 && pendingIds ? `<button class="btn-primary" style="width:100%;margin-top:8px" onclick="deskGoNextTodo()">판단 남은 다음 문서로 ▶</button>` : ""}
    </div>
  </div>`;
  document.getElementById("deskRight").innerHTML =
    `<h3 style="margin:0 0 10px;font-family:'Noto Sans KR'">${esc(D.name)} <small style="font-size:13px;color:var(--ink2);font-weight:400">후보 ${D.cards.length}명 · 문서 ${D.docs.length}건</small>
       <button class="btn-reset" style="margin-left:8px;padding:4px 10px;font-size:12.5px" onclick="switchTokenTab('history')">정리 기록 보기</button></h3>
     ${deskGuide(D, pendingIds)}
     ${cards}<div id="deskMergeBar"></div>${viewer || '<div id="deskBar"></div>'}`;
  if(checked.size) deskMergeBar();                                                // 펼치기·접기 뒤에도 합치기 바 유지
  if(_deskPick) renderDeskBar();
  const strip = document.getElementById("deskStrip");
  if(strip){
    if(keepX !== null) strip.scrollLeft = keepX;                                  // 같은 문서: 보던 위치 그대로
    else { const h = strip.querySelector(".desk-card.here"); strip.scrollLeft = h ? h.offsetLeft - strip.offsetLeft - 4 : 0; }   // 문서가 바뀌면 그 문서 후보로 이동
    _deskStripDoc = _deskDocId;
    deskStripCount();
  }
}
let _deskStripDoc = null;                                                          // 슬라이드 위치를 맞춘 문서
function deskStrip(dir){                                                           // ◀ ▶: 보이는 폭만큼 넘기기
  const s = document.getElementById("deskStrip"); if(!s) return;
  s.scrollBy({left: dir * (s.clientWidth - 40), behavior: "smooth"});
}
function deskStripCount(){                                                         // '5–8 / 40' 표시
  const s = document.getElementById("deskStrip"), out = document.getElementById("deskStripCount"); if(!s || !out) return;
  const cards = [...s.children], L = s.scrollLeft, R = L + s.clientWidth;
  const vis = cards.map((c, i) => [i, c.offsetLeft - s.offsetLeft]).filter(([i, x]) => x >= L - 5 && x + cards[i].offsetWidth <= R + 5).map(([i]) => i);
  out.textContent = vis.length ? `${vis[0] + 1}–${vis[vis.length - 1] + 1} / ${cards.length}` : `${cards.length}명`;
}
function deskJumpDoc(docId){                                                       // 카드의 문서 번호 → 아래 문서 보기에서 그 문서 열기
  const k = _deskData.docs.findIndex(d => d.doc_id === docId);
  if(k < 0) return;
  deskGo(k);
  const v = document.querySelector(".dv"); if(v) v.scrollIntoView({behavior: "smooth", block: "start"});
}

function deskErr(data, fallback){                                              // 서버 오류 내용을 사람이 읽을 글로
  const d = data && data.detail;
  if(!d) return fallback;
  if(typeof d === "string") return d;
  if(Array.isArray(d)) return "입력 형식 오류: " + d.map(x => (x.loc || []).slice(-1)[0] + " " + (x.msg || "")).join(", ");
  return fallback;
}

function deskLineNames(d, tok){                                                 // 식별자가 나온 줄에 함께 있는 이름들
  const line = (d.text.split("\n").find(l => l.includes(tok)) || "");
  return [...new Set([...line.matchAll(/<PERSON_[0-9a-f]+>/g)].map(m => _deskRaw[m[0]] || "이름"))];
}

function deskSettled(d, i){                                                      // 판단할 필요가 없는 식별자인가
  const owners = i.owner_letters.length === 1 ? [_deskData.name] : i.owner_letters.length ? [] : i.other_owners;
  if(owners.length !== 1) return false;                                           // 주인이 없거나 여럿이면 판단 필요
  const flat = x => String(x).replace(/\s+/g, "");                               // '김 수아' = '김수아'
  const line = deskLineNames(d, i.token).map(flat);
  return !line.length || line.includes(flat(owners[0]));                          // 같은 줄에 '다른 사람' 이름만 있을 때만 다시 보게 한다
}

function deskToggle(docId){                                                       // 문서 펼치기·접기
  if(_deskOpen.has(docId)) _deskOpen.delete(docId); else _deskOpen.add(docId);
  renderDesk();
}

function deskGuide(D, pendingIds){                                                // 이름 맨 위 안내: 무엇을 판단해야 하나
  const open = D.cards.filter(c => !c.reg_id);
  const tips = [];
  if(D.cards.length > 1 && open.length){
    const depts = [...new Set(D.cards.flatMap(c => c.depts))];
    tips.push(`후보 <b>${D.cards.map(c => c.letter).join("·")}</b>가 같은 사람인지 정해 주세요 (아직 정하지 않은 후보 ${open.length}명).
      같은 사람이면 카드의 <b>합치기 선택</b>, 다른 사람이면 <b>별개 인물로 확정</b>.` +
      (depts.length > 1 ? ` <span style="color:var(--ink2)">참고: 소속이 서로 달라요 (${esc(depts.join(" / "))})</span>` : ""));
  } else if(open.length){
    tips.push(`같은 이름의 다른 후보가 없어요. 이 사람으로 맞으면 <b>별개 인물로 확정</b>을 눌러 정리를 끝내세요.`);
  }
  if(pendingIds) tips.push(`주인을 정해야 하는 식별자 <b>${pendingIds}개</b>: 가운데 문서를 넘기면서 오른쪽 상자에서 주인을 골라 주세요.`);
  if(!tips.length) return '<div class="desk-bar" style="position:static;margin:0 0 12px;border-color:var(--ok)">✓ 이 이름은 더 정할 게 없어요.</div>';
  return `<div class="desk-bar" style="position:static;margin:0 0 12px;border-color:#e0b64a"><b>판단할 것</b>${tips.map(t => `<div class="why" style="font-size:13.5px;color:var(--ink)">· ${t}</div>`).join("")}</div>`;
}

function deskLine(d, tok){                                                     // 식별자가 나온 줄에 함께 있는 이름 (판단 도움)
  const names = deskLineNames(d, tok);
  return names.length ? `<span class="pill line">같은 줄: ${esc([...new Set(names)].join(", "))}</span>` : "";   // 이름이 없으면 칩을 안 보인다
}

async function deskPreview(docId, ident, sel){
  const target = sel.value;
  if(!target){ _deskPick = null; document.getElementById("deskBar").innerHTML = ""; return; }
  return deskPickTo(docId, ident, target, sel.options[sel.selectedIndex].text);
}

async function deskPickTo(docId, ident, target, labelText){                       // 상자 버튼·선택 상자 공통: 미리보기 만들기
  const [nameToken, key] = target.split("|");
  const label = String(labelText || "").replace(/^[A-Z]\. /, "");                // 보이는 이름표 그대로
  const body = {name_token: nameToken, identifier: ident, target_key: key, origin_doc: docId};
  const res = await fetch("/api/admin/person-desk/attach-preview", {method:"POST", headers:{"Content-Type":"application/json"}, body: JSON.stringify(body)});
  const data = await res.json().catch(() => ({}));
  if(!res.ok){ showAdminToast(deskErr(data, "미리보기를 만들지 못했어요.")); return; }
  _deskPick = {body, data, label, own: nameToken === _deskData.token};
  renderDeskBar();
}

function renderDeskBar(){
  const {body, data, label, own} = _deskPick;
  const card = own ? _deskData.cards.find(c => c.key === body.target_key) : null;   // 다른 이름의 사람이면 카드 없음
  const who = card ? deskDot(card.key) : `<b>${esc(label)}</b>`;
  const no = own ? Object.fromEntries(_deskData.docs.map(d => [d.doc_id, d.no])) : {};   // 다른 이름이면 문서 번호 대신 ID
  const word = {already:"이미 이 사람", new:"새로 이어짐", conflict:"충돌", ambiguous:"판단 불가", other_owner:"다른 인물 것", unchanged:"변화 없음"};
  const boxes = data.docs.map(s => `<span class="desk-box ${s.state}" title="${esc(s.doc_id)} · ${word[s.state]}${s.why ? ' · '+esc(s.why) : ''}"
      onclick="document.getElementById('deskdoc-${s.doc_id}')?.scrollIntoView({behavior:'smooth',block:'center'})">${no[s.doc_id]||esc(s.doc_id)}</span>`).join("");
  const whys = data.docs.filter(s => s.why).map(s => `<div class="why">${no[s.doc_id] ? no[s.doc_id] + "번 " : ""}${esc(s.doc_id)}: ${esc(s.why)}</div>`).join("");
  document.querySelectorAll(".desk-doc").forEach(el => el.classList.remove("hl"));
  data.docs.filter(s => s.state === "new").forEach(s => document.getElementById("deskdoc-" + s.doc_id)?.classList.add("hl"));
  if(!(data.link_pids || []).length && !(data.attach_pids || []).length){          // 고른 사람이 이미 주인이면 바꿀 게 없다
    document.getElementById("deskBar").innerHTML = `<div class="desk-bar">
      <b>${esc(DESK_LABEL[data.label]||data.label)} ${deskVal(body.identifier)}</b> 은(는) 이미 ${who} 것으로 되어 있어요. 바꿀 게 없어요.
      <div style="display:flex;justify-content:flex-end;margin-top:6px"><button class="btn-reset" onclick="_deskPick=null;renderDesk()">닫기</button></div></div>`;
    return;
  }
  document.getElementById("deskBar").innerHTML = `<div class="desk-bar">
    <b>${esc(DESK_LABEL[data.label]||data.label)} ${deskVal(body.identifier)}</b> 을(를)
    ${who} 것으로 붙이면
    → 이 사람의 문서 <b>${data.summary.target_after}</b>/${data.summary.total}건 (새로 이어짐 <b>${data.summary.new}</b>, 막힘 ${data.summary.blocked})
    <div class="boxes">${boxes}</div>${whys}
    <div style="display:flex;gap:8px;justify-content:flex-end;align-items:center;margin-top:6px">
      <input type="text" id="deskNote" placeholder="메모 (선택)" style="flex:1;max-width:320px">
      <button class="btn-reset" onclick="_deskPick=null;renderDesk()">취소</button>
      <button class="btn-primary" ${data.summary.new ? "" : "disabled"} onclick="deskAttach()">확정</button>
    </div></div>`;
}

async function deskAttach(){
  _deskBulkUndo = false;                                                          // 다른 작업을 하면 '되돌리기'는 그 작업을 가리킨다
  const body = {..._deskPick.body};                                              // 미리보기와 같은 요청
  const note = document.getElementById("deskNote").value.trim();
  if(note) body.note = note;                                                      // 메모는 쓴 경우에만 보낸다
  const res = await fetch("/api/admin/person-desk/attach", {method:"POST", headers:{"Content-Type":"application/json"}, body: JSON.stringify(body)});
  const data = await res.json().catch(() => ({}));
  if(!res.ok){ showAdminToast(deskErr(data, `붙이지 못했어요 (서버 오류 ${res.status}). 서버 터미널의 오류 메시지를 확인해 주세요.`)); return; }
  _deskJust = {doc: body.origin_doc, token: body.identifier};                       // 다시 그린 뒤에도 어느 칩인지 보이게
  showAdminToast(`붙였어요. 행 ${data.touched}개를 한 사람으로 이었어요.`);
  await loadDeskNames();
  await deskReopen(_deskData.token);
}

async function deskReopen(token){                                              // 다시 열되 '방금 붙임' 표시는 유지
  const keep = _deskJust;
  await openDeskName(token);
  _deskJust = keep; renderDesk();
  const n = _deskNames.find(x => x.token === token);
  if(!n) showAdminToast("이 이름은 정할 후보가 더 없어서 목록에서 빠졌어요. '전체'로 보면 다시 찾을 수 있어요.");
}

function deskMergeBar(){                                                          // 합치기 선택이 2개 이상이면 사유 입력 바
  const keys = [...document.querySelectorAll(".desk-mergeck:checked")].map(x => x.value);
  const bar = document.getElementById("deskMergeBar");
  if(keys.length < 2){ bar.innerHTML = ""; return; }
  bar.innerHTML = `<div class="desk-bar" style="position:static;margin:0 0 12px">
    <b>${keys.map(k => deskDot(k)).join(" + ")}</b> 을(를) 한 사람으로 합칩니다. 공통 식별자 없이 관리자 판단으로 잇는 거라 사유가 꼭 필요해요.
    <div style="display:flex;gap:8px;margin-top:8px"><input type="text" id="deskMergeNote" placeholder="합치는 사유 (예: IT0063 고객명에 (임직원) 표기, 같은 여신심사팀)" style="flex:1">
    <button class="btn-primary" onclick="deskMerge()">선택한 후보 합치기</button></div></div>`;
}

async function deskMerge(){
  _deskBulkUndo = false;                                                          // 다른 작업을 하면 '되돌리기'는 그 작업을 가리킨다
  const keys = [...document.querySelectorAll(".desk-mergeck:checked")].map(x => x.value);
  const note = document.getElementById("deskMergeNote").value.trim();
  if(!note){ showAdminToast("합치는 사유를 적어 주세요."); return; }
  const res = await fetch("/api/admin/person-desk/merge", {method:"POST", headers:{"Content-Type":"application/json"},
    body: JSON.stringify({name_token: _deskData.token, keys, note})});
  const data = await res.json().catch(() => ({}));
  if(!res.ok){ showAdminToast(deskErr(data, `합치지 못했어요 (서버 오류 ${res.status}).`)); return; }
  showAdminToast(`합쳤어요. 행 ${data.touched}개를 한 사람으로 이었어요.`);
  await loadDeskNames(); await deskReopen(_deskData.token);
}

function deskConfirmAsk(key){                                                    // 카드 안에 메모 입력칸 열기·닫기
  _deskConfirmKey = key;
  renderDesk();
  if(key) document.getElementById("deskConfirmNote")?.focus();
}

async function deskConfirm(key){
  _deskBulkUndo = false;                                                          // 다른 작업을 하면 '되돌리기'는 그 작업을 가리킨다
  const note = (document.getElementById("deskConfirmNote")?.value || "").trim();
  const body = {name_token: _deskData.token, key};
  if(note) body.note = note;                                                      // 메모는 쓴 경우에만 보낸다
  _deskConfirmKey = null;
  const res = await fetch("/api/admin/person-desk/confirm", {method:"POST", headers:{"Content-Type":"application/json"}, body: JSON.stringify(body)});
  const data = await res.json().catch(() => ({}));
  if(!res.ok){ showAdminToast(deskErr(data, `확정하지 못했어요 (서버 오류 ${res.status}).`)); return; }
  showAdminToast("별개 인물로 확정했어요.");
  await loadDeskNames(); await deskReopen(_deskData.token);
}

async function deskUndo(){
  const res = await fetch("/api/admin/person-desk/undo", {method:"POST"});
  const data = await res.json().catch(() => ({}));
  if(!res.ok){ showAdminToast(deskErr(data, "되돌리지 못했어요.")); return; }
  showAdminToast(`되돌렸어요 (행 ${data.restored}개).`);
  _deskJust = null; _deskBulkUndo = false;                                        // 되돌리기는 마지막 작업 하나뿐
  await loadDeskNames();
  if(_deskCur && _deskData) await openDeskName(_deskCur);
}

function showTokenReview(){                                                       // 예전 '인물 검수' 바로가기 → 이제 '인물 정리'
  showPage("tokens");
  switchTokenTab("desk", null);
}

const _TOKEN_BADGE = {
  PERSON: "person", PHONE_NUMBER: "phone", EMAIL: "email",
  ACCOUNT: "account", ADDRESS: "address", CARD_NUMBER: "card",
};
const _TOKEN_LABEL_KR = {
  PERSON: "이름", PHONE_NUMBER: "전화", EMAIL: "이메일",
  ACCOUNT: "계좌", ADDRESS: "주소", CARD_NUMBER: "카드",
};

async function searchTokens(page){
  const tbody = document.getElementById("tokenBody");
  tbody.innerHTML = skeletonRows(5);
  const q = document.getElementById("tokenSearchInput").value;
  const label = document.getElementById("tokenLabelFilter").value;
  const params = new URLSearchParams({page, size: 20});
  if(q) params.set("q", q);
  if(label) params.set("label", label);
  params.set("sort", document.getElementById("tokenSort").value);                   // 정렬 방식
  try {
    const res = await fetch("/api/admin/tokens?" + params);
    if(!res.ok) throw new Error(res.status);
    const data = await res.json();
    document.getElementById("tokenResultCount").innerHTML = `검색 결과 <b>${data.total.toLocaleString()}</b>건`;
    tbody.innerHTML = "";
    if(!data.items.length){
      tbody.innerHTML = '<tr><td colspan="5" style="text-align:center;color:var(--ink2);padding:32px">조건에 맞는 토큰이 없어요.</td></tr>';
    }
    data.items.forEach(item => {
      const tr = document.createElement("tr");
      const badgeCls = _TOKEN_BADGE[item.label] || "";
      const labelKr = _TOKEN_LABEL_KR[item.label] || "";
      const badgeText = item.label + (labelKr ? " " + labelKr : "");
      const origText = item.originals.join(", ") || "-";
      tr.innerHTML = `<td><span class="token-mono" title="${esc(item.token)}">${esc(item.token)}</span></td>`
        + `<td><span class="token-badge ${badgeCls}">${esc(badgeText)}</span></td>`
        + `<td>${esc(item.normalized)}</td>`
        + `<td style="font-size:13px;color:var(--ink2)">${esc(origText)}</td>`
        + `<td>${esc(item.created_at)}</td>`;
      tbody.appendChild(tr);
    });
    renderLogPagination("tokenPagination", data.total, data.page, data.size, "searchTokens");
  } catch(e){
    tbody.innerHTML = '<tr><td colspan="5" style="text-align:center;color:var(--ink-red);padding:32px">토큰 목록을 불러오지 못했어요.</td></tr>';
    showAdminToast("토큰 검색에 실패했어요.", "fail", () => searchTokens(1));
  }
}

function resetTokenFilter(){
  document.getElementById("tokenSearchInput").value = "";
  document.getElementById("tokenLabelFilter").value = "";
  document.getElementById("tokenSort").value = "recent";
  searchTokens(1);
}

let _tokenSearchTimer = null;
document.getElementById("tokenSearchInput").addEventListener("input", () => {
  clearTimeout(_tokenSearchTimer);
  _tokenSearchTimer = setTimeout(() => searchTokens(1), 300);
});
document.getElementById("tokenSearchInput").addEventListener("keydown", e => { if(e.key === "Enter") searchTokens(1); });
document.getElementById("tokenLabelFilter").addEventListener("change", () => searchTokens(1));

/* ── 인물 사전 ── */
async function searchPersons(page){
  const tbody = document.getElementById("personBody");
  tbody.innerHTML = skeletonRows(8);
  document.getElementById("personCheckAll").checked = false;
  updateMergeBtn();
  const q = document.getElementById("personSearchInput").value;
  const status = document.getElementById("personStatusFilter").value;
  const params = new URLSearchParams({page, size: 20});
  if(q) params.set("q", q);
  if(status) params.set("status", status);
  params.set("sort", document.getElementById("personSort").value);                  // 정렬 방식
  try {
    const res = await fetch("/api/admin/persons?" + params);
    if(!res.ok) throw new Error(res.status);
    const data = await res.json();
    document.getElementById("personResultCount").innerHTML = `검색 결과 <b>${data.total.toLocaleString()}</b>건`;
    tbody.innerHTML = "";
    if(!data.items.length){
      tbody.innerHTML = '<tr><td colspan="8" style="text-align:center;color:var(--ink2);padding:32px">조건에 맞는 인물이 없어요.</td></tr>';
    }
    const roleKr = _ROLE_KR || {};
    data.items.forEach(item => {
      const tr = document.createElement("tr");
      const isResolved = item.status === "resolved";
      const badgeCls = isResolved ? "badge-ok" : "badge-wait";
      const statusText = isResolved ? "확정" : "임시";
      const docList = item.doc_ids.join(", ") || "-";
      const shortPid = item.person_id.length > 12 ? item.person_id.slice(0,12) + "…" : item.person_id;
      const shortToken = item.token.length > 20 ? item.token.slice(0,20) + "…" : item.token;
      const rKr = (_ROLE_KR[item.role]) || item.role || "-";
      const splitBtn = isResolved ? `<button class="action-link" onclick="event.stopPropagation();openSplitPreview('${esc(item.person_id)}')">분리</button>` : "";
      tr.innerHTML = `<td><input type="checkbox" class="person-chk" value="${esc(item.person_id)}" onchange="updateMergeBtn()"></td>`
        + `<td><b class="pid-short" title="${esc(item.person_id)}">${esc(shortPid)}</b></td>`
        + `<td><span class="token-mono" title="${esc(item.token)}">${esc(shortToken)}</span></td>`
        + `<td>${esc(item.normalized || "-")}</td>`
        + `<td><span class="badge ${badgeCls}">${statusText}</span></td>`
        + `<td>${esc(docList)}</td>`
        + `<td>${esc(rKr)}</td>`
        + `<td>${splitBtn}</td>`;
      tbody.appendChild(tr);
    });
    renderLogPagination("personPagination", data.total, data.page, data.size, "searchPersons");
  } catch(e){
    tbody.innerHTML = '<tr><td colspan="8" style="text-align:center;color:var(--ink-red);padding:32px">인물 목록을 불러오지 못했어요.</td></tr>';
    showAdminToast("인물 사전 조회에 실패했어요.", "fail", () => searchPersons(1));
  }
}

function resetPersonFilter(){
  document.getElementById("personSearchInput").value = "";
  document.getElementById("personStatusFilter").value = "";
  document.getElementById("personSort").value = "recent";
  searchPersons(1);
}

function togglePersonCheckAll(el){
  document.querySelectorAll(".person-chk").forEach(c => { c.checked = el.checked; });
  updateMergeBtn();
}
function getCheckedPersonIds(){
  return [...document.querySelectorAll(".person-chk:checked")].map(c => c.value);
}
function updateMergeBtn(){
  const n = getCheckedPersonIds().length;
  document.getElementById("btnMergePersons").style.display = n >= 2 ? "" : "none";
  document.getElementById("mergeSelectHint").style.display = n >= 1 && n < 2 ? "" : "none";
  document.getElementById("btnMergePersons").textContent = n >= 2 ? `병합 (${n}건)` : "병합";
}

let _mergePreviewData = [];
async function openMergePreview(){
  const ids = getCheckedPersonIds();
  if(ids.length < 2){ showAdminToast("2건 이상 선택하세요.", "info"); return; }
  try {
    const res = await fetch("/api/admin/persons/merge-preview?ids=" + encodeURIComponent(ids.join(",")));
    if(!res.ok) throw new Error(res.status);
    const data = await res.json();
    _mergePreviewData = data.items;
    const tbody = document.getElementById("mergePreviewBody");
    tbody.innerHTML = "";
    data.items.forEach((item, i) => {
      const tr = document.createElement("tr");
      const isResolved = item.status === "resolved";
      const statusText = isResolved ? "확정" : "임시";
      const badgeCls = isResolved ? "badge-ok" : "badge-wait";
      const docList = item.doc_ids.length <= 3
        ? item.doc_ids.join(", ")
        : item.doc_ids.slice(0,2).join(", ") + ` 외 ${item.doc_ids.length - 2}건`;
      const rKr = (_ROLE_KR[item.role]) || item.role || "-";
      tr.innerHTML = `<td><input type="radio" name="mergeTarget" value="${esc(item.person_id)}" ${i===0?"checked":""}></td>`
        + `<td title="${esc(item.person_id)}">${esc(item.person_id.length > 14 ? item.person_id.slice(0,14)+"…" : item.person_id)}</td>`
        + `<td>${esc(item.normalized || "-")}</td>`
        + `<td>${esc(rKr)}</td>`
        + `<td title="${item.doc_ids.join('\n')}">${esc(docList || "-")}</td>`
        + `<td><span class="badge ${badgeCls}">${statusText}</span></td>`;
      tbody.appendChild(tr);
    });
    document.getElementById("mergeNote").value = "";
    const modal = document.getElementById("mergeModal");
    modal.style.display = "flex";
  } catch(e){
    showAdminToast("미리보기 조회에 실패했어요.", "fail");
  }
}
function closeMergeModal(){
  document.getElementById("mergeModal").style.display = "none";
}
async function doMerge(){
  const targetEl = document.querySelector('input[name="mergeTarget"]:checked');
  if(!targetEl){ showAdminToast("대상 인물을 선택하세요.", "info"); return; }
  const targetId = targetEl.value;
  const sourceIds = _mergePreviewData.map(p => p.person_id).filter(id => id !== targetId);
  const note = document.getElementById("mergeNote").value.trim() || null;
  if(!confirm(`${sourceIds.length}건을 "${targetId}"로 병합합니다. 계속할까요?`)) return;
  document.getElementById("btnDoMerge").disabled = true;
  try {
    const res = await fetch("/api/admin/persons/merge", {
      method: "POST", headers: {"Content-Type": "application/json"},
      body: JSON.stringify({target_person_id: targetId, source_person_ids: sourceIds, note}),
    });
    if(!res.ok){ const e = await res.json(); throw new Error(e.detail || res.status); }
    closeMergeModal();
    searchPersons(1);
  } catch(e){
    showAdminToast("병합에 실패했어요.", "fail");
  } finally {
    document.getElementById("btnDoMerge").disabled = false;
  }
}

let _splitRegId = "";
async function openSplitPreview(personId){
  try {
    const res = await fetch("/api/admin/persons/split-preview?person_id=" + encodeURIComponent(personId));
    if(!res.ok){ const e = await res.json(); throw new Error(e.detail || res.status); }
    const data = await res.json();
    _splitRegId = data.reg_id;
    document.getElementById("splitRegId").textContent = data.reg_id;
    const tbody = document.getElementById("splitPreviewBody");
    tbody.innerHTML = "";
    data.items.forEach(item => {
      const tr = document.createElement("tr");
      const docList = item.doc_ids.length <= 3
        ? item.doc_ids.join(", ")
        : item.doc_ids.slice(0,2).join(", ") + ` 외 ${item.doc_ids.length - 2}건`;
      const rKr = (_ROLE_KR[item.role]) || item.role || "-";
      tr.innerHTML = `<td><input type="checkbox" class="split-chk" value="${esc(item.person_id)}"></td>`
        + `<td title="${esc(item.person_id)}">${esc(item.person_id.length > 14 ? item.person_id.slice(0,14)+"…" : item.person_id)}</td>`
        + `<td>${esc(item.normalized || "-")}</td>`
        + `<td>${esc(rKr)}</td>`
        + `<td title="${item.doc_ids.join('\n')}">${esc(docList || "-")}</td>`;
      tbody.appendChild(tr);
    });
    document.getElementById("splitNote").value = "";
    document.getElementById("splitModal").style.display = "flex";
  } catch(e){
    showAdminToast("분리 미리보기에 실패했어요.", "fail");
  }
}
function closeSplitModal(){
  document.getElementById("splitModal").style.display = "none";
}
async function doSplit(){
  const checked = [...document.querySelectorAll(".split-chk:checked")].map(c => c.value);
  const total = document.querySelectorAll(".split-chk").length;
  if(!checked.length){ showAdminToast("분리할 인물을 선택하세요.", "info"); return; }
  if(checked.length >= total){ showAdminToast("전부 분리할 수 없습니다. 최소 1건은 남겨야 합니다.", "fail"); return; }
  const note = document.getElementById("splitNote").value.trim() || null;
  if(!confirm(`${checked.length}건을 "${_splitRegId}"에서 분리합니다. 계속할까요?`)) return;
  document.getElementById("btnDoSplit").disabled = true;
  try {
    const res = await fetch("/api/admin/persons/split", {
      method: "POST", headers: {"Content-Type": "application/json"},
      body: JSON.stringify({reg_id: _splitRegId, detach_person_ids: checked, note}),
    });
    if(!res.ok){ const e = await res.json(); throw new Error(e.detail || res.status); }
    closeSplitModal();
    searchPersons(1);
  } catch(e){
    showAdminToast("분리에 실패했어요.", "fail");
  } finally {
    document.getElementById("btnDoSplit").disabled = false;
  }
}

let _personSearchTimer = null;
document.getElementById("personSearchInput").addEventListener("input", () => {
  clearTimeout(_personSearchTimer);
  _personSearchTimer = setTimeout(() => searchPersons(1), 300);
});
document.getElementById("personSearchInput").addEventListener("keydown", e => { if(e.key === "Enter") searchPersons(1); });
document.getElementById("personStatusFilter").addEventListener("change", () => searchPersons(1));

/* ── 피드백 ── */
async function loadFeedback(page){
  page = page || 1;
  const tbody = document.getElementById("feedbackBody");
  tbody.innerHTML = skeletonRows(5);
  const kind = document.getElementById("filterFeedbackKind").value;
  const params = new URLSearchParams({page, size: 20});
  if(kind) params.set("kind", kind);
  try {
    const res = await fetch("/api/admin/feedback?" + params);
    if(!res.ok) throw new Error(res.status);
    const data = await res.json();
    document.getElementById("feedbackTotal").textContent = data.total.toLocaleString();
    tbody.innerHTML = "";
    if(!data.items.length){
      tbody.innerHTML = '<tr><td colspan="5" style="text-align:center;color:var(--ink2);padding:32px">피드백이 없습니다.</td></tr>';
    }
    data.items.forEach(item => {
      const tr = document.createElement("tr");
      const badge = item.kind === "good"
        ? '<span class="badge badge-ok">👍 도움 됨</span>'
        : '<span class="badge badge-fail">🚨 틀린 답</span>';
      const query = item.masked_query ? (item.masked_query.length > 60 ? item.masked_query.slice(0,60) + "…" : item.masked_query) : "-";
      tr.innerHTML = `<td>${esc(item.created_at)}</td><td>${esc(item.user_id)}</td><td>${badge}</td><td title="${esc(item.masked_query)}">${esc(query)}</td><td>${esc(item.comment || "-")}</td>`;
      tbody.appendChild(tr);
    });
    renderLogPagination("feedbackPagination", data.total, data.page, data.size, "loadFeedback");
  } catch(e){
    tbody.innerHTML = '<tr><td colspan="5" style="text-align:center;color:var(--ink-red);padding:32px">피드백을 불러오지 못했어요.</td></tr>';
    showAdminToast("피드백 조회에 실패했어요.", "fail", () => loadFeedback(1));
  }
}

/* ── 사용자 권한 ── */
const _LV_CLASS = ["lv0","lv1","lv2"];
const _LV_LABEL = ["Lv0 챗봇·지정문서","Lv1 챗봇·전체문서","Lv2 관리실"];

async function loadUsers(page){
  document.getElementById("usersBody").innerHTML = skeletonRows(8);
  const params = new URLSearchParams({page, size: 20});
  const team = document.getElementById("filterUserTeam").value;
  const level = document.getElementById("filterUserLevel").value;
  const active = document.getElementById("filterUserActive").value;
  if(team) params.set("team_cd", team);
  if(level !== "") params.set("level", level);
  if(active) params.set("active", active);
  try {
    const res = await fetch("/api/admin/users?" + params);
    if(!res.ok) throw new Error(res.status);
    const data = await res.json();
    document.getElementById("usersTotal").textContent = data.total.toLocaleString();

    const sel = document.getElementById("filterUserTeam");
    const curTeam = sel.value;
    while(sel.options.length > 1) sel.remove(1);
    data.teams.forEach(t => {
      const o = document.createElement("option");
      o.value = t.team_cd; o.textContent = t.team_name + " (" + t.team_cd + ")";
      sel.appendChild(o);
    });
    sel.value = curTeam;

    const tbody = document.getElementById("usersBody");
    tbody.innerHTML = "";
    if(!data.items.length){
      tbody.innerHTML = '<tr><td colspan="8" style="text-align:center;color:var(--ink2);padding:32px">사용자가 없어요.</td></tr>';
    }
    data.items.forEach(u => {
      const tr = document.createElement("tr");
      if(!u.is_active) tr.style.opacity = "0.5";
      const lvOpts = [0,1,2].map(n => `<option value="${n}" ${n===u.access_level?"selected":""}>${_LV_LABEL[n]}</option>`).join("");
      const origLv = u.access_level;
      const activeBtn = u.is_active
        ? `<button class="action-link" style="color:var(--ink-red)" onclick="toggleUserActive('${u.user_id}',false,this)">비활성화</button>`
        : `<button class="action-link" style="color:var(--ok)" onclick="toggleUserActive('${u.user_id}',true,this)">활성화</button>`;
      const adminBadge = u.is_admin ? ' <span style="font-size:11px;color:var(--gold);font-weight:700">관리자</span>' : '';
      const checkDisabled = u.is_admin ? 'disabled title="관리자는 일괄 변경 불가"' : '';
      tr.innerHTML = `<td><input type="checkbox" class="user-check" value="${esc(u.user_id)}" ${checkDisabled} onchange="updateBatchBar()"></td><td><b>${esc(u.user_id)}</b>${adminBadge}</td><td>${esc(u.user_name)}</td><td>${esc(u.team_name)}</td><td>${esc(u.position)} · ${esc(u.grade)}</td><td><select class="user-level-select" data-uid="${esc(u.user_id)}" data-orig-level="${origLv}" onchange="changeUserLevel('${esc(u.user_id)}',this.value,this)" style="font:inherit;font-size:13px;padding:4px 8px;border:1px solid var(--line);border-radius:6px">${lvOpts}</select></td><td><span class="badge ${u.is_active?'badge-ok':'badge-fail'}">${u.is_active?'활성':'비활성'}</span></td><td>${activeBtn}</td>`;
      tbody.appendChild(tr);
    });
    renderLogPagination("usersPagination", data.total, data.page, data.size, "loadUsers");
  } catch(e){
    document.getElementById("usersBody").innerHTML = '<tr><td colspan="8" style="text-align:center;color:var(--ink-red);padding:32px">사용자 목록을 불러오지 못했어요.</td></tr>';
    showAdminToast("사용자 목록 조회에 실패했어요.", "fail", () => loadUsers(1));
  }
}

/* ── 사용자 일괄 선택 ── */
function getCheckedUsers(){
  return Array.from(document.querySelectorAll(".user-check:checked")).map(cb => cb.value);
}

function updateBatchBar(){
  const checked = getCheckedUsers();
  const bar = document.getElementById("userBatchBar");
  bar.style.display = checked.length ? "flex" : "none";
  document.getElementById("userBatchCount").textContent = checked.length;
  const selectableCount = document.querySelectorAll(".user-check:not(:disabled)").length;
  document.getElementById("userCheckAll").checked = checked.length > 0 && checked.length === selectableCount;
}

function toggleAllUsers(checked){
  document.querySelectorAll(".user-check:not(:disabled)").forEach(cb => cb.checked = checked);
  const checkedUsers = getCheckedUsers();
  document.getElementById("userBatchBar").style.display = checkedUsers.length ? "flex" : "none";
  document.getElementById("userBatchCount").textContent = checkedUsers.length;
}

function clearUserSelection(){
  document.querySelectorAll(".user-check").forEach(cb => cb.checked = false);
  document.getElementById("userCheckAll").checked = false;
  updateBatchBar();
}

function batchChangeLevel(){
  const users = getCheckedUsers();
  if(!users.length) return;
  const newLevel = document.getElementById("batchLevelSelect").value;
  openSecurityModal(
    `선택한 ${users.length}명의 접근 레벨을 Lv${newLevel} 로 일괄 변경합니다.`,
    async () => {
      let ok = 0, fail = 0;
      for(const uid of users){
        try {
          const res = await fetch("/api/admin/users/" + encodeURIComponent(uid), {
            method: "PATCH", headers: {"Content-Type":"application/json"},
            body: JSON.stringify({access_level: parseInt(newLevel)}),
          });
          if(res.ok) ok++; else fail++;
        } catch(e){ fail++; }
      }
      if(fail) showAdminToast(`${ok}건 성공, ${fail}건 실패`, "fail");
      else showAdminToast(`${ok}건 변경 완료`, "ok");
      loadUsers(1);
    }
  );
}

function batchToggleActive(active){
  const users = getCheckedUsers();
  if(!users.length) return;
  const action = active ? "활성화" : "비활성화";
  openSecurityModal(
    `선택한 ${users.length}명을 일괄 ${action}합니다.`,
    async () => {
      let ok = 0, fail = 0;
      for(const uid of users){
        try {
          const res = await fetch("/api/admin/users/" + encodeURIComponent(uid), {
            method: "PATCH", headers: {"Content-Type":"application/json"},
            body: JSON.stringify({is_active: active}),
          });
          if(res.ok) ok++; else fail++;
        } catch(e){ fail++; }
      }
      if(fail) showAdminToast(`${ok}건 성공, ${fail}건 실패`, "fail");
      else showAdminToast(`${ok}건 처리 완료`, "ok");
      loadUsers(1);
    }
  );
}

/* ── 보안 확인 모달 ── */
let _securityCallback = null;
let _securityCancelCallback = null;

let _securityRestore = false;      // true 면 복원 모드 켜기 (사유·유지 시간을 함께 보낸다)

function openSecurityModal(desc, onConfirm, onCancel, opts){
  _securityCallback = onConfirm;
  _securityCancelCallback = onCancel || null;
  _securityRestore = !!(opts && opts.restore);
  document.getElementById("secRestoreFields").hidden = !_securityRestore;   // 복원일 때만 사유·유지 시간
  if(_securityRestore){
    let last = ""; try { last = localStorage.getItem("restore_reason") || ""; } catch(e){}
    document.getElementById("secReason").value = last;                       // 마지막에 고른 사유를 기본으로
    document.getElementById("secReasonMemo").value = "";
    document.getElementById("secMinutes").value = "30";                       // 기본 30분
  }
  document.getElementById("securityModalDesc").textContent = desc;
  document.getElementById("securityModalPw").value = "";
  document.getElementById("securityModalError").textContent = "";
  document.getElementById("securityModal").style.display = "flex";
  document.getElementById("securityModalPw").focus();
}

function closeSecurityModal(){
  document.getElementById("securityModal").style.display = "none";
  const cancel = _securityCancelCallback;
  _securityCallback = null;
  _securityCancelCallback = null;
  if(cancel) cancel();
}

document.getElementById("securityModalConfirm").addEventListener("click", async () => {
  const pw = document.getElementById("securityModalPw").value;
  if(!pw){ document.getElementById("securityModalError").textContent = "비밀번호를 입력해 주세요."; return; }
  const errEl = document.getElementById("securityModalError");
  const btn = document.getElementById("securityModalConfirm");
  const payload = {password: pw, purpose: "confirm"};                     // 기본: 비밀번호 확인만 (레벨 변경 등)
  if(_securityRestore){                                                    // 복원 모드: 사유 필수
    const pick = document.getElementById("secReason").value;
    const memo = document.getElementById("secReasonMemo").value.trim();
    if(!pick){ errEl.textContent = "복원 사유를 골라 주세요."; return; }
    if(pick === "기타" && !memo){ errEl.textContent = "기타 사유는 메모를 입력해 주세요."; return; }
    payload.purpose = "reveal";
    payload.reason = memo ? `${pick} - ${memo}` : pick;                    // 기록에 남을 사유
    payload.minutes = +document.getElementById("secMinutes").value;        // 0 = 로그아웃까지
    try { localStorage.setItem("restore_reason", pick); } catch(e){}
  }
  btn.disabled = true; btn.textContent = "확인 중…";
  try {
    const res = await fetch("/api/verify-password", {
      method: "POST", headers: {"Content-Type":"application/json"},
      body: JSON.stringify(payload),
    });
    if(!res.ok){ errEl.textContent = "비밀번호가 올바르지 않습니다."; return; }
    const cb = _securityCallback;
    closeSecurityModal();
    if(cb) cb();
  } catch(e){
    errEl.textContent = "서버 연결에 실패했어요.";
  } finally {
    btn.disabled = false; btn.textContent = "확인";
  }
});

document.getElementById("securityModalPw").addEventListener("keydown", e => {
  if(e.key === "Enter") document.getElementById("securityModalConfirm").click();
});
document.addEventListener("keydown", e => {
  if(e.key !== "Escape") return;
  if(document.getElementById("logoutModal").style.display === "flex") closeLogoutModal();
  else if(document.getElementById("securityModal").style.display === "flex") closeSecurityModal();
  else if(document.getElementById("mergeModal").style.display === "flex") closeMergeModal();
  else if(document.getElementById("splitModal").style.display === "flex") closeSplitModal();
});

/* 관리실 짧은 안내 (토스트) */
function showAdminToast(msg, type, retryFn){
  document.querySelectorAll(".admin-toast").forEach(el => el.remove());
  const t = document.createElement("div");
  t.className = "admin-toast " + (type || "info");
  t.setAttribute("role", "status");
  const span = document.createElement("span");
  span.textContent = msg;
  t.appendChild(span);
  if(retryFn){
    const btn = document.createElement("button");
    btn.className = "toast-retry";
    btn.textContent = "↻ 다시 시도";
    btn.addEventListener("click", () => { t.remove(); retryFn(); });
    t.appendChild(btn);
  }
  document.body.appendChild(t);
  const ms = retryFn ? 5000 : 2500;
  setTimeout(() => { t.classList.add("out"); setTimeout(() => t.remove(), 300); }, ms);
}
document.getElementById("securityModal").addEventListener("click", e => {
  if(e.target === document.getElementById("securityModal")) closeSecurityModal();
});

function changeUserLevel(userId, newLevel, sel){
  const origVal = sel.dataset.origLevel;
  openSecurityModal(
    `${userId} 의 접근 레벨을 Lv${newLevel} 로 변경합니다.`,
    async () => {
      try {
        const res = await fetch("/api/admin/users/" + encodeURIComponent(userId), {
          method: "PATCH", headers: {"Content-Type":"application/json"},
          body: JSON.stringify({access_level: parseInt(newLevel)}),
        });
        if(!res.ok) throw new Error(res.status);
        sel.dataset.origLevel = newLevel;
      } catch(e){
        showAdminToast("레벨 변경에 실패했어요.", "fail");
        sel.value = origVal;
      }
    },
    () => { sel.value = origVal; }
  );
}

function toggleUserActive(userId, active, btn){
  const action = active ? "활성화" : "비활성화";
  openSecurityModal(
    `${userId} 을(를) ${action}합니다.`,
    async () => {
      try {
        const res = await fetch("/api/admin/users/" + encodeURIComponent(userId), {
          method: "PATCH", headers: {"Content-Type":"application/json"},
          body: JSON.stringify({is_active: active}),
        });
        if(!res.ok) throw new Error(res.status);
        loadUsers(1);
      } catch(e){
        showAdminToast(action + "에 실패했어요.", "fail");
      }
    }
  );
}

/* ── 날짜 기본값: 1주일 (문서 관리 + 로그) ── */
(function(){
  const today = new Date();
  const weekAgo = new Date(today);
  weekAgo.setDate(today.getDate() - 7);
  const fmt = d => d.getFullYear() + "-" + String(d.getMonth()+1).padStart(2,"0") + "-" + String(d.getDate()).padStart(2,"0");
  const from = fmt(weekAgo), to = fmt(today);
  document.getElementById("filterDateFrom").value = from;
  document.getElementById("filterDateTo").value = to;
  document.getElementById("logQueryDateFrom").value = from;
  document.getElementById("logQueryDateTo").value = to;
  document.getElementById("logRestoreDateFrom").value = from;
  document.getElementById("logRestoreDateTo").value = to;
  document.getElementById("logPolicyDateFrom").value = from;
  document.getElementById("logPolicyDateTo").value = to;
})();

/* ── 세션 사용자 로드 (워터마크용) ── */
(async function(){
  try {
    const res = await fetch("/api/me");
    if(res.status === 401){ window.location.href = "/login"; return; }
    if(!res.ok) return;
    const me = await res.json();
    const user = me.user;
    EMPLOYEE_ID = user.user_id;
    if(user.is_admin) document.getElementById("navKeys").hidden = false;   // 키 관리는 보안 관리자만 (서버도 확인)
    if(user.is_admin){ document.getElementById("navDocTypes").hidden = false; IS_PRIVACY_ADMIN = true; loadDocTypeAlert(); }   // 문서 종류 관리도 개인정보 담당자만
    applyWatermark();
    DojangSession.start(me.session_remaining, {timerEl: document.getElementById("timer"), pillEl: document.getElementById("timerPill"), extendBtn: document.getElementById("extendBtn")});   // 서버 기준 남은 시간
    if(me.reveal && me.reveal.mode === "full" && me.reveal.reason && me.reveal.logged) setRestoreModeUI(true);   // 관리실에서 켠(기록이 남은) 원문 보기만 이어서 켠다
  } catch(e){ showAdminToast("사용자 정보를 불러오지 못했어요.", "fail"); }
})();

/* ── 키 관리 (HMAC 키 교체) ── */
const KEY_STAGES = ["새 키 준비", "사전 점검", "교체 실행", "마무리"];
const KEY_APPLY_STEPS = ["잠금 대기", "대응표·계획", "치환", "검증", "커밋"];
const KEY_STEP_NAMES = {prepare: "새 키 준비", dry_run: "사전 점검", apply: "교체 실행", finish: "마무리"};
const KEY_TABLE_NAMES = {token_map: "토큰 사전", chunks: "청크", person_info: "인물", look_up: "인물 조회",
                         doc_meta: "문서 메타", phone_tail: "끝자리 토큰"};
let _keysState = null, _keysDryOk = null, _keysJobId = null, _keysPoll = null;

async function keysFetch(url, opts){
  const res = await fetch(url, opts);
  let body = null; try { body = await res.json(); } catch(e){}
  if(res.status === 401){ window.location.href = "/login"; throw new Error("로그인이 필요합니다."); }
  if(!res.ok) throw new Error((body && body.detail) || ("오류 " + res.status));
  return body;
}

async function loadKeys(){
  const notice = document.getElementById("keysNotice");
  try {
    _keysState = await keysFetch("/api/admin/keys/status");
    notice.innerHTML = "";
    renderKeys();
    if(_keysState.running_job && !_keysPoll){ _keysJobId = _keysState.running_job.job_id; keysStartPoll(); }
  } catch(e){
    notice.innerHTML = '<div class="process-note" style="color:var(--ink-red);margin:0 0 16px">' + esc(e.message) + '</div>';
  }
}

function keysStage(s){
  const pending = s.versions.find(v => v.status === "pending");
  if(pending) return {idx: _keysDryOk === pending.version ? 2 : 1, pending};
  if(s.versions.some(v => v.status === "retired" && v.has_key)) return {idx: 3};   // 교체는 끝났고 키 파일에 옛 키가 남음
  return {idx: 0};
}

function keysCounts(obj){
  return Object.entries(obj || {}).map(([k, v]) => (KEY_TABLE_NAMES[k] || k) + " " + v).join(" · ") || "-";
}

function renderKeys(){
  const s = _keysState;
  document.getElementById("keysPhrase").textContent = s.confirm_phrase;
  const notes = [];
  if(s.env_leftover && s.env_leftover.length) notes.push(".env 에 키 줄이 남아 있어요 (" + s.env_leftover.join(", ") + "). 키 파일로 옮기세요.");
  if(s.history_error) notes.push("교체 이력 표를 읽지 못했어요. infra/init/10_key_rotation_log.sql 을 실행했는지 확인하세요.");
  if(s.versions.some(v => v.key_mismatch)) notes.push("키 파일의 키가 DB 에 기록된 fingerprint 와 다른 번호가 있어요 (★).");
  document.getElementById("keysNotice").innerHTML = notes.map(n => '<div class="process-note" style="color:var(--warn);margin:0 0 12px">⚠ ' + esc(n) + '</div>').join("");

  const badge = {active: "badge-ok", pending: "badge-wait", retired: ""};
  const label = {active: "사용 중", pending: "준비됨", retired: "폐기"};
  document.getElementById("keysVersionBody").innerHTML = s.versions.slice().reverse().map(v =>
    '<tr><td>' + v.version + '</td>' +
    '<td><span class="badge ' + (badge[v.status] || "") + '" style="' + (v.status === "retired" ? "background:var(--bg2);color:var(--ink2)" : "") + '">' + (label[v.status] || esc(v.status)) + '</span></td>' +
    '<td><code>' + esc(v.fingerprint || "(미확인)") + '</code></td>' +
    '<td>' + (v.has_key ? (v.key_mismatch ? "있음 ★다른 키" : "있음") : "없음") + '</td>' +
    '<td>' + fmtTime(v.activated_at) + '</td><td>' + fmtTime(v.retired_at) + '</td></tr>').join("");

  const running = !!s.running_job || s.busy;
  const st = keysStage(s);
  document.getElementById("keysStageSteps").innerHTML = KEY_STAGES.map((n, i) =>
    '<span class="ps ' + (i < st.idx ? "done" : (i === st.idx ? "current" : "")) + '">' + (i + 1) + ". " + n + '</span>').join("");
  const stageText = running ? "진행 중…" :
    st.idx === 0 ? "교체할 준비가 되면 새 키를 만드세요" :
    st.idx === 1 ? st.pending.version + "번 키 준비됨 · 사전 점검을 하세요" :
    st.idx === 2 ? st.pending.version + "번으로 교체할 수 있어요" : "교체 완료 · 마무리가 남았어요";
  const stEl = document.getElementById("keysStageText");
  stEl.textContent = stageText;
  stEl.className = "status-text " + (st.idx === 0 && !running ? "ok" : "wait");

  document.getElementById("keysPrepareBtn").disabled = running || st.idx !== 0;
  document.getElementById("keysDryRunBtn").disabled = running || !st.pending;
  document.getElementById("keysFinishBtn").disabled = running || st.idx !== 3;
  document.getElementById("keysApplyBtn").disabled = running || st.idx !== 2;
  document.getElementById("keysApplyCard").style.opacity = (st.idx === 2 || running) ? "1" : ".55";
  ["keysPrepareBtn", "keysDryRunBtn", "keysFinishBtn", "keysApplyBtn"].forEach(id => {
    const b = document.getElementById(id); b.style.opacity = b.disabled ? ".45" : ""; b.style.cursor = b.disabled ? "not-allowed" : "";
  });

  const hist = s.history || [];
  document.getElementById("keysHistoryBody").innerHTML = hist.length ? hist.map(h => {
    const secs = h.seconds || {};
    const total = secs["전체"] ?? secs["전체(커밋 전)"] ?? secs["계산"] ?? secs["문서 메타"];
    const ok = h.result === "success";
    return '<tr><td>' + fmtTime(h.created_at) + '</td><td>' + (KEY_STEP_NAMES[h.step] || esc(h.step)) + '</td>' +
      '<td>' + esc(h.actor) + '</td>' +
      '<td>' + (h.from_version != null ? h.from_version + " → " : "") + (h.to_version ?? "-") + '</td>' +
      '<td style="font-size:12.5px">' + esc(keysCounts(h.rows_changed)) + '</td>' +
      '<td>' + (total != null ? total : "-") + '</td>' +
      '<td><span class="badge ' + (ok ? "badge-ok" : "badge-fail") + '"' + (h.error_summary ? ' title="' + esc(h.error_summary) + '"' : "") + '>' + (ok ? "성공" : "실패") + '</span></td></tr>';
  }).join("") : '<tr><td colspan="7" style="text-align:center;color:var(--ink2);padding:32px">아직 이력이 없어요.</td></tr>';
}

function keysShowResult(html, isError){
  const el = document.getElementById("keysResult");
  el.style.color = isError ? "var(--ink-red)" : "var(--ink)";
  el.innerHTML = html;
}

async function keysRun(btnId, url, onOk){
  const btn = document.getElementById(btnId);
  const text = btn.textContent;
  btn.disabled = true; btn.textContent = "처리 중…";
  try {
    const r = await keysFetch(url, {method: "POST"});
    onOk(r);
  } catch(e){
    keysShowResult(esc(e.message), true);
  } finally {
    btn.textContent = text;
    await loadKeys();
  }
}

function keysPrepare(){
  keysRun("keysPrepareBtn", "/api/admin/keys/prepare", r => {
    _keysDryOk = null;
    keysShowResult((r.already ? "이미 준비된 키가 있어요: " : "새 키를 준비했어요: ") + r.version +
      "번 (fingerprint <code>" + esc(r.fingerprint) + "</code>). 키 파일에 저장했고, 이 서버는 재시작 없이 새 키를 써요.");
  });
}

function keysDryRun(){
  keysRun("keysDryRunBtn", "/api/admin/keys/dry-run", r => {
    _keysDryOk = r.to;
    keysShowResult("사전 점검 통과: " + r.from + "번 → " + r.to + "번 · 대응 누락·충돌 0건 · 계산 " +
      r.seconds["계산"].toFixed(2) + "초<br>바뀔 행: " + esc(keysCounts(r.rows_changed)) +
      (r.log_warning ? '<br><span style="color:var(--warn)">⚠ ' + esc(r.log_warning) + '</span>' : ""));
  });
}

function keysFinish(){
  keysRun("keysFinishBtn", "/api/admin/keys/finish", r => {
    keysShowResult("마무리 완료: 키 파일과 서버 메모리에서 옛 키(" + (r.removed.join(", ") || "없음") + "번)를 지웠고, 문서 메타 파일을 다시 만들었어요 (" +
      r.seconds["문서 메타"].toFixed(2) + "초)." +
      (r.stale_outputs.length ? '<br><span style="color:var(--ink2)">옛 토큰이 남은 산출물(다음 적재 때 새로 만들어짐): ' + esc(r.stale_outputs.join(", ")) + '</span>' : "") +
      (r.log_warning ? '<br><span style="color:var(--warn)">⚠ ' + esc(r.log_warning) + '</span>' : ""));
  });
}

async function keysApply(){
  const err = document.getElementById("keysApplyError");
  const pw = document.getElementById("keysPw").value;
  const confirmText = document.getElementById("keysConfirm").value.trim();
  err.textContent = "";
  if(!pw){ err.textContent = "비밀번호를 입력해 주세요."; return; }
  if(confirmText !== _keysState.confirm_phrase){ err.textContent = "확인 문구 '" + _keysState.confirm_phrase + "'를 정확히 입력해 주세요."; return; }
  const btn = document.getElementById("keysApplyBtn");
  btn.disabled = true;
  try {
    const job = await keysFetch("/api/admin/keys/apply", {
      method: "POST", headers: {"Content-Type": "application/json"},
      body: JSON.stringify({password: pw, confirm: confirmText}),
    });
    document.getElementById("keysPw").value = "";
    document.getElementById("keysConfirm").value = "";
    _keysJobId = job.job_id;
    renderKeysJob(job);
    keysStartPoll();
    await loadKeys();
  } catch(e){
    err.textContent = e.message;
    btn.disabled = false;
  }
}

function keysStartPoll(){
  if(_keysPoll) clearInterval(_keysPoll);
  _keysPoll = setInterval(keysPollOnce, 1000);
  keysPollOnce();
}

async function keysPollOnce(){
  if(!_keysJobId) return;
  try {
    const job = await keysFetch("/api/admin/keys/jobs/" + _keysJobId);
    renderKeysJob(job);
    if(job.status !== "running"){
      clearInterval(_keysPoll); _keysPoll = null;
      _keysDryOk = null;
      await loadKeys();
    }
  } catch(e){
    clearInterval(_keysPoll); _keysPoll = null;
    document.getElementById("keysJob").innerHTML = '<div style="color:var(--ink-red);font-size:13px">' + esc(e.message) + '</div>';
  }
}

function renderKeysJob(job){
  const done = job.status === "done", fail = job.status === "failed", running = job.status === "running";
  const seen = (job.steps || []).map(x => x.name);
  const cur = seen.length ? seen[seen.length - 1] : null;
  let html = '<div class="process-steps">' + KEY_APPLY_STEPS.map(n => {
    const reached = seen.includes(n);
    const cls = done ? "done" : (n === cur && running ? "current" : (reached && n !== cur ? "done" : ""));
    return '<span class="ps ' + cls + '"' + (fail && n === cur ? ' style="background:var(--ink-red);color:#fff"' : '') + '>' + n + '</span>';
  }).join("") + '</div>';
  if(running) html += '<div style="margin-top:10px;font-size:13px;color:var(--ink2)">⏳ ' + esc(job.step) + ' …</div>';
  if(done){
    const r = job.result;
    html += '<div style="margin-top:10px;font-size:13px;color:var(--ok)">교체 완료: ' + r.from + '번 → ' + r.to + '번 (fingerprint <code>' + esc(r.fingerprint) + '</code>) · 전체 ' + r.seconds["전체"] + '초</div>' +
      '<div style="margin-top:4px;font-size:12.5px;color:var(--ink2)">바뀐 행: ' + esc(keysCounts(r.rows_changed)) + ' · 단계별(초): ' +
      esc(Object.entries(r.seconds).map(([k, v]) => k + " " + v).join(", ")) + '</div>' +
      '<div style="margin-top:4px;font-size:12.5px;color:var(--ink2)">결과를 확인한 뒤 "4. 마무리"로 옛 키를 지우세요.</div>';
  }
  if(fail) html += '<div style="margin-top:10px;font-size:13px;color:var(--ink-red)">교체 실패, 모두 되돌렸어요: ' + esc(job.error || "") + '</div>';
  document.getElementById("keysJob").innerHTML = html;
}

/* ── 탐지 검수 ── */
async function loadDetectionReview(page){
  const tbody = document.getElementById("drBody");
  tbody.innerHTML = skeletonRows(7);
  const q = document.getElementById("drSearchInput").value;
  const status = document.getElementById("drStatusFilter").value;
  const params = new URLSearchParams({page, size: 20});
  if(q) params.set("q", q);
  if(status) params.set("status", status);
  try {
    const res = await fetch("/api/admin/detection-review?" + params);
    if(!res.ok) throw new Error(res.status);
    const data = await res.json();
    document.getElementById("drResultCount").innerHTML = `검색 결과 <b>${data.total.toLocaleString()}</b>건`;
    tbody.innerHTML = "";
    if(!data.docs.length){
      tbody.innerHTML = '<tr><td colspan="7" style="text-align:center;color:var(--ink2);padding:32px">조건에 맞는 문서가 없습니다.</td></tr>';
      document.getElementById("drPagination").innerHTML = "";
      return;
    }
    for(const d of data.docs){
      const pct = d.total_tokens ? Math.round(d.reviewed_count / d.total_tokens * 100) : 0;
      const badge = pct === 100 ? '<span class="badge badge-ok">완료</span>' :
                    pct > 0 ? '<span class="badge badge-wait">진행중</span>' :
                    '<span class="badge badge-fail">미검수</span>';
      const bar = `<div class="dr-progress"><div class="dr-progress-fill" style="width:${pct}%"></div></div>`;
      const tr = document.createElement("tr");
      tr.innerHTML = `<td><b>${esc(d.doc_id)}</b></td><td>${esc(d.doc_type)}</td><td>${esc(d.created_at)}</td><td>${d.total_tokens}</td><td>${d.reviewed_count}</td><td>${badge} ${pct}% ${bar}</td><td><button class="action-link" onclick="openDrDetail('${esc(d.doc_id)}')">검수</button></td>`;
      tbody.appendChild(tr);
    }
    renderLogPagination("drPagination", data.total, data.page, data.size, "loadDetectionReview");
  } catch(e){
    tbody.innerHTML = '<tr><td colspan="7" style="text-align:center;color:var(--ink-red);padding:32px">조회 실패</td></tr>';
  }
}
function resetDrFilter(){
  document.getElementById("drSearchInput").value = "";
  document.getElementById("drStatusFilter").value = "";
  loadDetectionReview(1);
}
let _drDocId = null;
let _drTokens = [];
async function openDrDetail(docId){
  _drDocId = docId;
  document.getElementById("dr-list").style.display = "none";
  document.getElementById("dr-detail").style.display = "";
  document.getElementById("drDetailTitle").textContent = docId;
  document.getElementById("drDetailScope").textContent = "불러오는 중…";
  document.getElementById("drChunks").innerHTML = "";
  document.getElementById("drTokenBody").innerHTML = "";
  try {
    const res = await fetch(`/api/admin/detection-review/${encodeURIComponent(docId)}`);
    if(!res.ok) throw new Error(res.status);
    const data = await res.json();
    _drTokens = data.tokens;
    document.getElementById("drDetailScope").textContent = `${data.doc_type} · 토큰 ${data.total_tokens}개 · 검수 ${data.reviewed_count}/${data.total_tokens}`;
    const chunksEl = document.getElementById("drChunks");
    for(const c of data.chunks){
      const div = document.createElement("div");
      div.className = "dr-chunk";
      div.innerHTML = drChipify(c.masked_text);
      chunksEl.appendChild(div);
    }
    const tbody = document.getElementById("drTokenBody");
    for(const t of data.tokens){
      const tr = document.createElement("tr");
      const cls = _TOKEN_BADGE[(t.label || "").toUpperCase()] || "";
      tr.innerHTML = `<td><span class="tok ${cls}">${esc(t.token)}</span></td><td>${esc(t.label)}</td><td>${esc(t.normalized)}</td><td>${drVerdictBtns(t.token, t.verdict)}</td><td>${t.reviewer ? esc(t.reviewer) : '<span style="color:var(--ink2)">—</span>'}</td>`;
      tbody.appendChild(tr);
    }
  } catch(e){
    document.getElementById("drDetailScope").textContent = "조회 실패";
  }
}
function closeDrDetail(){
  document.getElementById("dr-detail").style.display = "none";
  document.getElementById("dr-list").style.display = "";
  if(_drDocId) loadDetectionReview(1);
  _drDocId = null;
}
function drChipify(text){
  const map = {};
  for(const t of _drTokens) map[t.token] = t;
  return esc(text).replace(/&lt;([A-Z_]+_[0-9A-Za-z]+)&gt;/g, (m, inner) => {
    const tok = "<" + inner + ">";
    const info = map[tok] || {};
    const cls = _TOKEN_BADGE[(info.label || "").toUpperCase()] || "";
    const v = info.verdict;
    const outline = v === "confirmed" ? "outline:2px solid #2d7a50;outline-offset:1px;" : v === "rejected" ? "outline:2px solid #c0392b;outline-offset:1px;text-decoration:line-through;" : "";
    return `<span class="tok ${cls}" style="${outline}" title="${esc(info.label||"")} · ${esc(info.normalized||"")} · ${v||"미검수"}">${esc(tok)}</span>`;
  });
}
function drVerdictBtns(token, current){
  const mk = (v, label, cls) => {
    const act = current === v ? " active" : "";
    return `<button class="verdict-btn ${cls}${act}" onclick="submitDrVerdict('${esc(token)}','${v}')">${label}</button>`;
  };
  return `<div style="display:flex;gap:4px">${mk("confirmed","✅ 정탐","confirmed")}${mk("rejected","❌ 오탐","rejected")}</div>`;
}
async function submitDrVerdict(token, verdict){
  if(!_drDocId) return;
  try {
    const res = await fetch("/api/admin/detection-review/verdict", {
      method: "PATCH", headers: {"Content-Type": "application/json"},
      body: JSON.stringify({doc_id: _drDocId, token, verdict})
    });
    if(!res.ok){ const b = await res.json().catch(()=>({})); throw new Error(b.detail || res.status); }
    openDrDetail(_drDocId);
  } catch(e){ showAdminToast("판정 저장에 실패했어요.", "fail"); }
}

applyNums();
loadStats();
loadDocs(1);


/* ── 문서 종류 관리 (새 종류 등록·수정·취소, 개인정보 담당자 전용) ── */
let IS_PRIVACY_ADMIN = false;                    // /api/me 에서 채움
let _dt = null;                                  // 마지막으로 받은 목록
let _dtEdit = null;                              // 수정 중인 등록 종류 이름
const DT_LEVEL_NAME = {0: "Lv0 · 전 직원", 1: "Lv1 · 업무 담당자", 2: "Lv2 · 팀장"};
const DT_CAT_HELP = {
  "공개": "전 직원 공지·안내, 개인정보 없는 현황",
  "고객업무": "고객 정보가 있거나 고객 업무 처리 기록 → 고객 업무 팀 Lv1부터",
  "내부업무": "직원 간 업무·회의·보고 → Lv1은 문서에 자기 팀이 있을 때만",
  "직원개인": "직원 개인의 인사·감사·비용 소명 → 개인정보 담당자만"
};

async function dtFetch(url, opts){
  const res = await fetch(url, opts);
  let data = {};
  try { data = await res.json(); } catch(e){}
  if(!res.ok) throw new Error(data.detail || ("요청 실패 (" + res.status + ")"));
  return data;
}

async function loadDocTypeAlert(){              // 대시보드: 미등록 종류가 있으면 알림
  if(!IS_PRIVACY_ADMIN) return;
  try {
    _dt = await dtFetch("/api/admin/doc-type-policy");
    const el = document.getElementById("docTypeAlert");
    const n = _dt.unregistered.length, docs = _dt.unregistered.reduce((a, u) => a + u.docs, 0);
    el.hidden = !n;
    const badge = document.getElementById("dtBadge");                         // 문서 관리의 '문서 종류 관리' 버튼에 미등록 수
    if(badge){ badge.hidden = !n; badge.textContent = n; }
    if(n) el.innerHTML = `<b>🗂️ 등록되지 않은 문서 종류 ${n}개</b> · 문서 ${docs}건이 개인정보 담당자에게만 보이는 상태예요. <span class="dt-go">확인하고 등록하기 →</span>`;
  } catch(e){ /* 알림은 실패해도 조용히 넘어감 */ }
}

async function loadDocTypes(){
  const notice = document.getElementById("dtNotice");
  try {
    _dt = await dtFetch("/api/admin/doc-type-policy");
    notice.innerHTML = "";
    renderDocTypes();
    loadDocTypeLog(1);
  } catch(e){
    notice.innerHTML = '<div class="process-note" style="color:var(--ink-red);margin:0 0 16px">' + esc(e.message) + '</div>';
  }
}

function dtLevelOptions(cat, sel){              // 분류의 기본 레벨보다 낮은 레벨은 고를 수 없게
  const base = (_dt.categories || {})[cat] ?? 0;
  return [0, 1, 2].filter(l => l >= base)
    .map(l => `<option value="${l}" ${l === sel ? "selected" : ""}>${DT_LEVEL_NAME[l]}</option>`).join("");
}

function dtCatOptions(sel){
  return Object.keys(_dt.categories || {}).map(c => `<option ${c === sel ? "selected" : ""}>${c}</option>`).join("");
}

function dtCatChanged(selEl, levelId){          // 분류를 바꾸면 고를 수 있는 레벨도 다시
  const lv = document.getElementById(levelId);
  const cur = Number(lv.value);
  lv.innerHTML = dtLevelOptions(selEl.value, Math.max(cur, (_dt.categories || {})[selEl.value] ?? 0));
  const help = document.getElementById(levelId + "_help");
  if(help) help.textContent = DT_CAT_HELP[selEl.value] || "";
}

function renderDocTypes(){
  if(!_dt) return;
  // 새 종류 카드
  const nl = document.getElementById("dtNewList");
  document.getElementById("dtNewCount").textContent = _dt.unregistered.length ? `${_dt.unregistered.length}개` : "";
  nl.innerHTML = _dt.unregistered.length ? _dt.unregistered.map((u, i) => {
    const id = "dtn" + i;
    const prev = u.samples.map(s => `<div class="dt-sample"><b>${esc(s.doc_id)}</b><pre>${esc(s.preview)}${s.preview.length >= 300 ? "…" : ""}</pre></div>`).join("");
    return `<div class="dt-card">
      <div class="dt-card-head"><span class="dt-name">${esc(u.doc_type)}</span>
        <span class="badge badge-wait">미등록</span>
        <span class="dt-meta">문서 ${u.docs}건 · 첫 적재 ${u.first_at ? fmtTime(u.first_at) : "-"}</span></div>
      <details class="dt-prev"><summary>예시 문서 ${u.samples.length}건 보기 (가명 본문)</summary>${prev || '<div class="dt-empty">예시가 없어요</div>'}</details>
      <div class="dt-form">
        <label>분류 <select id="${id}_cat" class="dt-input" onchange="dtCatChanged(this,'${id}_lv')">${dtCatOptions("고객업무")}</select></label>
        <label>최소 레벨 <select id="${id}_lv" class="dt-input">${dtLevelOptions("고객업무", 1)}</select></label>
        <label class="dt-grow">이유 <input id="${id}_why" class="dt-input" placeholder="예: 고객 해지 요청서 · 고객 정보 포함" maxlength="300"></label>
        <button class="btn-primary" onclick="dtRegister(${i})">등록</button>
        <button class="btn-reset" title="지금은 등록하지 않음: 문서는 그대로, 목록·알림에서만 빠져요" onclick="dtHold(${i})">보류</button>
      </div>
      <div class="dt-cat-help" id="${id}_lv_help">${DT_CAT_HELP["고객업무"]}</div>
    </div>`;
  }).join("") : '<div class="dt-empty">✓ 모든 문서 종류가 정책에 등록되어 있어요.</div>';

  // 보류 목록
  const held = _dt.held || [];
  document.getElementById("dtHeldBox").hidden = !held.length;
  document.getElementById("dtHeldCount").textContent = held.length ? `${held.length}개` : "";
  document.getElementById("dtHeldList").innerHTML = held.map(h => `<div class="dt-held-row">
      <b>${esc(h.doc_type)}</b><span class="dt-meta">문서 ${h.docs}건 · ${esc(h.updated_by || "")} · ${h.updated_at ? fmtTime(h.updated_at) : ""}</span>
      <span class="dt-held-why">${esc(h.reason || "")}</span>
      <button class="btn-resolve ok" onclick="dtUnhold('${esc(h.doc_type)}')">보류 해제</button></div>`).join("");

  // 등록된 종류 표
  const q = (document.getElementById("dtFilter").value || "").trim();
  const fc = document.getElementById("dtFilterCat").value;
  const rows = _dt.registered.filter(r => (!q || r.doc_type.includes(q)) && (!fc || r.category === fc))
    .sort((a, b) => (b.source === "관리자") - (a.source === "관리자") || b.docs - a.docs || a.doc_type.localeCompare(b.doc_type));   // 관리자 값 → 문서 많은 순
  document.getElementById("dtRegCount").textContent = `${_dt.registered.length}개`;
  document.getElementById("dtRegBody").innerHTML = rows.map(r => {
    const key = esc(r.doc_type);
    if(_dtEdit === r.doc_type){
      return `<tr class="dt-editing"><td><b>${key}</b></td>
        <td><select id="dte_cat" class="dt-input" onchange="dtCatChanged(this,'dte_lv')">${dtCatOptions(r.category)}</select></td>
        <td><select id="dte_lv" class="dt-input">${dtLevelOptions(r.category, r.min_level)}</select></td>
        <td>${r.docs}</td>
        <td colspan="2"><div style="display:flex;gap:6px"><input id="dte_why" class="dt-input" placeholder="바꾸는 이유" maxlength="300">
          <button class="btn-primary" style="padding:6px 12px" onclick="dtSaveEdit()">저장</button>
          <button class="btn-reset" style="padding:6px 10px" onclick="_dtEdit=null;renderDocTypes()">닫기</button></div></td></tr>`;
    }
    const src = r.source === "관리자"
      ? `<span class="badge badge-ok">관리자</span><div class="dt-by">${esc(r.updated_by || "")} · ${r.updated_at ? fmtTime(r.updated_at) : ""}</div>${r.rationale ? `<div class="dt-by" title="${esc(r.rationale)}">${esc(r.rationale.slice(0, 30))}</div>` : ""}`
      : '<span class="badge" style="background:var(--bg2);color:var(--ink2)">기본</span>';
    const cancel = r.source === "관리자"
      ? `<button class="btn-resolve fail" onclick="dtCancel('${key}', ${r.in_base})">${r.in_base ? "기본값으로" : "등록 취소"}</button>` : "";
    return `<tr><td><b>${key}</b></td><td>${esc(r.category || "-")}</td><td>${DT_LEVEL_NAME[r.min_level] || r.min_level}</td>
      <td>${r.docs}</td><td>${src}</td>
      <td><button class="btn-resolve ok" onclick="_dtEdit='${key}';renderDocTypes()">수정</button> ${cancel}</td></tr>`;
  }).join("") || '<tr><td colspan="6" style="text-align:center;color:var(--ink2);padding:24px">조건에 맞는 종류가 없어요</td></tr>';
}

async function dtSave(doc_type, category, min_level, rationale){
  if(!rationale){ showAdminToast("이유를 적어 주세요. 정책 변경 기록에 남아요.", "fail"); return false; }
  try {
    const r = await dtFetch("/api/admin/doc-type-policy", {method: "POST", headers: {"Content-Type": "application/json"},
      body: JSON.stringify({doc_type, category, min_level: Number(min_level), rationale})});
    showAdminToast(r.changed ? `${doc_type}: ${category} · Lv${min_level} 로 저장했어요 (정책 v${r.policy_version})` : "바뀐 내용이 없어요.", "ok");
    return true;
  } catch(e){ showAdminToast(e.message, "fail"); return false; }
}

async function dtRegister(i){
  const u = _dt.unregistered[i], id = "dtn" + i;
  const ok = await dtSave(u.doc_type, document.getElementById(id + "_cat").value,
                          document.getElementById(id + "_lv").value, document.getElementById(id + "_why").value.trim());
  if(ok){ await loadDocTypes(); loadDocTypeAlert(); }
}

async function dtSaveEdit(){
  const ok = await dtSave(_dtEdit, document.getElementById("dte_cat").value,
                          document.getElementById("dte_lv").value, document.getElementById("dte_why").value.trim());
  if(ok){ _dtEdit = null; await loadDocTypes(); }
}

async function dtCancel(doc_type, inBase){
  const what = inBase ? "기본값(정책 파일 초기값)으로 되돌릴까요?" : "등록을 취소할까요? 이 종류의 문서는 다시 개인정보 담당자만 보게 돼요.";
  const note = prompt(`${doc_type} — ${what}\n이유를 적어 주세요 (정책 변경 기록에 남아요).`);
  if(note === null) return;
  if(!note.trim()){ showAdminToast("이유를 적어야 취소할 수 있어요.", "fail"); return; }
  try {
    const r = await dtFetch("/api/admin/doc-type-policy/cancel", {method: "POST", headers: {"Content-Type": "application/json"},
      body: JSON.stringify({doc_type, note: note.trim()})});
    showAdminToast(`${doc_type}: ${r.now} (정책 v${r.policy_version})`, "ok");
    await loadDocTypes(); loadDocTypeAlert();
  } catch(e){ showAdminToast(e.message, "fail"); }
}


/* ── 레벨별 열람 범위 (사용자 권한 위쪽) ── */
let _amUsersLoaded = false;
const AM_COLS = [["lv0", "Lv0", "전 직원"], ["lv1", "Lv1", "업무 담당자"], ["lv2", "Lv2", "팀장"], ["admin", "개인정보 담당자", "is_admin"]];
const AM_CAT_DESC = {"공개": "공지·안내", "고객업무": "상담·민원·신청", "내부업무": "보고·회의·결재", "직원개인": "인사·감사·소명", "미등록": "정책에 없는 종류"};

function amCell(cat, col, customerTeams){         // 분류 × 레벨 칸: 열람 / 조건부 / 열람 불가
  const ok = '<div class="am-cell ok">✓ 열람</div>', no = '<div class="am-cell no">열람 불가</div>';
  if(col === "admin") return ok;                  // 개인정보 담당자는 전부 (미등록 포함)
  if(cat === "미등록" || cat === "직원개인") return no;
  if(cat === "공개") return ok;
  if(col === "lv0") return no;
  if(col === "lv2") return ok;
  if(cat === "고객업무") return `<div class="am-cell cond" title="${esc(customerTeams)}">고객 업무 팀만<br><small>${esc(customerTeams)}</small></div>`;
  return '<div class="am-cell cond">문서에 자기 팀이<br>적힌 것만</div>';           // 내부업무
}

async function loadAccessMap(userId){
  if(!_amUsersLoaded){                             // 계정 선택 목록 (처음 한 번)
    _amUsersLoaded = true;
    try {
      const r = await fetch("/api/admin/users?size=100");
      const d = await r.json();
      const sel = document.getElementById("amUser");
      (d.items || []).filter(u => u.is_active).forEach(u => {
        const o = document.createElement("option");
        o.value = u.user_id;
        o.textContent = `${u.user_id} · ${u.user_name} · ${u.team_name} · ${u.is_admin ? "개인정보 담당자" : "Lv" + u.access_level}`;
        sel.appendChild(o);
      });
    } catch(e){ _amUsersLoaded = false; }
  }
  let d;
  try {
    const r = await fetch("/api/admin/access-map" + (userId ? "?user_id=" + encodeURIComponent(userId) : ""));
    d = await r.json();
    if(!r.ok) throw new Error(d.detail || "불러오기 실패");
  } catch(e){
    document.getElementById("amGrid").innerHTML = `<div class="am-empty">${esc(e.message)}</div>`;
    return;
  }
  const c = d.counts, ct = d.customer_teams.map(t => t.team_name).join("·");
  document.getElementById("amStats").innerHTML = [
    ["Lv0 · 전 직원", c.lv0, "공개 문서"],
    ["Lv1 · 업무 담당자", c.lv1_base, "고객 업무 팀 기준 + 자기 팀 내부 문서"],
    ["Lv2 · 팀장", c.lv2, "직원개인·미등록 제외"],
    ["개인정보 담당자", c.admin, `전체 ${d.total_docs}건`],
  ].map(([l, v, s]) => `<div class="am-stat"><div class="l">${l}</div><div class="v">${v.toLocaleString()}<small>건</small></div><div class="l">${s}</div></div>`).join("");

  const u = d.user;
  document.getElementById("amUserLegend").hidden = !u;
  document.getElementById("amUserBar").innerHTML = u ? `<div class="am-userbar">
      <b>${esc(u.user_id)} ${esc(u.user_name)}</b> · ${esc(u.team_name)} · ${u.is_admin ? "개인정보 담당자" : "Lv" + u.access_level}
      ${u.access_level === 1 && !u.is_admin ? (u.customer_team ? ' · <span class="am-tag">고객 업무 팀</span>' : ' · <span class="am-tag off">고객 업무 팀 아님</span>') : ""}
      → <b>문서 ${u.visible.toLocaleString()}건</b>을 볼 수 있어요 <span class="am-muted">(전체 ${d.total_docs}건)</span></div>` : "";

  const userCol = !u ? null : u.is_admin ? "admin" : ["lv0", "lv1", "lv2"][u.access_level];
  const head = '<div></div>' + AM_COLS.map(([k, a, b]) => `<div class="am-colhead${k === userCol ? " me" : ""}"><b>${a}</b>${b}</div>`).join("");
  const rows = d.categories.filter(g => g.category !== "미등록" || g.doc_types.length).map((g, gi) => {
    const chips = g.doc_types.map((t, i) => {
      const vis = u ? (t.visible > 0 ? `<b class="am-vis">✓</b>` : "") : "";
      const cnt = u ? `${t.visible}/${t.docs}` : `${t.docs}`;
      const hideCls = i >= 6 ? " am-more-item" : "";
      return `<span class="am-chip${t.edited ? " edited" : ""}${u && !t.visible ? " dim" : ""}${hideCls}" title="${esc(t.doc_type)} · ${t.min_level == null ? "미등록" : "Lv" + t.min_level} · 문서 ${t.docs}건">${vis}${esc(t.doc_type)} <small>${cnt}</small></span>`;
    }).join("");
    const more = g.doc_types.length > 6 ? `<button class="am-more" onclick="this.parentElement.classList.toggle('open');this.textContent=this.parentElement.classList.contains('open')?'접기':'+${g.doc_types.length - 6}'">+${g.doc_types.length - 6}</button>` : "";
    const catCls = g.category === "미등록" ? " unreg" : "";
    return `<div class="am-cat${catCls}"><b>${esc(g.category)}</b> <span>${AM_CAT_DESC[g.category] || ""} · ${g.doc_types.length}종</span>
        <div class="am-chips">${chips}${more}</div></div>`
      + AM_COLS.map(([k]) => `<div class="am-cwrap${k === userCol ? " me" : ""}">${amCell(g.category, k, ct)}</div>`).join("");
  }).join("");
  document.getElementById("amGrid").innerHTML = head + rows;
}


let _dtLogPage = 1;
async function loadDocTypeLog(page){              // 변경 기록 (최근 순, 30건씩)
  try {
    const d = await dtFetch(`/api/admin/doc-type-policy/log?page=${page}&size=10`);
    _dtLogPage = page;
    const body = document.getElementById("dtLogBody");
    const html = d.items.map(r => `<tr><td>${r.at ? fmtTime(r.at) : ""}</td><td>${esc(r.user_id || "")}</td>
        <td><span class="dt-act dt-act-${esc(r.action.split(" ")[0])}">${esc(r.action)}</span></td>
        <td><b>${esc(r.doc_type || "")}</b></td><td>${esc(r.change || "")}</td>
        <td class="dt-why">${esc(r.reason || "")}</td><td>v${r.policy_version ?? ""}</td></tr>`).join("");
    if(page === 1) body.innerHTML = html || '<tr><td colspan="7" style="text-align:center;color:var(--ink2);padding:24px">아직 기록이 없어요</td></tr>';
    else body.insertAdjacentHTML("beforeend", html);
    document.getElementById("dtLogCount").textContent = d.total ? `${d.total}건` : "";
    document.getElementById("dtLogMore").hidden = page * d.size >= d.total;
  } catch(e){
    document.getElementById("dtLogBody").innerHTML = `<tr><td colspan="7" style="color:var(--ink-red);padding:16px">${esc(e.message)}</td></tr>`;
  }
}

async function dtHold(i){
  const u = _dt.unregistered[i];
  const why = document.getElementById("dtn" + i + "_why").value.trim() || prompt(`${u.doc_type} — 보류할까요? 문서는 지우지 않고 개인정보 담당자만 보는 상태로 둬요.\n보류 이유를 적어 주세요.`);
  if(why === null) return;
  if(!why.trim()){ showAdminToast("보류 이유를 적어 주세요.", "fail"); return; }
  try {
    await dtFetch("/api/admin/doc-type-policy/hold", {method: "POST", headers: {"Content-Type": "application/json"},
      body: JSON.stringify({doc_type: u.doc_type, note: why.trim()})});
    showAdminToast(`${u.doc_type}: 보류했어요`, "ok");
    await loadDocTypes(); loadDocTypeAlert();
  } catch(e){ showAdminToast(e.message, "fail"); }
}

async function dtUnhold(doc_type){
  const why = prompt(`${doc_type} — 보류를 풀까요? 다시 '새 문서 종류' 목록에 나와요.\n이유를 적어 주세요.`);
  if(why === null) return;
  if(!why.trim()){ showAdminToast("이유를 적어 주세요.", "fail"); return; }
  try {
    await dtFetch("/api/admin/doc-type-policy/unhold", {method: "POST", headers: {"Content-Type": "application/json"},
      body: JSON.stringify({doc_type, note: why.trim()})});
    showAdminToast(`${doc_type}: 보류를 풀었어요`, "ok");
    await loadDocTypes(); loadDocTypeAlert();
  } catch(e){ showAdminToast(e.message, "fail"); }
}


/* ── 대시보드 '창구 한눈에' (/api/admin/dashboard-summary) ── */
const HV_RESULT_COLOR = {"답변": "#5f8f74", "되묻기": "#e2b45a", "찾지 못함": "#c9a27e", "보류": "#c96b5c"};
const HV_DOW = ["", "월", "화", "수", "목", "금", "토", "일"];                      // ISO 요일 1=월 … 7=일

function hvDelta(now, prev, unit, neutral){                                      // '어제보다 +3건' 알약
  const diff = now - prev;
  const cls = neutral ? "flat" : diff > 0 ? "up" : diff < 0 ? "down" : "flat";
  const arrow = diff > 0 ? "▲" : diff < 0 ? "▼" : "–";
  const txt = diff === 0 ? "어제와 같음" : `어제보다 ${diff > 0 ? "+" : ""}${diff.toLocaleString()}${unit}`;
  return `<span class="hv-pill ${cls}">${arrow} ${txt}</span><span class="hv-sub">어제 ${prev.toLocaleString()}${unit}</span>`;
}

function hvWeek(days){                                                           // 최근 7일 빗금 막대 (오늘은 진한 막대)
  const el = document.getElementById("hvWeek");
  const W = Math.max(el.clientWidth || 520, 320), H = 190, top = 22, bottom = 26, n = days.length;
  const max = niceMax(Math.max(1, ...days.map(d => d.count)));
  const gap = 14, bw = (W - gap * (n + 1)) / n;
  let bars = "";
  days.forEach((d, i) => {
    const h = Math.max(d.count ? 4 : 2, (H - top - bottom) * d.count / max);
    const x = gap + i * (bw + gap), y = H - bottom - h, today = i === n - 1;
    bars += `<g class="hv-bar" onmousemove="chartTip(event,'${d.day} (${HV_DOW[d.dow]}) · 질의 ${d.count}건')" onmouseleave="chartTip(event,'')">
      <rect x="${x}" y="${top}" width="${bw}" height="${H - top - bottom}" rx="10" fill="#eef3ee"/>
      <rect x="${x}" y="${y}" width="${bw}" height="${h}" rx="10" fill="${today ? "#4f7d63" : "url(#hvHatch)"}" ${today ? "" : 'stroke="#9fbfaa" stroke-width="1"'}/>
      <text x="${x + bw / 2}" y="${y - 6}" text-anchor="middle" class="hv-num${today ? " strong" : ""}">${d.count}</text>
      <text x="${x + bw / 2}" y="${H - 8}" text-anchor="middle" class="hv-lab${today ? " strong" : ""}">${today ? "오늘" : HV_DOW[d.dow]}</text></g>`;
  });
  el.innerHTML = `<svg viewBox="0 0 ${W} ${H}" width="100%" height="${H}" role="img" aria-label="최근 7일 요일별 질의 수">
    <defs><pattern id="hvHatch" width="7" height="7" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
      <rect width="7" height="7" fill="#d9e7dd"/><line x1="0" y1="0" x2="0" y2="7" stroke="#9fbfaa" stroke-width="3"/></pattern></defs>${bars}</svg>`;
}

function hvDonut(results){                                                       // 답변 결과 도넛
  const total = results.reduce((a, r) => a + r.count, 0);
  const R = 62, C = 2 * Math.PI * R;
  let off = 0, arcs = "";
  results.forEach(r => {
    if(!r.count) return;
    const len = C * r.count / total;
    arcs += `<circle cx="90" cy="90" r="${R}" fill="none" stroke="${HV_RESULT_COLOR[r.group]}" stroke-width="22"
      stroke-dasharray="${Math.max(len - 3, 1)} ${C}" stroke-dashoffset="${-off}" transform="rotate(-90 90 90)"
      onmousemove="chartTip(event,'${r.group} · ${r.count}건 (${Math.round(r.count * 100 / total)}%)')" onmouseleave="chartTip(event,'')"/>`;
    off += len;
  });
  const ans = (results.find(r => r.group === "답변") || {}).count || 0;
  document.getElementById("hvDonut").innerHTML = `<svg viewBox="0 0 180 180" width="180" height="180" role="img" aria-label="최근 7일 답변 결과">
    <circle cx="90" cy="90" r="${R}" fill="none" stroke="#eef3ee" stroke-width="22"/>${arcs}
    <text x="90" y="84" text-anchor="middle" class="hv-dn-v">${total ? Math.round(ans * 100 / total) : 0}%</text>
    <text x="90" y="106" text-anchor="middle" class="hv-dn-k">답변률 · ${total.toLocaleString()}건</text></svg>`;
  document.getElementById("hvLegend").innerHTML = results.map(r => `<div class="hv-lg">
      <i style="background:${HV_RESULT_COLOR[r.group]}"></i><span>${r.group}</span>
      <b>${r.count.toLocaleString()}</b><small>${total ? Math.round(r.count * 100 / total) : 0}%</small></div>`).join("");
}

async function loadSummary(){
  let s, st = {};
  try {
    const [r1, r2] = await Promise.all([fetch("/api/admin/dashboard-summary"), fetch("/api/admin/stats")]);
    if(!r1.ok) throw new Error(r1.status);
    s = await r1.json();
    if(r2.ok) st = await r2.json();
  } catch(e){
    console.warn("창구 한눈에 조회 실패:", e);
    return;
  }
  const c = s.compare;
  document.getElementById("dQueries").innerHTML = hvDelta(c.queries[0], c.queries[1], "건");
  document.getElementById("dUsers").innerHTML = hvDelta(c.users[0], c.users[1], "명");
  document.getElementById("dRestores").innerHTML = hvDelta(c.restores[0], c.restores[1], "건", true);   // 복원은 많다고 좋은 게 아니라 중립색

  const week = s.days.slice(7);
  hvWeek(week);
  document.getElementById("hvWeekTotal").textContent = `${s.week_total.toLocaleString()}건`;
  const p = s.prev_week_total;
  const pct = p ? Math.round((s.week_total - p) * 100 / p) : null;
  document.getElementById("hvWeekDelta").innerHTML = pct === null ? `<span class="hv-sub">지난주 기록 없음</span>`
    : `<span class="hv-pill ${pct > 0 ? "up" : pct < 0 ? "down" : "flat"}">${pct > 0 ? "▲" : pct < 0 ? "▼" : "–"} 지난주보다 ${pct > 0 ? "+" : ""}${pct}%</span>`;
  hvDonut(s.results);

  const MODE = {full: "실명 복원", partial: "부분 공개"};
  document.getElementById("hvRestores").innerHTML = s.recent_restores.length ? s.recent_restores.map(r => `<div class="hv-item">
      <div class="hv-av">${esc((r.user_name || r.user_id || "?").slice(0, 1))}</div>
      <div class="hv-it-main"><b>${esc(r.user_name || r.user_id)}</b> <span class="hv-sub">${esc(r.user_id)}</span>
        <div class="hv-sub">${esc(MODE[r.mode] || r.mode)} · ${esc(r.label)}${r.doc_id ? " · " + esc(r.doc_id) : ""}${r.reason ? " · 사유: " + esc(r.reason) : ""}</div></div>
      <div class="hv-time">${esc(r.at.slice(5, 16).replace("T", " "))}</div></div>`).join("")
    : '<div class="hv-empty">아직 복원 기록이 없어요.</div>';

  const todo = [
    ["🗂️", "미등록 문서 종류", s.unregistered_types, "개", "showPage('doctypes')"],
    ["⚠️", "적재 실패 (미확인)", st.fail_docs_open, "건", "showPage('docs')"],
    ["🔍", "탐지 검수 대기", st.detection_unreviewed, "건", "showPage('detection-review')"],
    ["🧑‍🤝‍🧑", "인물 정리 필요 (헷갈리는 이름)", s.person_desk?.names, "개", "showPage('tokens');switchTokenTab('desk',null)"],
    ["👎", "나빠요 피드백", st.feedback_bad, "건", "showPage('feedback')"],
  ].filter(t => t[2] !== undefined);
  document.getElementById("hvTodo").innerHTML = todo.map(([ic, k, n, u, go]) => `<div class="hv-item hv-todo${n ? "" : " done"}" onclick="${go}">
      <div class="hv-ic">${ic}</div><div class="hv-it-main"><b>${k}</b></div>
      <div class="hv-cnt mask-num">${n ? n.toLocaleString() + u : "✓ 없음"}</div></div>`).join("");
}


/* ── 인물 사전 한눈에 (/api/admin/person-stats) ── */
const PS_COLOR = {"고객": "#4f7d63", "직원": "#e2b45a", "대리인·보호자": "#c9a27e", "미확인": "#c3cec6"};   // 역할 묶음 색 (고정 순서)
let _psData = null, _psKey = "by_dept";                                           // 받은 데이터와 지금 보는 기준

function psCard(k, n, sub, ratio, color){                                         // 숫자 카드 하나 (아래 확정 비율 막대)
  return `<div class="hv-card"><div class="k">${color ? `<i class="ps-dot" style="background:${color}"></i>` : ""}${k}</div>
    <div class="v">${n.toLocaleString()}<small>명</small></div>
    <div class="ps-bar"><i style="width:${Math.round(ratio * 100)}%"></i></div>
    <div class="hv-sub">${sub}</div></div>`;
}

async function loadPersonStats(){
  try {
    const r = await fetch("/api/admin/person-stats");                             // 숫자만 받는 API
    if(!r.ok) throw new Error(r.status);
    _psData = await r.json();
  } catch(e){ console.warn("인물 사전 요약 조회 실패:", e); return; }
  const d = _psData, R = Object.fromEntries(d.roles.map(x => [x.group, x]));     // 역할 묶음별로 꺼내 쓰기 쉽게
  const etc = R["대리인·보호자"].count + R["미확인"].count;                        // 기타 = 대리인·보호자 + 미확인
  const etcRes = R["대리인·보호자"].resolved + R["미확인"].resolved;
  document.getElementById("psCards").innerHTML =
    psCard("전체 인물", d.people, `확정 ${d.resolved.toLocaleString()} · 임시 ${d.pending.toLocaleString()} · 사전 행 ${d.rows.toLocaleString()}`, d.people ? d.resolved / d.people : 0) +
    psCard("고객", R["고객"].count, `확정 ${R["고객"].resolved} · 임시 ${R["고객"].pending}`, R["고객"].count ? R["고객"].resolved / R["고객"].count : 0, PS_COLOR["고객"]) +
    psCard("직원", R["직원"].count, `확정 ${R["직원"].resolved} · 임시 ${R["직원"].pending}`, R["직원"].count ? R["직원"].resolved / R["직원"].count : 0, PS_COLOR["직원"]) +
    psCard("대리인·보호자 · 미확인", etc, `대리인·보호자 ${R["대리인·보호자"].count} · 미확인 ${R["미확인"].count}`, etc ? etcRes / etc : 0, PS_COLOR["미확인"]);
  const desk = document.getElementById("psDesk");                                 // 인물 정리 안내 띠
  desk.hidden = !d.desk.names;
  desk.innerHTML = `🧩 같은 이름에 후보가 여럿이라 <b>정리가 필요한 이름 ${d.desk.names.toLocaleString()}개</b>
    <span class="hv-sub">(정하지 않은 후보 ${d.desk.open_rows.toLocaleString()}명)</span><span class="go">인물 정리로 →</span>`;
  document.getElementById("psLegend").innerHTML = Object.entries(PS_COLOR)
    .map(([k, c]) => `<span><i style="background:${c}"></i>${k}</span>`).join("");  // 색 범례 (항상 표시)
  psDraw();
}

function psMode(btn){                                                             // '이름 옆 부서' ↔ '문서 담당 팀'
  document.querySelectorAll("#psSeg button").forEach(b => b.classList.toggle("on", b === btn));
  _psKey = btn.dataset.k;
  psDraw();
}

function psDraw(){                                                                // 부서별 쌓은 가로 막대 (역할 묶음별 색)
  if(!_psData) return;
  const all = _psData[_psKey];                                                    // 지금 기준의 부서 목록
  const noneRow = all.find(x => x.name.endsWith("없음"));                           // '부서 표기 없음' 줄은 막대에서 빼고 아래 글로
  const list = all.filter(x => x !== noneRow), top = list.slice(0, 10);           // 많은 순 10개까지
  document.getElementById("psDeptCap").textContent = _psKey === "by_dept"
    ? "문서에서 이름 바로 옆에 적힌 부서 · 같은 사람은 한 번만 셉니다"
    : "그 사람이 나온 문서의 담당 팀 · 여러 팀 문서에 나오면 팀마다 셉니다";
  const el = document.getElementById("psDept");
  const noneTxt = noneRow ? `<div class="ps-none">${esc(noneRow.name)} <b>${noneRow.total.toLocaleString()}명</b> · ` +
    Object.keys(PS_COLOR).filter(k => noneRow.by[k]).map(k => `${k} ${noneRow.by[k]}`).join(" · ") + `</div>` : "";   // 부서 모르는 사람 수
  if(!top.length){ el.innerHTML = `<div class="hv-empty">부서가 적힌 인물이 아직 없어요.</div>${noneTxt}`; return; }
  const W = Math.max(el.clientWidth || 640, 360), rowH = 28, L = 110, R = 56, H = top.length * rowH + 2;   // 화면 너비 그대로 (글자 안 커지게)
  const max = Math.max(...top.map(x => x.total));                                 // 가장 긴 막대 기준
  let g = "";
  top.forEach((row, i) => {
    const yy = 2 + i * rowH, bh = rowH - 10, none = row.name.endsWith("없음");     // 줄 위치 · '없음' 줄은 흐리게
    let x = L;
    g += `<text class="ps-ax${none ? " dim" : ""}" x="${L - 10}" y="${yy + bh - 3}" text-anchor="end">${esc(row.name.length > 10 ? row.name.slice(0, 9) + "…" : row.name)}</text>`;
    g += `<rect x="${L}" y="${yy}" width="${W - L - R}" height="${bh}" rx="${bh / 2}" fill="#f1f6f2"/>`;   // 바탕 칸
    Object.keys(PS_COLOR).forEach(k => {                                          // 고객 → 직원 → 대리인 → 미확인 순으로 쌓기
      const n = row.by[k]; if(!n) return;
      const w = (W - L - R) * n / max;
      g += `<rect x="${x}" y="${yy}" width="${Math.max(w - 2, 2)}" height="${bh}" rx="3" fill="${PS_COLOR[k]}" opacity="${none ? .55 : 1}"
              onmousemove="chartTip(event,'${esc(row.name)} · ${k} ${n}명')" onmouseleave="chartTip(event,null)"/>`;   // 조각 사이 2px 틈
      x += w;
    });
    g += `<text class="ps-num" x="${x + 6}" y="${yy + bh - 3}">${row.total.toLocaleString()}</text>`;   // 막대 끝에 합계
  });
  const more = list.length > 10 ? `<div class="hv-sub" style="margin-top:6px">그 밖에 ${list.length - 10}곳</div>` : "";
  el.innerHTML = `<svg viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="부서별 인물 수">${g}</svg>${more}${noneTxt}`;
}


/* ── 원문 복원 현황 (Apache ECharts, /api/admin/restore-stats) ── */
const RS = {                                                                      // 그래프 공통 디자인 값 (한곳에서 관리)
  ink: "#24392d", sub: "#7d8f83", line: "#e9efeb", track: "#f3f7f4",
  full: "#3f6f55", partial: "#a9cbb4", warn: "#c2683f",
  font: '"Noto Sans KR", system-ui, -apple-system, "Apple SD Gothic Neo", sans-serif',
};
const RS_LABEL = {PERSON: "이름", PHONE_NUMBER: "전화번호", EMAIL: "이메일", RESIDENT_REGISTRATION_NUMBER: "주민등록번호",
  ACCOUNT_NUMBER: "계좌번호", CREDIT_CARD: "카드번호", ADDRESS: "주소", PASSPORT_NUMBER: "여권번호", DRIVER_LICENSE: "운전면허번호"};
const RS_DOW = ["", "월", "화", "수", "목", "금", "토", "일"];                    // ISO 요일 1=월 … 7=일
const _rsCharts = {};                                                             // 만든 그래프 (다시 그릴 때 재사용)
let _rsDays = 30;                                                                 // 지금 보는 기간

function rsTip(){                                                                 // 흰 카드 모양 툴팁 (모든 그래프 같게)
  return {backgroundColor: "#fff", borderColor: RS.line, borderWidth: 1, padding: [8, 12],
          textStyle: {color: RS.ink, fontSize: 12, fontFamily: RS.font},
          extraCssText: "border-radius:10px;box-shadow:0 10px 28px rgba(24,48,34,.14)"};
}
function rsAxis(extra = {}){                                                      // 선·눈금 없는 가벼운 축
  return {axisLine: {show: false}, axisTick: {show: false},
          axisLabel: {color: RS.sub, fontSize: 11, fontFamily: RS.font},
          splitLine: {lineStyle: {color: RS.line, type: [4, 4]}}, ...extra};
}
function rsChart(id){                                                             // 그래프 하나 꺼내기 (없으면 새로)
  const el = document.getElementById(id);
  if(!_rsCharts[id] || _rsCharts[id].getDom() !== el)
    _rsCharts[id] = echarts.init(el, null, {renderer: "svg"});                   // SVG 로 그려서 글자가 선명하게
  return _rsCharts[id];
}
function rsEmpty(id, msg){                                                        // 기록이 없을 때 안내
  if(_rsCharts[id]){ _rsCharts[id].dispose(); delete _rsCharts[id]; }
  document.getElementById(id).innerHTML = `<div class="rs-empty">${msg || "이 기간에는 기록이 없어요"}</div>`;
}
function rsPct(now, prev){                                                        // 이전 기간 대비 알약
  if(!prev) return now ? '<span class="hv-pill flat">이전 기간 기록 없음</span>' : "";
  const p = Math.round((now - prev) * 100 / prev);
  return `<span class="hv-pill ${p > 0 ? "warnup" : p < 0 ? "up" : "flat"}">${p > 0 ? "▲ +" : p < 0 ? "▼ " : "– "}${p}%</span>`;   // 복원은 늘면 주의색
}

function rsPeriod(btn){                                                           // 7일 / 30일 / 90일
  document.querySelectorAll("#rsSeg button").forEach(b => b.classList.toggle("on", b === btn));
  _rsDays = +btn.dataset.d;
  loadRestoreStats();
}

async function loadRestoreStats(){
  if(typeof echarts === "undefined"){ console.warn("ECharts 파일을 불러오지 못했어요"); return; }
  let d;
  try {
    const r = await fetch(`/api/admin/restore-stats?days=${_rsDays}`);             // 숫자만 받는 API
    if(!r.ok) throw new Error(r.status);
    d = await r.json();
  } catch(e){ console.warn("복원 현황 조회 실패:", e); return; }

  // 1) 숫자 카드
  document.getElementById("rsKpis").innerHTML = [
    ["원문 복원", d.total, "건", rsPct(d.total, d.prev_total), `이전 ${d.days}일 ${d.prev_total.toLocaleString()}건`],
    ["복원한 사람", d.people, "명", "", `원문 보기 켜기 ${d.reveals.toLocaleString()}회 (따로 셈)`],
    ["업무 시간 외 복원", d.off_hours, "건", d.off_hours ? '<span class="hv-pill warnup">확인 필요</span>' : '<span class="hv-pill up">✓ 없음</span>', "평일 9~18시 밖 · 주말"],
    ["사유 없이 복원", d.no_reason, "건", "", "챗봇 화면 복원은 사유 칸이 없어요"],
  ].map(([k, v, u, pill, sub], i) => `<div class="rs-kpi${i === 2 && v ? " warn" : ""}">
      <div class="k">${k}</div><div class="v">${v.toLocaleString()}<small>${u}</small>${pill}</div><div class="s">${sub}</div></div>`).join("");

  if(!d.total){ ["rsDay", "rsHeat", "rsUser", "rsReason", "rsLabel"].forEach(id => rsEmpty(id)); return; }

  // 2) 날짜별 복원 (쌓은 막대: 실명 복원 + 부분 공개)
  const md = s => s.slice(5).replace("-", "/");                                  // '12/07'
  rsChart("rsDay").setOption({
    aria: {enabled: true}, animationDuration: 500,
    grid: {left: 8, right: 8, top: 30, bottom: 4, containLabel: true},
    legend: {top: 0, left: 0, itemWidth: 10, itemHeight: 10, icon: "roundRect", textStyle: {color: RS.sub, fontSize: 12}},
    tooltip: {...rsTip(), trigger: "axis", axisPointer: {type: "shadow", shadowStyle: {color: "rgba(63,111,85,.06)"}}},
    xAxis: rsAxis({type: "category", data: d.by_day.map(x => md(x.day)), splitLine: {show: false},
                   axisLabel: {color: RS.sub, fontSize: 11, interval: d.days > 14 ? Math.ceil(d.days / 10) - 1 : 0}}),
    yAxis: rsAxis({type: "value", minInterval: 1}),
    series: [
      {name: "실명 복원", type: "bar", stack: "r", data: d.by_day.map(x => x.full), color: RS.full, barMaxWidth: 18},
      {name: "부분 공개", type: "bar", stack: "r", data: d.by_day.map(x => x.partial), color: RS.partial, barMaxWidth: 18,
       itemStyle: {borderRadius: [4, 4, 0, 0]}},
    ],
  }, true);

  // 3) 요일 × 시간 히트맵 (업무 시간 칸은 점선 테두리)
  const max = Math.max(1, ...d.heat.map(x => x[2]));
  const cells = [];                                                               // 빈 칸도 그려야 격자가 보인다
  for(let w = 1; w <= 7; w++) for(let h = 0; h < 24; h++){
    const hit = d.heat.find(x => x[0] === h && x[1] === w);
    cells.push({value: [h, w - 1, hit ? hit[2] : 0], work: w <= 5 && h >= 9 && h < 18});   // 업무 시간 칸인지 같이 기억
  }
  rsChart("rsHeat").setOption({
    aria: {enabled: true}, animationDuration: 400,
    grid: {left: 8, right: 8, top: 16, bottom: 34, containLabel: true},
    tooltip: {...rsTip(), formatter: p => `${RS_DOW[p.value[1] + 1]}요일 ${p.value[0]}시<br><b>${p.value[2]}건</b>${p.data.work ? "" : ' · <span style="color:#a24c25">업무 시간 외</span>'}`},
    xAxis: rsAxis({type: "category", data: [...Array(24).keys()].map(h => `${h}`), splitLine: {show: false},
                   axisLabel: {color: RS.sub, fontSize: 10.5, interval: 2}}),
    yAxis: rsAxis({type: "category", data: RS_DOW.slice(1), inverse: true, splitLine: {show: false}}),
    visualMap: {min: 0, max, calculable: false, orient: "horizontal", left: "center", bottom: 0, itemWidth: 10, itemHeight: 120,
                text: ["많음", "적음"], textStyle: {color: RS.sub, fontSize: 11},
                inRange: {color: [RS.track, "#d3e6d9", "#8fbc9f", "#4f8a68", "#24392d"]}},
    series: [{type: "heatmap", data: cells, itemStyle: {borderRadius: 4, borderColor: "#fff", borderWidth: 2},
              emphasis: {itemStyle: {borderColor: RS.ink, borderWidth: 1}}}],
  }, true);
  rsWorkFrame();                                                                  // 업무 시간 칸 묶음에 테두리 하나

  // 4) 많이 복원한 사람 (가로 쌓은 막대)
  const users = [...d.by_user].reverse();                                         // 많은 사람이 위로
  rsChart("rsUser").setOption({
    aria: {enabled: true}, animationDuration: 500,
    grid: {left: 8, right: 30, top: 4, bottom: 4, containLabel: true},
    tooltip: {...rsTip(), trigger: "axis", axisPointer: {type: "none"}},
    xAxis: rsAxis({type: "value", minInterval: 1, splitLine: {show: false}, axisLabel: {show: false}}),
    yAxis: rsAxis({type: "category", splitLine: {show: false},
                   data: users.map(u => `${u.user_name || u.user_id}${u.level != null ? ` · Lv${u.level}` : ""}`),
                   axisLabel: {color: RS.ink, fontSize: 12}}),
    series: [
      {name: "실명 복원", type: "bar", stack: "u", data: users.map(u => u.full), color: RS.full, barWidth: 14},
      {name: "부분 공개", type: "bar", stack: "u", data: users.map(u => u.partial), color: RS.partial, barWidth: 14,
       itemStyle: {borderRadius: [0, 4, 4, 0]},
       label: {show: true, position: "right", color: RS.ink, fontSize: 11, fontWeight: 700,
               formatter: p => users[p.dataIndex].full + users[p.dataIndex].partial}},
    ],
  }, true);

  // 5) 복원 사유 (가로 막대, 바탕 칸 있음)
  const reasons = [...d.by_reason].reverse();
  rsChart("rsReason").setOption({
    aria: {enabled: true}, animationDuration: 500,
    grid: {left: 8, right: 34, top: 4, bottom: 4, containLabel: true},
    tooltip: {...rsTip(), formatter: p => `${p.name}<br><b>${p.value}건</b>`},
    xAxis: rsAxis({type: "value", show: false}),
    yAxis: rsAxis({type: "category", splitLine: {show: false}, data: reasons.map(r => r.reason),
                   axisLabel: {color: RS.ink, fontSize: 12, width: 130, overflow: "truncate"}}),
    series: [{type: "bar", data: reasons.map(r => ({value: r.count,
                itemStyle: {color: r.reason.startsWith("사유 없음") ? RS.warn : RS.full, opacity: r.reason.startsWith("사유 없음") ? .75 : 1}})),
              barWidth: 12, showBackground: true, backgroundStyle: {color: RS.track, borderRadius: 6},
              itemStyle: {borderRadius: 6},
              label: {show: true, position: "right", color: RS.ink, fontSize: 11, fontWeight: 700}}],
  }, true);

  // 6) 복원한 정보 종류 (도넛 + 가운데 합계)
  const shades = ["#24392d", "#3f6f55", "#5f8f74", "#8fb39b", "#b9d3c1", "#dbe8df"];
  const labels = d.by_label.slice(0, 5);
  if(d.by_label.length > 5) labels.push({label: "기타", count: d.by_label.slice(5).reduce((a, x) => a + x.count, 0)});
  rsChart("rsLabel").setOption({
    aria: {enabled: true}, animationDuration: 500,
    tooltip: {...rsTip(), formatter: p => `${p.name}<br><b>${p.value}건</b> (${p.percent}%)`},
    legend: {orient: "vertical", right: 4, top: "middle", itemWidth: 10, itemHeight: 10, icon: "roundRect",
             textStyle: {color: RS.ink, fontSize: 12},
             formatter: n => `${n}  ${(labels.find(x => (RS_LABEL[x.label] || x.label) === n) || {}).count ?? ""}`},
    title: undefined,
    series: [{type: "pie", radius: ["56%", "80%"], center: ["32%", "50%"], padAngle: 2,
              itemStyle: {borderRadius: 5}, label: {show: true, position: "center", fontFamily: RS.font,
                formatter: () => `{v|${d.total.toLocaleString()}}\n{k|건}`,
                rich: {v: {fontSize: 22, fontWeight: 700, color: RS.ink}, k: {fontSize: 11, color: RS.sub, padding: [2, 0, 0, 0]}}},
              emphasis: {scale: true, scaleSize: 4, label: {show: true}}, labelLine: {show: false},
              data: labels.map((x, i) => ({name: RS_LABEL[x.label] || x.label, value: x.count, itemStyle: {color: shades[i]}}))}],
  }, true);
}

function rsWorkFrame(){                                                           // 평일 9~18시 칸 전체를 감싸는 둥근 테두리 + 이름표
  const c = _rsCharts.rsHeat; if(!c) return;
  const a = c.convertToPixel({gridIndex: 0}, [9, 0]), b = c.convertToPixel({gridIndex: 0}, [10, 1]);   // 두 칸 중심으로 칸 크기 계산
  const cw = b[0] - a[0], chh = b[1] - a[1];                                       // 칸 너비·높이
  const x = a[0] - cw / 2 - 1, y = a[1] - chh / 2 - 1, w = cw * 9 + 2, h = chh * 5 + 2;   // 9시~17시 · 월~금
  c.setOption({graphic: [
    {type: "rect", id: "work", silent: true, z: 10, shape: {x, y, width: w, height: h, r: 8},
     style: {fill: "rgba(63,111,85,0.04)", stroke: "#7fa58c", lineWidth: 1.5}},   // 실선 테두리 하나 (칸마다 점선 X)
    {type: "text", id: "workTxt", silent: true, z: 11, x: x + 8, y: y - 9,
     style: {text: "업무 시간", fill: "#3f6f55", font: `600 11px ${RS.font}`, backgroundColor: "#fff", padding: [1, 5]}},
  ]});
}

window.addEventListener("resize", () => { Object.values(_rsCharts).forEach(c => c.resize()); rsWorkFrame(); });   // 창 크기 바뀌면 다시 맞춤


/* ── 질문 결과 · 막힌 이유 (Apache ECharts, /api/admin/query-stats) ── */
const QS_COLOR = {"답변": "#3f6f55", "되묻기": "#e0b25b", "찾지 못함": "#cfa98a", "보류": "#c2683f"};   // 결과 묶음 색 (고정 순서)
const QS_GROUP = {"A": "#7fa58c", "B": "#e0b25b", "보류": "#c2683f"};             // 막힌 이유 그룹 색
let _qsDays = 30;

function qsPeriod(btn){                                                           // 7일 / 30일 / 90일
  document.querySelectorAll("#qsSeg button").forEach(b => b.classList.toggle("on", b === btn));
  _qsDays = +btn.dataset.d;
  loadQueryStats();
}

async function loadQueryStats(){
  if(typeof echarts === "undefined"){ console.warn("ECharts 파일을 불러오지 못했어요"); return; }
  let d;
  try {
    const r = await fetch(`/api/admin/query-stats?days=${_qsDays}`);              // 숫자 + 가명 질문만 받는 API
    if(!r.ok) throw new Error(r.status);
    d = await r.json();
  } catch(e){ console.warn("질문 결과 조회 실패:", e); return; }

  // 1) 숫자 카드
  const rate = d.total ? Math.round(d.answered * 100 / d.total) : 0;            // 바로 답변률
  const prevRate = d.prev_total ? Math.round(d.prev_answered * 100 / d.prev_total) : null;
  const diff = prevRate === null ? null : rate - prevRate;
  const f = d.follow, fRate = f.followed ? Math.round(f.resolved * 100 / f.followed) : 0;
  const sec = ms => ms == null ? "-" : (ms / 1000).toFixed(1);                    // 밀리초 → 초
  document.getElementById("qsKpis").innerHTML = [
    ["바로 답변률", rate, "%", diff === null ? '<span class="hv-pill flat">이전 기간 기록 없음</span>'
       : `<span class="hv-pill ${diff >= 0 ? "up" : "warnup"}">${diff > 0 ? "▲ +" : diff < 0 ? "▼ " : "– "}${diff}%p</span>`,
     `질문 ${d.total.toLocaleString()}건 중 ${d.answered.toLocaleString()}건`, false],
    ["되묻기 뒤 답변 성공", fRate, "%", "", `되묻기 ${f.asked} → 보충 질문 ${f.followed} → 답변 ${f.resolved}`, false],
    ["답변 속 개인정보 재검사", d.recheck_masked + d.recheck_blocked, "건", "",
     `가림 ${d.recheck_masked} · 막음 ${d.recheck_blocked} (출력 재검사)`, false],
    ["응답 속도 (중앙값)", sec(d.latency_p50), "초", "", `느린 쪽 5%는 ${sec(d.latency_p95)}초 이상`, d.latency_p95 > 5000],
  ].map(([k, v, u, pill, sub, warn]) => `<div class="rs-kpi${warn ? " warn" : ""}">
      <div class="k">${k}</div><div class="v">${typeof v === "number" ? v.toLocaleString() : v}<small>${u}</small>${pill}</div><div class="s">${sub}</div></div>`).join("");

  const ids = ["qsDay", "qsWhy", "qsFollow", "qsLevel"];
  if(!d.total){ ids.forEach(id => rsEmpty(id)); document.getElementById("qsRecent").innerHTML = '<div class="rs-empty">이 기간에는 질문이 없어요</div>'; return; }

  // 2) 날짜별 결과 (쌓은 막대, 결과 묶음 4개)
  const groups = Object.keys(QS_COLOR), md = s => s.slice(5).replace("-", "/");
  rsChart("qsDay").setOption({
    aria: {enabled: true}, animationDuration: 500,
    grid: {left: 8, right: 8, top: 30, bottom: 4, containLabel: true},
    legend: {top: 0, left: 0, itemWidth: 10, itemHeight: 10, icon: "roundRect", textStyle: {color: RS.sub, fontSize: 12}},
    tooltip: {...rsTip(), trigger: "axis", axisPointer: {type: "shadow", shadowStyle: {color: "rgba(63,111,85,.06)"}},
              formatter: ps => { const t = ps.reduce((a, p) => a + p.value, 0);
                return `<b>${ps[0].axisValue}</b> · ${t}건<br>` + ps.map(p => `${p.marker}${p.seriesName} ${p.value}건 <span style="color:${RS.sub}">${t ? Math.round(p.value * 100 / t) : 0}%</span>`).join("<br>"); }},
    xAxis: rsAxis({type: "category", data: d.by_day.map(x => md(x.day)), splitLine: {show: false},
                   axisLabel: {color: RS.sub, fontSize: 11, interval: d.days > 14 ? Math.ceil(d.days / 10) - 1 : 0}}),
    yAxis: rsAxis({type: "value", minInterval: 1}),
    series: groups.map((g, i) => ({name: g, type: "bar", stack: "q", data: d.by_day.map(x => x[g] || 0), color: QS_COLOR[g],
      barMaxWidth: 18, itemStyle: i === groups.length - 1 ? {borderRadius: [4, 4, 0, 0]} : {}})),
  }, true);

  // 3) 막힌 이유 (가로 막대 · 그룹별 색 · 이전 기간 대비)
  const why = [...d.reasons].reverse();                                           // 많은 이유가 위로
  rsChart("qsWhy").setOption({
    aria: {enabled: true}, animationDuration: 500,
    grid: {left: 8, right: 40, top: 26, bottom: 4, containLabel: true},
    legend: {top: 0, left: 0, itemWidth: 10, itemHeight: 10, icon: "roundRect", textStyle: {color: RS.sub, fontSize: 11.5},
             data: ["A 구체 안내", "B 통일 응답", "보류·오류"]},
    tooltip: {...rsTip(), formatter: p => { const r = why[p.dataIndex];
      const delta = r.prev ? ` · 이전 기간 ${r.prev}건` : "";
      return `<b>${r.label}</b>${r.clr ? ` <span style="color:${RS.sub}">${r.clr}</span>` : ""}<br>${r.count}건${delta}`; }},
    xAxis: rsAxis({type: "value", show: false}),
    yAxis: rsAxis({type: "category", splitLine: {show: false}, data: why.map(r => r.label),
                   axisLabel: {color: RS.ink, fontSize: 12, width: 150, overflow: "truncate"}}),
    series: [
      {type: "bar", data: why.map(r => ({value: r.count, itemStyle: {color: QS_GROUP[r.group] || QS_GROUP.B}})), barWidth: 11,
       showBackground: true, backgroundStyle: {color: RS.track, borderRadius: 6}, itemStyle: {borderRadius: 6},
       label: {show: true, position: "right", color: RS.ink, fontSize: 11, fontWeight: 700}},
      ...[["A 구체 안내", QS_GROUP.A], ["B 통일 응답", QS_GROUP.B], ["보류·오류", QS_GROUP["보류"]]]
        .map(([name, color]) => ({name, type: "bar", data: [], color})),               // 범례용 빈 계열
    ],
  }, true);

  // 4) 되묻기 → 보충 질문 → 답변 (줄어드는 가로 막대)
  const steps = [["되묻기", f.asked, "#e0b25b"], ["보충 질문", f.followed, "#9fc3ab"], ["답변까지", f.resolved, "#3f6f55"]].reverse();
  rsChart("qsFollow").setOption({
    aria: {enabled: true}, animationDuration: 500,
    grid: {left: 8, right: 70, top: 2, bottom: 2, containLabel: true},
    tooltip: {...rsTip(), formatter: p => `${p.name} ${p.value}건`},
    xAxis: rsAxis({type: "value", show: false, max: Math.max(1, f.asked)}),
    yAxis: rsAxis({type: "category", splitLine: {show: false}, data: steps.map(s => s[0]), axisLabel: {color: RS.ink, fontSize: 12}}),
    series: [{type: "bar", barWidth: 16, showBackground: true, backgroundStyle: {color: RS.track, borderRadius: 8},
              data: steps.map(s => ({value: s[1], itemStyle: {color: s[2], borderRadius: 8}})),
              label: {show: true, position: "right", color: RS.ink, fontSize: 11, fontWeight: 700,
                      formatter: p => `${p.value}건${f.asked && p.name !== "되묻기" ? ` · ${Math.round(p.value * 100 / f.asked)}%` : ""}`}}],
  }, true);

  // 5) 레벨별 결과 (100% 쌓은 가로 막대)
  const lv = [...d.by_level].reverse();
  const pct = (row, g) => { const t = groups.reduce((a, k) => a + row[k], 0); return t ? +(row[g] * 100 / t).toFixed(1) : 0; };
  rsChart("qsLevel").setOption({
    aria: {enabled: true}, animationDuration: 500,
    grid: {left: 8, right: 12, top: 2, bottom: 2, containLabel: true},
    tooltip: {...rsTip(), trigger: "axis", axisPointer: {type: "none"},
              formatter: ps => `<b>${ps[0].axisValue}</b><br>` + ps.map(p => `${p.marker}${p.seriesName} ${p.value}%`).join("<br>")},
    xAxis: rsAxis({type: "value", max: 100, show: false}),
    yAxis: rsAxis({type: "category", splitLine: {show: false}, data: lv.map(r => `Lv${r.level}`), axisLabel: {color: RS.ink, fontSize: 12}}),
    series: groups.map((g, i) => ({name: g, type: "bar", stack: "l", barWidth: 16, color: QS_COLOR[g],
      data: lv.map(r => pct(r, g)),
      itemStyle: {borderRadius: i === 0 ? [8, 0, 0, 8] : i === groups.length - 1 ? [0, 8, 8, 0] : 0, borderColor: "#fff", borderWidth: 1},
      label: i === 0 ? {show: true, position: "insideLeft", color: "#fff", fontSize: 11, fontWeight: 700, formatter: p => p.value >= 12 ? `답변 ${Math.round(p.value)}%` : ""} : {show: false}})),
  }, true);

  // 6) 최근 막힌 질문 (가명 질문 · 이유)
  document.getElementById("qsRecent").innerHTML = d.recent.length ? d.recent.map(r => `<div class="qs-row">
      <span class="qs-time">${esc(r.at.slice(5, 16).replace("T", " "))}</span>
      <span class="qs-who">${esc(r.user_id)} · Lv${r.level}</span>
      <span class="qs-q">${esc(r.query)}</span>
      <span class="qs-why">${esc(r.reason)}</span></div>`).join("")
    : '<div class="rs-empty">막힌 질문이 없어요</div>';
}


/* ══ 인물 정리 · 쉬운 모드 ══
   헷갈리는 이름을 '질문 하나씩'으로 보여 준다. 판단은 기존 API 를 그대로 부른다:
   같은 사람 → /person-desk/merge, 다른 사람 → /person-desk/confirm, 되돌리기 → /person-desk/undo.
   식별자는 값을 보여 주지 않고 '같다/다르다'만 보여 준다 (토큰이 같으면 같은 값). */
const PQ_SLOTS = ["PHONE_NUMBER", "RESIDENT_REGISTRATION_NUMBER", "EMAIL", "ACCOUNT_NUMBER", "CARD_NUMBER"];   // 사람을 가르는 식별자
const PQ_ROLE = {customer: "고객", employee: "직원", agent: "상담원", staff_contact: "담당자", guardian: "대리인·보호자", unknown: "미확인"};
let _pqMode = "easy";                                                             // 지금 모드
let _pq = {names: [], idx: 0, token: null, data: null, skip: new Set(), done: 0, bulk: [], more: false};
let _pqToastTimer = null;

function pqSetMode(m){                                                            // 쉬운 모드 ↔ 자세히 모드
  _pqMode = m;
  document.querySelectorAll("#pqMode button").forEach(b => b.classList.toggle("on", b.dataset.m === m));
  document.getElementById("pqEasy").hidden = m !== "easy";
  document.getElementById("deskDetail").hidden = m !== "detail";
  if(m === "detail" && _pq.token && typeof openDeskName === "function" && _restoreMode) openDeskName(_pq.token);   // 보던 이름을 자세히 열기
}

async function pqTabCount(){                                                      // 탭 옆 '남은 이름 수' (숫자만, 원문 보기 없이도)
  try {
    const r = await fetch("/api/admin/person-stats");
    if(!r.ok) return;
    const n = (await r.json()).desk.names;
    const el = document.getElementById("deskTabCount");
    el.hidden = !n; el.textContent = n;
  } catch(e){}
}

async function pqStart(){                                                         // 쉬운 모드 시작: 이름 목록 → 첫 질문
  pqSetMode(_pqMode);
  const box = document.getElementById("pqEasy");
  box.innerHTML = '<div class="pq-empty">정리할 이름을 불러오는 중…</div>';
  try {
    const [r1, r2] = await Promise.all([fetch("/api/admin/person-desk/names?view=ambiguous"), fetch("/api/admin/person-desk/names?view=open")]);
    if(!r1.ok) throw new Error(r1.status);
    const items = (await r1.json()).items;
    items.sort((a, b) => a.candidates - b.candidates || a.open_rows - b.open_rows || a.name.localeCompare(b.name, "ko"));   // 쉬운 것(후보 적은 이름)부터
    _pq.names = items; _pq.idx = 0;
    _pq.bulk = r2.ok ? (await r2.json()).items.filter(i => i.bulk_ok).map(i => i.token) : [];
  } catch(e){
    box.innerHTML = '<div class="pq-empty">목록을 불러오지 못했어요. 원문 보기가 켜져 있는지 확인해 주세요.</div>'; return;
  }
  const el = document.getElementById("deskTabCount"); el.hidden = !_pq.names.length; el.textContent = _pq.names.length;
  await pqNext(false);
}

function pqOpenCards(d){                                                          // 아직 정하지 않은 후보 (확정 연결·관리자 결정 없음)
  return d.cards.filter(c => !c.reg_id && !c.manual && !_pq.skip.has(d.token + "|" + c.key));
}

async function pqNext(advance){                                                   // 다음 질문 찾기 (같은 이름에 남았으면 그 이름부터)
  if(advance) _pq.idx++;
  while(_pq.idx < _pq.names.length){
    const tok = _pq.names[_pq.idx].token;
    const r = await fetch("/api/admin/person-desk/name?token=" + encodeURIComponent(tok));
    if(r.ok){
      const d = await r.json();
      if(pqOpenCards(d).length && d.cards.length > 1){ _pq.token = tok; _pq.data = d; _pq.more = false; pqRender(); return; }
    }
    _pq.idx++;                                                                    // 이 이름은 질문이 없으면 다음 이름
  }
  _pq.token = null; _pq.data = null; pqRender();                                  // 다 끝남
}

function pqCompare(d, x, o){                                                      // 두 후보 비교: 같은 식별자·충돌·부서·규칙
  const lab = t => deskLabel(t);
  const xs = x.identifiers.map(i => i.token), os = o.identifiers.map(i => i.token);
  const shared = xs.filter(t => os.includes(t) && PQ_SLOTS.includes(lab(t)));    // 같은 값을 가진 식별자
  const rx = xs.filter(t => lab(t) === "RESIDENT_REGISTRATION_NUMBER"), ro = os.filter(t => lab(t) === "RESIDENT_REGISTRATION_NUMBER");
  const rrnClash = rx.length && ro.length && !rx.some(t => ro.includes(t));       // 주민번호가 서로 다름 → 합칠 수 없음
  const deptDiff = x.depts.length && o.depts.length && !x.depts.some(v => o.depts.includes(v));
  const ev = {};                                                                  // person_id → 판정 근거 (문서별 행에서 모음)
  d.docs.forEach(doc => doc.rows.forEach(r => { ev[r.person_id] = r.evidence; }));
  const rules = new Set();
  x.person_ids.forEach(p => Object.entries((ev[p] || {}).not_same_as || {}).forEach(([q, code]) => { if(o.person_ids.includes(q)) rules.add(code); }));
  const score = shared.length * 10 - (rrnClash ? 20 : 0) - rules.size * 4 - (deptDiff ? 3 : 0) + (o.reg_id ? 1 : 0) + Math.log2(1 + o.docs.length);
  let hint;                                                                       // 사람이 읽는 한 줄 힌트
  if(rrnClash) hint = {k: "no", t: "주민등록번호가 서로 달라요. 같은 사람으로 합칠 수 없어요."};
  else if(shared.length) hint = {k: "yes", t: `같은 ${[...new Set(shared.map(t => DESK_LABEL[lab(t)] || lab(t)))].join("·")}가 두 사람에게 있어요. 같은 사람일 가능성이 높아요.`};
  else if(rules.size) hint = {k: "no", t: `적재할 때 규칙(${[...rules].join(", ")})이 다른 사람으로 봤어요. 다른 사람일 가능성이 높아요.`};
  else if(deptDiff) hint = {k: "no", t: `부서가 달라요 (${x.depts.join(", ")} / ${o.depts.join(", ")}). 다른 사람일 가능성이 높아요.`};
  else hint = {k: "na", t: "판단할 근거가 부족해요. 아래 문서 내용을 보고 정해 주세요."};
  return {shared, rrnClash, deptDiff, rules: [...rules], score, hint};
}

function pqJosa(word, a, b){                                                       // 받침 있으면 a(은·과), 없으면 b(는·와)
  const ch = (word || "").trim().slice(-1).charCodeAt(0);
  return ch >= 0xAC00 && ch <= 0xD7A3 && (ch - 0xAC00) % 28 ? a : b;
}
function pqWho(c){                                                                // '직원 · 콜센터운영팀'
  const role = c.roles.map(r => PQ_ROLE[r] || r).join("·");
  return role + (c.depts.length ? " · " + c.depts.join(", ") : "");
}

function pqSnippet(d, doc){                                                       // 문서에서 이 이름이 나온 줄 하나 (토큰은 [전화] 같은 이름표로)
  const lines = doc.text.split("\n");
  const line = lines.find(l => l.includes(d.token)) || "";
  const at = line.indexOf(d.token), from = Math.max(0, at - 60), part = line.slice(from, at + d.token.length + 80);
  const names = Object.fromEntries(doc.people.map(p => [p.name_token, p.name]));
  let html = "", last = 0;
  part.replace(/<([A-Z_]+)_[0-9a-f]+>/g, (m, label, i) => {                       // 토큰 자리를 바꿔 끼우면서 나머지는 이스케이프
    html += esc(part.slice(last, i));
    if(m === d.token) html += `<mark>${esc(d.name)}</mark>`;
    else if(label === "PERSON") html += `<span class="pq-tok">${esc(names[m] || "다른 이름")}</span>`;
    else html += `<span class="pq-tok">${esc(DESK_LABEL[label] || label)}</span>`;
    last = i + m.length; return m;
  });
  html += esc(part.slice(last));
  return `${from > 0 ? "… " : ""}${html}${at + d.token.length + 80 < line.length ? " …" : ""}`;
}

function pqCell(x, o, slot){                                                      // 비교 표 한 칸: 같음 / 다름 / 있음 / 없음
  const xt = x.identifiers.filter(i => i.label === slot).map(i => i.token), ot = o.identifiers.filter(i => i.label === slot).map(i => i.token);
  if(xt.length && ot.length) return xt.some(t => ot.includes(t)) ? ["same", "✓ 같은 값", "✓ 같은 값"] : ["diff", "다른 값", "다른 값"];
  return ["", xt.length ? "있음" : "없음", ot.length ? "있음" : "없음"];
}

function pqRender(){
  const box = document.getElementById("pqEasy"), total = _pq.names.length;
  const left = _pq.names.slice(_pq.idx).reduce((a, n) => a + n.open_rows, 0);
  document.getElementById("pqProgress").innerHTML = total
    ? `<div class="pq-ptxt">헷갈리는 이름 <b>${total}</b>개 중 <b>${Math.min(_pq.idx + (_pq.data ? 1 : 0), total)}</b>번째 · 이번에 정한 것 <b>${_pq.done}</b>개 · 남은 판단 약 <b>${left}</b>개</div>
       <div class="pq-bar"><i style="width:${Math.round(_pq.idx * 100 / total)}%"></i></div>` : "";
  const bulk = _pq.bulk.length ? `<div class="pq-bulk"><span>후보가 1명뿐인 이름 <b>${_pq.bulk.length}</b>개는 고민할 것 없이 한 번에 확정할 수 있어요.</span>
      <button class="btn-primary" onclick="pqBulk()">한 번에 확정</button></div>` : "";
  const d = _pq.data;
  if(!d){
    box.innerHTML = bulk + `<div class="pq-done"><div class="pq-done-ic">✓</div><h3>지금 정할 이름이 없어요</h3>
      <p>${_pq.done ? `이번에 ${_pq.done}개를 정했어요. ` : ""}건너뛴 질문은 다시 들어오거나 자세히 모드에서 볼 수 있어요.</p>
      <button onclick="_pq.skip.clear(); pqStart()">건너뛴 것 다시 보기</button></div>`;
    return;
  }
  const x = pqOpenCards(d)[0];
  const others = d.cards.filter(c => c.key !== x.key).map(o => ({o, cmp: pqCompare(d, x, o)})).sort((a, b) => b.cmp.score - a.cmp.score);
  const xDocs = d.docs.filter(doc => doc.rows.some(r => x.person_ids.includes(r.person_id))).slice(0, 2);
  const snips = xDocs.map(doc => `<div class="pq-snip"><div class="pq-snip-h">${esc(doc.doc_id)} · ${esc(doc.doc_type)}</div><div class="pq-snip-b">${pqSnippet(d, doc)}</div></div>`).join("");
  const meTxt = `${d.name} ${pqWho(x)}`.trim();                                   // 조사를 붙일 마지막 글자 기준
  const me = `<span class="pq-x">${esc(d.name)} <small>${esc(pqWho(x))}</small></span>${pqJosa(meTxt, "은", "는")}`;
  const memo = `<input type="text" id="pqMemo" class="pq-memo" maxlength="120" placeholder="메모 (선택) · 정리 기록에 같이 남아요">`;
  let main;
  if(others.length === 1){                                                        // 후보가 둘이면: 예 / 아니오 질문
    const {o, cmp} = others[0];
    const rows = [["역할 · 부서", pqWho(x) || "-", pqWho(o) || "-", cmp.deptDiff ? "diff" : ""],
      ...PQ_SLOTS.map(sl => { const [k, a, b] = pqCell(x, o, sl); return [DESK_LABEL[sl] || sl, a, b, k]; }).filter(r => r[1] !== "없음" || r[2] !== "없음"),
      ["나온 문서", `${x.docs[0]}${x.docs.length > 1 ? ` 외 ${x.docs.length - 1}건` : ""}`, `${o.docs[0]}${o.docs.length > 1 ? ` 외 ${o.docs.length - 1}건` : ""}`, ""]];
    const oWho = pqWho(o) || (o.reg_id ? "확정된 사람" : "다른 후보");
    const sameFirst = cmp.hint.k !== "no";                                          // 힌트가 '다른 사람'이면 그 버튼을 진하게
    main = `<h3 class="pq-q">이 문서의 ${me}<br><span class="pq-o">${esc(d.name)} <small>${esc(oWho)}</small></span>${pqJosa(oWho, "과", "와")} 같은 사람인가요?</h3>
      <div class="pq-cmp"><div></div><div class="h x">이 문서의 ${esc(d.name)}</div><div class="h o">${o.reg_id ? "이미 확정된" : "다른"} ${esc(d.name)}</div>
        ${rows.map(([k, a, b, c]) => `<div class="k">${esc(k)}</div><div class="${c}">${esc(a)}</div><div class="${c}">${esc(b)}</div>`).join("")}</div>
      <div class="pq-hint ${cmp.hint.k}">${esc(cmp.hint.t)}</div>${snips}${memo}
      <div class="pq-btns">
        <button class="${sameFirst ? "btn-primary" : ""}" ${cmp.rrnClash ? "disabled title='주민등록번호가 달라 합칠 수 없어요'" : ""} onclick="pqSame('${esc(x.key)}','${esc(o.key)}')">같은 사람이에요</button>
        <button class="${sameFirst ? "" : "btn-primary"}" onclick="pqDiff('${esc(x.key)}')">다른 사람이에요</button>
        <button class="ghost" onclick="pqSkip('${esc(x.key)}')">잘 모르겠어요</button></div>`;
  } else {                                                                        // 후보가 여럿이면: 누구와 같은지 고르기
    const show = _pq.more ? others : others.slice(0, 3);
    main = `<h3 class="pq-q">이 문서의 ${me}<br>아래 ${esc(d.name)} 중 누구와 같은 사람인가요?</h3>${snips}
      <div class="pq-opts">${show.map(({o, cmp}, i) => `<div class="pq-opt${i === 0 && cmp.hint.k === "yes" ? " best" : ""}">
          <div class="pq-opt-m"><b>${esc(d.name)}</b> <span>${esc(pqWho(o) || "역할 미확인")}</span> · 문서 ${o.docs.length}건${o.reg_id ? " · 확정됨" : ""}
            <div class="pq-hint ${cmp.hint.k} sm">${esc(cmp.hint.t)}</div></div>
          <button ${cmp.rrnClash ? "disabled" : ""} onclick="pqSame('${esc(x.key)}','${esc(o.key)}')">이 사람과 같아요</button></div>`).join("")}
        ${!_pq.more && others.length > 3 ? `<button class="pq-more" onclick="_pq.more=true;pqRender()">나머지 ${others.length - 3}명 더 보기</button>` : ""}</div>
      ${memo}<div class="pq-btns"><button onclick="pqDiff('${esc(x.key)}')">아무와도 다른 사람이에요</button>
        <button class="ghost" onclick="pqSkip('${esc(x.key)}')">잘 모르겠어요</button></div>`;
  }
  box.innerHTML = bulk + `<div class="pq-card"><div class="pq-meta">질문 · ${esc(d.name)} · 같은 이름 ${d.cards.length}명 중 아직 안 정한 사람 ${pqOpenCards(d).length}명
      <a onclick="pqSetMode('detail')">문서 전체는 자세히 모드에서 →</a></div>${main}
      <p class="pq-foot">누른 뒤 바로 되돌릴 수 있어요 · 모든 결정은 정리 기록에 남아요</p></div>`;
}

async function pqPost(url, body, msg){                                            // 판단 보내기 + 되돌리기 알림
  const r = await fetch(url, {method: "POST", headers: {"Content-Type": "application/json"}, body: JSON.stringify(body)});
  const j = await r.json().catch(() => ({}));
  if(!r.ok){ showAdminToast(j.detail || "저장하지 못했어요.", "fail"); return false; }
  _pq.done++;
  pqToast(msg);
  return true;
}
function pqMemo(def){ const v = (document.getElementById("pqMemo")?.value || "").trim(); return v ? `${def} - ${v}` : def; }
async function pqSame(xKey, oKey){
  if(await pqPost("/api/admin/person-desk/merge", {name_token: _pq.token, keys: [xKey, oKey], note: pqMemo("쉬운 모드: 같은 사람으로 판단")}, "같은 사람으로 합쳤어요"))
    await pqNext(false);
}
async function pqDiff(xKey){
  if(await pqPost("/api/admin/person-desk/confirm", {name_token: _pq.token, key: xKey, note: pqMemo("쉬운 모드: 다른 사람으로 판단")}, "다른 사람으로 확정했어요"))
    await pqNext(false);
}
function pqSkip(xKey){                                                            // 이번에는 건너뛰기 (서버에는 아무것도 안 씀)
  const keys = _pq.data.cards.length === 2 ? _pq.data.cards.map(c => c.key) : [xKey];   // 둘뿐이면 같은 쌍을 거꾸로 또 묻지 않게 둘 다
  keys.forEach(k => _pq.skip.add(_pq.token + "|" + k));
  pqNext(false);
}
async function pqBulk(){
  if(!confirm(`후보가 1명뿐인 이름 ${_pq.bulk.length}개를 한 번에 확정할까요? 되돌리기로 한 번에 취소할 수 있어요.`)) return;
  if(await pqPost("/api/admin/person-desk/confirm-bulk", {name_tokens: _pq.bulk, note: "쉬운 모드: 후보 1명인 이름 한 번에 확정"}, `${_pq.bulk.length}개 이름을 확정했어요`)){
    _pq.bulk = []; pqRender();
  }
}
function pqToast(msg){                                                            // 아래쪽 알림 + 되돌리기 (8초)
  let t = document.getElementById("pqToast");
  if(!t){ t = document.createElement("div"); t.id = "pqToast"; t.className = "pq-toast"; document.body.appendChild(t); }
  t.innerHTML = `<span>${esc(msg)}</span><button onclick="pqUndo()">되돌리기</button>`;
  t.classList.add("on"); clearTimeout(_pqToastTimer);
  _pqToastTimer = setTimeout(() => t.classList.remove("on"), 8000);
}
async function pqUndo(){
  document.getElementById("pqToast").classList.remove("on");
  const r = await fetch("/api/admin/person-desk/undo", {method: "POST"});
  if(!r.ok){ showAdminToast("되돌릴 작업이 없어요.", "fail"); return; }
  _pq.done = Math.max(0, _pq.done - 1);
  showAdminToast("되돌렸어요.", "ok");
  _pq.idx = Math.max(0, _pq.idx); await pqStart();                               // 목록을 새로 불러와 다시 시작
}
