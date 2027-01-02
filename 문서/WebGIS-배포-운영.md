# 대피지도 운영 가이드

[전국 지도](https://shelter-atlas-jsb3182.web.app/) · [지역 비교](https://shelter-atlas-jsb3182.web.app/#analysis) · [모의실험](https://shelter-atlas-jsb3182.web.app/#sim) · [배포 기록](https://console.firebase.google.com/project/shelter-atlas-jsb3182/hosting)

공개판은 교육·연구용이다. 재난 시에는 관계기관의 최신 안내를 따른다. 시설의 실제 개방 여부, 잔여 정원과 안전한 보행 경로는 이 화면에서 확인할 수 없다.

## 시간대별 격자 분석

[공개 유동인구 화면](https://shelter-atlas-jsb3182.web.app/#hourly)에서 천안시 179개 구역의 격자와 도로를 조회한다. 관측 자료가 없으면 격자 수와 도로 미리보기만 표시한다. [공급처 설정 및 API 갱신 절차](WebGIS-시간대별-유동인구.md)를 참고한다.

## 고정 주소에 직접 배포하기

[기본 웹 주소](https://shelter-atlas-jsb3182.web.app/)는 [Firebase Hosting](https://firebase.google.com/docs/hosting/quickstart)의 전용 사이트다. GitHub Pages 자동 배포를 중단했다. 저장소에 푸시해도 웹 사이트는 바뀌지 않는다. 웹 파일은 `shelter-atlas-jsb3182`에, 지도 자료와 회원·게시판·브이월드 API는 Supabase의 `shelter-atlas`에 있다. 무료 플랜은 [전송량과 저장 용량 한도](https://firebase.google.com/docs/hosting/usage-quotas-pricing)가 있다.

저장소 루트에서 PowerShell 7과 Node.js 24를 사용한다. 새 환경에서는 [천안시 주제도](#천안시-주제도)의 Python 의존성도 준비한다. 최초 설치나 의존성 변경 시 `npm.cmd ci --prefix fronteend/fronted --ignore-scripts --no-fund`를 실행한다. 각 CLI가 로그아웃된 경우에만 본인 터미널에서 로그인한다. 코드를 채팅이나 파일에 기록하지 않는다.

```powershell
npx.cmd --yes supabase@3.8.0 login
npx.cmd --yes --ignore-scripts firebase-tools@16.0.1 login
```

[배포 스크립트](../fronteend/fronted/scripts/Deploy-AtlasHosting.ps1)는 대상 프로젝트와 공개 키를 확인하고 테스트·가입 설정·비회원 게시판 조회·지도 API·빌드 검사를 실행한다. 키를 환경 파일에 저장하지 않는다. 첫 명령은 서비스 연결을 검사하고 로컬에 빌드 결과를 만든다. 둘째 명령은 공개 자료를 Supabase에 올려 원본과 대조한 후 웹 화면을 Firebase Hosting에 게시하고 비회원 조회를 검사한다. Gitleaks가 있으면 `-Gitleaks`에 실행 파일의 절대 경로를 추가한다.

```powershell
pwsh -NoProfile -File ./fronteend/fronted/scripts/Deploy-AtlasHosting.ps1
pwsh -NoProfile -File ./fronteend/fronted/scripts/Deploy-AtlasHosting.ps1 -Publish
```

- Supabase Auth의 Site URL은 `https://shelter-atlas-jsb3182.web.app/`이다. 웹 주소가 바뀌면 [설정 파일](../supabase/config.toml)과 지도 함수의 허용 출처를 함께 확인한다. 브라우저 세션은 탭과 주소별로 나뉘며 기존 회원은 새 주소에서 다시 로그인할 수 있다.
- 함수 설정 `ATLAS_HOSTING_ORIGIN`은 `https://shelter-atlas-jsb3182.web.app`이다. 끝에 슬래시를 붙이지 않는다. `ATLAS_SITE_ORIGIN`은 기존 주소이자 브이월드 건물 데이터 API 인증키 발급 시 등록한 도메인이다. 건물 조회는 [브이월드의 서버 호출 규격](https://www.vworld.kr/dev/v4dv_2ddataguide2_s002.do?svcId=spbd&apiVer=2)에 따라 등록 도메인을 전달한다. 브라우저의 실제 출처는 별도로 검증한다.
- [배포 이력](https://console.firebase.google.com/project/shelter-atlas-jsb3182/hosting)에서 이전 정상 버전을 선택해 웹 파일만 복구할 수 있다. Supabase의 함수·DB에는 영향을 주지 않는다.

### 공유 IPv4와 HTTPS 검증

[Firebase Hosting](https://firebase.google.com/docs/hosting)은 도메인 인증서와 CDN으로 웹 화면을 제공한다. 접속과 API 출처 등록에는 항상 [통합 지도 HTTPS 주소](https://shelter-atlas-jsb3182.web.app/#city)를 사용한다. 이번 배포에서 확인한 IPv4는 `199.36.158.100`이다. [Firebase의 DNS 설정 안내](https://firebase.google.com/docs/hosting/custom-domain)에도 나오는 공유 주소로, 프로젝트 전용 예약 주소 또는 영구 불변 주소로 간주하지 않는다. 숫자 주소로 직접 열면 프로젝트 도메인의 인증서와 일치하지 않는다.

Supabase 자료를 그대로 두고 화면만 배포할 때는 저장소 루트에서 다음 명령을 사용한다. 첫 단계는 통합 자료의 버전과 바이트를 비교한다. 둘째 단계는 기본 지도 자료를 공개 주소로 검증하고 Hosting만 갱신한다.

```powershell
node fronteend/fronted/scripts/publish-city.mjs verify
pwsh -NoProfile -File ./fronteend/fronted/scripts/Deploy-AtlasHosting.ps1 -Publish -HostingOnly
node fronteend/fronted/scripts/check-hosting-ip.mjs 199.36.158.100 --dist
```

마지막 명령은 DNS에 있는 IP에만 연결하고, 프로젝트 도메인의 TLS 인증서와 실제 수신 주소를 확인한다. HTML, 지도 자바스크립트, 분석 워커의 HTTP 200 응답과 로컬 빌드 파일을 바이트 단위로 비교한다. 주소가 바뀌면 이전 IP를 강제하지 말고 IP 인자 없이 실행해 현재 주소를 확인한다. 공개 사이트만 점검할 때는 `--dist`도 생략한다. GitHub의 외부 접속 검증은 매번 DNS로 주소를 찾고 일반 HTTPS 요청과 같은 번들이 제공되는지 확인한다.

## 공개 자료와 웹 화면의 버전 관리

- [호스팅 설정](../fronteend/fronted/firebase.json)의 /data/ 리디렉션 대상이 공개 자료의 버전을 결정한다. 현재 공개 경로는 Supabase Storage의 atlas-map/v1/이다. Firebase 배포에서는 dist/data 전체를 제외한다. 기존 자료 링크는 HTTP 302로 새 주소에 연결한다.
- 배포 시 VITE_ATLAS_DATA_URL은 이 리디렉션에서 결정한다. 2D와 3D 모두 같은 대피소·시뮬레이션·도로·천안 경계 JSON 4개와 PNG 타일 111개를 읽는다. [WMTS 문서](https://ftmeorpmpdjklymzvnha.supabase.co/storage/v1/object/public/atlas-map/v1/WMTSCapabilities.xml)는 기본 주소에서 text/plain으로 전송될 수 있다. XML을 포함해 파일 116개의 응답 내용을 빌드와 대조한다.
- 최초 게시 시 지도 전용 공개 버킷을 생성한다. 누구나 읽을 수 있으므로 공개용 JSON, XML과 PNG만 허용한다. 서비스 키는 로컬 배포 과정에서만 사용하고 브라우저에 전달하지 않는다. 공급기관 원본 파일이나 개인정보는 이 경로에 넣지 않는다.
- 자료를 바꾸려면 호스팅 설정의 버전 폴더를 v2처럼 새 번호로 바꾼 뒤 재배포한다. 같은 경로의 기존 자료를 덮어쓰지 않는다. 하나라도 내용이 다르면 웹 게시를 중단한다. 이전 화면 복구에 필요한 과거 버전은 유지한다.
- [외부 접속 확인](../.github/workflows/atlas-public-check.yml)은 검증 코드 변경 시 GitHub Linux 실행기에서 공개 주소만 검사한다. Pages 게시, 파일 업로드, 서비스 키 사용은 없다. 의존성이 설치된 PC에서도 아래 명령으로 다시 검사할 수 있다.

```powershell
node ./fronteend/fronted/scripts/check-release.mjs
```

공개 브라우저에서 2D와 3D를 전환하고 건물을 선택한다. [분할 모의실험](https://shelter-atlas-jsb3182.web.app/?view=split#sim)에서 **도로 경로 확대 재생**을 눌러 양쪽 도로 위의 이동 점과 누적 도착 인원을 확인한다.

## 무엇을 확인할 수 있나

1. **지도 탐색**에서 시도와 시군구를 선택하거나 시설명·주소를 검색한다. 지하 시설 필터와 주소 복사를 지원한다. 거리순은 지도 중심 또는 사용자가 허용한 현재 위치로부터의 직선거리다. 3D 시설 위치는 점으로 표시하고 정원은 상세 창에 표시한다.
2. **지역 분석**에서는 같은 시간·속도·기본 인구·이동 지수 적용 주차·배정 방식으로 세 권역을 비교한다. 시간 안에 갈 수 있어도 정원 때문에 배정되지 않은 인원을 따로 표시한다.
3. **시뮬레이션**에서 시설 한 곳의 폐쇄와 가상 후보지 세 곳 추가를 조합한다. 기준안은 같은 수요와 시간 조건에서 폐쇄와 추가를 적용하지 않은 결과다. 재생 막대에서 분별 이동 인원과 누적 도착 인원을 확인한다. 두 수의 합은 최종 배정 인원이다. 청록색 점은 배정된 그룹의 진행 정도를 나타낸다. CSV에는 실험 조건과 분별 이동·도착·미배정 인원이 들어간다.
4. **레이어 → 기존 거리 계산 근거**를 켜면 이전 모형에서 세 권역 전체의 기준 시설 중 격자에서 이동 비용이 가장 낮은 시설까지 어떤 자료를 썼는지 표시한다. 파랑은 도로망 근사, 주황은 직선거리 보정이다. 시설 폐쇄나 추가에 따라 바뀌는 모의 인구 격자와 구별해 해석한다.
5. **게시판**은 비회원도 열람·검색할 수 있다. 회원은 글을 등록하고 자기 글을 수정·삭제할 수 있다. [연결한 회원 서버](WebGIS-회원-배포.md)에 따라 이메일 또는 아이디로 로그인한다.

## 분석에 쓴 자료와 가정

| 분석 대상 | 시설 수 | 500m 격자 수 | 최대 조건에서 기존 시설과 도로로 연결된 격자 수 |
| --- | ---: | ---: | ---: |
| 천안시 동남구 | 43 | 487 | 160 |
| 천안시 서북구 | 87 | 401 | 160 |
| 아산시 시설 인근 | 30 | 458 | 140 |
| 합계 | 160 | 1,346 | 460 |

- 전국 검색은 기존 `db/minbangwi.csv`의 사용 중 시설 17,290건을 사용한다. 마지막 갱신 기록은 2026년 1월 1일이다. 10만 명을 넘는 정원 64건은 미확인으로 구분한다. 최신 자료 대조에는 [행정안전부 민방위대피시설 조회서비스](https://www.data.go.kr/data/15155067/openapi.do)를 활용한다.
- 2025년 격자 파일에는 식별자와 도형만 있다. 시군구별 최근 공통 12주(2026년 9월 3주~12월 1주)의 관외 유입·유출 건수로 상대 지수를 만들었다. 각 격자에 기본 인구(기본값 500명) × 지수 ÷ 100을 반올림해 배치한다. 지수 92를 적용하면 격자당 460명이다. 반복 이동이 포함되고 격자별 실측 인구가 없어 지역별 실제 위험도를 추정하는 데 쓸 수 없다.
- 같은 권역 시설 반경 2km 내 격자만 계산한다. 아산은 천안 경계 밖의 아산 시설 인근으로 근사했다. 2026년 12월 1일 표준노드링크에서 제한속도 60km/h 이하 일반 도로 일부를 양방향으로 연결한다. 격자와 시설의 연결 거리는 각각 최대 250m다. 최대 시속 5km·20분 이내 기존 시설 경로 1,726건을 계산했다. 경로가 없는 곳은 미배정으로 남긴다. 같은 격자의 가상 후보지로 배정되면 0분에 도착한다. 최대 유량은 배정 인원을 최대화하며 총 이동시간 최소화까지 보장하지 않는다. Huff 배정은 정원과 거리 제곱의 역수로 가중치를 계산하고 남는 수요를 재배정한다. 계산 순서의 영향을 받는다.
- 후보지는 기준 조건에서 유전 알고리즘과 순차 탐색을 비교해 미리 정했다. 3개 권역 모두 두 방법의 근사 목적함수 값이 같았다. 후보지별 가상 정원은 2천 명이다. 건축·안전 적합성은 확인하지 않았다. 동시 출발을 가정하며 도로 통제, 혼잡, 입구 대기, 경계 너머 이동은 반영하지 않는다.

## 브이월드 배경지도 운영

- 지도 오른쪽의 **레이어 → 배경지도**에서 일반지도, 위성 + 지명, OpenStreetMap 중 하나를 선택한다. 2D와 3D가 선택값과 주차별 배정 결과를 공유한다. 3D는 CesiumJS로 시설 정원과 이동 그룹을 표시한다.
- [전용 Edge Function](../supabase/functions/atlas-vworld/tile.mjs)은 `Base`, `Satellite`, `Hybrid` 타일만 제공한다. 동경 123~133도, 북위 32~40도와 겹치는 확대 단계 6~18의 타일로 범위를 제한한다. `ATLAS_VWORLD_KEY`와 `ATLAS_SITE_ORIGIN`(현재 `https://jsb3182.github.io`)은 전용 Supabase 프로젝트의 함수 비밀값으로 관리한다. 키는 GitHub 변수나 프론트 환경 파일에 넣지 않는다.
- 함수 변경은 저장소 루트에서 `npx.cmd --yes supabase@3.8.0 projects list`로 대상 이름과 ID를 대조하고 `npx.cmd --yes supabase@3.8.0 functions deploy atlas-vworld --remote=ftmeorpmpdjklymzvnha --use-api`로 먼저 배포한다. Firebase 게시와 함수 배포는 독립적으로 실행한다. 공개 함수의 출처 검사는 브라우저 사용 범위를 제한하지만 요청자 인증을 보장하지 않는다. 두 공급자의 호출량과 오류를 함께 점검한다.
- [Supabase 공개 연결 변수](WebGIS-회원-배포.md)와 GitHub Actions 저장소 변수 `ATLAS_VWORLD_ENABLED=true`를 사용한다. 일부 해외 실행 위치에서 같은 타일이 HTTP 502를 반환해 [함수 실행 위치](https://supabase.com/docs/guides/functions/regional-invocation)를 서울로 지정했다. 배포 검사에서 세 종류의 시작·상세 단계 타일과 응답의 `x-sb-edge-region`을 확인한다. 장애 시 레이어에서 OpenStreetMap을 선택한다. 운영자가 위 변수를 `false`로 바꾸고 워크플로를 다시 실행해도 된다.

## 도로 경로 재생

[분할 화면으로 모의실험 열기](https://shelter-atlas-jsb3182.web.app/?view=split#sim)에서 재생을 누른다. **도로 경로 확대 재생**은 배정된 경로 중 꺾임점이 많은 경로로 이동한다. 특정 격자를 누르면 그 격자에서 배정된 경로를 선택할 수 있다. 경로 전체의 누적 거리를 따라 점을 이동하고 도착 인원은 분 단위로 집계한다. 청록 실선은 도로를 따라가고 양 끝의 주황 점선은 추정 연결이다. 도로와 경로는 [별도 생성 절차](../python/README.md)를 따른다. 보도, 계단과 횡단보도 정보가 없는 차량용 도로다.

## 천안시 주제도

[평면 주제도](https://shelter-atlas-jsb3182.web.app/#themes)에서 범위와 지표를 정한다. 경계 또는 순위를 누르면 구역이 확대된다. **통계 CSV**는 고른 구·읍면동 범위의 전체 행과 배정 조건을 내보낸다. **주변 건물 3D**는 구역 안 시설 또는 구역 내부 지점으로 이동한다.

- [국토교통부 브이월드 행정구역도](https://www.data.go.kr/data/15059008/openapi.do)를 가공했다. 동남구·서북구의 43개 읍면동 중 읍·면은 148개 법정리로 나누고 동은 31개 법정동으로 집계한다. 행정동별 주민등록 통계와 구분한다.
- 경계에 속한 시설 130곳과 500m 격자 중심 873곳을 집계한다. 동남구 자료 중 구 경계 밖 15개 격자는 주제도 합계에서만 제외한다. 179개 구역 중 69곳은 격자가 없어 인구와 배정 지표를 비운다. 해당 구역의 시설 수와 정원은 계속 볼 수 있다.
- 미배정 인구, 미배정 히트맵, 도로 배정률, 모의 인구, 시설 수, 정원, 면적당 정원, 평균 이동 시간을 표시한다. 배정은 출발 격자, 정원은 시설 위치 기준이다. 배정률은 전체 수요 대비 배정 인원 비율이며 평균 시간은 배정 인원으로 가중한다. 히트맵은 미배정 인원으로 가중한 격자 중심의 상대 밀도다. 시군구 단위 이동 지수를 적용하므로 리별 실측 유동인구로 해석하지 않는다.
- [경계 함수](../supabase/functions/atlas-boundaries/boundaries.mjs)가 천안 두 구의 구·읍면동·리만 조회한다. 원본 경계로 소속을 결정하고 EPSG:5179로 면적을 계산한 뒤 표시용 경계만 4m 허용 오차로 단순화한다.

저장소 루트에서 다음 명령을 실행한다. 이미 생성한 파일은 다음 배포에서 재사용한다. 경계, 시설 또는 격자가 바뀌면 다시 생성한다. 생성물과 임시 파일은 Git에서 제외한다.

```powershell
python -m pip install -r python/requirements.txt
python python/webgis/cheonan.py
```

## 2D와 3D 동시 탐색

- [2D+3D 바로 보기](https://shelter-atlas-jsb3182.web.app/?view=split#map)와 [3D 바로 보기](https://shelter-atlas-jsb3182.web.app/?view=3d#map)는 천안 중심의 위성영상과 건물이 보이는 축척으로 시작한다. 일반 주소는 기존 2D 지도로 열린다. 3D에서 선택한 건물에 일치하는 외곽선이 있으면 입체모형이 주황색으로 바뀐다.
- **2D+3D**를 선택하면 OpenLayers와 CesiumJS 지도가 나란히 열린다. 좁은 화면은 위아래로 나뉜다. 두 지도는 이동이 끝나면 중심과 확대 단계를 맞추고, 선택한 시설·모의 인구·이동 그룹·재생 시각을 공유한다. 배경지도는 2D와 3D에서 따로 선택한다. 두 지도의 최대 확대는 19단계다. 3D 회전과 시점 조절은 2D 방향을 바꾸지 않는다.
- **주변 3D**는 선택 시설을, **건물 확대**는 선택 시설 또는 지도 중심을 확대한다. 3D에서 건물을 누르면 이름과 주소, 외곽 면적, 등록 층수, 반경 500m 대피시설과 선택 지점이 포함된 분석 격자의 모의 배정 결과를 확인할 수 있다. 외곽선이 여러 개 겹치거나 일치하지 않으면 건물 속성을 비우고 선택 지점을 기준으로 표시한다. 가장 가까운 시설은 직선거리 기준이다. WebGL을 열 수 없으면 2D에서 계속 탐색한다.
- [브이월드 WebGL 3D 지도 API 3.0](https://www.vworld.kr/dev/v4dv_opnws3dmap3guide_s001.do)의 초기화와 세션 발급은 shelter-atlas에서 처리한다. 기존 CesiumJS에서 브이월드의 65×65 표고 타일과 3D Tiles 입체모형을 표시한다. 높이·경사는 모의 보행 속도에 반영하지 않는다. 3D 모형은 제공 지역과 확대 단계에 따라 상세도가 다르다.
- [3D 전용 함수](../supabase/functions/atlas-vworld3d/bootstrap.mjs)는 기존 비밀값을 공유한다. 공식 CLI에서 shelter-atlas를 확인하고 npx.cmd --yes supabase@3.8.0 functions deploy atlas-vworld3d --remote=ftmeorpmpdjklymzvnha --use-api 명령으로 이 함수만 배포한다. 웹사이트 개발키의 3D 지도 API 권한과 만료일을 확인한다.
- **레이어 → 브이월드 3D 지형·모형**을 끄면 [도로명주소 건물](https://www.vworld.kr/dev/v4dv_2ddataguide2_s002.do?svcIde=spbd&apiVer=2) 외곽과 층당 3m 추정 모형을 표시한다. 공식 입체모형과 도로명주소 건물의 경계가 다를 수 있다. 모형 높이는 선택 지점의 모형 표면과 지표 높이의 차이다. 실측 높이와 다를 수 있으며 지표차를 계산할 수 없으면 등록 층수로 추정한 값임을 표시한다.
- 브이월드 입체모형은 14단계부터 표시하며 선택 시 해당 위치의 주소 타일 한 개만 조회한다. 층수 기반 모형은 지도 중심 주변 16단계 타일 4개를 조회하고 5분 동안 최대 16개를 메모리에 보관한다. 각 타일에서 최대 1,000건을 받아 경계 중복을 제거한다. 최대 2,200동을 표시하며 조회 실패나 수량 제한이 있으면 일부 표시임을 안내한다. 건물 자료 제공에 장애가 생겨도 지도와 모의실험은 독립적으로 동작한다.
- [건물 함수](../supabase/functions/atlas-buildings/buildings.mjs)는 기존 두 비밀값과 서울 리전을 재사용한다. 대상 프로젝트를 확인하고 저장소 루트에서 `npx.cmd --yes supabase@3.8.0 functions deploy atlas-buildings --remote=ftmeorpmpdjklymzvnha --use-api`로 이 함수만 배포한다. 브이월드 개발키에는 WMTS와 2D 데이터 API 사용 권한이 필요하다.

## 로컬 개발과 검증

기존 폴더 이름을 유지했다. 공개 진입점은 `fronteend/fronted/src/atlas/main.js`다. 기존 `src/main.js`, `App.vue`, 라우터와 화면은 연구 이력으로 남아 있다. Vue 3·Pinia·Bootstrap Reboot와 전용 CSS를 사용한다. OpenLayers가 2D를 담당하고 CesiumJS는 3D를 선택할 때만 불러온다.

저장소 루트에서 Node.js 24로 다음 명령을 실행한다.

```sh
cd fronteend/fronted
npm ci --ignore-scripts --no-fund
npm test
npm run build
npm run preview
```

- 개발 서버는 npm run dev로 연다. 배포와 같은 루트 경로를 사용한다.
- [지도 워크플로](../.github/workflows/atlas-pages.yml)는 자동 배포를 중단하고 수동 검사만 남겼다. 저장소에서 현재 비활성화되어 있다. 공개판은 위의 Firebase 직접 배포 절차를 사용한다.
- GeoServer에서 미리 만든 WMTS 타일 111개와 공개 JSON은 Supabase Storage에서 제공한다. [공간 데이터 생성 절차](../python/README.md)에 따라 레이어를 갱신한다. 배경지도와 WMS를 요청하면 해당 지도 제공자에게 표시 범위가 전달된다. [타일 이용 정책](https://operations.osmfoundation.org/policies/tiles/)과 [Firebase Hosting 사용량](https://firebase.google.com/docs/hosting/usage-quotas-pricing)를 점검한다. 무료 호스팅은 무중단 운영을 보장하지 않는다.
- 브라우저로 공개 주소의 `#analysis`와 `#sim`에 직접 들어가 새로고침, 레이어 전환, 후보 추가, 폐쇄 및 재생을 확인한다. 예를 들어 서북구에서 초기 조건으로 연합아파트 지하주차장 1층을 닫으면 배정이 29,900명에서 28,980명으로 줄고 후보 3곳을 더하면 30,820명이 된다. 이는 현재 데이터의 회귀 테스트 사례다.

## 서버 구성과 보안

[별도 GeoServer 설치와 연결](WebGIS-상시-GeoServer.md)을 마치고 `VITE_ATLAS_GEOSERVER_ORIGIN`을 빌드 전에 설정하면 거리 계산 근거를 WMS로 요청한다. 주소를 비우거나 서버 요청에 실패하면 정적 WMTS를 사용한다. 공개판은 가입 직후 로그인된다. [회원·게시판 점검](WebGIS-회원-배포.md#공개판-점검)에서 확인 절차를 안내한다.

Firebase Hosting은 지도와 [WMTS 연결 문서](https://shelter-atlas-jsb3182.web.app/data/WMTSCapabilities.xml)를 제공한다. 입력이나 타일 생성 코드가 바뀌면 [공간 데이터 생성 절차](../python/README.md)에 따라 먼저 타일을 갱신한다. Firebase 배포 스크립트는 미리 생성한 타일을 검사한다. 회원·게시판은 공개판에서 별도 프로젝트 `shelter-atlas`의 Supabase Auth와 RPC를 사용하고 로컬에서는 Spring 세션과 PostgreSQL을 사용한다. [가입·인증 설정 및 데이터 분리](WebGIS-회원-배포.md)를 확인한다.

- `backend/gisgraduation_version2_backend`에서 JDK 17로 `.\mvnw.cmd test`를 실행한다. H2 기반 보안 테스트와 실제 PostGIS 연결 시험은 별도로 진행한다.
- 로컬 Compose에 필요한 설정은 `.env.example`에 있다. 기존 `.env`를 덮어쓰지 말고 별도의 비공개 환경 파일에 새 DB 비밀번호, 제한 계정, GeoServer 관리 비밀번호와 지원 중인 이미지 태그를 지정한다. `docker compose --env-file .env.local config --quiet`로 점검한 뒤 `docker compose --env-file .env.local up -d db geoserver`로 두 서비스만 실행할 수 있다. 포트는 루프백의 DB 5432, GeoServer 8080, Spring 8081이다.
- Windows의 `Start-Atlas.ps1`은 역할과 회원·게시판 테이블을 별도로 준비한다. 직접 Compose를 구성할 때는 [Spring 설치용 스키마](../backend/gisgraduation_version2_backend/src/main/resources/schema/community.sql)와 최소 권한을 확인하고 `.\mvnw.cmd package`로 jar를 만든다. 기존 회원 자료와 SQL 백업을 통째로 넣지 않는다.
- 과거 커밋이나 다른 브랜치에 있던 비밀번호·API 키는 해당 발급처에서 [폐기·재발급](https://docs.github.com/en/code-security/tutorials/remediate-leaked-secrets/remediating-a-leaked-secret)한다. 이 브랜치의 설정 정리만으로 기존 자격 증명이 무효화되지는 않는다. `VITE_` 변수에는 비밀값을 넣지 않는다. 백업·로그·서버 설정·원본 통계는 로컬에서만 관리한다.

## 복구

- 배포 장애가 생기면 Firebase Hosting에서 이전 정상 버전으로 복구한다. 작업 브랜치에 수정 사항을 커밋하고 검증을 거쳐 Firebase에 직접 게시한다. 분석 JSON, 타일과 범위 파일은 한 버전으로 유지한다. 자격 증명이 들어 있던 버전이나 보안 정리 이전 파일은 복원하지 않는다.
- 작업 전 사본에는 손상된 Git 객체와 일부 파일도 원형대로 남아 있다. 사본 전체로 현재 작업 폴더를 덮어쓰지 않는다. 현재 GitHub 작업 브랜치를 별도 폴더에 복제한 뒤 `git fsck --full`로 검사하고, 로컬에만 있던 연구 파일을 사본에서 골라 복구한다. 손상 파일은 검증된 현재 브랜치의 내용을 사용한다.
