# HTTPS·DB 연결 암호화 적용 (사설 CA)

앱 서버(EC2 A)와 DB 서버(EC2 B)에 팀 사설 CA로 발급한 인증서를 적용한다.
적용 후에는 **브라우저 ↔ 앱**(로그인 비밀번호, 세션 쿠키, Lv2 복원 실명)과 **앱 ↔ DB**(토큰 매핑 조회)가 모두 TLS로 암호화된다.

```
시연 노트북 ──HTTPS(8443)──▶ EC2 A 앱(uvicorn) ──TLS(5432, verify-full)──▶ EC2 B DB(Postgres)
  ca.crt 신뢰                  app.key / app.crt / ca.crt                 db.key / db.crt
```

| 파일 | 둘 곳 | 비고 |
|---|---|---|
| `ca.key` | 인증서를 만든 PC 한 대 | **서버·Git·메신저에 올리지 않는다.** 잃어버리면 CA부터 다시 만들고 노트북에도 다시 설치 |
| `ca.crt` | 시연 노트북(신뢰 등록), 앱 서버 `certs/` | 공개돼도 되는 파일 |
| `app.key`, `app.crt` | 앱 서버 `certs/` | |
| `db.key`, `db.crt` | DB 서버 `certs/` | `db.key`는 소유자 999(컨테이너 postgres) |

`certs/`와 `*.key`는 `.gitignore`에 있다.

## 0. 먼저 확인할 주소 두 개

- **앱 서버 주소**: 시연 노트북 브라우저에 입력할 주소. 공인 IP(또는 탄력적 IP, 도메인).
  인스턴스를 껐다 켜면 바뀌는 공인 IP라면 탄력적 IP를 붙이고 그 IP로 만든다(주소가 바뀌면 인증서를 다시 발급해야 함).
- **DB 서버 주소**: 앱 서버 `.env`의 `DB_HOST`에 들어 있는 값 그대로. 보통 VPC 사설 IP(172.31.x.x).
  인증서에 적힌 주소와 `DB_HOST`가 다르면 `verify-full` 연결이 실패한다.

## 1. 인증서 만들기 (팀원 PC 한 대에서, 한 번)

```bash
# 레포 루트에서 (Windows는 Git Bash)
bash scripts/make_certs.sh <앱 서버 주소> <DB 서버 주소>
# 예) bash scripts/make_certs.sh 3.35.123.45 172.31.10.20
```

`certs/`에 `ca.*`, `app.*`, `db.*`가 생긴다. 다시 실행하면 CA는 그대로 두고 서버 인증서만 새로 발급한다(노트북에 다시 설치할 필요 없음).

## 2. 서버로 복사

```bash
# 앱 서버(A)
ssh -i <키.pem> ec2-user@<앱 서버> "mkdir -p ~/nlp_like_lion_chatbot_03/certs"
scp -i <키.pem> certs/app.key certs/app.crt certs/ca.crt ec2-user@<앱 서버>:~/nlp_like_lion_chatbot_03/certs/

# DB 서버(B)
ssh -i <키.pem> ec2-user@<DB 서버> "mkdir -p ~/nlp_like_lion_chatbot_03/certs"
scp -i <키.pem> certs/db.key certs/db.crt ec2-user@<DB 서버>:~/nlp_like_lion_chatbot_03/certs/
```

사용자 이름(`ec2-user`/`ubuntu`)과 레포 경로는 실제 서버에 맞춘다.

## 3. DB 서버(B): Postgres SSL 켜기

```bash
cd ~/nlp_like_lion_chatbot_03
git pull                                     # infra/compose.ssl.yaml 반영
sudo chown 999:999 certs/db.key certs/db.crt # 컨테이너 안 postgres 사용자
sudo chmod 600 certs/db.key
docker compose -p pii_starter --env-file .env -f infra/compose.yaml -f infra/compose.ssl.yaml up -d --wait
```

