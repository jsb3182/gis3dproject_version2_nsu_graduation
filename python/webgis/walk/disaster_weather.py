"""천안 시청 부근의 2024년 ERA5 재분석에서 실험에 쓸 세 시간대를 선별한다."""
from datetime import datetime, timedelta
import json
from urllib.parse import urlencode
from urllib.request import urlopen

from ..shelters import ROOT, write_json

ENDPOINT = 'https://archive-api.open-meteo.com/v1/archive'
FIELDS = ('precipitation', 'wind_speed_10m', 'wind_direction_10m', 'relative_humidity_2m')
PARAMS = dict(latitude=36.815, longitude=127.114, start_date='2024-01-01', end_date='2024-12-31',
              hourly=','.join(FIELDS), wind_speed_unit='ms', timezone='Asia/Seoul', models='era5')


def select(data):
    raw = data['hourly']
    units = data['hourly_units']
    if data['utc_offset_seconds'] != 32400 or [units[k] for k in FIELDS] != ['mm', 'm/s', '°', '%']:
        raise ValueError('시간대 또는 관측 단위 불일치')
    times = raw['time']
    if len(times) != 366*24 or any(len(raw[k]) != len(times) for k in FIELDS):
        raise ValueError('2024년 자료 누락')
    for i, stamp in enumerate(times):
        if datetime.fromisoformat(stamp) != datetime(2024, 1, 1) + timedelta(hours=i):
            raise ValueError('시각 누락 또는 중복')
    rain, speed, degrees, humidity = [raw[k] for k in FIELDS]
    if any(type(v) not in (float, int) or not 0 <= v <= cap
           for series, cap in zip((rain, speed, degrees, humidity), (500, 100, 360, 100)) for v in series):
        raise ValueError('기상 값 확인 필요')
    indices = range(len(times))
    dry = [i for i in indices if not rain[i] and humidity[i] <= 35]
    ordinary = [i for i in indices if not rain[i] and 50 <= humidity[i] <= 70]
    if not dry or not ordinary or max(rain) <= 0:
        raise ValueError('선택 기준을 충족하는 시간대 없음')
    selected = {'mild': sorted(ordinary, key=speed.__getitem__)[len(ordinary)//2],
                'rain': max(indices, key=rain.__getitem__), 'dry': max(dry, key=speed.__getitem__)}
    return {kind: dict(time=times[i], rain=rain[i], wind=speed[i], direction=degrees[i], humidity=humidity[i])
            for kind, i in selected.items()}


if __name__ == '__main__':
    with urlopen(ENDPOINT + '?' + urlencode(PARAMS), timeout=70) as response:
        data = json.load(response)
    result = select(data)
    write_json(ROOT / '.tmp/atlas-city/weather.json', result)
    print('ERA5', data['latitude'], data['longitude'], result)
