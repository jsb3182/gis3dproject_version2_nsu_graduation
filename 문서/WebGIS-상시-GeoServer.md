# 대피지도 전용 GeoServer 운영

[대피지도](https://jsb3182.github.io/gis3dproject_version2_nsu_graduation/#sim)는 기본적으로 GitHub Pages의 정적 WMTS 타일 111개를 사용한다. 별도의 [컨테이너](../backend/atlas-geoserver/Dockerfile)를 배포하면 거리 계산 근거 레이어를 WMS 1.1.1로 요청할 수 있다. [GitHub 실행 검사](../.github/workflows/atlas-geoserver.yml)는 기동과 지도 출력을 검증한 뒤 컨테이너를 종료한다. 계속 실행하려면 독립된 서버가 필요하다.

[512MiB 컨테이너 검사 기록](https://github.com/jsb3182/gis3dproject_version2_nsu_graduation/actions/runs/51338737169)에서 격자 1,346개의 EPSG:4326 이미지 2장과 EPSG:3857 이미지 12장을 확인했다. 후자는 최대 네 요청을 동시에 보냈다. 요청 직후 메모리는 435.7MiB였다. 이 값은 단일 실행의 측정치다.

## 무료 호스팅 선택

| 선택지 | 카드를 포함한 계정 확인 | 운영상 한계 |
| --- | --- | --- |
| [Northflank Sandbox](https://northflank.com/pricing) | 결제수단 인증 필요 | 절전 없는 무료 서비스 2개를 제공한다. [제공업체는 실험·취미 용도를 권장한다.](https://northflank.com/docs/v1/application/billing/pricing-on-northflank) |
| [Oracle Cloud Always Free](https://docs.oracle.com/en-us/iaas/Content/FreeTier/freetier_topic-Always_Free_Resources.htm) | [본인 및 카드 인증](https://www.oracle.com/cloud/free/faq/) 필요 | 홈 리전의 잔여 용량에 따라 생성이 어려울 수 있다. 유휴 VM은 회수될 수 있다. |
| [Render 무료 웹 서비스](https://render.com/hosting/java) | 서비스 정책 확인 필요 | 유휴 15분 후 절전한다. 상시 운영 대상에서 제외했다. |

연구용 데모의 우선 후보는 Northflank다. 현재 무료 할당량과 예상 요금이 0인지 생성 직전에 확인한다. 유료 요금제로 전환하거나 임의로 유휴 방지 요청을 보내지 않는다. 서비스 중단·무료 정책 변경에 대비해 정적 WMTS를 유지한다.

## Northflank Sandbox에 올리기

1. [Northflank](https://app.northflank.com/)에서 본인 계정과 결제수단을 인증하고 무료 Sandbox에 `shelter-atlas` 전용 프로젝트를 준비한다. 기존 서비스나 조직 설정을 변경하지 않는다.
2. [Git 저장소에서 배포하는 공식 절차](https://northflank.com/guides/how-to-deploy-a-docker-container-from-a-git-repository)에 따라 Combined Service를 선택하고 아래 값을 적용한다. 저장소가 공개돼 있어 개인 GitHub 토큰이 필요 없다.

| 항목 | 값 |
| --- | --- |
| 서비스 이름 | `atlas-geoserver` |
| 공개 Git 저장소 | `https://github.com/jsb3182/gis3dproject_version2_nsu_graduation` |
| 브랜치 | `codex/atlas-release` |
| Dockerfile | `/backend/atlas-geoserver/Dockerfile` |
| 빌드 컨텍스트 | `/` (저장소 루트) |
| 인스턴스 | 무료 한도 내 1개. 테스트 환경은 메모리 512MiB |
| 공개 포트 | HTTP 8080 한 개. 외부는 플랫폼의 HTTPS 주소만 사용 |
| 준비 상태 | HTTP GET `/healthz`, 서버 시작에 수 분 허용 |
| 영구 볼륨과 외부 DB | 사용하지 않음 |

[Northflank 서비스 설정](../backend/atlas-geoserver/northflank.json)은 이 저장소와 브랜치, 8080번 포트 하나와 준비 상태 검사를 지정한다. [공식 API 문서](https://northflank.com/docs/v1/api/project/services/create-combined-service)의 Combined Service 형식이다. 리소스 이름 `nf-compute-20`은 512MiB 사양을 가리킨다. 요금은 계정의 플랜에 따라 달라진다. 기존 프로젝트나 유료 플랜에 적용하지 않는다.

전용 Sandbox에 로그인된 공식 CLI를 사용할 경우 무료 할당량과 프로젝트 ID `shelter-atlas`를 확인한 후 저장소 루트에서 다음 명령으로 새 서비스만 생성할 수 있다. 동명 서비스가 있으면 생성을 중단하고 기존 설정을 확인한다. 이 명령에는 액세스 키를 적지 않는다.

```powershell
northflank create service combined --projectId shelter-atlas --noDefaults --file backend/atlas-geoserver/northflank.json
```

3. 배포 후 발급된 HTTPS 호스트 주소를 컨테이너 환경 변수 `ATLAS_PUBLIC_ORIGIN`에 넣고 다시 시작한다. 경로와 마지막 슬래시는 제외한다. QGIS에 보낼 WMS 연결 문서가 이 주소를 사용한다. Supabase 서비스 키·브이월드 키·SMTP 키·기존 GeoServer 비밀번호는 넣지 않는다.
4. 저장소 루트에서 아래 검사를 실행한다. `<공개호스트>`는 발급된 호스트로 바꾼다. 반환 이미지 3장의 형식과 크기, 허용 레이어, CORS, 연결 문서의 공개 주소를 확인한다. 검증 실패 시 공개 주소를 GitHub 변수에 등록하지 않는다.

```powershell
python backend/atlas-geoserver/smoke.py https://<공개호스트>
```

5. GitHub 저장소의 Actions 변수 `ATLAS_GEOSERVER_ORIGIN`을 같은 HTTPS 주소로 설정하고 `codex/atlas-release`의 [Pages 배포](../.github/workflows/atlas-pages.yml)를 실행한다. 배포 전 실제 WMS 이미지와 브라우저 접근 허용 헤더를 확인한다. 공개 화면의 **레이어 → 거리 계산 근거**에서 2D와 3D 모두 확인한다.
6. QGIS의 WMS 연결 주소는 `https://<공개호스트>/wms`다. 버전 1.1.1에서 `atlas:network` 레이어를 선택한다. 한 요청의 폭과 높이는 각 512픽셀 이하로 지정한다. 현재 지원하는 지도 좌표계는 EPSG:4326과 EPSG:3857이다.

## 보안 및 복구

- [빌드 허용 목록](../backend/atlas-geoserver/Dockerfile.dockerignore)과 명시한 복사 경로로 공개 격자, 변환 모듈과 서버 설정만 포함한다. 기존 PostGIS와 데이터 디렉터리를 공유하지 않는다. 원본 인구 자료나 계정은 이미지에 넣지 않는다.
- [공개 진입점](../backend/atlas-geoserver/gateway.py)은 허용한 WMS 요청에서 필요한 값만 뽑아 다시 조립한다. 내부 Tomcat은 `127.0.0.1:18080`에만 바인딩한다. 원격 관리자 화면, REST 관리 API, WFS와 임의 스타일은 제공하지 않는다. 관리자 암호는 기동마다 생성한다.
- 프론트는 WMS 타일 장애 시 같은 레이어의 Pages 타일로 전환한다. 계속 문제가 생기면 GitHub의 `ATLAS_GEOSERVER_ORIGIN`을 비우고 Pages를 다시 배포한다. 기존 서비스는 보존한다.
- 컨테이너의 상태, 메모리와 트래픽을 점검한다. 512MiB 시험 통과만으로 실제 동시 사용자 수나 무중단 운영을 보장하지 않는다. 새 격자를 반영하려면 [자료 갱신 절차](../python/README.md)를 따른 후 WMS와 WMTS를 같은 커밋에서 배포한다.
