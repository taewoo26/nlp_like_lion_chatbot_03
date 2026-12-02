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
  if(id === "dashboard") loadStats();
  if(id === "docs") loadDocs(1);
  if(id === "tokens") searchTokens(1);
  if(id === "logs") loadQueryLogs(1);
  if(id === "users") loadUsers(1);
  if(id === "feedback") loadFeedback(1);
  if(id === "detection-review") loadDetectionReview(1);
  if(id === "keys") loadKeys();
  const sidebarId = (id === "upload") ? "docs" : id;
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
      tr.innerHTML = `<td><b>${esc(d.doc_id)}</b></td><td>${esc(d.doc_type)}</td><td><span class="badge badge-ok">완료</span></td><td>${esc(d.created_at)}</td><td>${d.chunk_count}</td><td><button class="action-link" onclick="loadDocDetail('${esc(d.doc_id)}',this)">상세 보기</button></td>`;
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
                 : r.status === "failed" ? '<span class="badge badge-fail">실패</span>'
                 : '<span class="badge badge-wait">처리중</span>';
        const ids = r.doc_ids.length <= 3
          ? r.doc_ids.map(d => esc(d)).join(", ")
          : r.doc_ids.slice(0,2).map(d => esc(d)).join(", ") + ` 외 ${r.doc_ids.length - 2}건`;
        const tr = document.createElement("tr");
        tr.innerHTML = `<td>${esc(r.created_at)}</td><td>${esc(r.user_id)}</td><td>${r.doc_count}</td><td title="${r.doc_ids.map(d=>esc(d)).join('\n')}">${ids}</td><td>${st}</td><td>${esc(r.data_file)}</td>`;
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
          <h3>문서 상세 · ${d.doc_id} ${d.doc_type}</h3>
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
  th.classList.add(_docsOrder);
  th.querySelector(".sort-arrow").textContent = _docsOrder === "asc" ? "↑" : "↓";
  loadDocs(1);
}

/* ── 원문 복원 모드 ── */
let _restoreMode = false;

function setRestoreModeUI(on){                                            // 버튼·상태만 바꾼다
  _restoreMode = on;
  const btn = document.getElementById("restoreModeBtn");
  btn.classList.toggle("active", on);
  btn.textContent = on ? "🔒 복원 모드 ON" : "🔓 원문 복원";
}

