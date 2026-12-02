try { sessionStorage.removeItem("dojang_chat"); } catch(e){}   // 로그인 화면에 오면 이 탭의 지난 대화 기록을 지운다 (다시 로그인해도 예전 질문이 안 뜨게)
const $ = s => document.querySelector(s);
const form = $("#form"), userId = $("#userId"), password = $("#password"), statusEl = $("#status"), submitBtn = $("#submit"), rememberMe = $("#rememberMe");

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
function setStatus(text, kind = ""){ statusEl.textContent = text; statusEl.className = "status" + (kind ? " " + kind : ""); }
function markInvalid(on){ [userId, password].forEach(el => el.setAttribute("aria-invalid", on ? "true" : "false")); }

// 저장된 아이디 불러오기
try {
  const saved = localStorage.getItem("saved_user_id");
  if(saved){ userId.value = saved; rememberMe.checked = true; }
} catch(e){}

// 이미 로그인한 상태면 바로 챗봇으로
fetch("/api/me").then(r => { if (r.ok) location.replace("/"); }).catch(() => {});

if (new URLSearchParams(location.search).has("expired")) setStatus("로그인이 끝났어요. 다시 로그인해 주세요.");
(userId.value ? password : userId).focus();

// Caps Lock 경고 (비밀번호 입력칸에서 키를 누를 때 확인)
["keydown", "keyup"].forEach(t => password.addEventListener(t, e => {
  if (e.getModifierState) $("#capsWarn").hidden = !e.getModifierState("CapsLock");   // 켜져 있으면 안내 표시
}));

form.addEventListener("submit", async e => {
  e.preventDefault();
  if (submitBtn.disabled) return;
  const uid = userId.value.trim(), pw = password.value;
  if (!uid || !pw){ setStatus("사번과 비밀번호를 모두 입력해 주세요.", "error"); markInvalid(true); (uid ? password : userId).focus(); return; }

  submitBtn.disabled = true; submitBtn.textContent = "확인 중…"; markInvalid(false);
  try {
    const r = await fetch("/api/login", {method:"POST", headers:{"Content-Type":"application/json"},
                                         body:JSON.stringify({user_id: uid, password: pw})});
    if (r.ok){
      try { if(rememberMe.checked) localStorage.setItem("saved_user_id", uid); else localStorage.removeItem("saved_user_id"); } catch(e){}
      location.replace("/"); return;
    }
    const body = await r.json().catch(() => ({}));
    password.value = "";
    if (body.reason === "inactive"){
      setStatus(body.message, "error");
    } else if (body.reason === "invalid"){
      setStatus(body.message, "error"); markInvalid(true);
    } else {
      setStatus("로그인을 처리하지 못했어요. 잠시 후 다시 시도해 주세요.", "error");
    }
    password.focus();
  } catch {
    setStatus("서버에 연결할 수 없어요. 서버가 켜져 있는지 확인해 주세요.", "error");
  } finally {
    submitBtn.disabled = false; submitBtn.textContent = "로그인";
  }
});
