"""재검사 탐지기: Veil + 제외 규칙 (2026-11-30, experiments/recheck/eval_candidates cand_v4).

적재·질문 가명처리(split_v3)와 다른 모델로 다시 보기 위해 출력 재검사(starter/recheck.py)에서 쓴다.
- 탐지: Veil 단독 (split_v3 안에서는 일부 줄에서만 돌고, 이름은 KoELECTRA 동의·문맥 근거가 있어야 추가되지만 여기서는 제한 없음)
- 제외: split_v3 마지막 정리 단계를 그대로 재사용한다. 새로 찾는 규칙은 넣지 않고, 개인정보가 아닌 것만 빼거나 다듬는다.
    tidy_name                   이름 앞뒤 정리 (호칭·역할어·조사)
    drop_name_words             역할어·서식 항목명·경조사 용어, '*' 포함 이름
    drop_non_targets            성+직함만 있는 이름, 대표번호, 지점
    apply_exclusions            규칙 정의서 제외규칙 (가려진 값·공용메일·법인번호·법인계좌·우편번호·이니셜)
    drop_non_target_identifiers 거래·주문번호 등의 계좌/카드 오탐
    drop_admin_region_persons   지역 문맥의 행정구역 PERSON
- 쓰지 않는 것: 상품명 문맥 규칙(_name_context_non_person). '채윤호 카드 분실'·'탁유나 대출 한도'처럼
  이름 뒤에 상품 단어가 오면 상품명('도담 체크카드')으로 보고 지워서 뺐다. 대신 상품명 오탐('도담')이 남는다.
- 남는 오탐: 장례식장·병원·회사 이름 등 (Veil 약점, 해당 제외 규칙 없음).
"""
from detection.base import BaseDetector
from detection import extra_rules as v2
from detection.filters import drop_non_targets


class VeilExDetector(BaseDetector):
    name = "veil_ex"

    def __init__(self, veil=None):
        if veil is None:
            from detection.token_cls.veil import VeilDetector
            veil = VeilDetector()
        self.veil = veil

    def detect(self, text):
        spans = [v2.tidy_name(text, s) if s.label == "person" else s for s in self.veil.detect(text)]
        spans = v2.drop_name_words(spans)
        spans = drop_non_targets(text, spans)
        spans = v2.apply_exclusions(text, spans)
        spans = v2.drop_non_target_identifiers(text, spans)
        return v2.drop_admin_region_persons(text, spans)
