#!/usr/bin/env bash
# ──────────────────────────────────────────────
# 사설 CA와 서버 인증서 만들기 (앱 서버 HTTPS + DB 연결 암호화)
#
# 사용법 (EC2가 아니라 팀원 PC 한 대에서 한 번만 실행):
#   bash scripts/make_certs.sh <앱 서버 주소> <DB 서버 사설 IP>
#   예) bash scripts/make_certs.sh 3.35.123.45 172.31.10.20
#   예) bash scripts/make_certs.sh demo.example.com 172.31.10.20
#
# 결과: ./certs/ (레포 루트에서 실행하면 레포의 certs/, Git 제외)
#   ca.key      CA 비밀키 (도장 원본)  → 이 PC에만 보관. 서버·Git·메신저에 올리지 않음
#   ca.crt      CA 인증서             → 시연 노트북에 '신뢰' 등록, 앱 서버에 복사(DB 검증용)
#   app.key/crt 앱 서버 인증서        → 앱 서버(EC2 A)에 복사
#   db.key/crt  DB 서버 인증서        → DB 서버(EC2 B)에 복사
# ──────────────────────────────────────────────
set -euo pipefail

APP_ADDR="${1:?앱 서버 주소(공인 IP 또는 도메인)를 넣어 주세요}"
DB_ADDR="${2:?DB 서버 사설 IP를 넣어 주세요}"
OUT="certs"
DAYS_CA=730
DAYS_SERVER=397          # 브라우저가 받아 주는 서버 인증서 최대 기간

mkdir -p "$OUT"
cd "$OUT"
umask 077                # 새로 만드는 키 파일은 본인만 읽을 수 있게

# IP면 IP:, 아니면 DNS: 로 SAN을 적는다 (브라우저는 CN이 아니라 SAN만 본다)
san_of() {
    if [[ "$1" =~ ^[0-9]+\.[0-9]+\.[0-9]+\.[0-9]+$ ]]; then echo "IP:$1"; else echo "DNS:$1"; fi
}

# 1) CA (이미 있으면 다시 만들지 않는다 → 이미 설치한 노트북이 계속 믿을 수 있게)
if [[ ! -f ca.key ]]; then
    openssl req -x509 -newkey rsa:4096 -sha256 -nodes \
        -keyout ca.key -out ca.crt -days "$DAYS_CA" \
        -subj "/C=KR/O=NLP6-Team3/CN=NLP6 Team3 Private CA" \
        -addext "basicConstraints=critical,CA:TRUE,pathlen:0" \
        -addext "keyUsage=critical,keyCertSign,cRLSign"
    echo "CA 생성: certs/ca.crt"
else
    echo "기존 CA 사용: certs/ca.crt"
fi

# 2) 서버 인증서 발급 함수
issue() {
    local name="$1" addr="$2"
    local san
    san="$(san_of "$addr"),DNS:localhost,IP:127.0.0.1"
    openssl req -newkey rsa:2048 -nodes -keyout "$name.key" -out "$name.csr" \
        -subj "/C=KR/O=NLP6-Team3/CN=$addr"
    openssl x509 -req -in "$name.csr" -CA ca.crt -CAkey ca.key -CAcreateserial \
        -out "$name.crt" -days "$DAYS_SERVER" -sha256 \
        -extfile <(printf "subjectAltName=%s\nbasicConstraints=CA:FALSE\nkeyUsage=critical,digitalSignature,keyEncipherment\nextendedKeyUsage=serverAuth\n" "$san")
    rm -f "$name.csr"
    openssl verify -CAfile ca.crt "$name.crt"
    echo "$name 인증서 SAN: $san"
}

issue app "$APP_ADDR"
issue db  "$DB_ADDR"

chmod 644 ca.crt app.crt db.crt
chmod 600 ca.key app.key db.key
echo
echo "완료. 다음 파일만 서버로 보냅니다:"
echo "  앱 서버(A): app.key app.crt ca.crt"
echo "  DB 서버(B): db.key db.crt"
echo "  시연 노트북: ca.crt (신뢰할 수 있는 루트 인증 기관에 설치)"
echo "  ca.key 는 어디에도 보내지 않습니다."
