# 천안시 민방위 대피소 최적지 선정 시스템

> **유전 알고리즘 기반 대피소 최적 배치 및 3D WebGIS 시각화 시스템**

## 천안시 전체 동적 대피 분석

[천안시 재난별 대피 실험](https://shelter-atlas-jsb3182.web.app/#city)에서 **재난별 대피 실험 → 복합재난 예시 → 재난과 설치 전후 재생**을 선택하면 두정동 인근 지진 1분 뒤 화재가 발생하는 가정을 2D·3D에서 비교한다. [재난 7종과 복합재난 강건 NSGA-II 재현 방법](문서/WebGIS-천안시-다중재난-강건배치.md)에 입력 자료, 옥외대피장소 도달성 상한, 고령층 가중치에 따른 상충 관계를 정리했다. 실제 예보·대피 안내로 사용하지 않는다.

[건물 용도별 수요와 강건 NSGA-II 사용법](문서/WebGIS-천안시-활동수요-강건배치.md)에서 2D·3D 미도착 히트맵, 설치 전후 배정, 다섯 수요 조건의 교차 평가 방법을 확인할 수 있다. 천안 두 구의 주간 이동량 예측은 시간대별 체류 인구와 구분하여 제공한다.

[천안시 통합 지도](https://shelter-atlas-jsb3182.web.app/#city)에서 31개 법정동과 148개 법정리를 함께 살펴본다. 주민등록인구가 확인된 178개 구역의 667,381명을 500m 격자 조각에 배분했다. 성환읍 학정리의 인구는 미집계다. 기본 10분 조건에서는 기존 시설에 297,414명, 성정동 두 곳과 다가동 한 곳을 추가하면 309,075명이 배정되는 것으로 추정했다.

- **분석 조건**에서 시간, 시설 수·정원, 고령층 가중치와 토지 선별 범위를 바꾼다. **화재 지정**으로 차단할 곳을 누르거나 시설을 폐쇄해 경로를 다시 계산한다.
- **배치안 비교**에서 NSGA-II, 단일 GA, 탐욕법, 무작위, P-Median과 MCLP 근사 결과를 바꿔 본다. **설치 전후 경로 재생**에서 2D·3D와 연령대를 선택하고 시간축을 움직인다.
- **미배정 원인**에서 동·리별 인원과 원인별 주제도를 확인한다. **분석 보고서**로 인쇄 가능한 HTML을 저장하고 **구역별 CSV**로 표를 받는다.

후보지는 현장 검토용 교차점이다. 자료 기준일과 실제 관측 범위, 통합 모형과 건물별 모형의 차이, 검증 수치와 재현법은 [동·리 통합 분석 문서](문서/WebGIS-천안시-동리통합-분석.md)에 정리했다.

## 천안시 법정리 대피소 추가 입지

[설치 전후 2D·3D 비교](https://shelter-atlas-jsb3182.web.app/#siting)에서 **목천읍 신계리 건물 예시 보기**를 누르면 건축물대장과 일대일로 연결한 브이월드 외곽선, 3D 모델과 연령별 보행시간을 살펴볼 수 있다. 주거용 주건축물 22,380동 중 16,183동을 연결했다. 148개 법정리 중 인구를 확인한 147개 리의 121,335명을 대상으로 분석했다. 인구 우선안에서 대피소 세 곳을 추가할 때 10분 내 배정 추정 인원은 32,998명에서 41,123명으로 늘었다. [다섯 가지 배치안과 건물별 연구 재현 방법](문서/WebGIS-천안시-건물별-대피분석.md)

건물별 인구는 법정리 총계를 배분한 추정치로 로컬 상세 파일에서만 확인할 수 있다. 공개 지도는 건물별 보행시간과 법정리별 배정 집계를 제공한다. 후보지는 현장 검토가 필요한 교차점이다.

[이전 경사 보정 격자 모형](https://shelter-atlas-jsb3182.web.app/?study=relief#siting)에서는 10분 내 배정이 21,332명에서 32,192명으로 바뀌었다. 출발점이 달라 두 모형의 총배정 인원을 직접 비교하기 어렵다. [화재 이력과 경사도 적용 방법](문서/WebGIS-천안시-건물화재-경사보행.md)

[이전 평지 모형](https://shelter-atlas-jsb3182.web.app/?study=flat#siting)은 모든 연령에 시속 4km를 적용했다. [평지 연구와 AI Hub 촬영 자료 검토](문서/WebGIS-천안시-상주인구-보행분석.md)

[기존 격자 기준](https://shelter-atlas-jsb3182.web.app/?study=grid#siting)에서는 2,218개 격자에 같은 가중치를 주고 최대 연결안, 분산안, 각 리의 단독 후보를 살펴본다. [기존 연구 재현 절차](문서/WebGIS-천안시-대피소-추가입지.md)

## 천안시 대피소 도로 접근성 연구

[천안 연구 지도](https://shelter-atlas-jsb3182.web.app/#hourly)에서 148개 법정리와 31개 법정동의 500m 격자 중심 2,552개를 비교한다. 시속 4km를 가정하면 같은 구의 대피소와 연결되는 중심은 10분 이내 119개(4.7%), 20분 이내 265개(10.4%)다. 시간대별 유동인구와 시설 정원은 이 비율에 사용하지 않는다.

지도에서 속도와 시간 기준을 바꾸고, 한 시설에만 연결되는 격자 밀도와 3D 경로를 확인할 수 있다. 리·동별 CSV는 지도에서 받는다. [자료 범위와 보고서 재현 방법](문서/WebGIS-시간대별-유동인구.md)과 [Supabase 자료 상태](https://ftmeorpmpdjklymzvnha.supabase.co/functions/v1/atlas-hourly/status)를 참고한다.

## 대피지도 공개판

[기본 웹 주소](https://shelter-atlas-jsb3182.web.app/)에서 2D·3D 지도와 도로 대피 모의실험을 이용할 수 있다. Firebase Hosting은 화면을 제공하고 지도 데이터, 회원·게시판과 지도 API는 Supabase의 `shelter-atlas`에 연결한다. [직접 배포 절차](문서/WebGIS-배포-운영.md#고정-주소에-직접-배포하기)를 참고한다.

[전국 대피소 검색](https://shelter-atlas-jsb3182.web.app/) · [지역 분석](https://shelter-atlas-jsb3182.web.app/#analysis) · [천안시 주제도](https://shelter-atlas-jsb3182.web.app/#themes) · [2D 주제도와 3D 건물](https://shelter-atlas-jsb3182.web.app/?view=split#themes) · [대피 시뮬레이션](https://shelter-atlas-jsb3182.web.app/#sim)

[회원가입](https://shelter-atlas-jsb3182.web.app/#signup) · [로그인](https://shelter-atlas-jsb3182.web.app/#login) · [지역 게시판](https://shelter-atlas-jsb3182.web.app/#board)

전국 등록 시설 17,290곳을 검색하고 천안시 동남구·서북구와 아산시 시설 인근에서 모의 배정 결과를 비교한다. 실제 개방 여부와 잔여 정원은 제공하지 않는다. 재난 시에는 관계기관의 최신 안내를 확인한다.

- **주제도**에서 천안시 2개 구, 43개 읍면동, 148개 법정리와 31개 법정동의 통계와 미배정 히트맵을 확인한다. 구역을 누르고 **주변 건물 3D**를 선택하면 해당 위치로 이동한다. 3D 건물을 누르면 모형 높이와 등록 층수, 반경 500m 시설, 격자 모의 배정 결과를 볼 수 있다.
- GitHub에는 소스와 검증 절차를 관리한다. Pages 자동 배포는 중지했다. 천안 경계 생성물은 [생성 절차](문서/WebGIS-배포-운영.md#천안시-주제도)를 따라 로컬에서 만들고 대피소 목록, 모의실험 격자, 도로 경로, WMTS 타일과 함께 Supabase Storage에 게시한다.
- [3D 지형과 건물](https://shelter-atlas-jsb3182.web.app/?view=3d#map)은 브이월드 3D 지도 API의 수치표고와 입체모형을 사용한다. 레이어에서 층수 기반 추정 모형으로 전환할 수 있다.
- [2D·3D 도로 대피 모의실험](https://shelter-atlas-jsb3182.web.app/?view=split#sim)에서 500m 격자와 12주 시군구 유입·유출 지수에 따른 모의 인구를 배정한다. 청록색 실선은 표준노드링크 도로, 주황색 점선은 추정 연결 구간이다. 차량용 도로 자료여서 보행 안전과 실제 통행 가능 여부는 별도 확인이 필요하다.
- [공개판 실행·검증·복구](문서/WebGIS-배포-운영.md) · [전처리와 GeoServer 레이어 갱신](python/README.md) · [초기 개편 계획](문서/WebGIS-개편-배포-계획안.md)
- 작업 브랜치는 `codex/atlas-release`이며, `fronteend/fronted`에서 Node.js 24로 `npm ci --ignore-scripts`와 `npm run dev`를 차례로 실행하면 된다. 키와 DB 없이 새 지도가 열린다.
- [가입과 게시판 점검](문서/WebGIS-회원-배포.md#공개판-점검) · [독립 GeoServer 배포와 복구](문서/WebGIS-상시-GeoServer.md)
- [회원·게시판 실행 및 Supabase 연결](문서/WebGIS-회원-배포.md) 가이드에 따라 Windows에서 `backend/gisgraduation_version2_backend/Start-Atlas.ps1`을 실행하면 [로컬 회원가입](http://127.0.0.1:8092/#signup)과 [게시판](http://127.0.0.1:8092/#board)을 사용할 수 있다. 공개판은 별도 Supabase 프로젝트 `shelter-atlas`를 쓴다. 비회원도 게시판을 조회할 수 있다. 가입 직후 로그인되며 사용자는 본인이 작성한 글을 수정·삭제할 수 있다.
- GeoServer로 미리 만든 거리 계산 근거 레이어를 [WMTS로 공개한다](https://ftmeorpmpdjklymzvnha.supabase.co/storage/v1/object/public/atlas-map/v1/WMTSCapabilities.xml). 아래 졸업작품 원본 기록과 현재 운영 환경에는 차이가 있다. 실시간 알림은 제공하지 않는다.

---

## 졸업작품 원본 기록

<div align="center">

[![License](https://img.shields.io/badge/License-Proprietary-red.svg)]()
[![Vue](https://img.shields.io/badge/Vue-3.5-brightgreen.svg)](https://vuejs.org/)
[![Spring Boot](https://img.shields.io/badge/Spring%20Boot-3.5.16-green.svg)](https://spring.io/)
[![PostgreSQL](https://img.shields.io/badge/PostgreSQL-13%2B-blue.svg)](https://www.postgresql.org/)
[![Cesium](https://img.shields.io/badge/Cesium.js-Latest-blue.svg)](https://cesium.com/)

</div>

---

## 프로젝트 정보

**지도교수**: 남서울대학교 드론공간정보공학과 유수홍 교수님

**개발팀**: 남서울대학교 캡스톤 디자인 2025년 6조
- 팀장: 정성범
- 팀원: 봉승아, 최민수, 김유민

⚠️ **무단 사용 금지** - 본 프로젝트의 모든 코드 및 산출물은 저작권으로 보호됩니다.

---

## 목차

- [프로젝트 개요](#프로젝트-개요)
- [주요 기능](#주요-기능)
- [기술 스택](#기술-스택)
- [시스템 아키텍처](#시스템-아키텍처)
- [설치 및 실행](#설치-및-실행)
- [환경 변수 설정](#환경-변수-설정)
- [프로젝트 구조](#프로젝트-구조)
- [주요 페이지](#주요-페이지)
- [스크린샷](#스크린샷)

---

## 프로젝트 개요

천안시 민방위 대피소의 최적 위치를 선정하고, 3D WebGIS 기반으로 시각화하는 풀스택 웹 애플리케이션입니다.

### 핵심 가치
- **공간 최적화**: Python 유전 알고리즘으로 150개 대피소의 최적 배치 계산
- **3D 시각화**: Cesium.js 기반 3D 지도에서 실시간 대피소 위치 확인
- **네트워크 분석**: PostGIS의 pgRouting을 활용한 최단 경로 분석
- **사용자 참여**: 게시판, 방명록을 통한 사용자 의견수렴
- **대피메시지 실시간 재공*
---

## 주요 기능

### 1. 3D 대피소 시각화 (GIS Analysis)
- **Cesium.js** 기반 3D 지도 렌더링
- 대피소, 건물, 도로, 지적도 레이어 표시
- 실시간 사용자 위치 추적
- 클릭 시 대피소 상세 정보 표시
### 2. 사용자 인증 시스템
- **Spring Security** 기반 JWT 인증
- 회원가입, 로그인, 아이디 찾기
- 로그인 상태 유지 및 자동 로그아웃
### 3. 커뮤니티 기능
- **게시판** (Userboard): 공지사항, 자유게시판
- **방명록** (UserGuestbook): 방문자 메시지
- **마이페이지**: 회원 정보 수정, 내 게시글 관리

### 4. 대피소 실시간 메시지 알림 
- 대피소 관련정보 api 를 통해서 실시간으로 사용자에게 알림

---

## 기술 스택

### Frontend
| 기술 | 버전 | 용도 |
|------|------|------|
| **Vue.js** | 3.5.25 | 프론트엔드 프레임워크 (Composition API) |
| **Vite** | 7.2.4 | 빌드 도구 및 개발 서버 |
| **Cesium.js** | Latest | 3D 지도 시각화 |
| **Bootstrap** | 5.3.8 | UI 컴포넌트 및 반응형 디자인 |
| **Pinia** | 3.0.4 | 상태 관리 |
| **Vue Router** | 4.6.4 | SPA 라우팅 |
| **Axios** | 1.13.2 | HTTP 클라이언트 |
| **Proj4** | 2.20.2 | 좌표계 변환 |

### Backend
| 기술 | 버전 | 용도 |
|------|------|------|
| **Spring Boot** | 4.0.0 | 백엔드 프레임워크 |
| **Spring Security** | - | 인증/인가 |
| **JPA/Hibernate** | - | ORM |
| **Java** | 17 | 프로그래밍 언어 |

### Database & GIS
| 기술 | 버전 | 용도 |
|------|------|------|
| **PostgreSQL** | 16+ | 관계형 데이터베이스 |
| **PostGIS** | - | 공간 데이터 확장 |
| **pgRouting** | - | 네트워크 분석 |

### Analysis
| 기술 | 용도 |
|------|------|
| **Python 3.x** | 유전 알고리즘 구현 |
| **psycopg2** | PostgreSQL 연결 |
| **ArcGIS Pro** | 공간 데이터 전처리 및 시각화 |

### External APIs
- **GeoServer WFS**: 병원 데이터 실시간 로딩
- **VWorld API**: 2D 베이스맵
- **Cesium Ion**: 3D 지형 및 이미지

---

## 시스템 아키텍처

```
┌─────────────────────────────────────────────────────────────┐
│                    PRESENTATION LAYER                        │
│                  Vue.js 3.5 + Cesium.js                      │
│  ┌──────────┐  ┌──────────┐  ┌─────────────────────┐       │
│  │ HomeView │  │ GISAnalysis│ │ Userboard/Guestbook │       │
│  │ (VWorld) │  │ (Cesium)  │  │   (Community)       │       │
│  └──────────┘  └──────────┘  └─────────────────────┘       │
└────────────────────────┬────────────────────────────────────┘
                         │ HTTPS/REST API (Axios)
┌────────────────────────┴────────────────────────────────────┐
│                     SERVICE LAYER                            │
│                Spring Boot 4.0.0 (Port 8080)                │
│  ┌──────────┐  ┌──────────┐  ┌──────────┐                  │
│  │  Member  │  │   Post   │  │ Guestbook│                  │
│  │Controller│  │Controller│  │Controller│                  │
│  └──────────┘  └──────────┘  └──────────┘                  │
│       │              │              │                        │
│  ┌──────────┐  ┌──────────┐  ┌──────────┐                  │
│  │ Service  │  │ Service  │  │ Service  │                  │
│  └──────────┘  └──────────┘  └──────────┘                  │
└────────────────────────┬────────────────────────────────────┘
                         │ JPA/Hibernate
┌────────────────────────┴────────────────────────────────────┐
│                      DATA LAYER                              │
│              PostgreSQL 13+ with PostGIS                    │
│  ┌──────────────────────────────────────────────────┐       │
│  │ Spatial Tables:                                  │       │
│  │ • hospital (대피소 데이터)                         │       │
│  │ • gis_build_2km (건물 후보지)                     │       │
│  │ • node_4km, link_4km (도로 네트워크)              │       │
│  │                                                  │       │
│  │ Application Tables:                              │       │
│  │ • member (회원)                                  │       │
│  │ • post (게시글)                                  │       │
│  │ • guestbook (방명록)                             │       │
│  └──────────────────────────────────────────────────┘       │
└────────────────────────┬────────────────────────────────────┘
                         │ psycopg2
┌────────────────────────┴────────────────────────────────────┐
│              ANALYSIS & OPTIMIZATION LAYER                   │
│                  Python Genetic Algorithm                    │
│  • Huff Model 기반 수용력 분석                                │
│  • pgr_dijkstra 최단 경로 계산                               │
│  • 150개 최적 대피소 선정                                     │
└─────────────────────────────────────────────────────────────┘

## 설치 및 실행

### 사전 요구사항
- **Node.js**: v20.19.0 이상 또는 v22.12.0 이상
- **npm**: 최신 버전
- **Java**: JDK 17
- **PostgreSQL**: 13 이상 (PostGIS 확장 필수)

### 1. 저장소 클론
```bash
git clone https://github.com/your-repo/cheonan-shelter-system.git
cd cheonan-shelter-system/fronteend/fronted
```

### 2. 의존성 설치
```bash
npm install
```

### 3. 환경 변수 설정
`.env.example`을 복사하여 `.env` 파일을 생성합니다:
```bash
cp .env.example .env
```

`.env` 파일을 열어 실제 API 키를 입력합니다:
```env
VITE_CESIUM_ION_TOKEN=your_actual_cesium_ion_token_here
```

> Cesium Ion 토큰은 [https://ion.cesium.com/tokens](https://ion.cesium.com/tokens)에서 발급받을 수 있습니다.

### 4. 개발 서버 실행
```bash
npm run dev
```

개발 서버가 `http://localhost:5173`에서 실행됩니다.

### 5. 프로덕션 빌드
```bash
npm run build
npm run preview
```

---

## 환경 변수 설정

본 프로젝트는 보안을 위해 API 키를 환경 변수로 관리합니다.

### `.env` 파일 생성
```env
# Cesium Ion API Token
VITE_CESIUM_ION_TOKEN=your_cesium_ion_token_here
```

### 백엔드 API 서버 설정
[app.config.js](./app.config.js)에서 환경별 API 서버 URL을 설정합니다:

```javascript
export const requestConfig = {
  baseUrl: isProduction
    ? "https://www.child119.com"      // 배포 환경
    : "http://localhost:8080",        // 개발 환경
};
```

---

## 프로젝트 구조

```
fronted/
├── src/
│   ├── api/                    # API 모듈
│   │   ├── auth.js            # 인증 API
│   │   ├── post.js            # 게시글 API
│   │   ├── guestbook.js       # 방명록 API
│   │   └── index.js           # Axios 인스턴스
│   ├── assets/                # 정적 자산
│   ├── components/            # 공통 컴포넌트
│   │   └── CesiumMap.vue      # Cesium 3D 지도 컴포넌트
│   ├── composables/           # Vue 컴포저블
│   │   ├── useCesium.js       # Cesium 로직
│   │   └── useBottomSheet.js  # 바텀시트 UI
│   ├── router/                # Vue Router 설정
│   │   └── index.js
│   ├── services/              # 비즈니스 로직
│   │   └── geoService.js      # GeoServer 연동
│   ├── stores/                # Pinia 스토어
│   │   ├── app.js
│   │   └── post.js
│   ├── utils/                 # 유틸리티 함수
│   │   ├── cesiumUtils.js     # Cesium 유틸
│   │   ├── tmapfunction.js    # Tmap API
│   │   ├── vworldfunction.js  # VWorld API
│   │   └── userService.js     # 사용자 상태 관리
│   ├── views/                 # 페이지 컴포넌트
│   │   ├── HomeView.vue       # 홈 ()
│   │   ├── GISAnalysis.vue    # 3D 대피소 지도
│   │   ├── login.vue          # 로그인
│   │   ├── sginup.vue         # 회원가입
│   │   ├── mypage.vue         # 마이페이지
│   │   ├── Userboard.vue      # 게시판
│   │   ├── UserGuestbook.vue  # 방명록
│   │   └── DisasterView.vue   # 실시간 재난문자 알림이
│   ├── App.vue                # 루트 컴포넌트
│   └── main.js                # 앱 진입점
├── .env.example               # 환경 변수 예제
├── .gitignore
├── app.config.js              # 앱 설정
├── package.json
├── vite.config.js             # Vite 설정
└── README.md
```

---

## 주요 페이지

| 페이지 | 라우트 | 설명 | 인증 필요 |
|--------|--------|------|----------|
| **홈** | `/` | 응급실 실시간 병상 정보 (VWorld 2D 지도) | ✗ |
| **3D 대피소 지도** | `/GISAnalysis` | Cesium 기반 대피소 3D 시각화 | ✗ |
| **로그인** | `/login` | 사용자 로그인 | ✗ |
| **회원가입** | `/signup` | 신규 회원 가입 | ✗ |
| **마이페이지** | `/mypage` | 회원 정보 수정 | ✓ |
| **게시판** | `/Userboard` | 공지사항, 자유게시판 | ✓ |
| **방명록** | `/UserGuestbook` | 방문자 메시지 작성 | ✓ |

---

## 스크린샷

### 제작 완료 된 화면 
홈화면 전국 민방위 대피소 지오코딩및 postgresql에 정제하여 4326 좌표 계로 저장
<img width="1873" height="947" alt="image" src="https://github.com/user-attachments/assets/32156009-ba25-44d4-99af-fd1f24ee7ea4" />

### 공간분석 결과 페이지 Geo Server cesumi.js 사용
<img width="1839" height="909" alt="image" src="https://github.com/user-attachments/assets/1b566037-0d6b-4e4b-ad89-7091fe9a7379" />

### 게시판 기능 
<img width="991" height="912" alt="image" src="https://github.com/user-attachments/assets/e3e0a345-741d-47ba-be9a-a8520aa48add" />

### 방문록 기능 
<img width="997" height="891" alt="image" src="https://github.com/user-attachments/assets/62ddc783-9026-4cbe-9622-d7afab9b79f7" />
### 실시간 대피소 정보 제공 페이지
<img width="946" height="959" alt="image" src="https://github.com/user-attachments/assets/a35dba6f-8d80-46f8-aa1a-ff5610b301e7" />

### 시스템 아키텍처
<img width="768" height="553" alt="image" src="https://github.com/user-attachments/assets/15f13d65-c699-479c-88e7-cb5c55d60238" />


---

## 라이선스

본 프로젝트는 **Proprietary License**로 보호됩니다. 무단 사용, 복제, 배포를 금지합니다.

---

## 문의

프로젝트 관련 문의는 팀장 정성범에게 연락해주세요.
