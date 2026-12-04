"""질의 토큰과 의미 검색을 함께 쓰는 검색.

    python -m starter.search "보이스피싱 피해 접수 기록 찾아줘"
    SEARCH_MODE=boost python -m starter.run_queries --out outputs/run_boost.jsonl   # 비교 실험

검색 방식 (.env 또는 환경변수 SEARCH_MODE, 기본 and)
  and   : 질의 토큰을 '모두' 포함한 문서만 후보로 삼고 그 안에서 의미 검색 (팀 기본안)
          토큰이 서로 다른 청크에 있어도 같은 문서이면 후보. 일치 후보가 없으면 빈 결과.
  boost : 의미 검색 후보 + 질의 토큰을 '하나라도' 가진 문서 후보를 모은 뒤
          점수 = 의미 유사도 + TOKEN_WEIGHT × (질의 토큰 중 문서가 가진 비율)
          질의 탐지가 하나 틀려도 정답이 사라지지 않는다. (비교 실험용)
  토큰 없는 질의는 두 방식 모두 전체 의미 검색.

임베딩에는 pii_pipeline.embedding_text()로 토큰을 라벨 이름으로 바꾼 질의를 넣는다
(문서도 ingest에서 같은 처리를 하므로 둘이 같은 공간에서 비교된다).

다른 코드(run_queries.py, chat.py)가 쓰는 약속
  search(query, k, conn=None) -> (masked_query, query_tokens, docs)
  search(query, k, conn=None, with_meta=True) -> (masked_query, query_tokens, docs, meta)
  docs: [{"doc_id", "chunk_id", "masked_text", "tokens", "score"}, ...]  순위 순서
        문서는 청크로 찾지만 masked_text·tokens 는 문서 전체다 (_expand_docs. 길면 일부).
        chunk_id·score 는 검색에 쓴 '가장 비슷한 청크' 기준.
  meta: {"regions", "ask_region", "roles", "excluded", "person_candidates", "ask_person", "person_split"}
  가명처리 뒤 단계(임베딩·DB)에서 예외가 나면 예외 객체에 masked_query, query_tokens 를 붙여
  다시 올린다 (감사 로그가 원문 대신 가명 질의를 남길 수 있게). 가명처리 중 예외에는 붙지 않는다.
검색 단계는 rag_user 계정만 씁니다 (매핑 테이블 접근 없음).

메타데이터 (종합, 기본 off. 켜도 SEARCH_MODE=and 경로에만 적용)
  REGION_META=on : 질문의 시도·시군구로 문서를 거른다 (REG-30~35). 이름이 겹치는 시군구는 되묻기.
  ROLE_META=on   : 질문의 역할 단서로 '규칙상 역할이 다른 문서'만 뺀다 (ROLE-40~46)
                   역할 조건은 질문 속 이름에 직접 붙은 역할어('직원 김민준', '김민준 고객')로만 정한다.
                   사람 없이 지역이 있는 질문('대구 사는 고객')은 질문 전체의 역할어를 쓴다.
                   남은 문서의 순서는 기존 점수 그대로 (등급 1·2로 순서를 바꾸면 같은 사람의
                   다른 문서가 올라와 이름 질문 점수가 떨어졌다: holdout 6문항)

인물 사전 (PERSON_DICT=on)
  이름·역할 검색은 rag.look_up에서 미확정 후보도 포함한다 (설계서 7.4, 8.1).
  특정 개인의 전체 문서는 명시적인 reg_id로 검색한다. 이름만으로 범위를 확장하지 않는다.
  후보가 여러 명이어도 검색 결과는 유지한다. 되묻기(ask_person)는 다른 사람이 섞일 근거가 있을 때만
  (역할 그룹이 2개 이상이거나, 서로 다른 식별자를 가진 후보가 2명 이상: needs_person_ask).
  같은 사람이 조각으로 나뉜 것일 수 있는 나머지 경우는 답하되 person_split 으로 표시해 안내를 붙인다.
  등록된 청크가 없으면 빈 결과를 반환한다. vault는 조회하지 않는다.

"""
import argparse
import logging
import re

from . import address, clarify, config, db, pii_pipeline

log = logging.getLogger(__name__)
from .bm25 import bm25_scores, extract_terms, has_keywords
from .embed import embed
from .roles import load_rules, query_name_roles, query_roles

TOKEN_POOL = 200   # boost: 토큰 후보 최대 청크 수
ROLE_POOL = 60     # 역할 등급을 매길 후보 청크 수 (등급은 k개로 자르기 전에 매긴다)
DOC_GAP = "\n(…중략…)\n"   # 문서가 길어 일부 청크만 넣을 때, 빠진 자리 표시
_rules_cache = {}


def mask_query(query, with_records=False):
    # 질의는 strict=False: 처리할 수 없는 표기가 있어도 챗봇이 멈추지 않고 그 값만 [개인정보]로 가린다
    # with_records=True: 인물 사전 조회에 쓸 이름 정규화 값(records)도 돌려준다 (DB 로는 HMAC 만 보냄)
    masked, records = pii_pipeline.pseudonymize(query, pii_pipeline.detect(query), strict=False)
    tokens = sorted({r["token"] for r in records})
    log.debug("질의 마스킹: 토큰 %d개, 레코드 %d개", len(tokens), len(records))
    return (masked, tokens, records) if with_records else (masked, tokens)


# ---------------------------------------------------------------- 상품명 규칙으로 빠진 이름 되살리기 (체크리스트 1번, ITQ012)
# 탐지기(split_v3)는 이름 바로 뒤에 카드·통장·적금·예금·보험·대출 등이 오면 '도담 체크카드' 같은 상품명으로 보고
# 이름에서 뺀다 (detection/extra_rules.py _name_context_non_person). 그래서 '채윤호 카드 분실'의 이름이 원문으로 남아
# LLM·API 응답(masked_query)·감사 로그에 그대로 갔다.
# 보완: 상품 단어 바로 앞의 낱말을 사람 토큰으로 바꿔 보고, 그 토큰이 문서에 '사람'으로 가려진 적이 있으면
# 질문에서도 가린다 (rag.chunks.tokens). 사람 토큰은 이름으로 가려진 값에서만 생기므로 문서에 있으면 사람이다.
# 문서에서 사람으로 본 적이 없는 말('윤슬 적금', '도담 체크카드')은 적재 때 판단과 같게 상품명으로 둔다.
# 문서 탐지 규칙은 그대로라 다시 적재할 필요가 없다.
from detection.filters import PRODUCT_AFTER as _PRODUCT_AFTER   # 탐지기와 같은 상품 단어 목록
_NAME_BEFORE_PRODUCT = re.compile(r"(?<![가-힣])([가-힣]{2,4})(?=" + _PRODUCT_AFTER.pattern + ")")   # 상품 단어 앞 2~4글자 낱말


