# 천안시 시간대별 유동인구와 도로 대피 분석

[로컬 유동인구 화면](http://127.0.0.1:5397/#hourly) · [공개 자료 상태](https://ftmeorpmpdjklymzvnha.supabase.co/functions/v1/atlas-hourly/status)

## 화면 열기

기존 로컬 빌드가 있으면 저장소 루트에서 다음 명령을 실행하고 [지도](http://127.0.0.1:5397/#hourly)를 연다. 실행 중에는 같은 포트로 서버를 한 번 더 켤 필요가 없다.

```powershell
npm.cmd --prefix fronteend/fronted run preview -- --host 127.0.0.1 --port 5397 --strictPort
```

새 환경에서는 Node.js 24로 아래 명령을 먼저 실행한다. 기존 주제도용 `cheonan.json`이 필요하면 [주제도 생성 절차](WebGIS-배포-운영.md#천안시-주제도)를 따른다. 유동인구 화면은 별도 API에서 경계를 가져온다.

```powershell
npm.cmd --prefix fronteend/fronted ci --ignore-scripts --no-fund
npm.cmd --prefix fronteend/fronted test
npm.cmd --prefix fronteend/fronted run build
```

유동인구 메뉴는 `http`로 접속하는 `127.0.0.1`과 `localhost`의 5397, 4173, 5173 포트에서만 열린다. 격자 조회에 계정이나 별도 키는 필요 없다. 기존 회원 메뉴도 사용할 경우 빌드 시 `VITE_ATLAS_SUPABASE_URL`과 해당 프로젝트의 브라우저용 `VITE_ATLAS_SUPABASE_PUBLISHABLE_KEY`를 함께 설정한다. 관리자 키, 브이월드 발급키와 CLI 토큰은 빌드에 사용하지 않는다.

## 현재 제공하는 데이터

원본 격자 ZIP 29개에 들어 있는 DBF 속성표 145개에는 `GRID_CD`만 있었다. 인접 엑셀 두 파일은 시군구별 주간 유입·유출 건수다. 이 값으로 특정 리의 한 시간 인구를 정할 수 없다. [공공데이터포털의 천안시 시간대 자료](https://www.data.go.kr/data/88881/linkedData.do)는 행정동 단위이며 이용 목적이 제한돼 있다. [천안시 SKT 자료 안내](https://data.edmgr.kr/dataView.do?id=alldam_3124)에는 50m 원자료를 시군 단위로 월별 가공했다고 명시돼 있다. 두 자료 모두 집계에 사용하지 않았다.

| 구 | 500m 격자 | 한 개 이상 경로가 있는 격자 | 격자에서 시설까지의 경로 |
| --- | ---: | ---: | ---: |
| 동남구 | 1,760 | 149 | 420 |
| 서북구 | 792 | 175 | 1,068 |
| 천안시 | 2,552 | 324 | 1,488 |

국토교통부 브이월드 법정구역 경계의 원래 모양으로 격자 중심을 분류한다. 지도는 단순화한 경계를 쓴다. 148개 법정리와 31개 법정동 가운데 대흥동과 오룡동에는 500m 격자 중심점이 없다. 격자 중심이 없다는 사실만으로 그 지역에 사람이 없다고 해석할 수 없다.

현재 공개 관측 시각은 0개다. 이때는 격자 수 주제도와 **3D 도로 미리보기**를 사용한다. 기존 주제도·시뮬레이션 메뉴는 별도의 모의 수요 연구용이다.

## 실제 집계 연결

1. **유동인구**에서 구와 리·동을 선택하고 **격자 양식**을 누른다. 천안시 전체를 선택하면 모든 격자 코드가 포함된다.
2. 같은 좌표계와 해상도의 격자별 집계를 입력한다. 한 격자의 여러 시각은 행을 나누고 한국 표준시 기준으로 작성한다. 다른 해상도의 격자, 시군구 합계, 주간 통행량은 그대로 합칠 수 없다.
3. **집계 CSV 열기**에서 UTF-8 파일을 선택한다. 최대 16MB이며 개인별 이동 기록과 개인 식별자는 넣지 않는다. 각 자료의 출처, 추정 방식, 단위와 이용 권한을 먼저 확인한다.
4. 날짜와 시간을 바꾸고 지도에서 리·동을 선택한다. **리·동별 시간 통계**는 선택한 날짜에 자료가 있는 시각별로 전체 격자 수, 관측 격자 수, 관측 합계를 내려받는다.
5. 이동 한도, 속도와 배정 방식을 정하고 **3D 대피 경로 재생**을 누른다. 경로를 배정할 수 없는 경우 미배정 사유를 확인한다.

첫 줄과 열 순서는 `GRID_CD,date,hour,population`이다.

| 열 | 값 |
| --- | --- |
| `GRID_CD` | 내려받은 천안시 EPSG:5179 500m 코드 |
| `date` | 유효한 날짜, YYYY-MM-DD |
| `hour` | 0부터 23까지의 시각, 09처럼 두 자리도 가능 |
| `population` | 0 이상 7자리 이하 정수 인원. 빈칸은 미관측 |

코드만 남긴 미작성 행은 무시한다. 같은 격자·날짜·시각이 중복되거나 잘못된 값이 있으면 새 파일 전체를 적용하지 않는다. 본인 파일은 브라우저 메모리에서만 처리한다. **불러온 집계 지우기**나 새로고침으로 공개 상태로 돌아간다. 지도 배경과 건물 조회에는 화면 범위에 해당하는 타일 요청이 발생한다.

## 결과 해석

- 2D는 선택 범위의 하루 최대 격자 인구를 기준으로 상대 밀도를 표시한다. 시간대별로 관측된 격자 수가 다르면 합계 차이에 관측 범위의 영향이 포함된다. 0명은 관측에 포함하고 미관측은 제외한다.
- 3D는 선택 시간에 집계된 인원이 동시에 출발한다고 가정한다. 출발 범위를 리 하나로 좁히면 그 리의 인원만 같은 구 시설 정원을 사용한다. 시 전체를 동시에 분석했을 때와 배정 결과가 다를 수 있다.
- 도로는 2026년 12월 1일 표준노드링크의 선별된 구간을 양방향으로 사용한다. 양 끝에서 도로까지 각 250m 이내의 추정 연결 거리를 포함한다. 위 표의 경로는 시속 5km와 20분 한도 기준이다. 속도와 한도를 줄이면 연결 수가 줄 수 있다.
- 최대 배정은 수용 정원 내 총 배정 인원을 최대화한다. Huff 모형은 정원에 비례하고 거리의 제곱에 반비례하는 접근 가중치를 이용한다. 시간 내 갈 수 있는 경로가 없는 인원과 정원이 부족해 남은 인원을 나누어 표시한다.
- 청록 실선은 도로 형상, 주황 점선은 추정 연결, 이동 점은 배정된 그룹이다. 3D 격자 색은 경과 시간에 따른 미도착 비율이다. 관측된 인구를 입력하더라도 이동 결과는 시나리오 추정치다. 실제 보도, 횡단보도, 혼잡과 시설 개방 상태는 반영하지 않는다.

## 공개 API와 전처리

Supabase `shelter-atlas`의 `atlas-hourly` 함수는 공개 집계만 읽는다. [상태](https://ftmeorpmpdjklymzvnha.supabase.co/functions/v1/atlas-hourly/status)에서 `stamps`와 `source`를 확인한다. `/grid`는 법정구역과 코드, `/roads`는 좌표순 경로, `/hours/YYYY-MM-DD/HH`는 한국 시각의 집계를 반환한다. 없는 시각은 HTTP 404와 `no_observations`로 응답한다. CORS는 공개 자료의 접근 권한을 대신하지 않는다. 로컬 지도의 배경·지형·건물 경로는 기존 브이월드 요청 검증 코드를 재사용한다.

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

기본 실행은 관측값을 비운다. 공개 재배포가 허용된 집계를 제공할 때만 `--public-counts`에 CSV 경로와 `--public-source`에 출처 및 기준을 함께 추가한다. 로컬 파일 분석만 할 때는 전처리나 배포가 필요 없다. 함수에 동봉하는 방식이므로 배포 전 공개 가능 범위와 파일 크기를 확인한다. 큰 장기 시계열은 별도의 분할 저장 방식을 준비한 뒤 적용한다.

`supabase/functions/atlas-hourly/assets/`의 `grid.json`, `roads.json`, `hours.json`은 로컬 생성물이며 Git에서 제외한다. 검증을 마친 세 파일만 포함하여 프로젝트 루트에서 함수를 배포한다. 다음 절차는 데이터·API 갱신에만 사용한다. Firebase나 GitHub Pages를 갱신할 필요가 없다.

```powershell
$ref = 'ftmeorpmpdjklymzvnha'
$project = @(npx.cmd --yes supabase@3.8.0 projects list -o json | ConvertFrom-Json |
  Where-Object { $_.id -ceq $ref -and $_.name -ceq 'shelter-atlas' -and $_.status -eq 'ACTIVE_HEALTHY' })
if ($LASTEXITCODE -or $project.Count -ne 1) { throw 'shelter-atlas 확인 실패' }
npx.cmd --yes supabase@3.8.0 functions deploy atlas-hourly "--remote=$ref" --use-api
if ($LASTEXITCODE) { throw '배포 실패' }
Invoke-RestMethod "https://$ref.supabase.co/functions/v1/atlas-hourly/status"
```

이전 자료로 복구할 때는 해당 버전의 코드와 검증한 세 집계 파일을 함께 복원한 후 같은 함수만 재배포한다. 회원, 게시판, 데이터베이스 스키마 변경은 필요 없다.
