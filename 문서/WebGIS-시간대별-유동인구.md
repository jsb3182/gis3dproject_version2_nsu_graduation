# 천안시 도로 접근성 연구와 시간대별 관측 자료

[공개 천안 연구 화면](https://shelter-atlas-jsb3182.web.app/#hourly) · [로컬 천안 연구 화면](http://127.0.0.1:5397/#hourly) · [공개 자료 상태](https://ftmeorpmpdjklymzvnha.supabase.co/functions/v1/atlas-hourly/status)

## 화면 열기

[공개 지도](https://shelter-atlas-jsb3182.web.app/#hourly)에서 로그인 없이 **천안 연구**를 연다. 구와 리·동을 고르고, 시간 막대를 누르면 보행 속도와 제한 시간에 맞게 주제도가 바뀐다. **단일 연결 밀도**는 한 곳에만 연결되는 격자 중심을 같은 가중치로 표시한다. **3D 도로 경로 재생**은 조건을 만족하는 각 중심의 최단 경로 중 가장 긴 한 건을 보여준다. 이동 표시는 거리 비율에 따른 예시이며 대피 인원을 생성하지 않는다.

아래는 개발용 로컬 실행 절차다.

이 PC에서 만든 ZIP은 압축 해제 후 해당 폴더에서 아래 명령으로 실행한다. 인터넷 연결과 Python 3가 필요하다. [천안 연구 화면](http://127.0.0.1:5397/#hourly)을 열고 종료할 때는 터미널에서 Ctrl+C를 누른다.

```powershell
python -m http.server 5397 --bind 127.0.0.1 --directory site
```

소스 저장소에 기존 로컬 빌드가 있으면 저장소 루트에서 다음 명령을 실행하고 [지도](http://127.0.0.1:5397/#hourly)를 연다. 실행 중에는 같은 포트로 서버를 한 번 더 켤 필요가 없다.

```powershell
npm.cmd --prefix fronteend/fronted run preview -- --host 127.0.0.1 --port 5397 --strictPort
```

새 환경에서는 Node.js 24로 아래 명령을 먼저 실행한다. 기존 주제도용 `cheonan.json`이 필요하면 [주제도 생성 절차](WebGIS-배포-운영.md#천안시-주제도)를 따른다. 천안 연구 화면은 별도 API에서 경계를 가져온다.

```powershell
npm.cmd --prefix fronteend/fronted ci --ignore-scripts --no-fund
npm.cmd --prefix fronteend/fronted test
npm.cmd --prefix fronteend/fronted run build
```

배포용 ZIP을 다시 만들려면 PowerShell 7에서 Gitleaks를 실행할 수 있게 설정한 뒤 아래 명령을 실행한다. Gitleaks가 PATH에 없으면 `-Gitleaks`로 실행 파일의 절대 경로를 전달한다. 검사에 통과한 웹 파일과 실행 안내만 `.tmp/atlas-packages/`에 저장한다. 이 명령은 원격으로 파일을 보내지 않는다.

```powershell
./fronteend/fronted/scripts/Package-Atlas.ps1
```

천안 연구 메뉴는 공개 주소 `https://shelter-atlas-jsb3182.web.app` 및 HTTP로 접속하는 `127.0.0.1`과 `localhost`의 5397, 4173, 5173 포트에서만 열린다. 격자 조회에 계정이나 별도 키는 필요 없다. 기존 회원 메뉴도 사용할 경우 빌드 시 `VITE_ATLAS_SUPABASE_URL`과 해당 프로젝트의 브라우저용 `VITE_ATLAS_SUPABASE_PUBLISHABLE_KEY`를 함께 설정한다. 관리자 키, 브이월드 발급키와 CLI 토큰은 빌드에 사용하지 않는다.

## 현재 제공하는 데이터

원본 격자 ZIP 29개에 들어 있는 DBF 속성표 145개에는 `GRID_CD`만 있었다. 인접 엑셀 두 파일은 시군구별 주간 유입·유출 건수다. 이 값으로 특정 리의 한 시간 인구를 정할 수 없다. [공공데이터포털의 천안시 시간대 자료](https://www.data.go.kr/data/88881/linkedData.do)는 행정동 단위이며 이용 목적이 제한돼 있다. [천안시 SKT 자료 안내](https://data.edmgr.kr/dataView.do?id=alldam_3124)에는 50m 원자료를 시군 단위로 월별 가공했다고 명시돼 있다. 두 자료 모두 집계에 사용하지 않았다.

| 구 | 500m 격자 | 한 개 이상 경로가 있는 격자 | 격자에서 시설까지의 경로 |
| --- | ---: | ---: | ---: |
| 동남구 | 1,760 | 149 | 420 |
| 서북구 | 792 | 175 | 1,068 |
| 천안시 | 2,552 | 324 | 1,488 |

국토교통부 브이월드 법정구역 경계의 원래 모양으로 격자 중심을 분류한다. 지도는 단순화한 경계를 쓴다. 148개 법정리와 31개 법정동 가운데 대흥동과 오룡동에는 500m 격자 중심점이 없다. 격자 중심이 없다는 사실만으로 그 지역에 사람이 없다고 해석할 수 없다.

### 보유 자료로 계산한 결과

공개 관측 시각이 없을 때도 기존 격자와 도로만으로 접근성을 계산한다. 같은 구의 시설에 시간 안에 연결된 500m 중심 수를 선택 범위의 전체 중심 수로 나눈다. 시설 정원, 주간 이동량, 모의 수요, 후보 시설을 사용하지 않는다. 주제도·시뮬레이션 메뉴의 모의 수요는 별도다.

| 시속 4km 기준 | 전체 중심 | 5분 | 10분 | 15분 | 20분 |
| --- | ---: | ---: | ---: | ---: | ---: |
| 동남구 | 1,760 | 12 | 42 | 84 | 115 |
| 서북구 | 792 | 27 | 77 | 121 | 150 |
| 천안시 | 2,552 | 39 | 119 | 205 | 265 |

10분 이내 한 시설에 연결된 중심은 62개, 두 곳 이상은 57개다. 이외 205개는 기준 시간을 넘고 2,228개는 저장된 경로가 없다. 도로망 선별과 구 경계, 최대 250m인 양 끝 연결 거리, 경로 저장 한도에 영향을 받는다. 경로 기록이 없다는 사실로 실제 보행 불가나 주민 위험도를 판정할 수 없다.

**비교표 받기**는 선택한 속도에서 5·10·15·20분의 연결 수와 비율, 단일·복수 시설 수에 따른 격자 구분, 시간 초과 및 저장 경로가 없는 격자 수를 CSV로 내보낸다. 대흥동과 오룡동의 연결률은 공란이다. 관측 집계가 제공되면 **도로 접근성 연구 보기**로 이 화면에 돌아올 수 있다.

### 연구 보고서와 비교표 재현

로컬 전처리 결과인 `supabase/functions/atlas-hourly/assets/grid.json`과 `roads.json`, 기존 공개 시설 목록을 사용한다. 아래의 전처리 단계에서 만든 파일이 있어야 한다. Node.js 24와 Python 3.11 이상에서 저장소 루트를 기준으로 실행한다. 인쇄용 글꼴은 Windows 맑은 고딕이며 다른 환경에서는 `ATLAS_FONT_DIR`로 같은 글꼴의 경로를 지정한다. ReportLab은 보고서 생성 시에만 필요하다.

```powershell
python -m pip install "reportlab>=4,<5"
python python/webgis/access_report.py
```

웹 지도와 같은 집계 함수를 실행해 `output/pdf/`에 연구 PDF와 시속 4km 기준의 179행 비교표를 생성한다. 출력물은 Git과 웹 배포에서 제외한다. 본문은 2026년 12월 보유 자료에 맞춰 작성했다. 원자료를 교체하면 본문 사례와 검증 기준을 함께 검토한다.

## 100m 원본과 500m 분석 격자 확인

원본 29개 ZIP에서 100m, 500m, 1km, 10km, 100km 도엽을 확인했다. 천안시의 500m 코드 2,552개가 원본과 모두 일치했다. 분석 격자 중심을 EPSG:5179 좌표로 변환하고 100m 원본의 경계와 코드를 검사했다. 각 500m 격자에 25개씩, 총 63,800개의 하위 격자가 포함됐다. 이 개수는 관측 인구 수와는 무관하다.

[100m 격자 검사](../python/webgis/finegrid.py)는 하위 격자의 실제 위치, 크기, 코드와 누락·중복을 함께 확인한다. 법정구역 경계를 걸치는 500m 격자는 기존과 같이 중심점이 속한 리·동에서 한 번 합산한다. 경계 안의 100m 격자만 따로 집계하는 방식과 결과가 다를 수 있다. 대피 출발지는 500m 중심점이다.

## 공개 범위와 자동 조회

[충남 올담의 천안시 유동인구 원문](https://alldam.chungnam.go.kr/bigdata/collect/view.chungnam?menuCd=DOM_000000201002003000&dataGubun=PRV&apiIdx=3124)은 시군 단위 월별 자료의 무료 제공과 상세 자료의 별도 구매를 안내한다. [생활인구 상품 설명](https://www.data.go.kr/data/91149/linkedData.do)에 있는 시간대별 50m 자료는 판매 상품이다. [소상공인365 간단분석](https://www.data.go.kr/data/15143517/fileData.do)은 행정동 단위 보고서를 제공한다. 현재 확인한 자료에서 천안시 전체의 시간별 500m 또는 법정리 인구를 무료로 재배포할 수 있는 API를 찾지 못했다.

추가로 확인한 공급처는 다음과 같다.

| 공급처 | 확인 결과 |
| --- | --- |
| [천안시 민간데이터](https://www.cheonan.go.kr/dataportal/dataportal/sub02_04.do) | 충남 올담을 안내한다. 시간별 격자 유동인구의 공개 API는 확인되지 않았다. |
| [LH COMPAS 100m 유동인구지수](https://compas.lh.or.kr/datapdsinfo?dataType=DB&schema=std&table=tl_floating_population_index_grid_100m) | 공개 스키마의 기준은 연월이다. 미리보기는 성남시 자료이며 시간별 관측 열이 없다. |
| [50m 시간대 유동인구 목록](https://www.data.go.kr/data/94480/linkedData.do)과 [실제 판매처](https://www.bigdata-covid.kr/product/CD072400250001) | 목록은 무료로 표시하지만 실제 상품은 기본 이용료 200만 원을 안내한다. 월 단위 시간대 자료이며 날짜별 시간 집계와 구분한다. |
| [SK 지오비전 퍼즐 FAQ](https://puzzle.geovision.co.kr/faq) | 무료 호출 범위가 있어도 재배포에는 별도 허락이 필요하다. 특정 장소의 혼잡도를 구역별 인원으로 환산하지 않는다. |
| [소방안전 빅데이터 플랫폼](https://www.bigdata-119.kr/goods/goodsInfo?goods_mng_sn=533) | 50m 격자별 유동인구는 지역·기간을 지정해 구매하는 상품이다. |

**유동인구** 화면은 집계 파일 입력을 받지 않는다. 화면을 열고 [최신 API](https://ftmeorpmpdjklymzvnha.supabase.co/functions/v1/atlas-hourly/latest)를 조회하며, 화면이 활성 상태이고 재생 중이 아닐 때 15분 간격으로 다시 확인한다. 사용자가 **다시 확인**을 선택할 수도 있다. 별도의 상시 수집 작업이나 원본 보관은 없다. 열린 화면의 요청이 있을 때만 서버가 외부 자료를 확인한다. 같은 함수 작업자에서는 성공한 응답을 10분, 오류를 1분간 저장한다.

| state | 화면 처리 |
| --- | --- |
| unconfigured | 공급처 설정이 없다. 도로 연결률과 단일 연결 밀도, 인원 없는 경로 재생을 제공한다. |
| unavailable | 공급처 장애나 형식 오류다. 지난 결과를 최신 인구로 표시하지 않는다. |
| empty | API는 연결됐지만 사용할 수 있는 시각이 없다. |
| available | 출처와 제공된 시각을 표시한다. 최초 조회는 최신 시각, 사용자가 과거를 선택하면 그 시각을 유지한다. |

- **격자별 인구**가 있으면 2D 히트맵과 3D 대피 배정을 사용한다. **리·동별 시간 통계**는 현재 날짜와 범위에서 전체 격자 수, 관측 격자 수, 인구 합계를 내려받는다.
- **법정리·동 합계**만 있으면 구역별 색상과 통계를 표시한다. 출발점이 알려지지 않은 인구는 임의로 격자에 배분하지 않는다. 이 모드에서는 인구 배정 없이 도로 형상만 볼 수 있다.
- 자료의 관측 시각과 API 확인 시각은 다르다. 15분 간격은 화면의 조회 간격이며 공급기관의 관측 주기를 뜻하지 않는다.

## 제공기관에 보낼 요청문 초안

[천안시 공공데이터 상시 수요조사](https://www.cheonan.go.kr/bbs/BBSMSTR_000000000065/list.do)에서 아래 문구를 활용할 수 있다. 사이트에서 자동으로 신청하거나 외부에 자료를 보내지 않는다.

> 천안시 동남구·서북구 대피시설 접근성 연구를 위해 개인을 식별할 수 없는 시간별 유동인구 집계를 요청합니다. EPSG:5179 500m 또는 100m 정규 격자 코드, 한국 기준 날짜, 0~23시, 격자별 인구 수를 포함한 JSON API가 필요합니다. 100m 격자는 동일 시각에 한 사람이 하나의 격자에만 포함되고 서로 합산해도 되는지 확인 부탁드립니다. 격자 자료 제공이 어려우면 법정리·법정동 코드별 합계를 요청합니다. 개인 위치나 이동 이력은 필요하지 않습니다. 실인원과 누적 통행량 구분, 추정 방식, 미관측·소수 인원 비공개 기준, 갱신 주기, 무료 호출 한도와 출처 표시 조건을 알려 주세요. 대피지도에서 집계값을 공개하고 시간별 결과를 내려받는 것이 허용되는지도 확인 부탁드립니다.

## 공급처를 승인받은 뒤 연결하기

Supabase의 `shelter-atlas` 프로젝트에서 Edge Function Secrets를 설정한다. 제공기관의 인증 키는 브라우저 환경 변수, 저장소 또는 공급처 설정 URL에 넣지 않는다. 아래 예시는 입력 형식을 설명하는 자리표시자이며 실제로 연결한 기관 주소가 아니다.

```json
{
  "url": "https://data.example.go.kr/hourly",
  "source": "공개를 허용한 기관명과 기준",
  "unit": "grid",
  "fields": {"code":"GRID_CD","date":"date","hour":"hour","population":"population"}
}
```

- `ATLAS_HOURLY_PROVIDER`에는 위 JSON을 저장한다. 공개 재배포가 허용된 집계 전용 엔드포인트만 등록한다. 임의의 URL이나 키는 지도 요청으로 받을 수 없다.
- `ATLAS_HOURLY_API_KEY`는 필요한 경우에만 별도 비밀값으로 설정한다. 기관 API는 Bearer 인증, api.odcloud.kr은 serviceKey를 사용한다. 실제 인증 규격과 응답이 다르면 기관 명세에 맞는 변환기가 필요하다.
- HTTPS로 제공하는 go.kr, or.kr, ac.kr, re.kr 하위 도메인과 api.odcloud.kr만 허용한다. URL에는 쿼리와 임의 포트를 포함하지 않는다. 자료는 천안시 범위의 집계만 담아야 한다. 범위를 지정하는 쿼리가 필요한 제공처는 별도의 연동이 필요하다.
- 응답은 JSON이며 data 배열이 집계 행을 담는다. 일반 제공처는 한 번의 응답으로 제공한다. 공공데이터포털의 경우 page, perPage, currentCount와 matchCount 또는 totalCount로 누락을 검사한다. 한 번에 최대 70,000행, 10MiB, 15초까지 허용한다. 시 전체 하루치는 61,248행이다. 자료 저장과 장기 시계열 보관은 제공기관의 범위를 따른다.
- unit이 grid이면 지도와 같은 500m GRID_CD를 사용한다. area이면 AREA_CD에 10자리 법정리 코드 또는 법정동 코드(8자리와 끝에 00이 붙은 10자리)를 넣는다. fields로 원본 열 이름을 지정할 수 있다.
- 날짜는 YYYY-MM-DD, 시각은 한국 표준시 0~23, 인구는 0 이상 7자리 이하 정수다. null 또는 빈 문자열은 미관측이다. 중복 코드·시각, 다른 지역, 미래 또는 불완전한 응답은 전체를 적용하지 않는다. 시간대별 인구 자료인지, 개인정보 없이 집계된 것인지, 재공개가 가능한지는 운영자가 등록 전에 확인한다.

### 100m API 집계 연결

- 위 설정에서 unit은 grid로 유지한다. 100m 자료에만 sourceSize를 숫자 100으로 지정한다. 제공자가 같은 시각에 각 사람이 한 격자에만 속하고 합산 가능한 자료임을 확인한 후 exclusive를 true로 설정한다. 이 설정은 운영자의 확인을 기록하며 서버가 실제 사람의 중복 여부를 판별할 수는 없다.
- 기본 layout인 hourly에서는 한 행이 특정 격자의 한 시각이다. layout을 daily로 지정하면 하루치만 받고 각 행에서 hour 열을 제외한다. population 열은 00~23시 순서의 24칸 배열로 받는다. 미래 시각은 null로 두고 월평균, 방문 건수, 증감률과 합성 자료를 사용하지 않는다. 하루 전체의 100m 자료는 63,800행이며 기존 크기·시간 한도를 적용한다.
- 하위 격자 25개가 같은 시각에 모두 관측돼야 500m 합계를 생성한다. 결측·비공개는 0명으로 채우지 않는다. 값이 0인 격자는 포함한다. 합계가 없는 시각은 히트맵 및 3D 계산 대상에서 제외한다.
- API의 subgrid는 격자 대응 범위, sourceSize는 실제 공급 원본의 크기다. incomplete는 응답에 하나 이상의 하위 행이 있었지만 25개가 완전하지 않아 제외한 500m 격자와 시각의 조합 수다. 응답에 전혀 없는 격자는 여기 포함되지 않는다. 원본 100m별 인원과 하위 코드 목록은 브라우저로 보내지 않는다.

## 시간대별 관측 결과 해석

- 2D는 선택 범위의 하루 최대 격자 인구를 기준으로 상대 밀도를 표시한다. 시간대별로 관측된 격자 수가 다르면 합계 차이에 관측 범위의 영향이 포함된다. 0명은 관측에 포함하고 미관측은 제외한다.
- 3D는 선택 시간에 집계된 인원이 동시에 출발한다고 가정한다. 출발 범위를 리 하나로 좁히면 그 리의 인원만 같은 구 시설 정원을 사용한다. 시 전체를 동시에 분석했을 때와 배정 결과가 다를 수 있다.
- 도로는 2026년 12월 1일 표준노드링크의 선별된 구간을 양방향으로 사용한다. 양 끝에서 도로까지 각 250m 이내의 추정 연결 거리를 포함한다. 위 표의 경로는 시속 5km와 20분 한도 기준이다. 속도와 한도를 줄이면 연결 수가 줄 수 있다.
- 최대 배정은 수용 정원 내 총 배정 인원을 최대화한다. Huff 모형은 정원에 비례하고 거리의 제곱에 반비례하는 접근 가중치를 이용한다. 시간 내 갈 수 있는 경로가 없는 인원과 정원이 부족해 남은 인원을 나누어 표시한다.
- 청록 실선은 도로 형상, 주황 점선은 추정 연결, 이동 점은 배정된 그룹이다. 3D 격자 색은 경과 시간에 따른 미도착 비율이다. 관측된 인구를 입력하더라도 이동 결과는 시나리오 추정치다. 실제 보도, 횡단보도, 혼잡과 시설 개방 상태는 반영하지 않는다.

## 공개 API와 전처리

Supabase `shelter-atlas`의 `atlas-hourly` 함수는 공개 집계만 읽는다. [상태](https://ftmeorpmpdjklymzvnha.supabase.co/functions/v1/atlas-hourly/status)에서 `stamps`와 `source`를 확인한다. `/grid`는 법정구역과 코드, `/roads`는 좌표순 경로, `/siting`은 법정리 추가 후보와 전후 비교 자료, `/hours/YYYY-MM-DD/HH`는 한국 시각의 집계를 반환한다. 없는 시각은 HTTP 404와 `no_observations`로 응답한다. CORS는 공개 자료의 접근 권한을 대신하지 않는다. 공개 지도는 `ATLAS_HOSTING_ORIGIN`에 지정한 출처에서 집계를 조회한다. 배경·지형·건물은 전용 브이월드 함수에서 가져온다. `atlas-hourly` 하위의 지도 요청 경로는 로컬 전용이다.

공개 기준을 다시 생성할 때는 저장소 루트에서 다음을 실행한다. `--source`를 지정하면 기존 브이월드 경계 응답 폴더를 읽고 생략하면 경계 API에 요청한다. 원본 파일과 주소는 각 환경에 맞게 설정한다.

```powershell
$grid = 'E:\geo_ai_data\유동인구데이터26.12.19'
$folder = 'E:\geo_ai_data\[2026-12-01]NODELINKDATA'
$roads = @(Get-ChildItem -LiteralPath $folder -Filter MOCT_LINK.shp -Recurse)
if ($roads.Count -ne 1) { throw '분석할 표준노드링크 버전을 확인하세요.' }
Push-Location python
try {
  python -m pip install -r webgis/routes/requirements.txt
  python -m unittest discover -s tests
  if ($LASTEXITCODE) { throw '테스트 실패' }
  python -m webgis.hourly --grid $grid --links $roads[0].FullName
  if ($LASTEXITCODE) { throw '생성 실패' }
} finally { Pop-Location }
```

시간대별 인구는 배포용 파일에서 읽지 않는다. Python의 이전 방식으로 만든 `hours.json`도 함수에 포함하지 않는다. 지도용 데이터는 `supabase/functions/atlas-hourly/assets/` 아래의 `grid.json`, `roads.json`, `subcells.json`과 [추가 입지 분석](WebGIS-천안시-대피소-추가입지.md)에서 생성한 `siting.json` 네 개이며 Git 추적에서 제외한다. 기존 격자와 도로가 검증된 상태에서 대응표만 다시 만들 때는 python 폴더에서 `python -m webgis.finegrid --grid $grid`를 실행한다. 다음 절차는 데이터·API 갱신에만 사용한다. Firebase나 GitHub Pages를 갱신할 필요가 없다.

```powershell
$ref = 'ftmeorpmpdjklymzvnha'
$project = @(npx.cmd --yes supabase@3.8.0 projects list -o json | ConvertFrom-Json |
  Where-Object { $_.id -ceq $ref -and $_.name -ceq 'shelter-atlas' -and $_.status -eq 'ACTIVE_HEALTHY' })
if ($LASTEXITCODE -or $project.Count -ne 1) { throw 'shelter-atlas 확인 실패' }
npx.cmd --yes supabase@3.8.0 functions deploy atlas-hourly "--remote=$ref" --use-api
if ($LASTEXITCODE) { throw '배포 실패' }
Invoke-RestMethod "https://$ref.supabase.co/functions/v1/atlas-hourly/status"
```

이전 자료로 복구할 때는 해당 버전의 코드와 검증한 세 공간 자료 파일을 함께 복원한 후 같은 함수만 재배포한다. 회원, 게시판, 데이터베이스 스키마 변경은 필요 없다.