def rescue_product_names(masked_q, q_tokens, q_records, conn=None):
    """상품명 규칙 때문에 가려지지 않은 이름을 찾아 가린다. 바뀐 (masked_q, q_tokens, q_records) 를 돌려준다.
    상품 단어가 없는 질문은 DB 에 묻지 않는다. 있으면 토큰 존재 여부만 한 번 묻는다 (인덱스 조회, 수 ms)."""
    cands = []                                                    # (시작, 끝, 토큰)
    for m in _NAME_BEFORE_PRODUCT.finditer(masked_q):             # 상품 단어 바로 앞 낱말마다
        try:
            normalized = pii_pipeline.normalize_value("person", m.group(1))   # 적재와 같은 이름 정규화
            token = pii_pipeline.make_token("person", normalized)            # 적재와 같은 사람 토큰
        except ValueError:                                        # 이름으로 정규화할 수 없는 말이면
            continue                                              # 건너뜀
        cands.append((m.start(1), m.end(1), token))               # 후보로 남김
    if not cands:                                                 # 상품 단어 앞 낱말이 없으면
        return masked_q, q_tokens, q_records                      # 그대로
    own = conn is None                                            # 연결을 여기서 열었는지
    conn = conn or db.search_conn()                               # 검색 계정 (rag 읽기만)
    try:
        with conn.cursor() as cur:
            want = [t for _, _, t in cands]                       # 확인할 사람 토큰들
            cur.execute("""SELECT DISTINCT t FROM rag.chunks, unnest(tokens) AS t
                           WHERE tokens && %s::text[] AND t = ANY(%s::text[])""", (want, want))   # 문서에 가려진 적 있는 것만
            known = {r[0] for r in cur.fetchall()}                # 문서에서 사람으로 가려진 적이 있는 토큰
    finally:
        if own:
            conn.close()
    hits = [c for c in cands if c[2] in known]                    # 가릴 것
    if not hits:                                                  # 모두 상품명이면
        return masked_q, q_tokens, q_records                      # 그대로
    log.debug("상품명 이름 되살리기: %d개", len(hits))
    for s, e, token in sorted(hits, reverse=True):                # 뒤에서부터 바꿔야 앞 위치가 안 밀림
        masked_q = masked_q[:s] + token + masked_q[e:]            # 이름 → 사람 토큰
    new = [t for _, _, t in hits if t not in q_tokens]            # 새로 생긴 토큰
    q_tokens = sorted(set(q_tokens) | set(new))                   # 검색 토큰에 추가 (인물 조건으로 쓰임)
    q_records = list(q_records) + [{"token": t, "label": "person"} for t in dict.fromkeys(new)]   # 인물 후보 조회용
    return masked_q, q_tokens, q_records


def keep_unknown_role():
    """PERSON_RULES=v3: 질문에 역할 조건이 있어도 역할 미정(unknown) 후보는 빼지 않는다.
    역할이 분명히 다른 후보만 제외한다 (인물사전을 끈 검색의 역할 처리와 같은 방식). v1 은 정확히 일치하는 역할만."""
    return (config.env("PERSON_RULES", "v1") or "v1").strip().lower() == "v3"


def _UNKNOWN_ROLE_SQL():
    return " OR role = 'unknown' OR role IS NULL" if keep_unknown_role() else ""


# 검색 권한 범위 (11-26). scope: 열람 가능한 doc_id 목록, None 이면 제한 없음(평가 스크립트·개인정보 담당자).
# 결과 문서뿐 아니라 인물 후보 수·0건 원인 진단도 같은 범위에서 센다 (못 보는 문서에 그 이름이 있다는 사실이 드러나지 않도록).
SCOPE_SQL = "chunks.doc_id = ANY(%s::text[])"


def _scope_chunk_sql(scope, col="chunk_id"):
    """rag.look_up 처럼 doc_id 가 없는 표의 범위 조건 (chunk_id 로 거른다). scope 가 None 이면 ('', ())."""
    if scope is None:
        return "", ()
    return f" AND {col} IN (SELECT chunk_id FROM rag.chunks WHERE doc_id = ANY(%s::text[]))", (list(scope),)


def _link_clues(clues):
    """사람을 가르는 식별자만 남긴다. 전화번호 끝자리 토큰은 다른 사람끼리도 겹칠 수 있어 뺀다."""
    return {c for c in (clues or ()) if not c.startswith("<PHONE_TAIL_")}


def needs_person_ask(rows, groups, role_asked=False):
    """CLR-02 되묻기 판정. rows: [(후보 id, 역할, 식별자 토큰 목록), ...] (후보 하나가 여러 행이어도 된다).

    되묻는 경우 (다른 사람이 섞였다는 근거가 있을 때만)
      1. 역할 그룹(고객 / 직원 / 대리인 …)이 2개 이상. 역할 미상(unknown·없음)은 그룹으로 세지 않는다.
      2. 서로 다른 식별자를 가진 후보가 2명 이상 (B02: 이름이 같은 고객 2명, 전화번호가 다름).
         식별자를 하나라도 같이 가진 후보는 같은 사람으로 묶어서 센다. 그룹이 1개 이하일 때만
         여기까지 오므로 '같은 역할 안에서' 비교하는 것과 같다 (역할 미상 후보의 식별자도 함께 본다).
      3. 질문에 역할이 있는데(role_asked) 역할이 확정된 후보가 하나도 없고 미상 조각만 남았을 때.
         ('박주빈 고객 문서': 고객 조각은 없고 실제로는 직원인 미상 조각만 있음 → 답하면 엉뚱한 사람)
    나머지(식별자 없는 직원 조각 여러 개 등)는 같은 사람이 나뉜 것일 수 있으므로 되묻지 않는다.
    """
    role_groups = set()
    clues_of = {}                                       # 후보 → 그 후보의 식별자 전체
    for ident, role, clues in rows:
        if role and role != "unknown":
            group = groups.get(role) or role            # 규칙에 없는 역할은 그 역할 자체를 그룹으로
            if group != "unknown":
                role_groups.add(group)
        clues_of.setdefault(ident, set()).update(_link_clues(clues))
    if len(role_groups) >= 2:
        return True
    if role_asked and not role_groups:                  # 요청한 역할로 확정된 사람이 없음 → 예전처럼 되묻기
        return True
    clusters = []                                       # 식별자를 공유하는 후보끼리 묶은 식별자 집합들
    for clues in clues_of.values():
        if not clues:
            continue
        merged = set(clues)
        rest = []
        for c in clusters:
            if c & merged:
                merged |= c
            else:
                rest.append(c)
        clusters = rest + [merged]
    return len(clusters) >= 2


