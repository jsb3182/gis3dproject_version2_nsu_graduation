"""웹과 같은 자료판으로 천안시 법정리 대피소 추가 입지 비교 보고서를 작성한다."""
import json
import math
import subprocess

from reportlab.lib.colors import HexColor

from .access_report import (ReportLayout, OUT, FRONT, L, R, H, INK, MUTED, TEAL, LIGHT, GOLD,
                            FAINT, register_fonts)

PURPLE = '#6343ac'
URL = 'https://shelter-atlas-jsb3182.web.app/#siting'


class SitingReport(ReportLayout):
    def __init__(self, data):
        super().__init__(data, '천안시 법정리 대피소 추가 입지 연구', '천안시-법정리-대피소-추가입지.pdf')
        self.maximum = data['max']
        self.spread = data['spread']

    def overview(self):
        self.page(1, '연구 요약', '천안시 법정리 대피소 추가 입지 연구',
                  '시설 세 곳을 추가할 때 새로 연결되는 500m 격자 수와 법정리 수를 함께 비교했다.')
        self.table(150, ['비교안', '10분 내 연결', '연결률', '신규 연결 리', '연결 없는 리'],
                   [L+8, 243, 337, 441, R-8], [
                       ['설치 전', '27개', '1.22%', '해당 없음', '131곳'],
                       ['최대 연결안', '41개', '1.85%', '9곳', '122곳'],
                       ['리별 분산안', '40개', '1.80%', '10곳', '121곳']
                   ], 28, 2)
        self.text(L, 297, '최대 연결안 적용 전후', 14, INK, True)
        self.text(R, 297, '법정리 148곳   /   격자 중심 2,218개   /   시속 4km', 9, TEAL, True, 'right')
        for i, (key, label) in enumerate([('old', '설치 전'), ('next', '세 곳 추가 가정')]):
            x = L+i*264
            self.text(x+119, 322, label, 10, INK, True, 'center')
            self.map(x, 332, 242, 226, key)
        for x, key, text in [(L, 'zero', '연결 격자 없음'), (218, 'served', '연결 격자 있음'),
                             (390, 'gain', '추가 설치로 개선')]:
            self.rect(x, 581, 12, 10, self.data['palette'][key])
            self.text(x+19, 590, text, 9, MUTED)
        self.text(L, 616, '도심 법정동 31곳은 흰색으로 비웠다. 출발점은 각 격자의 중심이며 모든 중심에 같은 가중치를 줬다.', 9, MUTED)
        self.line(639)
        self.text(L, 668, '후보 한 곳을 바꾸면 개선되는 리가 한 곳 늘어난다.', 13.5, TEAL, True)
        self.paragraph(697, [
            '공통 후보는 목천읍 서리와 성환읍 복모리 남서쪽이다. 남은 한 곳을 복모리 북동쪽에서',
            '직산읍 자은가리로 옮기면 신규 연결 격자는 14개에서 13개로 줄고, 처음 연결되는 리는',
            '9곳에서 10곳으로 늘어난다. 더 많은 리를 연결하려면 분산안을 먼저 현장에서 검토할 수 있다.',
            '이 수치는 도로망 연결을 비교한 결과다. 유동인구와 실제 대피 가능 인원은 계산하지 않았다.'
        ], leading=19)

    def sketch(self, pin, cx, cy):
        # 각 권역 안의 실제 도로 형상을 사용한다. 선 두께·표시점 크기는 개념도 크기에 맞춘다.
        lines = pin['lines']
        lon, lat = pin['lon'], pin['lat']
        k = math.cos(math.radians(lat))
        reach = max(max(abs(x-lon)*k, abs(y-lat)) for line in lines for x, y in line)
        scale = 48/reach

        def xy(p):
            return cx+(p[0]-lon)*k*scale, H-cy+(p[1]-lat)*scale

        self.c.setStrokeColor(HexColor(PURPLE))
        for line in lines:
            pts = [xy(p) for p in line]
            self.c.setLineWidth(1.5)
            self.c.setDash()
            for j in range(1, len(pts)-2):
                self.c.line(*pts[j], *pts[j+1])
            self.c.setDash(2, 2)
            self.c.line(*pts[0], *pts[1])
            self.c.line(*pts[-2], *pts[-1])
        self.c.setDash()
        self.c.setFillColor(HexColor(TEAL))
        for line in lines:
            self.c.circle(*xy(line[0]), 2.7, stroke=0, fill=1)
        self.c.setFillColor(HexColor(PURPLE))
        self.c.circle(cx, H-cy, 5, stroke=0, fill=1)

    def candidates(self):
        self.page(2, '현장 검토 권역', '세 곳을 고르는 두 가지 방법',
                  'A와 C는 두 안에 공통이다. 지도에서 B를 선택하면 각 안에서 달라지는 위치와 경로가 보인다.')
        rows = [(self.maximum['pins'][0], '두 안 공통'), (self.maximum['pins'][1], '최대 연결안'),
                (self.spread['pins'][1], '리별 분산안'), (self.maximum['pins'][2], '두 안 공통')]
        for i, (pin, label) in enumerate(rows):
            top = 148+i*140
            self.rect(L, top, 128, 120, FAINT)
            self.sketch(pin, L+64, top+60)
            x = L+146
            self.text(x, top+17, f"{pin['letter']}   /   {label}", 10, PURPLE, True)
            self.text(x, top+43, f"{pin['district']} {pin['area']}", 15, INK, True)
            self.text(R, top+43, f"+{pin['gain']}개", 14, TEAL, True, 'right')
            self.text(x, top+64, f"북위 {pin['lat']:.6f}°     동경 {pin['lon']:.6f}°", 9.5, MUTED)
            self.text(x, top+90, '새로 연결되는 격자의 소속 리', 9, TEAL, True)
            self.text(x, top+108, ' · '.join(pin['benefits']), 9.4, INK, width=R-x)
            self.line(top+130)
        self.paragraph(728, [
            '보라색 점은 교차점, 녹색 점은 출발 격자 중심이다. 점선은 도로 밖 추정 연결 구간이다.',
            '도식은 북쪽이 위이며 권역별 축척이 다르다. 좌표는 주변 부지 검토를 위한 도로망 기준점이다.',
            '실제 설치에는 부지 확보, 보행 안전, 시설 출입 가능성 등 별도의 현장 검토가 필요하다.'
        ], size=9.7, leading=17)

    def gaps(self):
        self.page(3, '법정리별 차이', '어떤 리에서 접근성이 부족한가?',
                  '보유 도로 자료에서 10분 내 연결이 한 건도 없는 법정리는 동남구 78곳, 서북구 53곳이다.')
        self.text(L, 163, '연결이 없고 미연결 격자 수가 많은 리', 13, INK, True)
        self.text(R, 163, '각 리 내부에 한 곳만 추가하는 별도 가정', 9, TEAL, True, 'right')
        largest = sorted([r for r in self.areas if not r['before']], key=lambda r: -r['total'])[:8]
        self.table(181, ['법정리', '전체 격자', '적격 후보', '연결 증가', '남는 미연결'],
                   [L+8, 243, 342, 439, R-8],
                   [[r['name'], f"{r['total']}개", f"{r['eligible']}곳",
                     f"+{r['local']}개" if r['eligible'] else '후보 없음',
                     f"{r['total']-r['local']}개"] for r in largest], 25, 1)
        self.paragraph(435, [
            '광덕면 광덕리는 격자 중심 80개 중 한 곳도 기준 시간 안에 연결되지 않았다. 이 리의 적격 후보',
            '16곳을 대조하면 가장 좋은 한 곳을 추가해도 2개만 연결된다. 면적이 큰 리는 산지나 농지가',
            '많을 수 있으므로 미연결 격자 수를 곧바로 주민 수나 시설 신설 우선순위로 환산할 수 없다.'
        ], size=10.2)
        self.line(497)
        self.text(L, 531, '단독 후보가 없는 26개 리', 13, INK, True)
        self.table(547, ['후보 선별 단계', '제외된 리', '대표 사례'], [L+8, 362, R-8], [
            ['세 갈래 이상 교차점 없음', '23곳', '병천면 관성리 등'],
            ['기존 대피시설 반경 300m 이내', '1곳', '입장면 기로리'],
            ['리 안에서 새로 연결되는 격자 없음', '2곳', '성거읍 삼곡리 · 직산읍 수헐리']
        ], 29)
        self.rect(L, 688, R-L, 85, LIGHT)
        self.text(L+14, 710, '리 안에 후보가 없어도 인접 리의 영향을 확인한다.', 11, TEAL, True)
        self.paragraph(732, [
            '선별된 도로 자료의 한계로 보행로가 누락될 수 있다. 해당 리 안에 단독 후보가 없어도',
            '인접 리의 신규 시설로 연결될 수 있다. 함께 제공하는 표에서 전체 배치안 열을 따로 확인한다.'
        ], L+14, 9.8, INK, 17)

    def validation(self):
        self.page(4, '모의실험과 검증', '같은 출발점과 시간으로 비교하기',
                  '모든 출발점은 동시에 출발한다. 시간 안에 목적지까지 이어지는 경로가 있는 중심만 도착으로 센다.')
        self.text(L, 165, '시간별 누적 도착 격자 수', 13, INK, True)
        self.text(R, 165, '시속 4km  ·  종료 시간 10분', 9, TEAL, True, 'right')
        series = self.maximum['timeline']
        self.table(183, ['경과 시간', '설치 전', '최대 연결안', '리별 분산안'], [L+8, 246, 397, R-8],
                   [[f'{m}분', f'{old}개', f'{new}개', f"{self.spread['timeline'][i][2]}개"]
                    for i, (m, old, new) in enumerate(series)], 25, 5)
        self.paragraph(362, [
            '설치 전과 선택한 배치안 양쪽에서 10분 내 경로가 없는 중심은 지도 재생에서 제외하고',
            '연결률의 분모에는 포함한다. 각 경로를 지나는 점은 격자 중심 하나를 나타낸다.'
        ])
        self.line(402)
        parts = [
            ('자료와 거리', [
                '2025년 격자와 브이월드 법정리 경계, 천안시 기존 대피소 130곳을 사용했다. 시설 목록의',
                '최종 갱신 기록은 2026년 1월 1일이다. 2026년 12월 1일 표준노드링크의 선별된 일반 도로를',
                '양방향으로 연결했다. 양 끝의 추정 연결은 각각 최대 250m, 전체 한도는 약 667m다.'
            ]),
            ('후보 선정', [
                '법정리 안의 세 갈래 이상 교차점 2,456곳 중 기존 시설과 300m를 넘게 떨어진 곳은 2,169곳이다.',
                '해당 리에 새 연결이 생기는 1,993곳을 남겼다. 출발지와 시설의 구가 같아야 하며, 리 경계를',
                '넘는 경로를 허용한다. 단독 검토에서는 선택한 리 안의 개선만 센다.'
            ]),
            ('유전 탐색과 검산', [
                '후보 세 곳의 조합 40개를 시작으로 24세대 동안 상위 10개를 보존하고 교차와 돌연변이를',
                '적용했다. 신규 격자 수, 처음 연결되는 리 수, 짧은 경로 합 순으로 평가했다. 분기 한정법으로',
                '중복 없는 최대 증가량 14개와 분산안 13개를 확인했다. 최적성은 이 후보와 평가 기준에 한정된다.'
            ]),
            ('남는 불확실성', [
                '선별 도로의 누락과 구 경계는 결과에 영향을 준다. 인구, 정원, 대기 시간, 경사, 통행 가능 여부는',
                '반영하지 않았다. 경로가 없다는 결과만으로 실제로 대피할 수 없다고 단정할 수 없다.'
            ])
        ]
        for index, (label, body) in enumerate(parts):
            top = 427 + index*84
            self.text(L, top, f'{index+1:02d}    {label}', 10.6, TEAL, True)
            self.paragraph(top+19, body, L+27, 9.9, MUTED, 16)
        self.rect(L, 740, R-L, 33, LIGHT)
        self.text(L+13, 761, '설치 전후 비교 지도 열기', 10, TEAL, True)
        self.text(R-13, 761, URL, 9, TEAL, False, 'right')
        self.c.linkURL(URL, (L, H-773, R, H-740), relative=0)


