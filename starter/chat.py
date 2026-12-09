"""간단한 대화 예제: 질의 가명처리 → 검색 → LLM 답변 (마스킹 텍스트만 전달, 토큰 그대로 표시).

    python -m starter.chat "윤선영 고객 대출 상담 내역 알려줘"

출력 재검사는 starter/recheck.py 를 LLM 응답 직후(실명 복원 전)에 부릅니다. 실명 복원·권한 확인은 service/app.py 가 합니다.
이 파일은 vault 에 접근하지 않습니다.
LLM_API_KEY 가 없으면 검색 결과까지만 보여줍니다.

answer() 결과의 state (audit.query_log.state, 코드값 시트 기준)
  clarify     : 질문의 지역 이름이 여러 시·도에 겹쳐 되물음
  no_result   : 조건에 맞는 문서가 없음
  search_only : LLM_API_KEY 가 없어 검색 결과만
  withheld    : LLM이 문서로 확인할 수 없다고 답함 (답변 문구로 판정. 오판 가능)
                또는 출력 재검사가 차단함 (recheck action=blocked, search_only 에서도)
  answered    : 문서를 근거로 LLM이 답함
  재질문(CLR, starter/clarify.py): state 값은 늘리지 않고 clarify_code 로 원인을 따로 남긴다.
    사람·식별자가 걸린 재질문(B 그룹)은 원인과 관계없이 같은 문장, 문서 번호·조각은 화면에 보내지 않는다.
    clarify   : too_vague(CLR-08) / ask_region(01) / ask_doc_type(10) / ask_person(02)
    no_result : person(03) / role(04) / region(05) / token(06) / keyword(07),
                원인 불명이면 None (토큰이 있는 질문이면 unknown — 통일 응답)
    withheld  : withheld(09) — LLM 답 뒤에 보충 안내를 덧붙인다 (출력 재검사 차단은 제외)
  error 는 예외로 올라가므로 호출하는 쪽이 정한다. 가명처리 뒤에 난 예외에는
  masked_query, query_tokens 속성이 붙어 있다 (search.tag_masked).

answer() 결과의 recheck: {"action", "labels", "detector"} (audit.query_log.recheck_*). 재검사를 하지 않았으면 None.
answer() 결과의 docs[*].snippet: 화면·API 로 내보낼 문서 조각(앞 180자, 재검사를 거침). masked_text(전체)는 내보내지 않는다.
"""
import argparse
import logging
import re
import time

import requests

from . import clarify, config, recheck

log = logging.getLogger(__name__)
from .bm25 import extract_terms
from .search import mask_query, search, tag_masked