def person_candidates(cur, records, roles=(), meta=None, scope=None, groups=None):
    """이름 토큰 → 검색 가능한 chunk_id 목록. 빈 후보는 이름 토큰 검색으로 대체하지 않는다.

    meta['person_candidates'][token] 은 원래 후보(조각) 수 그대로 (감사 로그·디버깅용).
    후보가 2명 이상이면 needs_person_ask 로 되물을지 정한다: 되물으면 meta['ask_person'],
    되묻지 않으면 meta['person_split'] 에 토큰을 남긴다 (답변에 '여러 명일 수 있음' 안내)."""
    scope_sql, scope_params = _scope_chunk_sql(scope)
    out = {}
    for r in records:
        token = r['token']
        if r['label'] != 'person' or token in out:
            continue
        cur.execute("""SELECT DISTINCT COALESCE(reg_id, person_id), chunk_id, role, clues
            FROM rag.look_up
            WHERE token = %s AND (%s::text[] = '{}' OR role = ANY(%s::text[])""" + _UNKNOWN_ROLE_SQL() + """)""" + scope_sql + """
            ORDER BY 1, 2""", (token, list(roles), list(roles), *scope_params))
        rows = cur.fetchall()
        identities = {row[0] for row in rows}
        if meta is not None:
            meta['person_candidates'][token] = len(identities)
            if len(identities) > 1:
                if needs_person_ask([(row[0], row[2], row[3]) for row in rows], groups or {},
                                    role_asked=bool(roles)):
                    meta['ask_person'] = True
                    meta.setdefault('person_ask_tokens', []).append(token)
                else:
                    meta.setdefault('person_split', []).append(token)
        out[token] = sorted({row[1] for row in rows})
    if out:
        log.debug("인물 후보: %s", {t: len(c) for t, c in out.items()})
    return out


def token_conditions(q_tokens, candidates):
    """인물은 연결표에서 얻은 실제 청크, 그 외 토큰은 같은 문서 내 존재로 제한한다."""
    if not candidates:
        return ["""NOT EXISTS (
            SELECT 1 FROM unnest(%s::text[]) AS q(token)
            WHERE NOT EXISTS (SELECT 1 FROM rag.chunks AS matched
                WHERE matched.doc_id = chunks.doc_id AND matched.tokens @> ARRAY[q.token])
        )"""], [list(q_tokens)]
    where, params = [], []
    for token in q_tokens:
        if token in candidates:
            where.append('chunks.chunk_id = ANY(%s::text[])')
            params.append(candidates[token])
        else:
            where.append("""EXISTS (SELECT 1 FROM rag.chunks AS matched
                         WHERE matched.doc_id = chunks.doc_id AND matched.tokens @> %s::text[])""")
            params.append([token])
    return where, params


def _mode():
    mode = (config.env("SEARCH_MODE", "and") or "and").strip().lower()
    if mode not in ("and", "boost"):
        raise ValueError(f"SEARCH_MODE 는 and 또는 boost 여야 합니다: {mode}")
    return mode


def _rules(cur):
    if "rules" not in _rules_cache:
        _rules_cache["rules"] = load_rules(cur)
    return _rules_cache["rules"]


def role_grade(entries, wanted, groups):
    """문서 속 대상 인물 언급들(entries)의 역할 → 1 일치 / 2 미상 / 3 제외 (ROLE-41~44).

    wanted 가 비면 역할 조건 없음(1). 제외(3)는 모든 언급이 규칙(rule)으로 정해졌고
    질문 역할과 그룹까지 다를 때만. LLM 판정·unknown·같은 그룹(직원↔상담사)은 2로 남긴다.
    """
    if not wanted:
        return 1
    if not entries:
        return 2
    if {p["role"] for p in entries} & wanted:
        return 1
    wanted_groups = {groups.get(r) for r in wanted}
    if any(p["role"] == "unknown" or p.get("source") != "rule" or groups.get(p["role"]) in wanted_groups
           for p in entries):
        return 2
    return 3


def _doc_persons(cur, doc_ids):
    cur.execute("SELECT doc_id, persons FROM rag.chunks WHERE doc_id = ANY(%s)", (doc_ids,))
    out = {}
    for doc_id, persons in cur.fetchall():
        out.setdefault(doc_id, []).extend(persons or [])
    return out