function toggleRestoreMode(){
  if(_restoreMode){
    fetch("/api/reveal-off", {method: "POST"}).catch(() => {});              // 서버 상태도 끈다
    setRestoreModeUI(false);
    closeDocDetail();
    return;
  }
  openSecurityModal(
    "원문 복원 모드를 켭니다. 이후 문서 상세 보기에서 토큰이 원문으로 표시되며, 모든 복원이 사유와 함께 감사 로그에 기록됩니다.",
    () => {
      setRestoreModeUI(true);
      closeDocDetail();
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
      html = html.replace(spanRe, `<span class="restored-text" title="${escaped}">${orig}</span>`);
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
const _LEVEL_KR = {high:"확정", mid:"추정", hold:"보류", none:"근거 없음"};
const _LEVEL_CLS = {high:"badge-ok", mid:"badge-wait", hold:"badge-wait", none:"badge-fail"};
let _reviewPage = 1;

function _renderClues(clues, infoLabel){
  const parts = [];
  clues.forEach(c => {
    if(c.label && c.normalized) parts.push(`${c.label}: ${c.normalized}`);
  });
  infoLabel.forEach(il => {
    if(il.label && il.normalized && !parts.some(p => p.includes(il.normalized)))
      parts.push(`${il.label}: ${il.normalized}`);
  });
  return parts.length ? parts.join(", ") : "-";
}

function _renderEvDetail(item){
  const ev = item.evidence || {};
  let cards = [];
  if(ev.dept) cards.push(`<div class="detail-item"><span class="detail-label">부서</span><span class="detail-value">${esc(ev.dept)}</span></div>`);
  const clueText = _renderClues(item.clues || [], item.info_label || []);
  if(clueText !== "-") cards.push(`<div class="detail-item"><span class="detail-label">식별 단서</span><span class="detail-value">${esc(clueText)}</span></div>`);
  if(ev.rule) cards.push(`<div class="detail-item"><span class="detail-label">판정 규칙</span><span class="detail-value">${esc(ev.rule)}</span></div>`);
  if(ev.matched && ev.matched.length) cards.push(`<div class="detail-item"><span class="detail-label">확정 연결</span><span class="detail-value">${ev.matched.map(m => '<span class="pid-short">' + esc(m.slice(0,12)) + '…</span>').join(", ")}</span></div>`);
  if(ev.mid_matched && Object.keys(ev.mid_matched).length){
    const mid = Object.entries(ev.mid_matched).map(([k,v]) => `<span class="pid-short">${esc(k.slice(0,12))}…</span>(${esc(v)})`).join(", ");
    cards.push(`<div class="detail-item"><span class="detail-label">추정 연결</span><span class="detail-value">${mid}</span></div>`);
  }
  if(ev.chunk_ids && ev.chunk_ids.length) cards.push(`<div class="detail-item"><span class="detail-label">출처 청크</span><span class="detail-value">${ev.chunk_ids.map(esc).join(", ")}</span></div>`);
  if(item.reg_id) cards.push(`<div class="detail-item"><span class="detail-label">등록 ID</span><span class="detail-value pid-short">${esc(item.reg_id.slice(0,12))}…</span></div>`);
  if(!cards.length) cards.push(`<div class="detail-item"><span class="detail-value" style="color:var(--ink2)">판정 근거 없음</span></div>`);
  return cards.join("");
}

async function loadReviews(page){
  _reviewPage = page || 1;
  const tbody = document.getElementById("reviewBody");
  tbody.innerHTML = skeletonRows(7);
  const q = document.getElementById("reviewSearchInput").value;
  const status = document.getElementById("filterReviewStatus").value;
  const params = new URLSearchParams({page: _reviewPage, size: 20});
  if(q) params.set("q", q);
  if(status) params.set("status", status);
  try {
    const res = await fetch("/api/admin/review?" + params);
    if(!res.ok) throw new Error(res.status);
    const data = await res.json();

    document.getElementById("reviewTotal").textContent = data.total.toLocaleString();
    const countEl = document.getElementById("reviewResultCount");
    countEl.innerHTML = `검색 결과 <b>${data.total.toLocaleString()}</b>건`;
    tbody.innerHTML = "";
    if(!data.items.length){
      tbody.innerHTML = '<tr><td colspan="7" style="text-align:center;color:var(--ink2);padding:32px">조건에 맞는 검수 항목이 없어요.</td></tr>';
      renderLogPagination("reviewPagination", 0, 1, 20, "loadReviews");
      return;
    }
    data.items.forEach(item => {
      const tr = document.createElement("tr");
      tr.className = "review-row";
      tr.style.cursor = "pointer";
      const roleKr = _ROLE_KR[item.role] || item.role || "-";
      const docList = item.doc_ids.join(", ") || "-";
      const levelKr = _LEVEL_KR[item.evidence.level] || item.evidence.level || "-";
      const levelCls = _LEVEL_CLS[item.evidence.level] || "";
      const badgeCls = _STATUS_BADGE[item.status] || "badge-wait";
      const statusText = _STATUS_LABEL[item.status] || item.status;
      let actions = "";
      if(item.status === "pending" || item.status === "unresolved"){
        actions = `<button class="btn-resolve ok" onclick="event.stopPropagation();updateReviewStatus('${item.person_id}','resolved',this)">해결</button>`;
        if(item.status === "pending"){
          actions += ` <button class="btn-resolve fail" onclick="event.stopPropagation();updateReviewStatus('${item.person_id}','unresolved',this)">미해결</button>`;
        }
      } else {
        actions = '<span style="color:var(--ink2);font-size:12.5px">처리 완료</span>';
      }
      tr.innerHTML = `<td><span class="expand-icon">▶</span></td>`
        + `<td><b>${esc(item.normalized || item.token)}</b></td>`
        + `<td>${esc(roleKr)}</td>`
        + `<td>${esc(docList)}</td>`
        + `<td><span class="badge ${levelCls}">${esc(levelKr)}</span></td>`
        + `<td><span class="badge ${badgeCls}">${statusText}</span></td>`
        + `<td>${actions}</td>`;
      tbody.appendChild(tr);

      const detailTr = document.createElement("tr");
      detailTr.className = "review-detail";
      detailTr.innerHTML = `<td colspan="7"><div class="detail-inner">${_renderEvDetail(item)}</div></td>`;
      tbody.appendChild(detailTr);

      tr.addEventListener("click", () => {
        const isOpen = tr.classList.toggle("open");
        detailTr.classList.toggle("open", isOpen);
      });
    });

    renderLogPagination("reviewPagination", data.total, data.page, data.size, "loadReviews");
  } catch(e){
    tbody.innerHTML = '<tr><td colspan="7" style="text-align:center;color:var(--ink-red);padding:32px">검수 목록을 불러오지 못했어요.</td></tr>';
    showAdminToast("검수 목록 조회에 실패했어요.", "fail", () => loadReviews(_reviewPage));
  }
}

async function updateReviewStatus(personId, newStatus, btn){
  const row = btn.closest("tr");
  const origHtml = row.cells[6].innerHTML;
  row.cells[6].innerHTML = '<span style="color:var(--ink2);font-size:12.5px">처리 중…</span>';
  try {
    const res = await fetch("/api/admin/review/" + encodeURIComponent(personId), {
      method: "PATCH",
      headers: {"Content-Type": "application/json"},
      body: JSON.stringify({status: newStatus}),
    });
    if(!res.ok) throw new Error(res.status);
    const badgeCls = _STATUS_BADGE[newStatus];
    const statusText = _STATUS_LABEL[newStatus];
    row.cells[5].innerHTML = `<span class="badge ${badgeCls}">${statusText}</span>`;
    if(newStatus === "resolved"){
      row.cells[6].innerHTML = '<span style="color:var(--ink2);font-size:12.5px">처리 완료</span>';
    } else {
      row.cells[6].innerHTML = `<button class="btn-resolve ok" onclick="event.stopPropagation();updateReviewStatus('${personId}','resolved',this)">해결</button>`;
    }
  } catch(e){
    row.cells[6].innerHTML = origHtml;
    showAdminToast("상태 변경에 실패했어요.", "fail");
  }
}

function resetReviewFilter(){
  document.getElementById("reviewSearchInput").value = "";
  document.getElementById("filterReviewStatus").value = "";
  loadReviews(1);
}

let _reviewSearchTimer = null;
document.getElementById("reviewSearchInput").addEventListener("input", () => {
  clearTimeout(_reviewSearchTimer);
  _reviewSearchTimer = setTimeout(() => loadReviews(1), 300);
});
document.getElementById("reviewSearchInput").addEventListener("keydown", e => { if(e.key === "Enter") loadReviews(1); });
document.getElementById("filterReviewStatus").addEventListener("change", () => loadReviews(1));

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
async function loadStats(){
  try {
    const res = await fetch("/api/admin/stats");
    if(!res.ok) throw new Error(res.status);
    const s = await res.json();

    document.getElementById("totalDocs").innerHTML = `${s.total_docs.toLocaleString()}<small>건</small>`;
    document.getElementById("todayDocs").innerHTML = `${s.today_docs.toLocaleString()}<small>건</small>`;
    document.getElementById("failDocs").innerHTML = `${s.fail_docs.toLocaleString()}<small>건</small>`;

    const reviewTotal = s.review_pending + s.review_unresolved;
    document.getElementById("reviewCount").innerHTML = `${reviewTotal.toLocaleString()}<small>건</small>`;
    document.getElementById("reviewSub").textContent =
      `미결 ${s.review_pending} · 미해결 ${s.review_unresolved} · 해결 ${s.review_resolved}`;
    const drCount = s.detection_unreviewed || 0;
    document.getElementById("detectionReviewCount").innerHTML = `${drCount.toLocaleString()}<small>건</small>`;
    document.getElementById("detectionReviewSub").textContent = drCount > 0 ? "미검수 토큰이 있어요" : "모든 토큰 검수 완료";
    document.getElementById("feedbackGoodCount").innerHTML = `${(s.feedback_good || 0).toLocaleString()}<small>건</small>`;
    document.getElementById("feedbackBadCount").innerHTML = `${(s.feedback_bad || 0).toLocaleString()}<small>건</small>`;
    document.getElementById("feedbackGoodSub").textContent = "도움 됨";
    document.getElementById("feedbackBadSub").textContent = (s.feedback_bad || 0) > 0 ? "확인이 필요해요" : "신고 없음";
  } catch(e) {
    document.getElementById("totalDocs").innerHTML = `?<small>건</small>`;
    document.getElementById("todayDocs").innerHTML = `?<small>건</small>`;
    document.getElementById("failDocs").innerHTML = `?<small>건</small>`;
    document.getElementById("reviewCount").innerHTML = `?<small>건</small>`;
    document.getElementById("reviewSub").textContent = "서버 연결 실패";
    showAdminToast("대시보드 통계 조회에 실패했어요.", "fail", () => loadStats());
    document.getElementById("detectionReviewCount").innerHTML = `?<small>건</small>`;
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
  if(tab === "query") loadQueryLogs(1);
  else if(tab === "restore") loadRestoreLogs(1);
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
      tr.innerHTML = `<td style="white-space:nowrap;font-size:12.5px">${fmtTime(r.created_at)}</td><td>${esc(r.user_id)}</td><td>Lv${r.level}</td><td style="font-family:monospace;font-size:12.5px">${esc(r.token)}</td><td>${esc(r.label)}</td><td>${esc(r.mode)}</td><td style="font-size:12.5px">${esc(r.reason || "-")}</td><td>${esc(r.doc_id || "-")}</td><td style="font-size:12px;color:var(--ink2)">${esc(r.request_id)}</td>`;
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
    if(b.textContent.includes(tab === "search" ? "토큰" : tab === "person" ? "인물 사전" : "인물 검수")) b.classList.add("active");
  });
  ["search","person","review"].forEach(t => {
    document.getElementById("tokenTab-" + t).style.display = t === tab ? "" : "none";
  });
  if(tab === "search") searchTokens(1);
  if(tab === "person") searchPersons(1);
  if(tab === "review") loadReviews(1);
}

function showTokenReview(){
  showPage("tokens");
  switchTokenTab("review", null);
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
    applyWatermark();
    DojangSession.start(me.session_remaining, {timerEl: document.getElementById("timer"), pillEl: document.getElementById("timerPill"), extendBtn: document.getElementById("extendBtn")});   // 서버 기준 남은 시간
    if(me.reveal && me.reveal.mode === "full" && me.reveal.reason) setRestoreModeUI(true);   // 새로고침 전에 켠 복원 모드가 남아 있으면 그대로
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

loadStats();
loadDocs(1);