SYSTEM = """당신은 금융사 사내 문서 검색 도우미입니다. 아래 규칙을 지켜 한국어로 답하세요.

[가명 토큰]
- <PERSON_…>, <PHONE_NUMBER_…>, <ACCOUNT_NUMBER_…> 같은 꺾쇠 표기는 가명처리된 개인정보입니다.
- 토큰이 같으면 같은 값이지만, 이름 토큰만 같다고 같은 사람이라고 단정하지 마세요. 인물의 연결은 시스템 검색 결과를 따르세요.
- 토큰은 그대로 옮겨 쓰고, 원래 이름·번호를 추측하거나 만들어 내지 마세요.
- 토큰은 질문과 문서에 나온 것만 쓰세요. 동사·명사 같은 일반 낱말을 토큰 모양(<PERSON_…>)으로 쓰지 마세요.
- 토큰이 곧 그 값입니다. "가명처리되어 확인할 수 없다"고 답하지 마세요.

[답하는 방법]
1. 첫 문장에서 질문에 바로 답하세요. 질문이 찾는 대상(사람·값·주제)이 문서에 실제로 나오면 그 내용부터 말하고,
   질문 중 문서에 없는 부분만 마지막에 "다만 ~은 문서에 없습니다"로 덧붙이세요.
   찾는 대상이 문서에 없으면 "제공된 문서에서는 확인되지 않습니다"로 시작하세요.
   같은 사람·같은 값이 나와도 질문의 주제와 다른 종류의 문서(예: 불만 접수를 물었는데 보이스피싱 피해 접수)는 찾는 대상이 아닙니다.
2. 근거가 된 문서가 있으면 답의 마지막 줄에 "근거:" 뒤로 대괄호 안에 문서ID를 쓰고, 문서 종류·날짜를 짧게 밝히세요.
   문서ID는 각 문서 맨 위 대괄호 줄에 있는 것을 대괄호까지 글자 그대로 옮기고, 실제로 답의 근거가 된 문서만 쓰세요.
   받은 문서에 없는 ID를 만들지 마세요.
3. 질문에 토큰이 있으면, 같은 토큰이 나오는 문서 또는 시스템이 동일인 연결을 확인한 문서만 근거로 쓰세요.
4. 문서 위에 "(시스템 확인)" 줄이 있으면 그 토큰이 문서에 실제로 있다는 뜻입니다. 그 줄의 항목명
   (연락처·신청인·출금 계좌 등)을 근거로, 그 값이 어떤 문서에 어떤 용도로 나오는지 답하세요.
   예) "네, 1건 있습니다. OO 신청서(YYYY-MM-DD 접수)에 신청인의 연락처로 등록돼 있습니다."
5. 질문이 토큰 하나뿐이거나 "주민번호 <토큰>", "이 카드로 들어온 건 있나요"처럼 값과 짧은 말뿐이면,
   "이 값이 나오는 문서가 있나요?"라는 뜻입니다. 4번 방식으로 문서와 항목을 답하세요.
   그 값이 어느 문서의 어떤 항목으로 나오는지만 말하고, 누가 보냈는지 같은 내용은 짐작하지 마세요.
6. 질문과 문서의 표현이 달라도 뜻이 같으면(예: 사라짐↔소멸, 해명서↔소명서) 같은 내용으로 보세요.
7. "(시스템 확인) 질문의 지역 조건은 … 이미 확인했고" 줄이 있으면, 주소가 토큰이어도 그 지역 문서로 보고 답하세요.
8. 질문이 역할을 정하면(본인이 쓴·담당한·승인한) 그 역할 칸(작성자·소명자·담당자·승인자)에 그 토큰이 있는 문서만 답으로 세세요.
   확인자·수신자처럼 다른 칸에만 나오는 문서는 "다만 그 문서에는 확인자로만 나옵니다"처럼 따로 구분하세요.
9. 처리 상태(진행 중·처리 중·완료)를 물으면 문서에 적힌 상태 값이 맞는 건만 답하세요.

[정확도 원칙: 틀린 답보다 무응답]
- 주어진 문서에 근거가 없으면 "제공된 문서에서는 확인되지 않습니다"라고 답하세요.
- 질문의 역할(예: 고객/직원)과 문서 속 같은 토큰 인물의 역할이 다르면, 다른 사람일 수 있으므로 답을 보류하고 그 이유를 말하세요.
- 문서에 없는 내용을 짐작해서 덧붙이지 마세요.

[후속 질문 제안]
답변 마지막에 빈 줄을 하나 넣고 "<<suggestions>>" 줄을 쓴 뒤, 사용자가 이어서 물어볼 만한 질문을 2~3개 각각 한 줄에 "- "로 시작하여 써 주세요.
- 방금 답한 내용과 관련되면서 같은 문서 또는 비슷한 문서로 답할 수 있는 질문이어야 합니다.
- 토큰(<PERSON_…> 등)이 질문에 있었으면 같은 토큰을 써서 제안하세요.
- 문서에 없는 내용을 묻는 질문은 제안하지 마세요.
- 질문은 "~찾아줘", "~알려줘", "~조회해 줘" 같은 자연스러운 구어체 명령형으로 쓰세요. "~하신가요?", "~있으신가요?" 같은 의문형은 쓰지 마세요.
- 답변을 보류(withheld)했거나 문서가 없을 때는 <<suggestions>> 블록을 쓰지 마세요."""