def main():
    register_fonts()
    data = json.loads(subprocess.check_output(['node', 'scripts/cheonan-siting.mjs'], cwd=FRONT))
    OUT.mkdir(parents=True, exist_ok=True)
    report = SitingReport(data)
    report.overview()
    report.candidates()
    report.gaps()
    report.validation()
    report.c.save()
    # GIS에서 중복 집계하지 않도록 공통 후보는 한 지점으로 기록한다.
    features = {}
    for group, field in [('max', 'maximum'), ('spread', 'distributed')]:
        for pin in data[group]['pins']:
            key = (pin['lon'], pin['lat'])
            feature = features.setdefault(key, {
                'type': 'Feature', 'geometry': {'type': 'Point', 'coordinates': list(key)},
                'properties': {'district': pin['district'], 'name': pin['area'], 'letter': pin['letter'],
                               'role': '연구용 교차점 주변 검토 기준점', 'maximum': False, 'distributed': False}
            })
            feature['properties'].update({field: True, field+'_gain': pin['gain'],
                                          field+'_areas': ', '.join(pin['benefits'])})
    points = {'type': 'FeatureCollection', 'features': list(features.values())}
    (OUT / '천안시-추가후보-참조점.geojson').write_text(
        json.dumps(points, ensure_ascii=False, indent=2)+'\n', encoding='utf-8')
    (OUT / '천안시-법정리-설치전후.csv').write_bytes(data['csv'].encode('utf-8'))


if __name__ == '__main__':
    main()