def search(query, k=10, conn=None, with_meta=False, reg_id=None, context=None, scope=None):
    """scope: 열람 가능한 doc_id 목록 (service/app.py 가 rag.doc_meta 와 정책으로 계산). None 이면 제한 없음.
    context: 직전 재질문 {'masked_query', 'query_tokens', 'clarify_code'} (service/app.py 가 감사 로그에서 꺼냄).
    지금 질문이 조각(번호만·지역만·역할만)이면 직전 질문과 합쳐서 검색한다 (starter/clarify.py merge_query)."""
    log.info("검색 시작: mode=%s, dict=%s, scope=%s",
             _mode(), config.meta_on("PERSON_DICT"), "제한" if scope is not None else "전체")
    dict_on = config.meta_on("PERSON_DICT")
    if reg_id and not dict_on:
        raise ValueError("reg_id 검색은 PERSON_DICT=on에서 사용하세요.")
    if dict_on:
        masked_q, q_tokens, q_records = mask_query(query, with_records=True)
    else:
        masked_q, q_tokens = mask_query(query)
        q_records = []
    masked_q, q_tokens, q_records = rescue_product_names(masked_q, q_tokens, q_records, conn)   # '채윤호 카드' 의 이름 가리기
    if not dict_on:                                                   # 인물 사전을 끈 설정은
        q_records = []                                                # 예전처럼 인물 후보 조회를 하지 않는다
    masked_q = clarify.mask_phone_tail(masked_q)                      # '끝자리 4083' 의 숫자도 토큰으로 (LLM·로그에 원문 X)
    merged = None                                                     # 이어받기 결과
    if context:                                                       # 직전 재질문이 있으면
        merged = clarify.merge_query(context["masked_query"], context.get("query_tokens") or [],
                                     masked_q, q_tokens, extract_terms(masked_q), context.get("clarify_code"))
    if merged:                                                        # 조각이라 합쳤으면
        log.debug("이어받기 적용: 직전 질문과 합침")
        masked_q, q_tokens = merged                                   # 합친 가명 질문·토큰으로 검색
        q_records = ([{"token": t, "label": clarify.token_kind(t)} for t in q_tokens]
                     if dict_on else [])                              # 인물 후보 조회에는 토큰·종류만 쓰인다
        query = masked_q                                              # 지역·역할 판단도 합친 질문으로 (원문은 다시 쓰지 않음)
    try:
        out = _search_masked(query, k, conn, with_meta, dict_on, masked_q, q_tokens, q_records, reg_id, scope)
        if with_meta:                                                 # meta 에 이어받기 여부 표시
            out[3]["merged"] = bool(merged)
        return out
    except Exception as exc:
        tag_masked(exc, masked_q, q_tokens)
        raise


def tag_masked(exc, masked_q, q_tokens):
    """예외에 가명 질의를 붙인다 (원문은 붙이지 않는다). 이미 붙어 있으면 그대로 둔다."""
    if getattr(exc, "masked_query", None) is None:
        try:
            exc.masked_query, exc.query_tokens = masked_q, list(q_tokens)
        except AttributeError:          # 속성을 붙일 수 없는 예외 타입이면 포기
            pass