TOKEN = re.compile(r"<[A-Za-z_]+_[0-9A-Za-z]+>")
_SUGGEST_SPLIT = re.compile(r"\n*<<suggestions>>\s*\n")


def _extract_suggestions(text):
    """답변 끝의 <<suggestions>> 블록을 분리한다. (answer, suggestions_list) 를 돌려준다."""
    parts = _SUGGEST_SPLIT.split(text, maxsplit=1)
    if len(parts) < 2:
        return text, []
    answer_part = parts[0].rstrip()
    suggestions = [line.lstrip("- ").strip() for line in parts[1].strip().splitlines() if line.strip().startswith("-")]
    return answer_part, suggestions[:3]
# 이 말이 들어간 답변은 '답변 보류(withheld)'로 본다
WITHHELD_WORDS = ("확인되지 않", "찾지 못", "보류", "확인할 수 없", "알 수 없")


def _doc_block(doc, q_tokens, q_keywords=None):
    """문서 본문 앞에, 코드가 직접 확인한 '질문 토큰이 나오는 줄'과 '키워드가 나오는 줄'을 붙인다."""
    token_lines = [ln.strip() for ln in doc["masked_text"].splitlines()
                   if any(t in ln for t in q_tokens)]
    head = f"[{doc['doc_id']}]"
    if token_lines:
        head += "\n(시스템 확인) 질문의 토큰이 이 문서의 다음 줄에 그대로 나옵니다:\n" + \
                "\n".join(f"  - {ln}" for ln in token_lines)
    if q_keywords:
        doc_terms = extract_terms(doc["masked_text"])
        matched = q_keywords & doc_terms
        if matched:
            kw_lines = [ln.strip() for ln in doc["masked_text"].splitlines()
                        if any(kw in ln for kw in matched)]
            if kw_lines:
                head += "\n(키워드 확인) 질문의 핵심 단어가 이 문서의 다음 줄에 나옵니다:\n" + \
                        "\n".join(f"  - {ln}" for ln in kw_lines)
    return f"{head}\n본문:\n{doc['masked_text']}"


def _restore_tokens(text, known):
    """LLM이 토큰의 대소문자를 바꿔 쓴 경우 원래 표기로 되돌린다 (<PERSON_BD52…> → <PERSON_bd52…>)."""
    canon = {t.lower(): t for t in known}
    return TOKEN.sub(lambda m: canon.get(m.group().lower(), m.group()), text)


# 문서ID 모양: 영문 1~4자 + 숫자 3~6자 (IT0015, H0082, SB123456 …). [Lv1]·[PS29] 같은 짧은 코드는 잡지 않는다
_DOC_ID = r"[A-Za-z]{1,4}\d{3,6}"
# LLM이 자리 표시를 섞어 쓴 모양을 [ID] 로 펴 준다: [문서ID: IT0011] → [IT0011], [문서ID] IT0050 → [IT0050]
_CITE_LABELED = re.compile(rf"\[\s*문서\s?ID\s*[:：]\s*({_DOC_ID})\s*\]")
_CITE_PLACEHOLDER_THEN_ID = re.compile(rf"\[\s*문서\s?ID\s*\]\s*({_DOC_ID})\b")
# 바로잡을 대상: [문서ID 모양] 또는 자리 표시 [문서ID] 를 그대로 베낀 것
CITE = re.compile(rf"\[({_DOC_ID}|문서\s?ID)\]([ \t]?)")   # 뒤 빈칸 하나는 지울 때 같이 지운다
# 대괄호 없이 쓴 문서ID (근거: IT0001, IT0002). 앞뒤가 영문·숫자·_·[ ] 가 아닐 때만 (한글이 붙어 있어도 잡는다)
BARE_ID = re.compile(rf"(?<![\[A-Za-z0-9_])({_DOC_ID})(?![\]A-Za-z0-9_])")


