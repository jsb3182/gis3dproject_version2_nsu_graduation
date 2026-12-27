"""국내 OSM PBF에서 천안시 범위의 보행 관련 태그와 건물 외곽선만 별도 추출한다."""
import argparse
from collections import Counter
import json
from pathlib import Path

from . import extent


def extract(pbf, cache):
    import osmium as osm

    west, south, east, north = extent()
    counter = Counter()
    kinds = ('highway', 'foot', 'access', 'motorroad', 'sidewalk', 'service', 'area', 'oneway:foot',
             'foot:forward', 'foot:backward', 'access:conditional', 'foot:conditional', 'construction',
             'building', 'building:levels', 'building:use', 'height', 'amenity', 'shop', 'office', 'barrier')
    stream = (osm.FileProcessor(str(pbf)).with_locations()
              .with_filter(osm.filter.EntityFilter(osm.osm.WAY | osm.osm.NODE))
              .with_filter(osm.filter.KeyFilter('highway', 'building', 'barrier', 'foot', 'access')))
    timestamp = stream.header.get('osmosis_replication_timestamp')
    with cache.open('w', encoding='utf8') as fp:
        def write(data):
            fp.write(json.dumps(data, separators=(',', ':')) + '\n')
        write(dict(date=timestamp, bbox=[west, south, east, north]))
        for obj in stream:
            node = obj.is_node()
            if not node and not obj.nodes:
                continue
            loc = obj.location if node else obj.nodes[0].location
            if not loc.valid() or not (west < loc.lon < east and south < loc.lat < north):
                continue
            tags = {k: obj.tags[k] for k in kinds if k in obj.tags}
            if node:
                if 'barrier' in tags or 'access' in tags or 'foot' in tags:
                    write([obj.id, tags, []])
                    counter['nodes'] += 1
            elif ('highway' in tags or 'building' in tags) and all(p.location.valid() for p in obj.nodes):
                write([obj.id, tags, [(p.ref, p.lon, p.lat) for p in obj.nodes]])
                counter[tags.get('building', 'road')] += 1
    print(timestamp, counter.most_common(18))


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('pbf', type=Path)
    parser.add_argument('cache', type=Path)
    args = parser.parse_args()
    extract(args.pbf, args.cache)