def _search_masked(query, k, conn, with_meta, dict_on, masked_q, q_tokens, q_records, reg_id=None, scope=None):
    meta = {"regions": [], "ask_region": None, "roles": [], "excluded": 0, "person_candidates": {},
            "ask_person": False, "person_scope": "registry" if reg_id else "name_role",
            "person_split": [],        # 후보가 여러 조각이지만 되묻지 않고 답한 이름 토큰 (답변에 '여러 명일 수 있음' 안내)
            "person_ask_tokens": [],   # 되묻기 판정이 난 이름 토큰 (needs_person_ask)
            "too_vague": False,        # CLR-08 찾을 단서가 없는 질문 (starter/clarify.py)
            "empty_reason": None,      # 결과 0건의 원인: person / role / region / token
            "empty_label": [],         # empty_reason=token 일 때 질문의 식별자 종류
            "keyword_miss": False}     # CLR-07 토큰 없는 질문인데 문서에 질문 키워드가 하나도 없음
    if config.meta_on("REGION_META"):
        meta["regions"], meta["ask_region"] = address.query_regions(query)
        if meta["ask_region"]:                  # '중구 고객' → 검색하지 않고 되묻기 (REG-33)
            return (masked_q, q_tokens, [], meta) if with_meta else (masked_q, q_tokens, [])
    regions = meta["regions"]
    q_terms = extract_terms(masked_q)                            # 질문의 키워드 (토큰은 지우고 뽑음)
    meta["too_vague"] = clarify.is_vague(q_terms, q_tokens, regions)   # 검색 결과는 그대로 두고 꼬리표만 남긴다
    person_tokens = [t for t in q_tokens if t.startswith("<PERSON_")]
    vec = embed([pii_pipeline.embedding_text(masked_q)], kind="query")[0]
    mode = _mode()
    if dict_on and mode == "boost":
        raise ValueError("PERSON_DICT=on은 인물 조건을 유지하기 위해 SEARCH_MODE=and만 지원합니다.")
    own = conn is None
    conn = conn or db.search_conn()   # app_search: rag.chunks·look_up·role_master 읽기만
    try:
        with conn.cursor() as cur:
            if mode == "boost" and q_tokens:
                docs = rerank_top(masked_q, _search_boost(cur, vec, q_tokens, k, scope))
                _expand_docs(cur, docs)
                return (masked_q, q_tokens, docs, meta) if with_meta else (masked_q, q_tokens, docs)
            wanted, groups = set(), {}
            if (dict_on or config.meta_on("ROLE_META")) and (len(person_tokens) == 1 or (not person_tokens and regions)):
                rules = _rules(cur)
                groups = rules.role_group
                wanted = (query_name_roles(masked_q, person_tokens[0], rules) if person_tokens
                          else query_roles(query, rules))
            meta["roles"] = sorted(wanted)
            log.debug("검색 조건: 지역=%s, 역할=%s", regions or "없음", sorted(wanted) or "없음")
            candidate_roles = {role for role, group in groups.items()
                               if role in wanted or (group and group != 'unknown' and group in {groups.get(w) for w in wanted})}
            selected_chunks = None
            if reg_id:
                # 7.4: 명시적으로 선택한 확정 인물은 문서별 역할과 무관하게 조회한다.
                if len(person_tokens) > 1:
                    raise ValueError("reg_id 검색에는 이름을 하나만 지정하세요.")
                scope_sql, scope_params = _scope_chunk_sql(scope)
                cur.execute("SELECT DISTINCT chunk_id FROM rag.look_up WHERE reg_id = %s" + scope_sql,
                            (reg_id, *scope_params))
                selected_chunks = sorted({row[0] for row in cur.fetchall()})
                candidates = {token: selected_chunks for token in person_tokens}
                meta['person_candidates'] = {token: int(bool(selected_chunks)) for token in person_tokens}
                if not selected_chunks:
                    meta["empty_reason"] = "person"      # CLR-03 선택한 확정 인물의 문서가 없음
                    return (masked_q, q_tokens, [], meta) if with_meta else (masked_q, q_tokens, [])
            else:
                all_groups = _rules(cur).role_group if dict_on and person_tokens else {}   # 되묻기 판정용 역할 → 그룹 (이름 질문만)
                candidates = (person_candidates(cur, q_records, candidate_roles, meta, scope, all_groups)
                              if dict_on else {})
                if meta["ask_person"] or meta["person_split"]:           # CLR-02 후보가 여러 명이면
                    _narrow_candidates(cur, candidates, q_tokens, regions, candidate_roles, meta, scope,
                                       tails=clarify.tail_tokens(masked_q))   # 다른 조건(번호·끝자리·주소·지역)으로 좁혀 본다
            # 후보가 없을 때만 종료한다. 여러 후보의 검색 결과는 유지하고 답변 단계에서 보류한다.
            if dict_on and any(not c for c in candidates.values()):
                empty = [t for t, c in candidates.items() if not c]           # 후보가 0명인 이름 토큰
                meta["empty_reason"] = _name_reason(cur, empty, candidate_roles, scope)   # CLR-03(이름 없음) / CLR-04(역할 불일치)
                return (masked_q, q_tokens, [], meta) if with_meta else (masked_q, q_tokens, [])
            allowed = set(person_tokens)
            pool = max(k * 3, ROLE_POOL) if wanted else k * 3
            where, params = [], [vec]
            token_where, token_params = [], []     # 0건일 때 원인을 가리려고 토큰 조건을 따로 보관
            scope_where, scope_params = [], []     # 권한 범위 (원인 진단에도 같은 범위를 쓴다)
            if scope is not None:
                scope_where, scope_params = [SCOPE_SQL], [list(scope)]
                where += scope_where
                params += scope_params
            if selected_chunks is not None:
                where.append('chunks.chunk_id = ANY(%s::text[])')
                params.append(selected_chunks)
                token_where.append('chunks.chunk_id = ANY(%s::text[])')   # 확정 인물 범위도 '토큰 쪽' 조건으로 본다
                token_params.append(selected_chunks)                       # 위 조건의 값
            if q_tokens:
                # 토큰 후보를 먼저 확정(MATERIALIZED)한 뒤 그 안에서만 거리 순으로 정렬한다.
                # 필터를 바깥 쿼리에 두면 k가 작을 때 DB가 HNSW 근사 인덱스를 골라
                # '가까운 약 40개'만 꺼낸 뒤 필터를 걸어, 정답이 그 밖에 있으면 빈 결과가 된다.
                t_where, t_params = token_conditions(q_tokens, candidates)
                where += t_where
                params += t_params
                token_where += t_where                 # 진단용 사본
                token_params += t_params               # 진단용 사본
            if regions:
                # 지역도 토큰처럼 '같은 문서의 어느 청크든' 가지고 있으면 통과 (REG-30·31)
                where.append(REGION_SQL)
                params.append(regions)
            if where:
                sql = f"""WITH cand AS MATERIALIZED (
                    SELECT doc_id, chunk_id, masked_text, tokens, embedding <=> %s AS dist
                    FROM rag.chunks AS chunks
                    WHERE {" AND ".join(where)}
                )
                SELECT doc_id, chunk_id, masked_text, tokens, dist FROM cand ORDER BY dist LIMIT %s"""
            else:
                sql = """SELECT doc_id, chunk_id, masked_text, tokens, embedding <=> %s AS dist
                         FROM rag.chunks AS chunks ORDER BY dist LIMIT %s"""
            params.append(pool)
            cur.execute(sql, tuple(params))
            hits = cur.fetchall()
            log.debug("DB 조회: hit %d건 (pool=%d)", len(hits), pool)
            if not hits and (token_where or regions):   # 조건 때문에 0건이면 어느 조건 때문인지 가린다 (0건일 때만 실행)
                meta["empty_reason"] = _filter_reason(cur, token_where, token_params, regions,
                                                      scope_where, scope_params)   # CLR-05 / CLR-06
                if meta["empty_reason"] == "token":                                             # 식별자 불일치면
                    meta["empty_label"] = clarify.identifier_kinds(q_tokens)                    # 어떤 종류였는지 남긴다
            persons = _doc_persons(cur, sorted({h[0] for h in hits})) if wanted and not reg_id and (not dict_on or not person_tokens) else {}
            best = {}
            for doc_id, chunk_id, text, tokens, dist in hits:  # 문서별 가장 가까운 청크 하나
                if doc_id not in best:
                    best[doc_id] = {"doc_id": doc_id, "chunk_id": chunk_id, "masked_text": text,
                                    "tokens": tokens, "score": 1 - float(dist)}
            docs = list(best.values())
            if wanted and not reg_id and (not dict_on or not person_tokens):
                # 모순(3) 문서는 k개로 자르기 전에 뺀다. 남은 문서는 기존 순서(거리 → 재정렬) 그대로.
                kept = []
                for d in docs:
                    entries = [p for p in persons.get(d["doc_id"], [])
                               if not person_tokens or p["token"] in allowed]
                    d["role_grade"] = role_grade(entries, wanted, groups)
                    if d["role_grade"] == 3:
                        meta["excluded"] += 1
                    else:
                        kept.append(d)
                if docs and not kept and meta["excluded"]:   # 문서는 있었는데 역할이 달라 전부 빠짐
                    meta["empty_reason"] = "role"            # CLR-04
                docs = kept
            if not q_tokens and not reg_id and docs:          # 토큰 없는 주제 질문만 키워드 일치를 따진다 (토큰 질문은 토큰 필터가 근거)
                meta["keyword_miss"] = _keyword_miss(q_terms, docs[:k])   # CLR-07 문서 어디에도 질문 키워드가 없음
            docs = _apply_threshold(_apply_bm25(masked_q, docs[:k]))
            _expand_docs(cur, docs)                         # 순위가 정해진 뒤 LLM 입력을 문서 전체로 넓힌다 (DB 는 읽기만)
            log.info("검색 완료: 결과 %d건, empty_reason=%s", len(docs), meta.get("empty_reason") or "없음")
            return (masked_q, q_tokens, docs, meta) if with_meta else (masked_q, q_tokens, docs)
    finally:
        if own:
            conn.close()


# ---------------------------------------------------------------- LLM 입력: 청크 → 문서 전체

def _doc_context_chars():
    return int(config.env("DOC_CONTEXT_CHARS", "2000"))