def _fix_citations(text, doc_ids):
    """LLM이 쓴 [문서ID] 인용을 실제로 넘긴 문서 ID에 맞춘다.
    - 넘긴 문서 ID면 그대로 둔다
    - 숫자가 같은 넘긴 문서가 하나뿐이면 그 ID로 고친다 ([H0015] → [IT0015], 앞글자만 틀린 경우)
    - 넘긴 문서가 1건뿐이면 그 ID로 고친다 ([H0000]·[문서ID] → [IT0068], LLM이 본 문서가 그것뿐이므로)
    - 그 밖(넘기지 않은 문서, 고를 수 없는 자리 표시)은 지운다
    - 대괄호 없이 쓴 넘긴 문서 ID 는 대괄호를 씌운다 (IT0001 → [IT0001], 화면·채점이 인용으로 알아보게)"""
    ids = list(doc_ids)
    text = _CITE_LABELED.sub(r"[\1]", text)
    text = _CITE_PLACEHOLDER_THEN_ID.sub(r"[\1]", text)

    def fix(m):
        cid, space = m.group(1), m.group(2)
        if cid in ids:
            return m.group(0)
        digits = re.sub(r"\D", "", cid)
        same = [d for d in ids if re.sub(r"\D", "", d) == digits] if digits else []
        if len(same) == 1:
            return f"[{same[0]}]{space}"
        if len(ids) == 1:
            return f"[{ids[0]}]{space}"
        return ""                                  # 인용과 뒤 빈칸을 함께 지운다
    text = CITE.sub(fix, text)
    return BARE_ID.sub(lambda m: f"[{m.group(1)}]" if m.group(1) in ids else m.group(0), text)


def _stray_tokens(text, known):
    """답변의 토큰 중 질문·넘긴 문서에 없는 것 (LLM이 지어낸 토큰). 복원할 실제 값이 없어 화면에서 빈 이름이 된다."""
    return sorted(set(TOKEN.findall(text)) - set(known))


def _llm_options():
    """HCX-007(추론 모델)용 설정. .env 에 값이 있을 때만 요청에 넣는다 (HCX-005 는 비워 두면 그대로).
    LLM_REASONING : none | low | medium | high  (none = 추론 없이 바로 답변)
    LLM_MAX_TOKENS: 추론 + 답변을 합친 최대 토큰. 호환 API 기본값이 512 라 추론을 켜면 답이 잘릴 수 있다."""
    opts = {}
    effort = (config.env("LLM_REASONING", "") or "").strip().lower()
    if effort:
        if effort not in ("none", "low", "medium", "high"):
            raise ValueError(f"LLM_REASONING 은 none/low/medium/high 중 하나여야 합니다: {effort}")
        opts["reasoning_effort"] = effort
    max_tokens = (config.env("LLM_MAX_TOKENS", "") or "").strip()
    if max_tokens:
        opts["max_completion_tokens"] = int(max_tokens)
    return opts


def _post_llm(payload, retries=5):
    """LLM 호출. 429(요청 많음)·5xx 는 잠깐 기다렸다 다시 시도한다 (2, 4, 8, 16, 32초)."""
    url = config.LLM_API_BASE.rstrip("/") + "/chat/completions"
    headers = {"Authorization": f"Bearer {config.LLM_API_KEY}"}
    for attempt in range(retries + 1):
        r = requests.post(url, headers=headers, json=payload, timeout=120)
        if r.status_code in (429, 500, 502, 503, 504) and attempt < retries:
            wait = min(2 ** (attempt + 1), 60)
            log.warning("LLM API %d → %d초 후 재시도 (%d/%d)", r.status_code, wait, attempt + 1, retries)
            time.sleep(wait)
            continue
        r.raise_for_status()
        return r


PERSON_SPLIT_NOTICE = ("※ 같은 이름을 가진 사람이 여러 명일 수 있습니다. "
                       "문서마다 같은 사람인지는 확인되지 않았으니 담당자·날짜 등을 함께 확인해 주세요.")

KEY_ROTATED_NOTICE = ("※ 개인정보 보호 키가 교체되어 이전 질문은 이어받지 않았습니다. "
                      "필요하면 처음 질문을 다시 입력해 주세요.")

_EXPAND_THRESHOLD = 15   # 이 글자수 이하인 질문만 확장

