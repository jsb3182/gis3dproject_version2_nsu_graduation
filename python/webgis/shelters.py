"""원본 CSV에서 승인된 시설 정보만 추출한다. SQL이나 회원 자료는 전혀 읽지 않는다."""
import csv
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
PUBLIC = ROOT / "fronteend" / "fronted" / "public" / "data"
REGIONS = {"34011": "천안시 동남구", "34012": "천안시 서북구", "34040": "아산시"}


def write_json(path, value):
    path.parent.mkdir(parents=True, exist_ok=True)
    text = json.dumps(value, ensure_ascii=False, separators=(",", ":"), allow_nan=False)
    path.write_text(text + "\n", encoding="utf-8")


def read_shelters(source=ROOT / "db" / "minbangwi.csv"):
    result, seen = [], set()
    with source.open(encoding="utf-8-sig", newline="") as stream:
        for row in csv.DictReader(stream):
            if row["사용중"] != "사용중":
                continue
            key = row["manage_number"]
            if not key or key == "NULL" or key in seen:
                raise ValueError(f"시설 식별자 누락 또는 중복, 원본 행 {row['gid']}")
            seen.add(key)
            lon, lat = float(row["longitude"]), float(row["latitude"])
            if not (124 <= lon <= 132 and 33 <= lat <= 39):
                raise ValueError(f"좌표 확인 필요, 원본 행 {row['gid']}")
            address = row["detail_address"]
            if address in ("NULL", ""):
                address = row["address_number"]
            capacity = int(row["max_depi_person"])
            result.append(dict(id=key, name=row["dedong_semugo"].strip(), address=address.strip(),
                               lon=round(lon, 6), lat=round(lat, 6), region=row["city"],
                               capacity=capacity if 0 < capacity <= 100000 else None,
                               underground=row["underground"] == "지하"))
    if not result:
        raise ValueError("공개할 시설이 없습니다.")
    return result


if __name__ == "__main__":
    shelters = read_shelters()
    write_json(PUBLIC / "shelters.json", shelters)
    print("시설", len(shelters), "수용인원 검토 대상", sum(s["capacity"] is None for s in shelters))