def _pick_chunks(chunks, best_chunk_id, limit):
    """문서의 청크(chunk_idx 순서) 중 LLM에 넣을 것을 고른다.
    전체가 limit 자 이하면 전부. 넘으면 첫 청크(누구의 어떤 문서인지) + 가장 비슷한 청크 + 그 앞뒤 하나.
    chunks: [(chunk_id, masked_text, tokens), ...]  반환: [[이어지는 청크들], ...] (중간이 빠지면 묶음이 나뉜다)"""
    if sum(len(c[1]) for c in chunks) + len(chunks) - 1 <= limit:
        return [chunks]
    pos = next((i for i, c in enumerate(chunks) if c[0] == best_chunk_id), 0)
    keep = sorted({0, pos - 1, pos, pos + 1} & set(range(len(chunks))))
    groups = []
    for i in keep:
        if groups and i == prev + 1:
            groups[-1].append(chunks[i])
        else:
            groups.append([chunks[i]])
        prev = i
    return groups


def _expand_docs(cur, docs):
    """검색으로 고른 문서의 masked_text·tokens 를 '가장 비슷한 청크 하나'에서 '문서 전체'로 넓힌다.
    답이 같은 문서의 다른 청크에 있으면 LLM이 못 보던 문제(S12)를 막는다.
    rag.chunks 는 읽기만 하고, 넓힌 값은 이번 답변에서만 쓴다. 문서 권한은 문서 단위라 같은 문서의 청크는 읽어도 된다.
    문서가 DOC_CONTEXT_CHARS(기본 2000자)보다 길면 _pick_chunks 로 일부만 넣는다 (LLM 비용·상관없는 내용 제한)."""
    if not docs:
        return docs
    log.debug("문서 확장: %d건", len(docs))
    cur.execute("SELECT doc_id, chunk_id, masked_text, tokens FROM rag.chunks "
                "WHERE doc_id = ANY(%s) ORDER BY doc_id, chunk_idx", ([d["doc_id"] for d in docs],))
    by_doc = {}
    for doc_id, chunk_id, text, tokens in cur.fetchall():
        by_doc.setdefault(doc_id, []).append((chunk_id, text or "", list(tokens or [])))
    limit = _doc_context_chars()
    for d in docs:
        chunks = by_doc.get(d["doc_id"], [])
        if len(chunks) <= 1:                         # 한 청크짜리 문서는 그대로
            continue
        groups = _pick_chunks(chunks, d["chunk_id"], limit)
        d["masked_text"] = DOC_GAP.join("\n".join(c[1] for c in g) for g in groups)   # 청크는 줄 단위로 잘렸으므로 \n 으로 이으면 원문 모양
        d["tokens"] = list(dict.fromkeys(t for g in groups for c in g for t in c[2]))   # LLM이 보는 토큰 (X01·지어낸 토큰 검사 기준)
    return docs


# ---------------------------------------------------------------- 재질문(CLR) 원인 진단 (starter/clarify.py)

REGION_SQL = """EXISTS (
                        SELECT 1 FROM rag.chunks AS region
                        WHERE region.doc_id = chunks.doc_id AND region.regions @> %s::text[]
                    )"""   # 지역 조건 (검색과 진단이 같은 SQL 을 쓴다)


def _narrow_candidates(cur, candidates, q_tokens, regions, roles, meta, scope=None, tails=()):
    """CLR-02 보충 질문: 이름 말고 다른 조건(전화번호·주소 등 토큰, 지역)이 있으면 그 조건을 만족하는
    문서에 나오는 후보만 남긴다. 한 명으로 좁혀지면 그 사람의 청크만 검색하고 되묻지 않는다.

    다른 조건이 없으면 아무것도 하지 않는다 (상위 k개 문서만 보고 좁히면 다른 사람을 고를 수 있으므로
    반드시 '조건을 만족하는 모든 문서' 기준으로 센다).

    문서 기준으로 좁혀도 여러 명이면(한 문서에 동명이인이 같이 나오는 경우), 질문의 식별자 토큰을 모두
    자기 단서(look_up.clues)로 가진 후보가 딱 한 명일 때만 그 사람으로 좁힌다. 단서 귀속은 적재 때
    '같은 줄에 이름이 하나뿐'처럼 확실한 경우에만 하므로, 애매하면 단서가 없어 예전처럼 되묻는다.
    tails: 질문의 전화번호 끝자리 토큰 (clarify.mask_phone_tail). 문서 본문에는 없으므로 사람 단서로만 비교한다."""
    others = [t for t in q_tokens if not t.startswith("<PERSON_")]   # 이름이 아닌 식별자 토큰 (문서 본문에도 있는 토큰)
    ident = others + [t for t in tails if t not in others]   # 사람 단서와 비교할 식별자 (끝자리 토큰은 사람 단서에만 있음)
    if not ident and not regions:                   # 좁힐 조건이 없으면
        return                                      # 그대로 되묻는다
    cond, params = [], []                           # 같은 문서 안에 있어야 할 조건들
    for t in others:                                # 식별자: 같은 문서의 어느 청크에든 있으면 통과 (검색과 같은 기준)
        cond.append("""EXISTS (SELECT 1 FROM rag.chunks AS matched
                       WHERE matched.doc_id = chunks.doc_id AND matched.tokens @> %s::text[])""")
        params.append([t])                          # 그 토큰
    if regions:                                     # 지역 조건 (검색과 같은 SQL)
        cond.append(REGION_SQL)
        params.append(regions)
    if scope is not None:                           # 권한 범위 안의 문서만
        cond.append(SCOPE_SQL)
        params.append(list(scope))
    still = False                                   # 좁힌 뒤에도 여러 명인 이름이 남았는지
    for token, chunks in list(candidates.items()):  # 이름 토큰마다
        if meta["person_candidates"].get(token, 0) <= 1:   # 이미 한 명이면
            continue                                # 건드리지 않음
        cur.execute(f"""SELECT DISTINCT COALESCE(l.reg_id, l.person_id), l.chunk_id, l.clues
            FROM rag.look_up AS l JOIN rag.chunks AS chunks ON chunks.chunk_id = l.chunk_id
            WHERE l.token = %s AND (%s::text[] = '{{}}' OR l.role = ANY(%s::text[]){_UNKNOWN_ROLE_SQL().replace('role', 'l.role')})
              AND {' AND '.join(cond) or 'TRUE'}""", (token, list(roles), list(roles), *params))   # 조건을 만족하는 문서의 후보만
                                                    # (끝자리만 있는 질문은 문서 조건이 없으므로 TRUE: 사람 단서로만 좁힘)
        rows = cur.fetchall()                       # (후보, 청크, 그 후보의 식별자 토큰)
        ids = {r[0] for r in rows}                  # 남은 후보
        only_tail = not others and not regions      # 끝자리만 있어 문서 조건이 없었는지 (그러면 사람 단서로만 판단)
        if ident and (len(ids) > 1 or only_tail):   # 같은 문서에 같은 이름이 여럿 남았거나 끝자리만 있으면
            own = {r[0] for r in rows if set(ident) <= set(r[2] or ())}   # 질문의 식별자를 모두 '자기 단서'로 가진 후보만
            if len(own) == 1:                       # 그런 후보가 딱 한 명일 때만 좁힌다
                rows = [r for r in rows if r[0] in own]   # 그 사람의 행만 남김
                ids = own                           # 남은 후보 = 그 한 명
            elif only_tail:                         # 끝자리만으로는 0명·여러 명이면
                ids = own                           # 좁히지 않고 예전처럼 되묻기
        if len(ids) == 1:                           # 한 명으로 좁혀지면
            candidates[token] = sorted({r[1] for r in rows})   # 그 사람의 청크만 검색
            meta["person_candidates"][token] = 1    # 후보 수 갱신
            if token in meta.get("person_split", ()):   # 한 명이면 '여러 명일 수 있음' 안내도 필요 없다
                meta["person_split"].remove(token)
        elif token in meta.get("person_ask_tokens", ()):   # 되묻기 판정이 난 이름만
            still = True                            # 0명이거나 여전히 여러 명 → 되묻기 유지
        # 되묻기 판정이 아닌 이름(person_split)은 좁히지 못해도 그대로 답한다 (후보도 그대로)
    meta["ask_person"] = still                      # 모두 한 명으로 좁혀졌으면 되묻지 않는다
    log.debug("후보 좁히기: ask_person=%s", still)


