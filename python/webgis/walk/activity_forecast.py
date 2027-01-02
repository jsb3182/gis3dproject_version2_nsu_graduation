"""천안 두 구의 관외 이동 건수만 주 단위로 예측한다. 시각별 체류 인원으로 변환하지 않는다."""
import argparse
from datetime import date, timedelta
from pathlib import Path

import numpy as np
from openpyxl import load_workbook

from ..shelters import ROOT, write_json


DISTRICTS = ('동남구', '서북구')
FLOWS = ('유입', '유출')
MODELS = ('lag1', 'mean4', 'seasonal', 'ridge', 'forest', 'xgb')
FIRST = date(2023, 1, 5)
VALIDATION = 48
LAG = 53


def label(index):
    # 두 엑셀의 2023년 이후 공통 주차는 해당 주 목요일이 속한 월로 구분된다.
    stamp = FIRST + timedelta(weeks=index)
    return f'{stamp:%Y.%m}.{(stamp.day-1)//7+1}주차'


def extract(rows):
    """시군구 시트에서 천안의 관외 열만 읽고 중복과 결측을 중단 사유로 처리한다."""
    columns = ('시도', '시군구', '주차구분', '관내', '관외', '합계')
    if next(rows, None) != columns:
        raise ValueError('시군구 이동량 엑셀 열을 확인하세요.')
    data = {gu: {} for gu in DISTRICTS}
    names = {'천안시 '+gu: gu for gu in DISTRICTS}
    for _, name, week, _, count, _ in rows:
        if name not in names:
            continue
        if not isinstance(week, str):
            raise ValueError('천안시 주차 표기를 확인하세요.')
        if week < '2023.':
            continue
        gu = names[name]
        if week in data[gu] or type(count) is not int or count < 0:
            raise ValueError(f'{gu} {week} 관외 이동량 중복 또는 결측')
        data[gu][week] = count
    return data


def load_series(folder):
    result = {}
    for flow in FLOWS:
        files = list(folder.glob(f'{flow})*인구이동*.xlsx'))
        if len(files) != 1:
            raise ValueError(f'{flow} 시군구 이동량 엑셀 한 개를 준비하세요.')
        book = load_workbook(files[0], read_only=True, data_only=True)
        try:
            sheet = book['4.지역별 인구이동량_시군구']
            for gu, series in extract(sheet.values).items():
                result[gu, flow] = series
        finally:
            book.close()
    return result


def features(v, i):
    """i주 예측 시 직전 주까지 관측한 값으로만 예측변수를 만든다."""
    return [v[i-1], v[i-2], v[i-3], v[i-4], v[i-8:i].mean(), v[i-52], v[i-53], v[i-51]]


def predict(history):
    from sklearn.ensemble import RandomForestRegressor
    from xgboost import XGBRegressor

    n = len(history)
    x = np.array([features(history, i) for i in range(LAG, n)])
    y = history[LAG:]
    target = np.array(features(history, n))
    # 표준화도 시점별 훈련 표본에만 맞춘다. 릿지 규제와 트리 설정은 검증 전 고정한다.
    mean, scale = x.mean(axis=0), x.std(axis=0)
    scale[scale == 0] = 1
    a = (x-mean)/scale
    beta = np.linalg.solve(a.T@a + 10*np.eye(a.shape[1]), a.T@(y-y.mean()))
    ridge = y.mean() + ((target-mean)/scale)@beta
    forest = RandomForestRegressor(n_estimators=64, max_depth=5, min_samples_leaf=3,
                                   random_state=42, n_jobs=1)
    xgb = XGBRegressor(objective='reg:squarederror', n_estimators=48, max_depth=2,
                       learning_rate=.08, min_child_weight=3, random_state=42, n_jobs=1,
                       tree_method='hist')
    values = [history[-1], history[-4:].mean(), history[-52], ridge,
              forest.fit(x, y).predict(target[None])[0], xgb.fit(x, y).predict(target[None])[0]]
    return np.maximum(0, values)


def evaluate(v, start, end):
    # 첫 48주 재현 실험은 2026년 1~11월이다. 갱신 시에는 최신 관측 직전의 48주를 쓴다.
    observed = v[start:end]
    median = np.median(v)
    if start <= LAG or median <= 0 or observed.sum() <= 0:
        raise ValueError('이동량 검증 기간 또는 집계 분모를 확인하세요.')
    errors = np.abs(np.stack([predict(v[:i]) for i in range(start, end)]) - observed[:, None])
    mae = errors.mean(axis=0)
    wape = errors.sum(axis=0)*100/observed.sum()
    # 최종 예측은 최신 관측까지 다시 학습한다. 공개본에는 기준선의 관측값도 반올림한다.
    forecast = predict(v)
    models = [dict(id=key, mae=round(float(mae[i]), 1), wape=round(float(wape[i]), 2),
                   predicted=round(float(forecast[i])/100)*100) for i, key in enumerate(MODELS)]
    selected = models[int(wape.argmin())]
    return dict(selected=selected['id'], predicted=selected['predicted'], models=models,
                trend=np.round(v[-12:]*100/median, 1).tolist(),
                index=round(float(selected['predicted']*100/median), 1))


def build(data):
    keys = [(gu, flow) for flow in FLOWS for gu in DISTRICTS]
    if set(data) != set(keys):
        raise ValueError('천안시 두 구의 유입·유출 통계가 필요합니다.')
    n = len(data[keys[0]])
    weeks = [label(i) for i in range(n)]
    if n < 205 or any(sorted(data[k]) != weeks for k in keys):
        raise ValueError('2023년부터 두 구의 동일한 연속 205주 이상이 필요합니다.')
    start, end = n-1-VALIDATION, n-1
    series = []
    for gu, flow in keys:
        v = np.array([data[gu, flow][w] for w in weeks], dtype=float)
        series.append(dict(gu=gu, flow=flow, **evaluate(v, start, end)))
    return dict(version=1, source='통신 모바일 인구이동량 통계', weeks=n, last=weeks[-1], next=label(n),
                validation=dict(start=weeks[start], end=weeks[end-1], weeks=VALIDATION), series=series)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--folder', type=Path, required=True, help='유입·유출 시군구 엑셀 두 파일이 있는 폴더')
    parser.add_argument('--output', type=Path, default=ROOT/'.tmp/atlas-city/forecast.json')
    args = parser.parse_args()
    result = build(load_series(args.folder))
    write_json(args.output, result)
    for row in result['series']:
        print(row['gu'], row['flow'], result['next'], row['selected'], row['predicted'])