- SSL 설정은 DB 서버 전용 덮어쓰기 파일 `infra/compose.ssl.yaml`에만 있다. 로컬 개발 DB(`-f infra/compose.yaml`만)는 그대로 동작한다.
- `02_b_reset_db.sh`·`05_b_backup_db.sh`는 `certs/db.key`가 있으면 이 파일을 자동으로 붙인다.
- `up -d`가 설정이 바뀐 컨테이너만 다시 만든다. **데이터 볼륨은 그대로다. `down -v`는 쓰지 않는다**(적재 데이터·감사 로그 삭제).
- 컨테이너가 안 뜨면 `docker logs pii_rag_db`에서 `private key file ... has group or world access` → `chmod 600`, `could not load server certificate` → 파일 경로·소유자를 확인한다.
- 확인: `docker exec pii_rag_db psql -U admin -d pii_rag -c "SHOW ssl;"` → `on`

## 4. 앱 서버(A): HTTPS 켜기 + DB 연결 검증

`.env`에 추가:

```bash
HTTPS_ONLY=1                                               # 세션 쿠키에 Secure (http로는 쿠키를 보내지 않음)
PGSSLMODE=verify-full                                      # DB 연결을 TLS로, 인증서·주소까지 검증
PGSSLROOTCERT=/home/ec2-user/nlp_like_lion_chatbot_03/certs/ca.crt   # 절대 경로
```

`PGSSLMODE`·`PGSSLROOTCERT`는 libpq 표준 환경 변수라 `starter/config.py`가 `.env`를 읽을 때 그대로 적용된다(DB 코드 수정 없음).

```bash
bash 01_ab_deploy.sh          # certs/app.key 가 있으면 8443 HTTPS로 뜬다
bash 04_a_health_check.sh     # https + ca.crt 로 인증서까지 검증
```

DB 연결이 실제로 TLS인지 확인:

```bash
source .venv/bin/activate
python -c "from starter import db
with db.rag_conn() as c: print(c.execute('select ssl, version from pg_stat_ssl where pid=pg_backend_pid()').fetchone())"
# (True, 'TLSv1.3') 이면 성공
```

## 5. AWS 보안 그룹

| 서버 | 인바운드 | 변경 |
|---|---|---|
| 앱(A) | TCP 8443 | 시연 장소 IP(또는 0.0.0.0/0) 허용 **추가** |
| 앱(A) | TCP 8000 | **삭제** (평문 HTTP 차단) |
| DB(B) | TCP 5432 | 소스를 **앱 서버 보안 그룹**(또는 앱 서버 사설 IP/32)으로 좁힘. 0.0.0.0/0 이면 삭제 |

## 6. 시연 노트북에 CA 설치

`ca.crt`만 노트북에 복사한다.

- **Windows**: `ca.crt` 더블클릭 → 인증서 설치 → 로컬 컴퓨터 → "모든 인증서를 다음 저장소에 저장" → **신뢰할 수 있는 루트 인증 기관** → 마침. 크롬·엣지를 완전히 껐다 켠다.
- **macOS**: `ca.crt` 더블클릭 → 키체인 접근 "시스템"에 추가 → 인증서 더블클릭 → 신뢰 → "이 인증서 사용 시: **항상 신뢰**".
- Firefox는 자체 저장소를 쓰므로 설정 → 인증서 보기 → 인증 기관 → 가져오기.

브라우저에서 `https://<앱 서버 주소>:8443` → 주소창 자물쇠 → 인증서 발급자가 "NLP6 Team3 Private CA"인지 확인.
CA를 설치하지 않은 PC에서는 경고가 뜨는 것이 정상이다.

## 7. 되돌리기

- 앱: `certs/app.key`를 다른 이름으로 옮기고 `01_ab_deploy.sh` → 8000 HTTP. `.env`의 `HTTPS_ONLY=0`(안 바꾸면 http에서 로그인이 유지되지 않음).
- DB: 앱 `.env`의 `PGSSLMODE`를 먼저 지우고, DB 서버에서 `certs/db.key`를 옮긴 뒤 `-f infra/compose.yaml`만으로 `up -d`.

## 발표에서 말할 수 있는 것

- 브라우저 ↔ 앱, 앱 ↔ DB 두 구간 모두 TLS 1.3. DB 연결은 `verify-full`로 **서버 인증서와 주소까지 검증**(중간자 차단).
- 사설 CA는 금융사 내부망의 사내 인증서 체계와 같은 구조: CA 비밀키는 한 곳에만 두고, 서버에는 서버 키만 둔다.
- 세션 쿠키는 HttpOnly + Secure + SameSite=Lax.