def _name_reason(cur, tokens, roles, scope=None):
    """후보 0명인 이름이 '아예 없는 이름'(person)인지 '역할만 안 맞는 이름'(role)인지 가린다."""
    if not roles:                                   # 역할 조건이 없었으면
        return "person"                             # 이름 자체가 없음 (CLR-03)
    scope_sql, scope_params = _scope_chunk_sql(scope)
    cur.execute("SELECT 1 FROM rag.look_up WHERE token = ANY(%s::text[])" + scope_sql + " LIMIT 1",
                (list(tokens), *scope_params))   # 역할 빼고 이름만 조회 (권한 범위 안에서)
    return "role" if cur.fetchone() else "person"   # 이름은 있으면 역할 불일치 (CLR-04)


def _count_docs(cur, where, params):
    """조건을 만족하는 문서가 하나라도 있는지 (원인 진단용, 개수만 본다)."""
    sql = f"SELECT 1 FROM rag.chunks AS chunks WHERE {' AND '.join(where)} LIMIT 1"   # 하나만 확인
    cur.execute(sql, tuple(params))                 # 조건 값 바인딩
    return cur.fetchone() is not None               # 있으면 True


def _filter_reason(cur, token_where, token_params, regions, scope_where=(), scope_params=()):
    """토큰·지역 조건을 함께 걸어 0건일 때 원인을 가린다: region(CLR-05) / token(CLR-06)."""
    if token_where and regions:                     # 둘 다 걸려 있으면
        return "region" if _count_docs(cur, [*scope_where, *token_where], [*scope_params, *token_params]) else "token"   # 지역을 빼서 생기면 지역 탓
    return "region" if regions else "token"         # 하나만 걸려 있으면 그 조건 탓


def _keyword_miss(q_terms, docs):
    """질문의 의미 있는 키워드가 찾은 문서 어디에도 없으면 True (CLR-07).

    지역 이름(서울특별시·강서구)과 역할 말(고객·직원)은 뺀다: 지역은 지역 필터가, 역할은 역할 필터가 이미 확인했고,
    문서 본문의 주소는 <ADDRESS_…> 토큰이라 지역 이름이 글자로 남아 있지 않기 때문 (넣으면 맞는 문서도 '불일치'로 판정).
    벡터 유사도가 충분히 높으면 키워드 불일치를 무시한다 (KEYWORD_MISS_THRESHOLD, 기본 0.35)."""
    terms = clarify.condition_free_terms(q_terms)   # 막연한 말·지역 이름·역할 말을 뺀 키워드
    if not terms:                                   # 볼 키워드가 없으면 판단하지 않는다
        return False                                # (CLR-08 이 따로 처리)
    threshold = float(config.env("KEYWORD_MISS_THRESHOLD", "0.35"))
    if docs and docs[0].get("score", 0) >= threshold:
        return False
    return not any(terms & extract_terms(d["masked_text"]) for d in docs)   # 한 문서라도 겹치면 False


# ---------------------------------------------------------------- BM25 하이브리드 + 상위 문서 재정렬


def _score_ratio():
    """1등 대비 최소 비율. 이 비율 미만인 문서는 반환하지 않는다."""
    return float(config.env("SCORE_RATIO", "0.7"))


def _apply_threshold(docs):
    """상대 임계값: 1등 점수 × SCORE_RATIO 미만인 문서를 제거한다."""
    ratio = _score_ratio()
    if ratio <= 0 or len(docs) <= 1:
        return docs
    cutoff = docs[0]["score"] * ratio
    return [d for d in docs if d["score"] >= cutoff]


def _bm25_weight():
    return float(config.env("BM25_WEIGHT", "0.3"))


def _bm25_cutoff_on():
    return (config.env("BM25_CUTOFF", "on") or "on").strip().lower() == "on"


def _bm25_min_keep():
    return int(config.env("BM25_MIN_KEEP", "5"))


