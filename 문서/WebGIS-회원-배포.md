# 대피지도 회원·게시판 운영

회원가입, 로그인, 로그아웃, 제목 검색, 10개 단위 목록, 글 읽기·쓰기·수정·삭제를 지도에서 이용한다. 게시글과 닉네임은 공개된다. 연락처, 주민등록번호, 위치 같은 개인 정보를 게시하지 않는다.

| 실행 환경 | 회원 인증 | 게시글 보관 | 연결 조건 |
| --- | --- | --- | --- |
| Windows 전용 실행 | Spring Security 아이디·비밀번호, 세션 쿠키 | 로컬 PostgreSQL의 `atlas_spring.tb_post` | 아래 시작 스크립트 |
| GitHub Pages | Supabase Auth 이메일·비밀번호 | Supabase의 `atlas_board.posts` | 마이그레이션 적용, 공개 키 설정과 조회 검증 |
| 공개 설정이 비어 있는 빌드 | 회원 메뉴 숨김 | 원격 요청 없음 | 지도·분석·시뮬레이션·WMTS 제공 |

계정과 게시글은 두 저장소 사이에서 동기화되지 않는다. 과거 DB의 회원, 비밀번호, 게시글도 자동으로 옮기지 않는다. 공개 서버 장애 시 로그인 정보를 다른 서버로 전달하지 않는다.

## Windows에서 바로 사용하기

PostgreSQL 17 실행 파일, JDK 17, Node.js 24, PowerShell 7을 사용한다. 저장소 루트에서 실행한다.

```powershell
pwsh -NoProfile -File .\backend\gisgraduation_version2_backend\Start-Atlas.ps1
```