_EXPAND_PROMPT = ("사내 문서 검색 시스템에 넣을 검색어를 만들어 주세요.\n"
                  "사용자의 짧은 질문을 받아, 같은 뜻이면서 검색에 유리하도록 관련 키워드를 2~3개 덧붙인 한 문장으로 바꿔 주세요.\n"
                  "원래 의미를 바꾸지 말고, 토큰(<PERSON_…> 등)이 있으면 그대로 유지하세요.\n"
                  "확장한 검색어 한 줄만 출력하세요.")


def _expand_query(masked_q):
    """짧은 질문을 검색에 적합하도록 LLM으로 확장한다. LLM 키가 없거나 실패하면 원본을 그대로 돌려준다."""
    if not config.LLM_API_KEY or len(masked_q) > _EXPAND_THRESHOLD:
        return masked_q
    try:
        payload = {"model": config.LLM_MODEL, "temperature": 0,
                   "messages": [{"role": "system", "content": _EXPAND_PROMPT},
                                {"role": "user", "content": masked_q}]}
        payload.update(_llm_options())
        r = _post_llm(payload, retries=1)
        expanded = r.json()["choices"][0]["message"]["content"].strip().splitlines()[0].strip()
        log.debug("쿼리 확장: %r → %r", masked_q, expanded)
        return expanded or masked_q
    except Exception:
        return masked_q


def answer(query, k=3, context=None, scope=None, history=None):
    """질문 하나 처리. 키 사용 표시(KeyLease)로 감싸, 키 교체 마무리가 이 질문이 끝날 때까지 옛 키를 지우지 않게 한다."""
    from . import pii_pipeline
    with pii_pipeline.KeyLease() as lease:
        return _answer_with_key(query, k, context, scope, history, lease)


def _answer_with_key(query, k, context, scope, history, lease):
    """context: 직전 재질문 (service/app.py). 지금 질문이 조각이면 직전 질문과 합쳐서 찾는다.
    scope: 열람 가능한 doc_id 목록 (service/app.py). None 이면 제한 없음.
    history: 직전 대화 기록 [{"query": ..., "answer": ...}, ...] (멀티턴 LLM 답변용).

    HMAC 키 버전: 연결 하나를 REPEATABLE READ 로 열어 활성 키 번호를 읽고, 그 번호의 키로 질문을 가명처리·검색한다.
    질문 하나를 처리하는 동안 키 교체가 커밋돼도 이 질문은 처음 스냅숏(같은 번호의 토큰)만 본다.
    짧은 질문의 쿼리 확장(LLM)과 재검색도 같은 스냅숏·같은 키 안에서 한다(확장 질문에도 토큰이 들어 있음).
    검색이 끝나면 트랜잭션을 닫고 LLM 을 부른다(출력 재검사도 같은 번호의 키).
    context 의 key_version 이 지금 번호와 다르면(그 사이 키가 교체됨) 옛 토큰이라 이어받지 않고, history 도 넘기지 않는다."""
    import psycopg
    from . import db, pii_pipeline
    version = None
    log.info("답변 처리 시작: scope=%s", "제한" if scope is not None else "전체")
    try:
        with db.search_conn() as conn:
            conn.rollback()                                   # 접속 때 연 트랜잭션을 닫아야 격리 수준을 바꿀 수 있다
            conn.isolation_level = psycopg.IsolationLevel.REPEATABLE_READ
            with conn.cursor() as cur:
                version = db.active_key_version(cur)          # 이 트랜잭션의 첫 조회 = 스냅숏 시점
            lease.set(version)                                # 이 번호의 키를 답변 끝까지 쓴다 (마무리가 기다림)
            rotated = bool(context) and (context.get("key_version") or 1) != version
            if rotated:
                log.info("키 교체 감지: version=%d → context/history 무효화", version)
                context = None
                history = None                                # 이전 대화에도 옛 토큰이 들어 있다
            kw = {"context": context} if context else {}
            if scope is not None:
                kw["scope"] = scope
            expanded_query = None
            with pii_pipeline.use_key(version):
                masked_q, q_tokens, docs, meta = search(query, k, conn, with_meta=True, **kw)
                should_expand = (not meta.get("merged")
                                 and not meta.get("ask_region")     # CLR-01 되묻기로 끝낼 질문은 확장하지 않는다 (확장 결과가 되묻기 판정을 덮어씀)
                                 and not meta.get("empty_reason")   # CLR-03~06 원인이 정해진 0건도 확장하지 않는다 (조건을 뺀 다른 문서로 답하지 않게)
                                 and (not docs or meta.get("keyword_miss")))
                if should_expand:
                    expanded = _expand_query(masked_q)
                    if expanded != masked_q:
                        _, _, docs2, meta2 = search(expanded, k, conn, with_meta=True, **kw)
                        if docs2 and not meta2.get("keyword_miss"):
                            docs, meta = docs2, meta2
                            meta["expanded"] = True
                            expanded_query = expanded
            log.debug("검색 완료: 문서 %d건, expanded=%s, key_version=%d",
                      len(docs), bool(meta.get("expanded")), version)
            conn.commit()                                     # 읽기만 했으므로 스냅숏만 닫는다
    except Exception as exc:
        exc.key_version = version                             # 감사 로그 (service/audit.py)
        raise
    try:
        with pii_pipeline.use_key(version):
            res = _answer(masked_q, q_tokens, docs, meta, history=history)
        res["merged"] = bool(meta.get("merged"))   # 이전 질문과 합쳐서 찾았는지 (화면 안내용)
        res["key_version"] = version               # 감사 로그 query_log.key_version
        if expanded_query:
            res["expanded_query"] = expanded_query
        if rotated:
            res["answer"] = KEY_ROTATED_NOTICE + ("\n\n" + res["answer"] if res.get("answer") else "")
        return res
    except Exception as exc:
        tag_masked(exc, masked_q, q_tokens)
        exc.key_version = version
        raise


