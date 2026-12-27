"""전수 표제부와 소방청 확정 화재를 각 자료가 허용하는 행정구역까지만 합산한다."""
from collections import Counter
from datetime import datetime
from zipfile import ZipFile
import csv

DISTRICTS = {'44131': '천안시동남구', '44133': '천안시서북구'}
YEARS = range(2020, 2025)


def ledger_rows(path):
    # 2026년 11월 세움터 건축물대장 표제부. 전국 ZIP을 풀지 않고 천안시 행만 읽는다.
    with ZipFile(path) as archive, archive.open('mart_djy_03.txt') as stream:
        for line in stream:
            if b'|44131|' not in line and b'|44133|' not in line:
                continue
            row = line.decode('utf-8').rstrip('\r\n').split('|')
            if len(row) != 77:
                raise ValueError('표제부 열 구성 확인 필요')
            if row[8] in DISTRICTS:
                yield row


def count_buildings(records, areas):
    by_area = {k: Counter() for k in areas}
    by_gu = {k: Counter() for k in DISTRICTS}
    seen = set()
    for row in records:
        pk, gu, code = row[0], row[8], row[8]+row[9]
        if not pk or pk in seen or row[23] not in ('0', '1') or row[3] not in ('2', '3'):
            raise ValueError('건축물대장 중복 또는 구분 오류')
        seen.add(pk)
        stats = Counter(entries=1)
        if row[23] == '0':
            stats['main'] = 1
            if row[34] in ('01000', '02000'):
                stats['housing'] = 1
                stats['residentialArea'] = round(float(row[28] or 0))
                stats['highRise'] = int(int(row[43] or 0) >= 6)
        by_gu[gu].update(stats)
        if code in by_area:
            by_area[code].update(stats)
    if any(not counts['main'] for counts in by_gu.values()) or not all(by_area.values()):
        raise ValueError('천안시 건축물대장 범위 누락')
    fields = ('entries', 'main', 'housing', 'residentialArea', 'highRise')
    return [{k: {f: v[f] for f in fields} for k, v in by_key.items()} for by_key in (by_gu, by_area)]


def fire_history(path):
    # 원본에 사건 고유번호가 없으므로 같은 시각·구에 발생한 별개 화재를 임의로 합치지 않는다.
    years = {key: {y: [0, 0, 0] for y in YEARS} for key in DISTRICTS}
    lookup = {name: code for code, name in DISTRICTS.items()}
    with path.open(encoding='cp949', newline='') as stream:
        reader = csv.DictReader(stream)
        fields = {'화재발생년원일', '시도', '시군구', '화재유형', '장소대분류'}
        if not fields.issubset(reader.fieldnames or []):
            raise ValueError('소방청 화재발생정보 열 확인 필요')
        for row in reader:
            gu = lookup.get(row['시군구'].replace(' ', ''))
            if row['시도'] != '충청남도' or not gu:
                continue
            year = datetime.strptime(row['화재발생년원일'], '%Y-%m-%d %H:%M').year
            if year in YEARS:
                counts = years[gu][year]
                counts[0] += 1
                counts[1] += int(row['화재유형'] == '건축,구조물')
                counts[2] += int(row['장소대분류'] == '주거')
    if any(not entry[0] for series in years.values() for entry in series.values()):
        raise ValueError('구별 연도 자료 누락')
    return years


def attach(rows, ledger, incidents):
    districts, places = count_buildings(ledger_rows(ledger), rows)
    history = fire_history(incidents)
    for code, district in districts.items():
        district['years'] = history[code]
        district['structural'] = sum(v[1] for v in history[code].values())
    for key, row in rows.items():
        row['ledger'] = places[key]
    return districts


def fire_index(rows, districts, gains):
    """각 리의 배정률 증가에 리의 주건축물 수와 구의 5년 건물화재/주건축물 비를 곱한다.

    연구 대상 리 전체를 배정했을 때를 100%로 정규화한다. 반환 단위는 0.01%p.
    """
    total = covered = 0.
    for key, row in rows.items():
        if not row['people']:
            continue
        district = districts[key[:5]]
        weight = row['ledger']['main']*district['structural']/district['main']
        total += weight
        covered += weight*gains.get(key, 0)/row['people']
    if total <= 0:
        raise ValueError('화재 이력 가중치 없음')
    return round(10000*covered/total)