첫 실행에서 테스트와 빌드를 마친 뒤 [회원가입](http://127.0.0.1:8092/#signup), [로그인](http://127.0.0.1:8092/#login), [지역 게시판](http://127.0.0.1:8092/#board)으로 들어간다. PC 안에서만 접속할 수 있다. 아이디는 영문, 숫자, 점, 밑줄, 하이픈을 조합한 4~20자이고 새 비밀번호는 10자 이상 72바이트 이하다. 로컬 가입은 종전 회원 스키마의 성별과 생년월일을 사용한다. 공개 Supabase 가입에는 두 항목을 받지 않는다.

종료할 때는 실행 창에서 Ctrl+C를 누르거나 다른 PowerShell에서 다음 명령을 실행한다. 다시 시작할 때 기존 데이터를 재사용한다. 소스 변경 후에는 시작 명령 뒤에 `-Rebuild`를 붙인다. PostgreSQL과 JDK 경로는 `-PostgresBin`과 `-JavaHome`으로 지정할 수 있다.

```powershell
pwsh -NoProfile -File .\backend\gisgraduation_version2_backend\Stop-Atlas.ps1
```

- 전용 DB는 루프백 55487번 포트를 쓰고 앱은 8092번을 쓴다. 이미 사용 중이면 시작을 중단한다. 다른 서비스, Windows 시작 설정과 방화벽은 변경하지 않는다.
- 백엔드의 `private/community`에 DB 데이터와 Windows DPAPI로 보호한 소유자·앱 접속 정보를 둔다. 해당 Windows 계정으로 실행한다. 폴더를 커밋하거나 웹에 노출하지 않는다. 실제 데이터가 생기면 다른 PC로 이전하기 전에 별도 보호 저장소로 PostgreSQL 논리 백업을 만들고 복원을 검증한다.
- 로컬 앱은 `atlas_member_api`로만 연결한다. 소유자는 설치에 사용한다. 게시물 변경에는 로그인과 CSRF 토큰이 필요하다. 화면에는 회원 번호로 작성자를 표시한다. 외부 공개용 배포에는 HTTPS와 보안 쿠키가 필요하다.
- 기존 Compose에서 별도로 연결할 경우 기본 스키마는 `public`이다. 신규 Spring DB에는 [community.sql](../backend/gisgraduation_version2_backend/src/main/resources/schema/community.sql)과 [시작 스크립트](../backend/gisgraduation_version2_backend/Start-Atlas.ps1)의 제한 권한을 적용하고 `APP_DB_SCHEMA=atlas_spring`을 설정한다. 이 스키마는 회원과 게시판 전용이다. 기존 PostGIS 공간 테이블이나 재난 알림 API를 설치하지 않는다.

## 공개판에서 Supabase 사용하기

운영 대상은 서울 리전의 [shelter-atlas](https://supabase.com/dashboard/project/ftmeorpmpdjklymzvnha)이다. 기존 geo-workbench와 회원, 공간 테이블, 인증 설정을 공유하지 않는다. [회원가입](https://jsb3182.github.io/gis3dproject_version2_nsu_graduation/#signup), [로그인](https://jsb3182.github.io/gis3dproject_version2_nsu_graduation/#login), [지역 게시판](https://jsb3182.github.io/gis3dproject_version2_nsu_graduation/#board)은 새 탭에서 바로 열 수 있다.

1. 운영 DB에는 이미 적용한 SQL을 다시 실행하지 않는다. 새 전용 프로젝트를 복원할 때는 빈 대상과 백업을 확인하고 [게시판](../db/migrations/2026122201_atlas_board.sql), [가입 검사와 권한](../db/migrations/2026122301_atlas_username.sql), [이메일 및 닉네임 검사](../db/migrations/2026122302_atlas_verified_email.sql) 순으로 한 번씩 적용한다. 두 번째 파일은 중간 단계다. 세 번째까지 적용한 후 [설정](../supabase/config.toml)의 가입 전 검사 함수를 연결하고 메일 확인을 유지한다.
2. Data API에 `public` 함수가 제공되는지 확인한다. `atlas_board`는 노출 스키마에 추가하지 않는다. [행 수준 보안](https://supabase.com/docs/guides/database/postgres/row-level-security)이 글 작성, 본인 수정·삭제를 제어한다. 조회 함수는 작성자 이메일·UUID를 응답에 담지 않는다. 닉네임은 글 작성 당시의 표시명이며 본인 인증 수단으로 사용하지 않는다.
3. Authentication에서 이메일 가입과 [Redirect URLs](https://supabase.com/docs/guides/auth/redirect-urls)를 확인한다. 기존 앱의 설정을 보존하고 `https://jsb3182.github.io/gis3dproject_version2_nsu_graduation/`을 정확히 추가한다. 확인 메일에서 인증한 뒤 다시 로그인한다. 비밀번호는 최소 10자이며 공개 닉네임은 1~20자다. [기본 메일 서비스](https://supabase.com/docs/guides/auth/auth-smtp)는 프로젝트 팀 주소로만 발송한다. 외부 가입에 이메일 인증을 사용하려면 별도 SMTP를 구성하고 발신 주소와 허용량을 확인한다. 외부 수신 검증 후 아래 절차에 따라 발송 제한 안내를 갱신한다.
4. GitHub 저장소의 Settings → Secrets and variables → Actions → Variables에서 아래 두 **저장소 변수**를 설정한다. 두 값은 브라우저에서도 공개된다. 관리자 키, `service_role`, DB 접속 비밀번호, JWT 서명 키는 등록하지 않는다.

| 저장소 변수 | 허용 값 |
| --- | --- |
| `ATLAS_SUPABASE_URL` | `https://<프로젝트 참조 ID>.supabase.co` 형식의 프로젝트 주소, 마지막 슬래시 제외 |
| `ATLAS_SUPABASE_PUBLISHABLE_KEY` | 같은 프로젝트의 `sb_publishable_`로 시작하는 공개 키 |

5. 브이월드 배경지도는 [지도 운영 가이드](WebGIS-배포-운영.md)의 별도 설정을 따른다. 변수 변경만으로는 기존 사이트가 바뀌지 않는다. `codex/atlas-release`에서 [Pages 워크플로](../.github/workflows/atlas-pages.yml)를 다시 실행하거나 프론트 변경을 푸시한다. 배포 전 비회원 권한으로 `atlas_feed`를 호출한다. 값이 한쪽만 있거나 조회에 실패하면 새 배포가 중단된다. 두 값을 모두 비우고 재빌드하면 게시판 메뉴를 숨기고 기존 원격 데이터는 유지한다.
6. 배포 후 `#signup`에서 가입하고 `#login`으로 로그인한 다음 `#board`에서 테스트 글을 등록한다. 다른 브라우저에서 조회하고 타인의 수정·삭제 버튼이 없는지 확인한다. 작성자 창에서 수정·삭제 후 로그아웃을 확인한다. 세션은 브라우저 탭의 `sessionStorage`에 보관한다.

[Supabase 무료 요금제](https://supabase.com/pricing)는 비활성 1주 후 프로젝트가 일시 중지될 수 있다. 공개 지도와 [WMTS 타일](../python/README.md)은 Pages에서 제공하므로 회원 서버의 가동 상태와 별도로 사용할 수 있다.

## 무료 SMTP 연결

[Supabase 기본 SMTP](https://supabase.com/docs/guides/auth/auth-smtp)는 팀 외부 주소로 보낼 수 없다. 공개판에는 이메일 확인을 유지한다. 아래 설정 도구를 실행하기 전에는 외부 발송이 활성화되지 않는다.

1. [Brevo](https://app.brevo.com/)에서 무료 계정의 본인 확인과 [발신자 인증](https://help.brevo.com/hc/en-us/articles/208836149-Create-a-new-sender-From-name-and-From-email)을 마친다. 트랜잭션 메일 발송이 가능한 계정인지 확인한다. [무료 한도](https://help.brevo.com/hc/en-us/articles/208580669-FAQs-What-are-the-limits-of-the-Free-plan)는 계정 전체 하루 300건이다. 별도 서비스와 같은 계정을 쓰면 한도를 공유한다.
2. [SMTP 설정](https://help.brevo.com/hc/en-us/articles/7924908994450-Send-transactional-emails-using-Brevo-SMTP)에서 로그인과 대피지도 전용 SMTP 키를 준비한다. 발신자 주소, SMTP 로그인, SMTP 키는 서로 구분한다. API 키는 사용할 수 없다. 인증 메일의 링크 추적은 끈다.
3. 저장소 루트의 Windows x64 PowerShell 7.2 이상에서 실행한다. 프로젝트 로그인은 본인 브라우저에서 처리한다. 발신자와 키는 로컬 프롬프트에만 입력한다. 메신저, 저장소, GitHub 변수나 프론트 파일에 저장하지 않는다.

```powershell
pwsh -NoProfile -File .\supabase\Set-AtlasSmtp.ps1 -Apply
```

| 입력 단계 | 확인할 화면 | 입력할 값 |
| --- | --- | --- |
| 1/4 | 이번 실행에서 열린 Supabase 인증 창 | CLI가 요청할 때만 새 인증 코드를 콘솔에 입력한다. |
| 2/4 | Brevo 발신자 목록 | 인증된 발신자 이메일 |
| 3/4 | [Brevo SMTP 설정](https://app.brevo.com/settings/keys/smtp) | SMTP 로그인 이메일 |
| 4/4 | 같은 설정의 SMTP 키 발급 화면 | 대피지도 전용 SMTP 키 |

Brevo 입력 단계에서 빈칸으로 Enter를 누르면 원격 적용을 취소한다. 문의할 때는 단계 번호만 공유한다. [Brevo 키 관리 안내](https://help.brevo.com/hc/en-us/articles/7959631848850-Create-and-manage-your-SMTP-keys)에 따르면 표준 키는 64자, 짧은 키는 15자다. 길이로 발급처나 유효성을 판단할 수 없다. 출처를 모르는 값은 입력하지 않는다. 공유된 값이 실제 SMTP 키로 확인되면 해당 키를 교체하고 기존 키를 폐기한다.

[적용 스크립트](../supabase/Set-AtlasSmtp.ps1)는 공식 CLI로 프로젝트 이름·ID·조직·리전을 대조한다. `-Apply`를 빼면 로그인된 상태에서 대상만 확인한다. [별도 설정](../supabase/smtp/supabase/config.toml)은 `smtp-relay.brevo.com`의 587번 포트와 시간당 10건 한도만 지정한다. SMTP 키는 CLI 자식 프로세스의 환경으로 전달한다. 이 작업에서 새로 로그인한 연결은 종료한다. [공식 설정 관리 문서](https://supabase.com/docs/guides/local-development/config-as-code)에 따라 일반 배포 설정과 분리했다.

### 실제 메일 수신 검증

- [대피지도 SMTP](https://supabase.com/dashboard/project/ftmeorpmpdjklymzvnha/auth/smtp)와 [Brevo SMTP](https://app.brevo.com/settings/keys/smtp)의 발신자와 메일 발송 자격을 먼저 확인한다. Pages는 이메일 가입 허용과 인증 필수 설정을 읽기 전용으로 검사한다. 이 검사로는 외부 메일의 도착 여부를 알 수 없다.
- Windows에서 공개 앱과 같은 회원 API를 사용하려면 GitHub CLI에서 저장소 변수 조회가 가능한 상태로 아래 [운영 점검](../supabase/Test-AtlasMember.ps1)을 실행한다. Node.js 의존성은 프론트 폴더의 잠금 파일에 맞춰 설치한다. 실제 계정이 생성되고 공개 글 하나가 잠시 표시되므로 본인 소유의 새 테스트 주소만 사용한다.

```powershell
pwsh -NoProfile -File .\supabase\Test-AtlasMember.ps1
```

  1. 진행에 동의하면 `가입`을 입력한다. 이메일과 새 비밀번호는 로컬 입력창에만 넣는다. 운영 서버와 GitHub 저장소를 고정하고 공개 키로만 접속한다.
  2. 본인 메일함에서 링크를 열고 대피지도로 돌아왔는지 확인한 뒤 콘솔에 `인증완료`를 입력한다. 인증 코드나 링크를 붙여넣지 않는다. 메일이 오지 않으면 중단하고 발송 로그를 확인한다.
  3. 확인 전 로그인 거부, 확인 후 로그인, 작성자 등록·수정·삭제, 비회원 조회, 로그아웃을 검사한다. 중간에 실패해도 생성 요청에서 받은 글 ID만 정리한다. 정리 실패 시 계정으로 로그인해 남은 점검 글을 확인한다. 회원 계정은 유지한다. GitHub Actions에서는 이 운영 명령을 실행하지 않는다.

공개 화면에서 직접 확인할 경우 다음 절차를 따른다.

- 프로젝트 팀에 속하지 않는 본인 소유의 새 주소로 공개판에서 가입한다. 인증 전 로그인이 거부되는지, 메일함에 올바른 발신자와 링크가 나타나는지 확인한다. 메일이 도착하지 않으면 스팸함, 공급자 트랜잭션 로그, Supabase Auth 로그를 확인한다. 메일이나 인증 링크를 다른 사람에게 전달하지 않는다.
- 재발송이 필요하면 로그인 화면에서 가입한 주소를 입력하고 **인증 메일 다시 받기**를 선택한다. 최신 링크를 열어 대피지도에 돌아온 뒤 비밀번호로 로그인한다. 로그아웃 전 테스트 글을 등록하고 다른 창에서 조회한 다음 작성자 창에서 수정·삭제한다.
- 검증을 마치면 저장소 변수 `ATLAS_EMAIL_DELIVERY`를 `verified`로 설정하고 작업 브랜치의 Pages 배포를 실행한다. 이 값은 화면 안내만 바꾼다. 외부 발송을 중단할 때는 변수를 비우고 재배포한다. [전용 프로젝트](https://supabase.com/dashboard/project/ftmeorpmpdjklymzvnha)의 Authentication 설정에서 사용자 지정 SMTP를 해제하고 제공업체에서 해당 키만 폐기한다. 이메일 확인은 유지한다.
- [자동 검사](../.github/workflows/atlas-auth.yml)는 일회성 로컬 Supabase와 Mailpit에서 실제 SMTP 수신, 인증 전 로그인 거부, 재전송, 링크 인증, 로그인과 게시판 동작을 확인한다. [8단계 통과 기록](https://github.com/jsb3182/gis3dproject_version2_nsu_graduation/actions/runs/51338158082)과 별개로 외부 수신 여부는 위 단계에서 확인한다.

## 검사와 장애 대응

- [회원·게시판 CI](../.github/workflows/atlas-community.yml)는 Java 17의 Spring 세션·CSRF·작성자 검사와 임시 PostgreSQL 권한 검사를 실행한다. [권한 테스트 SQL](../db/tests/atlas_board.sql)은 빈 로컬 `atlas_rls_test`에서만 실행한다. 모의 역할과 인증 테이블을 만들므로 실제 Supabase에 실행하지 않는다.
- 프론트의 `npm test`로 API 요청과 배포 설정을 확인한다. 연결 실패 시 이전 성공 배포를 유지하고 SQL 적용 여부, 프로젝트 주소와 공개 키의 조합, 메일 및 인증 설정을 확인한다. 세션 쿠키, 토큰과 비밀번호를 로그에 남기지 않는다.
- [지도 운영 및 복구](WebGIS-배포-운영.md)와 [공간 레이어 갱신](../python/README.md)을 함께 참고한다.
