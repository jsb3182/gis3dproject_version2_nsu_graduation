"""통신 모바일 시군구 관외 이동량의 비율만 사용한다. 원본 건수는 내보내지 않는다."""
from openpyxl import load_workbook
from .shelters import REGIONS


def weekly_movement(file):
    result = {key: {} for key in REGIONS}
    code = {name: key for key, name in REGIONS.items()}
    book = load_workbook(file, data_only=True, read_only=True)
    try:
        sheet = next(ws for ws in book if ws.title.endswith("_시군구"))
        rows = iter(sheet.values)
        if tuple(next(rows)[:6]) != ("시도", "시군구", "주차구분", "관내", "관외", "합계"):
            raise ValueError("시군구 통계 형식 확인 필요")
        for province, district, week, within, outside, total, *_ in rows:
            if province != "충청남도" or district not in code:
                continue
            series = result[code[district]]
            if week in series or outside <= 0 or abs(within + outside - total) > 1:
                raise ValueError(f"통계 중복 또는 합계 오류 {district} {week}")
            series[week] = outside
    finally:
        book.close()
    return result


def indices(inbound, outbound):
    # 시군구간 유입/유출 비율은 합성 수요의 민감도 실험에만 사용한다.
    common = set.intersection(*(set(series) for series in [*inbound.values(), *outbound.values()]))
    if not common:
        raise ValueError("일치하는 주차가 없습니다.")
    weeks = sorted(common, reverse=True)[:12]
    return {key: [{"week": week, "index": round(100 * inbound[key][week] / outbound[key][week], 1)}
                  for week in weeks] for key in REGIONS}
