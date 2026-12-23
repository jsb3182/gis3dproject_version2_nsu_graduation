"""GeoServer 입력과 공개 WMTS 파일이 함께 검증된 상태인지 표준 라이브러리로 확인한다."""
from hashlib import sha256
from pathlib import Path

from .shelters import PUBLIC, ROOT

STAMP = Path(__file__).with_name("tiles.sha256")


def files():
    yield ROOT / "backend/gisgraduation_version2_backend/docker-compose.tiles.yml"
    yield ROOT / "python/requirements.txt"
    yield from Path(__file__).parent.glob("*.py")
    yield Path(__file__).with_name("network.sld")
    yield PUBLIC / "simulation.json"
    yield PUBLIC.parents[1] / "src/atlas/map/network.json"
    yield PUBLIC.parents[1] / "scripts/wmts.mjs"
    yield from (PUBLIC / "network").rglob("*.png")


def fingerprint(paths, root=ROOT):
    digest = sha256()
    for path in sorted(paths, key=lambda p: p.relative_to(root).as_posix()):
        data = path.read_bytes()
        if path.suffix != ".png":
            data = data.replace(b"\r\n", b"\n")
        digest.update(path.relative_to(root).as_posix().encode() + b"\0")
        digest.update(sha256(data).digest())
    return digest.hexdigest()


if __name__ == "__main__":
    reusable = STAMP.is_file() and STAMP.read_text("ascii").strip() == fingerprint(files())
    print("reuse" if reusable else "render")
