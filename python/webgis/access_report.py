"""천안 연구 화면의 집계를 그대로 사용해 인쇄용 PDF와 비교표를 로컬에 만든다."""
import json
import math
import os
import subprocess
from pathlib import Path

from reportlab.lib.colors import HexColor
from reportlab.lib.pagesizes import A4
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.pdfgen import canvas

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / 'output' / 'pdf'
FRONT = ROOT / 'fronteend' / 'fronted'
URL = 'https://shelter-atlas-jsb3182.web.app/#hourly'
W, H = A4
L, R = 43, W - 43
INK, MUTED, TEAL, BLUE = '#142f45', '#4a6272', '#006d70', '#225c8f'
RULE, FAINT, LIGHT, GOLD = '#c1d6dc', '#eef5f6', '#dff2ef', '#a55619'
TIMES = ['5', '10', '15', '20']


def rate(row):
    return '산출 불가' if row['rate'] is None else f"{row['rate']:.1f}%"


def count(row):
    return f"{row['within']:,}개"


class ReportLayout:
    def __init__(self, data, title, filename):
        self.data = data
        self.areas = data['areas']
        self.title = title
        self.c = canvas.Canvas(str(OUT / filename), pagesize=A4, pageCompression=1, lang='ko-KR')
        self.c.setTitle(title)
        self.c.setAuthor('대피지도 | 천안 연구')
        self.c.setSubject('500m 격자와 표준노드링크로 비교한 법정리·동의 연결률')

    def text(self, x, y, value, size=10.5, color=INK, bold=False, align='left', width=None):
        font = 'KoreanB' if bold else 'Korean'
        span = pdfmetrics.stringWidth(value, font, size)
        if width and span > width:
            raise ValueError(f'문장 너비 확인 {span:.1f}/{width} {value}')
        x -= span * {'left': 0, 'center': .5, 'right': 1}[align]
        if x < 30 or x + span > W - 30:
            raise ValueError(f'여백을 넘는 문장 {value}')
        self.c.setFont(font, size)
        self.c.setFillColor(HexColor(color))
        self.c.drawString(x, H - y, value)

    def line(self, y, x=L, end=R, color=RULE, thickness=.6):
        self.c.setStrokeColor(HexColor(color))
        self.c.setLineWidth(thickness)
        self.c.line(x, H - y, end, H - y)

    def rect(self, x, y, w, h, color):
        self.c.setFillColor(HexColor(color))
        self.c.rect(x, H-y-h, w, h, stroke=0, fill=1)

    def paragraph(self, y, lines, x=L, size=10.5, color=MUTED, leading=18):
        for i, value in enumerate(lines):
            self.text(x, y + i*leading, value, size, color)

    def page(self, number, category, title, subtitle):
        if number > 1:
            self.c.showPage()
        self.c.bookmarkPage(str(number))
        self.c.addOutlineEntry(category, str(number))
        self.rect(L, 31, 4, 11, TEAL)
        self.text(L+11, 41, '대피지도   /   천안 연구', 9, TEAL, True)
        self.text(R, 41, f'{number:02d}    {category}', 9, MUTED, True, 'right')
        self.line(54)
        self.text(L, 99, title, 24, INK, True)
        self.text(L, 124, subtitle, 11, MUTED)
        self.line(792)
        self.text(L, 812, self.title + '     /     2026. 12.     /     연구용 공간 분석', 8.5, MUTED)
        self.text(R, 812, f'{number}   /   4', 9, TEAL, True, 'right')

    def table(self, top, titles, xs, rows, step=30, highlight=None):
        self.rect(L, top, R-L, 26, FAINT)
        for i, row in enumerate([titles, *rows]):
            y = top + 17 if not i else top + 26 + step*(i-.5) + 3.5
            if i:
                self.line(top+26+i*step)
            active = i == highlight
            for j, value in enumerate(row):
                width = xs[1]-xs[0]-8 if j == 0 else xs[j]-xs[j-1]-5
                self.text(xs[j], y, value, 9 if not i else 10,
                          TEAL if active else INK if i else MUTED, active or j == 0 or i == 0,
                          'right' if j else 'left', width if j != 1 else None)

    def map(self, x, y, w, h, time):
        # 북쪽이 위다. 보고서에서는 천안 중앙 위도로 경도 폭을 보정한 경계 개요도만 그린다.
        coords = [p for a in self.areas for poly in a['polygons'] for ring in poly for p in ring]
        lons, lats = zip(*coords)
        west, east, south, north = min(lons), max(lons), min(lats), max(lats)
        k = math.cos(math.radians((south + north) / 2))
        scale = min(w/((east-west)*k), h/(north-south))

        def xy(p):
            return (x+w/2+(p[0]-(west+east)/2)*scale*k, H-y-h/2+(p[1]-(north+south)/2)*scale)

        self.c.setStrokeColor(HexColor('#88abb2'))
        self.c.setLineWidth(.36)
        self.c.setLineJoin(1)
        for a in self.areas:
            self.c.setFillColor(HexColor(a['records'][time]['color']))
            for poly in a['polygons']:
                path = self.c.beginPath()
                for ring in poly:
                    path.moveTo(*xy(ring[0]))
                    for pt in ring[1:]:
                        path.lineTo(*xy(pt))
                    path.close()
                self.c.drawPath(path, stroke=1, fill=1, fillMode=0)
        self.text(x+13, y+12, 'N', 8, INK, True, 'center')
        self.c.setStrokeColor(HexColor(INK))
        self.c.setLineWidth(1)
        self.c.line(x+13, H-y-17, x+13, H-y-31)
        self.c.line(x+13, H-y-17, x+10, H-y-23)
        self.c.line(x+13, H-y-17, x+16, H-y-23)
        self.line(y+h-10, x+6, x+6+scale*5/111.2, INK, 1.5)
        self.text(x+6, y+h+1, '약 5km', 7.5, MUTED)