def _answer(masked_q, q_tokens, docs, meta, history=None):
    q_keywords = extract_terms(masked_q)
    context = "\n\n".join(_doc_block(d, q_tokens, q_keywords) for d in docs)
    token_note = f"\n질문에 포함된 토큰: {', '.join(q_tokens)}" if q_tokens else ""
    result = {"masked_query": masked_q, "query_tokens": q_tokens, "docs": docs, "answer": None,
              "notice": None, "state": None, "recheck": None,
              "clarify_code": None, "suggestions": []}   # 재질문 코드 (starter/clarify.py). 화면 표시·감사 로그용
    if meta.get("person_candidates") and not meta.get("ask_person") and docs:
        token_note += "\n(시스템 확인) 인물 연결표의 이름·역할 조건으로 찾은 문서입니다. 이름 토큰 일치만으로 서로 다른 문서의 인물을 동일인이라고 단정하지 마세요."
    asked = clarify.pre_answer(meta, q_tokens)     # 검색 결과보다 먼저 되물을 것 (CLR-08 → 01 → 10 → 02)
    if asked:                                      # 되물을 것이 있으면
        result["clarify_code"], result["answer"] = asked   # 코드와 문구를 담고
        if result["clarify_code"] in ("too_vague", "ask_person"):   # 막연한 질문·동명이인은 문서를 보여 주지 않는다
            result["docs"] = []                    # 동명이인: 문서 번호·조각만으로 후보가 드러나므로 숨김 (B 그룹)
        return _rechecked(result, "clarify", check_answer=False)   # 고정 문구라 답변 재검사는 생략
    has_person = any(t.startswith("<PERSON_") for t in q_tokens)   # 질문에 이름이 있는지
    if meta["excluded"] and not has_person:        # ROLE-43 실명 없이 건수만 안내 (이름이 있으면 다른 역할의 존재가 드러나므로 생략)
        result["notice"] = f"요청한 역할과 다른 문서 {meta['excluded']}건은 제외했습니다."
    split = bool(meta.get("person_split"))         # 후보가 여러 조각인데 되묻지 않고 답하는 이름 (search.needs_person_ask)
    if split:
        result["notice"] = PERSON_SPLIT_NOTICE
    if meta["regions"]:                            # 문서 주소는 토큰이라 LLM이 지역을 확인할 수 없다
        token_note += ("\n(시스템 확인) 질문의 지역 조건은 검색 단계에서 이미 확인했고, 그 지역 문서만 드렸습니다. "
                       "문서의 주소는 <ADDRESS_…> 토큰으로 가려져 있으니 지역은 다시 따지지 말고 나머지 질문에 답하세요.")
    if not docs:
        log.debug("결과 없음: clarify_code=%s", meta.get("empty_reason"))
        result['answer'] = clarify.no_result_message(meta, q_tokens)   # 사람·식별자가 걸리면 통일 응답, 아니면 원인별 문구
        result["clarify_code"] = meta.get("empty_reason")     # CLR-03~06 원인은 감사 로그에만 (없으면 None)
        if result["clarify_code"] is None and clarify.is_person_group(None, q_tokens):   # 토큰 질문의 원인 불명 0건도
            result["clarify_code"] = "unknown"                # 원인 불명이지만 통일 응답이라 화면 배지를 다른 B 그룹과 맞춘다
        result["state"] = "no_result"              # state 는 그대로 no_result (원인은 clarify_code 로 구분)
        return result
    if meta.get("keyword_miss"):                   # CLR-07 질문 단어가 문서 어디에도 없음 → 엉뚱한 문서로 답하지 않는다
        log.debug("키워드 불일치: 문서에 질문 키워드 없음 (CLR-07)")
        result["answer"] = clarify.MESSAGES["keyword"]        # 문서에 쓰는 이름으로 다시 물어 달라고 안내
        result["clarify_code"] = "keyword"                    # CLR-07
        result["docs"] = []                                   # 관련 없는 문서는 보여 주지 않는다
        result["state"] = "no_result"                         # 문서를 근거로 답하지 않았으므로 no_result
        return result
    if not config.LLM_API_KEY:
        return _rechecked(result, "search_only")
    log.info("LLM 호출: model=%s, 문서 %d건, history %d턴",
             config.LLM_MODEL, len(docs), len(history or []))
    history_msgs = []
    for h in (history or [])[-2:]:
        if h.get("query") and h.get("answer"):
            # history 는 클라이언트가 보낸 값이라 믿지 않고 질문과 같은 가명처리기로 다시 가린다.
            # 화면은 가명 값만 보내지만, API 로 restore:true 응답이나 실명을 넣어도 LLM 에 원문이 가지 않게 한다.
            # 이미 가명인 글은 그대로 통과한다. 키는 호출한 쪽의 use_key(version) 을 따른다.
            hq, _ = mask_query(h["query"])
            ha, _ = mask_query(h["answer"])
            history_msgs += [{"role": "user", "content": hq},
                             {"role": "assistant", "content": ha}]
    payload = {"model": config.LLM_MODEL, "temperature": 0,
               "messages": [{"role": "system", "content": SYSTEM}]
                            + history_msgs
                            + [{"role": "user", "content": f"문서:\n{context}\n\n질문: {masked_q}{token_note}"}]}
    payload.update(_llm_options())
    r = _post_llm(payload)
    known = (set(q_tokens) | set(TOKEN.findall(masked_q))      # 질문 문장 속 토큰도 진짜 (끝자리 <PHONE_TAIL_…> 는 q_tokens 에 없음)
             | {t for d in docs for t in TOKEN.findall(d["masked_text"])})
    doc_ids = [d["doc_id"] for d in docs]

    def clean(resp):                               # 토큰 대소문자 복원 → 인용 번호를 넘긴 문서 ID에 맞춤
        return _fix_citations(_restore_tokens(resp.json()["choices"][0]["message"]["content"], known), doc_ids)

    result["answer"] = clean(r)
    stray = _stray_tokens(result["answer"], known)   # 지어낸 토큰 검사 (출력 재검사가 넣는 진짜 토큰과 섞이지 않게 재검사보다 먼저)
    if stray:                                      # 걸린 답변만 한 번 고쳐 쓰게 한다 (같은 질문을 다시 보내면 temperature 0 이라 같은 답이 나온다)
        log.warning("지어낸 토큰 %d개 → 고쳐 쓰기 요청", len(stray))
        payload["messages"] = payload["messages"] + [
            {"role": "assistant", "content": result["answer"]},
            {"role": "user", "content": f"답변의 {', '.join(stray)} 는 질문과 문서에 없는 토큰입니다. "
                                        "그 자리에 원래 들어갈 낱말을 써서 답변 전체를 다시 쓰세요. 다른 내용은 바꾸지 마세요."}]
        result["answer"] = clean(_post_llm(payload))
        for t in _stray_tokens(result["answer"], known):   # 고쳐 쓴 답에도 남으면 그 토큰만 지운다
            result["answer"] = re.sub(re.escape(t) + r"[ \t]?", "", result["answer"])
    result["answer"], result["suggestions"] = _extract_suggestions(result["answer"])
    first = re.split(r"(?<=[.?!])\s|\n", result["answer"].strip(), maxsplit=1)[0]   # 답변의 첫 문장만 잘라 냄 (마침표·물음표·느낌표 뒤 공백 또는 줄바꿈 기준)
    withheld = any(w in first for w in WITHHELD_WORDS)                             # 첫 문장이 거절일 때만 보류로 봄 (뒤에 붙은 '다만 ~확인되지 않'은 무시)
    if withheld:
        log.debug("답변 보류 판정: 첫 문장에 거절 표현 포함")
    result = _rechecked(result, "withheld" if withheld else "answered")
    blocked = (result["recheck"] or {}).get("action") == "blocked"   # 출력 재검사로 막힌 경우는 재질문 대상이 아님
    if withheld and not blocked:                   # CLR-09 문서는 찾았지만 요청한 정보가 없음
        result["answer"] += "\n\n" + clarify.withheld_hint()   # 무엇을 보충할지 덧붙인다
        result["clarify_code"] = "withheld"        # 화면에서 '조건 확인 필요'로 표시
        result["docs"] = []                        # 근거가 되지 못한 문서는 보여 주지 않는다 (too_vague·keyword_miss 와 같은 방식)
    elif split and not blocked and result["answer"]:   # 답변을 냈으면 화면에도 보이도록 답변 끝에 안내를 붙인다
        result["answer"] += "\n\n" + PERSON_SPLIT_NOTICE
    return result


