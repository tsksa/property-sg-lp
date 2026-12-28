#!/usr/bin/env python3
"""Rebuild the block lookup only when refreshing the maps. Requires pyproj.
Monthly estate builds use the JSON directly and need no Python or API access.

python3 scripts/build-hdb-mrt-blocks.py hdb.csv sg_countrywide.zip exits.geojson \
    --accessed YYYY-MM-DD > scripts/lib/hdb-mrt-blocks.json
python3 scripts/build-hdb-mrt-blocks.py hdb.csv sg_countrywide.zip exits.geojson \
    --bukit-panjang-lrt --accessed YYYY-MM-DD > scripts/lib/hdb-bukit-panjang-lrt.json

HDB Property Information and LTA MRT Station Exit, Singapore Open Data Licence
(https://data.gov.sg/open-data-licence), from:
https://data.gov.sg/datasets/d_17f5382f26140b1fdae0ba2ef6239d2f/view
https://data.gov.sg/datasets/d_b39d3a0871985372d7e1637193335da5/view
Singapore Land Authority addresses, via the 'data' archive referenced by
https://github.com/openaddresses/openaddresses/blob/master/sources/sg/countrywide.json
under https://www.onemap.gov.sg/legal/opendatalicence.html.
The JSON records the access date. No map images, coordinates or postcodes are exported.
"""
import argparse
import csv
import datetime
import io
import json
import zipfile
from collections import defaultdict
from pathlib import Path

from pyproj import Geod

TOWNS = {"JW": "Jurong West", "QT": "Queenstown", "SB": "Sembawang", "WL": "Woodlands",
         "HG": "Hougang", "BB": "Bukit Batok", "YS": "Yishun", "JE": "Jurong East"}
# Current stops on https://www.lta.gov.sg/map/mrt/BPL/station_list.html
BPLRT = {"Choa Chu Kang", "South View", "Keat Hong", "Teck Whye", "Phoenix",
         "Bukit Panjang", "Petir", "Pending", "Bangkit", "Fajar", "Segar", "Jelapang", "Senja"}
ROADS = {"ST": "STREET", "AVE": "AVENUE", "RD": "ROAD", "DR": "DRIVE",
         "CTRL": "CENTRAL", "CRES": "CRESCENT", "CL": "CLOSE", "PL": "PLACE",
         "BT": "BUKIT", "GDNS": "GARDENS",
         "C'WEALTH": "COMMONWEALTH", "SQ": "SQUARE", "UPP": "UPPER", "NTH": "NORTH"}
EARTH = Geod(ellps="WGS84")


def nearest(point, exits):
    lon, lat = point
    metres, name = min((EARTH.inv(lon, lat, x, y)[2], name) for (x, y), name in exits)
    return name if metres <= 500 else None


def build(hdb, addresses, exits, bukit_panjang_lrt=False):
    towns = {"BP": "Bukit Panjang"} if bukit_panjang_lrt else TOWNS
    suffix = " LRT STATION" if bukit_panjang_lrt else " MRT STATION"
    stations = []
    for row in exits["features"]:
        label = row["properties"]["STATION_NA"]
        if label.endswith(suffix):
            name = label.removesuffix(suffix).title()
            if not bukit_panjang_lrt or name in BPLRT:
                stations.append((row["geometry"]["coordinates"], name))
    if bukit_panjang_lrt and {name for _, name in stations} != BPLRT:
        raise ValueError("Check that the exit file covers the whole Bukit Panjang LRT line.")
    blocks = {}
    for row in hdb:
        town = towns.get(row["bldg_contract_town"])
        if town and row["residential"] == "Y":
            street = row["street"]
            key = (" ".join(ROADS.get(w, w) for w in street.split()), row["blk_no"])
            blocks[key] = (town, street)
    points = defaultdict(set)
    for row in addresses:
        key = row["ROAD_NAME"], row["BLK_NO"]
        if key in blocks:
            points[key].add((row["POSTAL"], float(row["LONGITUDE"]), float(row["LATITUDE"])))

    groups = defaultdict(set)
    for key, (town, street) in blocks.items():
        # A block can have several address points (e.g. a childcare centre).
        # All must share a postcode and agree on the station and cutoff.
        hits = {(postal, nearest((lon, lat), stations)) for postal, lon, lat in points[key]}
        if len(hits) != 1:
            continue
        postal, name = hits.pop()
        if name and postal.isdigit() and len(postal) == 6:
            groups[town, name, street].add(key[1])
    if {t for t, _, _ in groups} != set(towns.values()):
        raise ValueError("Missing town coverage. Check the input files before updating the lookup.")
    return [dict(town=t, station=s, street=street, blocks=sorted(nums))
            for (t, s, street), nums in sorted(groups.items())]


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("hdb", type=Path)
    parser.add_argument("addresses", type=Path)
    parser.add_argument("exits", type=Path)
    parser.add_argument("--accessed", type=datetime.date.fromisoformat, required=True)
    parser.add_argument("--bukit-panjang-lrt", action="store_true",
                        help="Match Bukit Panjang blocks only to exits on the LRT line.")
    args = parser.parse_args()
    with args.hdb.open(encoding="utf-8-sig", newline="") as hdb, zipfile.ZipFile(args.addresses) as archive:
        with archive.open("sg_countrywide.csv") as raw:
            addresses = io.TextIOWrapper(raw, encoding="utf-8-sig", newline="")
            rows = build(csv.DictReader(hdb), csv.DictReader(addresses),
                         json.loads(args.exits.read_text()), args.bukit_panjang_lrt)
    print('{\n  "accessed": "' + args.accessed.isoformat() + '",\n  "groups": [')
    print(",\n".join("    " + json.dumps(row) for row in rows))
    print("  ]\n}")