def _apply_bm25(masked_q, docs):
    """BM25 점수를 임베딩 점수에 합산하고, 키워드가 있으면 BM25=0 문서를 뺀다.

    BM25_WEIGHT=0 이면 BM25를 끄고 기존 rerank_top 으로 돌아간다.
    """
    weight = _bm25_weight()
    if weight <= 0 or len(docs) <= 1:
        return rerank_top(masked_q, docs)
    q_terms = extract_terms(masked_q)
    if not has_keywords(q_terms):
        return rerank_top(masked_q, docs)
    scores = bm25_scores(q_terms, docs)
    max_bm25 = max(scores.values()) if scores else 0
    if max_bm25 > 0:
        log.debug("BM25 가산 적용: weight=%.2f, max_bm25=%.3f", weight, max_bm25)
        for d in docs:
            d["bm25"] = scores.get(d["doc_id"], 0)
            d["score"] = d["score"] + weight * d["bm25"] / max_bm25
    if _bm25_cutoff_on() and max_bm25 > 0:
        kept = [d for d in docs if scores.get(d["doc_id"], 0) > 0]
        min_keep = _bm25_min_keep()
        if len(kept) >= min_keep:
            docs = kept
    return sorted(docs, key=lambda d: -d["score"])


def rerank_top(masked_q, docs):
    """상위 RERANK_TOP(기본 5)개 문서만 '의미 점수 + 가중치 × 질문 단어 겹침'으로 다시 줄 세운다.

    BM25가 활성화되어 있으면 키워드 가산이 겹치므로 건너뛴다.
    holdout 재현 실험(bge-m3, AND): Hit@1 .852 → .898, MRR .904 → .934, 다른 지표 변화 없음.
    RERANK_TOP=0 이면 끈다.
    """
    if _bm25_weight() > 0:
        return docs
    top = int(config.env("RERANK_TOP", "5"))
    weight = float(config.env("RERANK_WEIGHT", "0.2"))
    if top <= 1 or len(docs) <= 1 or weight <= 0:
        return docs
    q_terms = extract_terms(masked_q)
    if not q_terms:
        return docs
    head, tail = docs[:top], docs[top:]
    overlap = {d["doc_id"]: len(q_terms & extract_terms(d["masked_text"])) / len(q_terms) for d in head}
    best = max(overlap.values()) or 1.0
    for d in head:
        d["score"] = d["score"] + weight * overlap[d["doc_id"]] / best
    return sorted(head, key=lambda d: -d["score"]) + tail


def _search_boost(cur, vec, q_tokens, k, scope=None):
    weight = float(config.env("TOKEN_WEIGHT", "1.0"))
    sw = "" if scope is None else " AND doc_id = ANY(%s::text[])"
    sp = () if scope is None else (list(scope),)
    cur.execute(
        f"""(SELECT doc_id, chunk_id, masked_text, tokens, embedding <=> %s AS dist
              FROM rag.chunks WHERE TRUE{sw} ORDER BY dist LIMIT %s)
           UNION
           (SELECT doc_id, chunk_id, masked_text, tokens, dist FROM (
              SELECT doc_id, chunk_id, masked_text, tokens, embedding <=> %s AS dist
              FROM rag.chunks WHERE tokens && %s::text[]{sw} OFFSET 0) AS tok
            ORDER BY dist LIMIT %s)""",
        (vec, *sp, k * 3, vec, q_tokens, *sp, TOKEN_POOL))
    hits = cur.fetchall()
    doc_ids = sorted({h[0] for h in hits})
    cur.execute(
        """SELECT doc_id, array_agg(DISTINCT t) FROM rag.chunks, unnest(tokens) AS t
           WHERE doc_id = ANY(%s) AND t = ANY(%s::text[]) GROUP BY doc_id""",
        (doc_ids, q_tokens))
    doc_hits = {doc_id: set(tokens) for doc_id, tokens in cur.fetchall()}  # 문서 단위 토큰 일치
    q_set = set(q_tokens)
    best = {}
    for doc_id, chunk_id, text, tokens, dist in hits:
        overlap = len(q_set & doc_hits.get(doc_id, set())) / len(q_set)
        score = (1 - float(dist)) + weight * overlap
        if doc_id not in best or score > best[doc_id]["score"]:
            best[doc_id] = {"doc_id": doc_id, "chunk_id": chunk_id, "masked_text": text,
                            "tokens": tokens, "score": score}
    result = sorted(best.values(), key=lambda d: -d["score"])[:k]
    log.debug("boost 검색: 후보 %d건 → 상위 %d건", len(best), len(result))
    return result


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("query")
    ap.add_argument("-k", type=int, default=5)
    ap.add_argument("--reg-id", help="선택한 확정 인물의 전체 문서 검색 (이름·역할 조건 검색과 구분)")
    a = ap.parse_args()
    masked_q, q_tokens, docs, meta = search(a.query, a.k, with_meta=True, reg_id=a.reg_id)
    print(f"질의(가명처리): {masked_q}\n질의 토큰: {q_tokens or '없음'}")
    print(f"지역 조건: {meta['regions'] or '없음'}  역할 조건: {meta['roles'] or '없음'}  "
          f"역할이 달라 제외: {meta['excluded']}건  인물 후보 수: {meta['person_candidates'] or '없음'}\n")
    if meta.get("ask_person"):
        print("조건에 맞는 문서는 찾았지만 동일인 여부가 불분명한 후보가 여러 명입니다. 답변하려면 추가 단서가 필요합니다.")
    elif meta.get("person_split"):
        print(f"후보가 여러 조각이지만 되묻지 않고 답합니다 (같은 이름이 여러 명일 수 있음): {meta['person_split']}")
    if meta["ask_region"]:
        print(f"어느 지역의 {meta['ask_region']}인가요? 시·도를 함께 알려 주세요.")
    print(f"재질문 꼬리표: 막연한 질문={meta['too_vague']}  0건 원인={meta['empty_reason'] or '없음'}"   # CLR 판정 확인용
          f"  식별자 종류={meta['empty_label'] or '없음'}  키워드 불일치={meta['keyword_miss']}\n")       # (starter/clarify.py)
    for i, d in enumerate(docs, 1):
        grade = f"  역할등급={d['role_grade']}" if "role_grade" in d else ""
        print(f"{i}. {d['doc_id']}  score={d['score']:.3f}{grade}  tokens={d['tokens'][:4]}")
        print("   " + d["masked_text"][:120].replace("\n", " ") + " …")


if __name__ == "__main__":
    main()