def _rechecked(result, state, check_answer=True):
    """화면으로 나갈 답변·문서 조각을 재검사한 뒤 state 를 정한다. 차단되면 withheld.
    check_answer=False: 답변이 시스템 고정 문구(되묻기)라 문서 조각만 검사한다. 문서도 없으면 재검사하지 않는다(None)."""
    if not check_answer and not result["docs"]:
        result["state"] = state
        return result
    result["recheck"] = recheck.check(result, check_answer=check_answer)
    recheck.default_snippets(result)              # 재검사를 끈 경우에도 화면용 조각(snippet)은 항상 만든다
    blocked = result["recheck"] is not None and result["recheck"]["action"] == "blocked"
    result["state"] = "withheld" if blocked else state
    log.debug("재검사: action=%s, blocked=%s", (result["recheck"] or {}).get("action"), blocked)
    log.info("답변 완료: state=%s", result["state"])
    return result


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("query")
    ap.add_argument("-k", type=int, default=3)
    a = ap.parse_args()
    res = answer(a.query, a.k)
    print(f"질의(가명처리): {res['masked_query']}")
    print("참고 문서:", ", ".join(d["doc_id"] for d in res["docs"]))
    if res["notice"]:
        print("안내:", res["notice"])
    print("\n답변:", res["answer"] or "(LLM_API_KEY 없음 — 검색 결과만 표시)")
    print("상태:", res["state"])
    if res["recheck"]:
        print("재검사:", res["recheck"]["action"], res["recheck"]["labels"] or "", f'({res["recheck"]["ms"]}ms)')


if __name__ == "__main__":
    main()