class Report(ReportLayout):
    def __init__(self, data):
        super().__init__(data, '천안시 민방위 대피소 도로 접근성 연구', '천안시-대피소-도로접근성-연구.pdf')
        self.city = data['sensitivity']['4']
        self.groups = sorted(data['groups'], key=lambda row: row['name'])

    def summary(self):
        base, long = self.city['10'], self.city['20']
        self.page(1, '연구 요약', '천안시 민방위 대피소 도로 접근성',
                  '같은 구의 대피소까지 걸어서 10분과 20분 안에 연결되는 격자 중심은 얼마나 될까?')
        self.rect(L, 149, R-L, 91, FAINT)
        for i, (label, value, note) in enumerate([
                ('분석 범위', f"{base['n']:,}개", '500m 격자 중심 · 시설 130곳'),
                ('10분 내 연결', rate(base), f"{count(base)} · 리·동 40곳"),
                ('20분 내 연결', rate(long), f"{count(long)} · 리·동 60곳")]):
            x = L+15+i*169
            self.text(x, 169, label, 9.5, MUTED, True)
            self.text(x, 202, value, 23, INK if not i else TEAL, True)
            self.text(x, 225, note, 9.2, MUTED)
        self.text(L, 276, '시간 기준에 따른 리·동별 도로 연결률', 14, INK, True)
        self.text(R, 276, '보행 속도 가정  4km/h', 9.5, TEAL, True, 'right')
        for i, t in enumerate(['10', '20']):
            left = L+264*i
            self.text(left+115, 307, f'{t}분 이내', 11, INK, True, 'center')
            self.map(left, 316, 243, 238, t)
        labels = ['0%', '0% 초과~10% 미만', '10~25% 미만', '25~50% 미만', '50% 이상', '산출 불가']
        for x, color, title in zip([L, 96, 213, 310, 407, 486], self.data['colors'], labels):
            self.rect(x, 577, 11, 9, color)
            self.text(x+16, 585, title, 8.4, MUTED)
        self.text(L, 612, '법정리 148개와 법정동 31개를 분류했다. 대흥동과 오룡동에는 500m 격자 중심이 없다.', 9.5, MUTED)
        self.line(635)
        self.text(L, 666, '기준을 10분에서 20분으로 늘리면 146개 중심이 추가로 연결된다.', 13, TEAL, True)
        self.paragraph(693, [
            '10분에는 연결 격자가 없었지만 20분에는 생기는 리·동이 20곳이다. 시간 기준에 따라 같은 도로망과',
            '같은 시설을 사용해도 접근 가능한 범위가 달라진다. 두 지도 모두 같은 색 구간을 사용했다.',
            '모든 격자 중심을 한 번씩 센다. 사람이 없는 산지나 농지도 포함될 수 있어 이 비율을 시민의',
            '대피 가능 비율로 해석할 수 없다. 시간대별 유동인구와 시설 수용 인원은 계산에서 제외했다.'
        ], leading=20)

    def comparison(self):
        self.page(2, '두 구 비교', '동남구와 서북구의 차이',
                  '시속 4km를 가정하면 10분 내 도로 연결률은 동남구 2.4%, 서북구 9.7%다.')
        self.text(L, 163, '시간 기준별 연결률', 14, INK, True)
        for x, label, color in [(401, '동남구', TEAL), (481, '서북구', BLUE)]:
            self.rect(x, 155, 10, 9, color)
            self.text(x+15, 163, label, 9, MUTED)
        for tick in range(5):
            x = 98 + tick*100
            self.rect(x, 189, .45, 172, RULE)
            self.text(x, 183, f'{tick*5}%', 8, MUTED, False, 'center')
        for i, t in enumerate(TIMES):
            y = 194+44*i
            self.text(L+4, y+17, t+'분', 10, INK, True)
            for j, g in enumerate(self.groups):
                stat, color = g['totals'][t], [TEAL, BLUE][j]
                width = stat['rate']*20
                self.rect(98, y+14*j, width, 10, color)
                self.text(105+width, y+14*j+9, rate(stat), 9, color, True)
        self.table(382, ['구역', '대피소', '격자 중심', '5분', '10분', '15분', '20분'],
                   [L+8, 181, 267, 334, 403, 472, R-8],
                   [[g['name'], f"{g['sites']}곳", f"{g['totals']['10']['n']:,}개",
                     *[count(g['totals'][t]) for t in TIMES]]
                    for g in [*self.groups, {'name': '천안시', 'sites': 130, 'totals': self.city}]], 26, 3)
        self.paragraph(511, [
            '동남구는 서북구보다 격자 중심이 968개 많고 시설은 44곳 적다. 시 전체 연결률은 두 구의',
            '연결 격자를 합산해 전체 2,552개로 나눴다. 시설 분포나 도로망의 영향은 따로 추정하지 않았다.'
        ])
        self.text(L, 574, '가정한 보행 속도에 따라 결과가 얼마나 달라질까?', 13, INK, True)
        self.table(591, ['보행 속도', *[t+'분 이내' for t in TIMES]], [L+8, 226, 331, 436, R-8],
                   [[s+'km/h', *[count(row[t]) + '  ·  ' + rate(row[t]) for t in TIMES]]
                    for s, row in self.data['sensitivity'].items()], 28, 2)
        self.paragraph(726, [
            '같은 10분에도 시속 3km에서는 80개, 시속 5km에서는 166개가 연결된다. 속도가 달라지면',
            '한도 거리도 500m에서 약 833m로 바뀐다. 이 비교에는 경사, 신호 대기, 보행자 혼잡이 빠져 있다.'
        ])

    def cases(self):
        self.page(3, '지역별 사례', '시간 기준과 대체 시설을 함께 살피기',
                  '시간을 늘렸을 때 새로 연결되는 격자 수와 10분 안에 선택할 수 있는 대피소 수를 비교했다.')
        self.text(L, 166, '10분에서 20분으로 바꿀 때 5개 이상 늘어나는 리·동', 13, INK, True)
        self.text(R, 166, '4km/h  ·  단위  개', 9, TEAL, True, 'right')
        targets = []
        for area in self.areas:
            a, b = area['records']['10'], area['records']['20']
            delta = b['within'] - a['within']
            if delta >= 5:
                targets.append((delta, area, a, b))
        targets.sort(key=lambda item: -item[0])
        self.table(185, ['법정리·동', '구', '전체', '10분', '20분', '증가', '20분 연결률'],
                   [L+8, 198, 261, 324, 383, 452, R-8],
                   [[r['name'], r['district'], str(a['n']), str(a['within']), str(b['within']), '+'+str(d), rate(b)]
                    for d, r, a, b in targets], 22, 1)
        self.paragraph(480, [
            '청당동은 13개 중 4개에서 11개로 늘어난다. 목천읍 신계리는 15개 중 1개에서 6개로,',
            '병천면 병천리는 29개 중 2개에서 7개로 늘어난다. 증가 수가 같아도 전체 격자 수에 따라 비율이 다르다.'
        ])
        self.line(524)
        self.text(L, 555, '10분 내 연결 격자 119개 중 62개는 한 시설에만 연결된다.', 13, INK, True)
        ratio = self.city['10']['single']/self.city['10']['within']
        mid = L+(R-L)*ratio
        self.rect(L, 575, mid-L, 31, TEAL)
        self.rect(mid, 575, R-mid, 31, BLUE)
        self.text((L+mid)/2, 595, f'한 곳   62개  ·  {ratio:.1%}', 10, '#ffffff', True, 'center')
        self.text((R+mid)/2, 595, f'두 곳 이상   57개  ·  {1-ratio:.1%}', 10, '#ffffff', True, 'center')
        self.paragraph(631, [
            '불당동은 14개 중 8개, 백석동은 10개 중 6개, 청당동은 4개 모두가 한 곳에만 연결된다.',
            '같은 시설로 가는 경로가 여럿이어도 시설은 한 번만 센다. 두 시설로 가는 도로가 겹칠 수 있어',
            '시설 수만으로 서로 독립적인 대피 경로가 확보됐다고 판단할 수 없다.'
        ])
        self.rect(L, 702, R-L, 66, LIGHT)
        self.text(L+13, 724, '현장 조사 후보를 고를 때', 10, TEAL, True)
        self.paragraph(744, [
            '청당동에서는 한 시설에만 연결된 네 중심의 보도 연속성과 시설 출입구를 먼저 대조할 수 있다.',
            '표의 순서는 연결 격자 증가 수 기준이다. 시설 신설 우선순위나 주민 위험도를 나타내지 않는다.'
        ], L+13, 9.6, INK, 16)

    def methods(self):
        self.page(4, '분석 방법과 한계', '저장된 경로를 어떻게 읽어야 할까?',
                  '천안시 500m 격자 중심 2,552개를 시속 4km, 10분 기준으로 나누면 다음 네 집단이 된다.')
        row = self.city['10']
        self.table(154, ['분류', '격자 중심', '전체 대비', '판정 기준'], [L+8, 236, 318, R-8],
                   [[label, f"{row[key]:,}개", f"{row[key]/row['n']:.1%}", desc]
                    for label, key, desc in [
                        ('단일 연결', 'single', '시간 안에 대피소 한 곳에 연결'),
                        ('복수 연결', 'multiple', '시간 안에 서로 다른 두 곳 이상에 연결'),
                        ('시간 초과', 'longer', '기록된 최단 경로가 약 667m를 넘음'),
                        ('저장 경로 없음', 'missing', '원자료에 해당 출발점의 경로가 없음')
                    ]], 28)
        self.text(L, 322, '저장 경로가 없는 격자 2,228개를 고립 지역으로 단정할 수 없다.', 12.4, GOLD, True)
        self.paragraph(346, [
            '도로 선별 조건, 구 경계, 연결 거리와 경로 저장 한도가 모두 영향을 준다. 한 원인으로 구분할',
            '근거가 없어 현장 조사에서는 실제 보행로와 인접 구의 시설도 별도로 확인해야 한다.'
        ])
        self.line(388)
        sections = [
            ('01', '격자와 경계', [
                '2025년 원본 격자의 코드와 경계를 대조했다. 500m 중심을 브이월드 법정구역 경계에',
                '배정하고 100m 하위 격자 63,800개를 확인했다. 격자 중심이 1~4개인 구역은 18곳으로,',
                '중심 하나만 달라져도 연결률 차이가 크다. 중심이 없는 두 동의 연결률은 CSV에서 비웠다.'
            ]),
            ('02', '시설과 도로', [
                '보유 민방위 대피시설 목록의 최종 갱신일은 2026년 1월 1일이다. 천안시 시설 130곳과',
                '2026년 12월 1일 국토교통부 표준노드링크에서 선별한 제한속도 60km/h 이하 일반 도로를',
                '사용했다. 구간을 양방향으로 연결하고 같은 구의 시설까지 최단 경로를 계산했다.'
            ]),
            ('03', '거리와 한도', [
                '격자 중심과 도로, 도로와 시설 사이의 직선 연결은 각각 최대 250m다. 이를 더한 총거리',
                '약 1,667m 이내의 경로 1,488건을 사용했다. 속도(km/h) × 1,000 × 시간(분) ÷ 60 이하인',
                '경로가 하나라도 있는 격자 중심을 세고 전체 중심 수로 나눴다. 지도 재생 시간은 가정값이다.'
            ]),
            ('04', '인구 자료의 한계', [
                '보유 격자에는 시간별 인원 항목이 없다. 시군구 단위 주간 이동량을 리·동이나 시간대에',
                '나눠 넣지 않았다. 이 자료로는 대피 예상 인원이나 정원 부족 규모를 추정할 수 없다.'
            ])
        ]
        for i, (no, label, body) in enumerate(sections):
            y = 416+i*86
            self.text(L, y, no, 10.5, TEAL, True)
            self.text(L+28, y, label, 11.5, INK, True)
            self.paragraph(y+20, body, L+28, 10, MUTED, 16.5)
        self.rect(L, 737, R-L, 36, LIGHT)
        self.text(L+13, 760, '천안 연구 지도 열기', 10, TEAL, True)
        self.text(R-13, 760, URL, 9, TEAL, False, 'right')
        self.c.linkURL(URL, (L, H-773, R, H-737), relative=0)

    def save(self):
        self.summary()
        self.comparison()
        self.cases()
        self.methods()
        self.c.save()


def register_fonts():
    folder = Path(os.environ.get('ATLAS_FONT_DIR', 'C:/Windows/Fonts'))
    for name, file in [('Korean', 'malgun.ttf'), ('KoreanB', 'malgunbd.ttf')]:
        pdfmetrics.registerFont(TTFont(name, str(folder / file)))


def main():
    register_fonts()
    data = json.loads(subprocess.check_output(['node', 'scripts/cheonan-access.mjs'], cwd=FRONT))
    OUT.mkdir(parents=True, exist_ok=True)
    Report(data).save()
    (OUT / '천안시-리동별-도로접근성.csv').write_bytes(data['csv'].encode('utf-8'))
    print('리·동', len(data['areas']), '개, 연결 격자', data['sensitivity']['4']['10']['within'], '개')


if __name__ == '__main__':
    main()
