# 대피지도 회원·게시판 운영

회원가입, 로그인, 로그아웃, 제목 검색, 10개 단위 목록, 글 읽기·쓰기·수정·삭제를 지도에서 이용한다. 게시글과 닉네임은 공개된다. 연락처, 주민등록번호, 위치 같은 개인 정보를 게시하지 않는다.

| 실행 환경 | 회원 인증 | 게시글 보관 | 연결 조건 |
| --- | --- | --- | --- |
| Windows 전용 실행 | Spring Security 아이디·비밀번호, 세션 쿠키 | 로컬 PostgreSQL의 `atlas_spring.tb_post` | 아래 시작 스크립트 |
| Firebase Hosting 및 기존 GitHub Pages | Supabase Auth 이메일·비밀번호 | Supabase의 `atlas_board.posts` | 마이그레이션 적용, 공개 키 설정과 조회 검증 |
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

운영 대상은 서울 리전의 [shelter-atlas](https://supabase.com/dashboard/project/ftmeorpmpdjklymzvnha)이다. 기존 geo-workbench와 회원, 공간 테이블, 인증 설정을 공유하지 않는다. [회원가입](https://shelter-atlas-jsb3182.web.app/#signup), [로그인](https://shelter-atlas-jsb3182.web.app/#login), [지역 게시판](https://shelter-atlas-jsb3182.web.app/#board)은 새 탭에서 바로 열 수 있다.

1. 운영 DB에는 이미 적용한 SQL을 다시 실행하지 않는다. 새 전용 프로젝트를 복원할 때는 빈 대상과 백업을 확인하고 [게시판](../db/migrations/2026122201_atlas_board.sql), [가입 검사와 권한](../db/migrations/2026122301_atlas_username.sql), [이메일 및 닉네임 검사](../db/migrations/2026122302_atlas_verified_email.sql) 순으로 한 번씩 적용한다. 두 번째 파일은 중간 단계다. 세 번째까지 적용한 후 [설정](../supabase/config.toml)의 가입 전 검사 함수를 연결한다. 이메일 주소 형식과 닉네임을 검사한다.
2. Data API에 `public` 함수가 제공되는지 확인한다. `atlas_board`는 노출 스키마에 추가하지 않는다. [행 수준 보안](https://supabase.com/docs/guides/database/postgres/row-level-security)이 글 작성, 본인 수정·삭제를 제어한다. 조회 함수는 작성자 이메일·UUID를 응답에 담지 않는다. 닉네임은 글 작성 당시의 표시명이며 본인 인증 수단으로 사용하지 않는다.
3. 공개판은 이메일과 비밀번호로 가입한다. [Supabase 가입 설정](https://supabase.com/docs/guides/auth/general-configuration)에서 이메일 가입을 허용하고 Confirm Email을 끈다. 배포 설정은 `auth.email.enable_confirmations = false`다. 비밀번호는 최소 10자, 닉네임은 1~20자다. 가입 직후 발급된 세션으로 로그인한다. **이메일 소유 여부는 검증하지 않는다.** 이메일이나 닉네임으로 관리자·작성자 권한을 부여하지 않는다. 게시글 작성자는 서버에서 세션의 회원 ID와 대조한다.
4. Firebase Hosting은 [직접 배포 절차](WebGIS-배포-운영.md#고정-주소에-직접-배포하기)에 따라 Supabase CLI가 공개 키를 조회한다. 기존 Pages도 갱신할 때는 GitHub 저장소의 Settings → Secrets and variables → Actions → Variables에서 아래 두 **저장소 변수**를 설정한다. 두 값은 브라우저에서도 공개된다. 관리자 키, `service_role`, DB 접속 비밀번호, JWT 서명 키는 등록하지 않는다.

| 저장소 변수 | 허용 값 |
| --- | --- |
| `ATLAS_SUPABASE_URL` | `https://<프로젝트 참조 ID>.supabase.co` 형식의 프로젝트 주소, 마지막 슬래시 제외 |
| `ATLAS_SUPABASE_PUBLISHABLE_KEY` | 같은 프로젝트의 `sb_publishable_`로 시작하는 공개 키 |

5. 브이월드 배경지도는 [지도 운영 가이드](WebGIS-배포-운영.md)의 별도 설정을 따른다. 기존 Pages의 변수만 변경해도 Firebase Hosting 배포는 그대로 유지된다. 기존 Pages를 배포하려면 `codex/atlas-release`에서 [Pages 워크플로](../.github/workflows/atlas-pages.yml)를 다시 실행하거나 프론트 변경을 푸시한다. 배포 전에 이메일 가입 허용과 즉시 로그인 설정을 확인하고 비회원 권한으로 `atlas_feed`를 호출한다. 값이 한쪽만 있거나 조회에 실패하면 새 배포가 중단된다. 두 값을 모두 비우고 재빌드하면 게시판 메뉴를 숨기고 기존 원격 데이터는 유지한다.
6. 브라우저 탭별로 `sessionStorage`에 세션을 유지한다. 비회원의 글쓰기는 로그인을 거친다. 가입이나 로그인 뒤에는 작성하려던 화면으로 돌아간다.

[Supabase 무료 요금제](https://supabase.com/pricing)는 비활성 1주 후 프로젝트가 일시 중지될 수 있다. 공개 지도와 [WMTS 타일](../python/README.md)은 Pages에서 제공하므로 회원 서버의 가동 상태와 별도로 사용할 수 있다.

## 공개판 점검

- [가입](https://shelter-atlas-jsb3182.web.app/#signup) 후 바로 게시판이 열리고 내 계정에 닉네임이 표시되는지 확인한다. 로그아웃하고 [로그인](https://shelter-atlas-jsb3182.web.app/#login)으로 같은 계정을 확인한다.
- [게시판](https://shelter-atlas-jsb3182.web.app/#board)에서 점검 글을 작성한다. 다른 비회원 창에서 검색과 조회가 가능하고 수정·삭제 권한은 없는지 확인한다. 작성자 창에서 수정 후 삭제하고 로그아웃한다.
- [통합 검사](../.github/workflows/atlas-auth.yml)는 CI의 일회성 로컬 Supabase에서만 계정을 생성하고 [회원 검사](../fronteend/fronted/scripts/member-check.mjs)로 가입 직후 세션, 재로그인, 글 등록·조회·수정·삭제와 로그아웃을 검증한다. Pages 배포 전 운영 확인은 읽기 요청만 사용한다.
- 배포 전에 루트와 `supabase/smtp/.gitignore`의 제외 규칙을 유지한다. `git check-ignore -v supabase/.temp/cli-latest supabase/.branches/_current_branch`로 경로를 확인하고 Git 인덱스와 푸시할 커밋 전체에 임시 파일·토큰·키가 없는지 검사한다.

## 검사와 장애 대응

- [회원·게시판 CI](../.github/workflows/atlas-community.yml)는 Java 17의 Spring 세션·CSRF·작성자 검사와 임시 PostgreSQL 권한 검사를 실행한다. [권한 테스트 SQL](../db/tests/atlas_board.sql)은 빈 로컬 `atlas_rls_test`에서만 실행한다. 모의 역할과 인증 테이블을 만들므로 실제 Supabase에 실행하지 않는다.
- 프론트의 `npm test`로 API 요청과 배포 설정을 확인한다. 연결 실패 시 이전 성공 배포를 유지하고 SQL 적용 여부, 프로젝트 주소와 공개 키의 조합, 가입 정책 및 세션 설정을 확인한다. 세션 쿠키, 토큰과 비밀번호를 로그에 남기지 않는다.
- [지도 운영 및 복구](WebGIS-배포-운영.md)와 [공간 레이어 갱신](../python/README.md)을 함께 참고한다.
