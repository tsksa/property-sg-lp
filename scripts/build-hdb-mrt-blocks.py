#!/usr/bin/env python3
"""Rebuild the block lookup only when refreshing the maps. Requires pyproj.
Monthly estate builds use the JSON directly and need no Python or API access.

python3 scripts/build-hdb-mrt-blocks.py hdb.csv sg_countrywide.zip exits.geojson \
    --accessed YYYY-MM-DD > scripts/lib/hdb-mrt-blocks.json
python3 scripts/build-hdb-mrt-blocks.py hdb.csv sg_countrywide.zip exits.geojson \
    --bukit-panjang-lrt --accessed YYYY-MM-DD > scripts/lib/hdb-bukit-panjang-lrt.json
python3 scripts/build-hdb-mrt-blocks.py hdb.csv sg_countrywide.zip exits.geojson \
    --punggol-lrt --accessed YYYY-MM-DD > scripts/lib/hdb-punggol-lrt.json
python3 scripts/build-hdb-mrt-blocks.py hdb.csv sg_countrywide.zip exits.geojson \
    --sengkang-lrt --accessed YYYY-MM-DD > scripts/lib/hdb-sengkang-lrt.json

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
         "HG": "Hougang", "BB": "Bukit Batok", "YS": "Yishun", "JE": "Jurong East",
         "AMK": "Ang Mo Kio", "BD": "Bedok", "BH": "Bishan", "CCK": "Choa Chu Kang",
         "SGN": "Serangoon", "BM": "Bukit Merah", "CT": "Central Area", "GL": "Geylang",
         "KWN": "Kallang/Whampoa", "MP": "Marine Parade", "TAP": "Tampines", "TP": "Toa Payoh"}
# Current stops on https://www.lta.gov.sg/map/mrt/BPL/station_list.html
BPLRT = {"Choa Chu Kang", "South View", "Keat Hong", "Teck Whye", "Phoenix",
         "Bukit Panjang", "Petir", "Pending", "Bangkit", "Fajar", "Segar", "Jelapang", "Senja"}
# Current stops on https://www.lta.gov.sg/map/mrt/PTL/station_list.html
PGLRT = {"Cove", "Meridian", "Coral Edge", "Riviera", "Kadaloor", "Oasis", "Damai", "Punggol",
         "Sam Kee", "Teck Lee", "Punggol Point", "Samudera", "Nibong", "Sumang", "Soo Teck"}
# Current stops on https://www.lta.gov.sg/map/mrt/STL/station_list.html
SKLRT = {"Sengkang", "Compassvale", "Rumbia", "Bakau", "Kangkar", "Ranggung",
         "Cheng Lim", "Farmway", "Kupang", "Thanggam", "Fernvale", "Layar", "Tongkang", "Renjong"}
LRT_LINES = {"BP": ("Bukit Panjang", BPLRT), "PG": ("Punggol", PGLRT), "SK": ("Sengkang", SKLRT)}
ROADS = {"ST": "STREET", "AVE": "AVENUE", "RD": "ROAD", "DR": "DRIVE",
         "CTRL": "CENTRAL", "CRES": "CRESCENT", "CL": "CLOSE", "PL": "PLACE",
         "BT": "BUKIT", "GDNS": "GARDENS",
         "C'WEALTH": "COMMONWEALTH", "SQ": "SQUARE", "UPP": "UPPER", "NTH": "NORTH",
         "STH": "SOUTH", "JLN": "JALAN", "LOR": "LORONG", "PK": "PARK",
         "HTS": "HEIGHTS", "TER": "TERRACE", "KG": "KAMPONG", "TG": "TANJONG",
         "MKT": "MARKET", "ST.": "SAINT"}
EARTH = Geod(ellps="WGS84")


def nearest(point, exits):
    lon, lat = point
    metres, name = min((EARTH.inv(lon, lat, x, y)[2], name) for (x, y), name in exits)
    return name if metres <= 500 else None


def build(hdb, addresses, exits, lrt=None):
    towns, stops = TOWNS, None
    if lrt:
        town, stops = LRT_LINES[lrt]
        towns = {lrt: town}
    suffix = " LRT STATION" if lrt else " MRT STATION"
    stations = []
    interchange = []
    for row in exits["features"]:
        label = row["properties"]["STATION_NA"]
        # LTA lists the shared Sengkang interchange exits under the MRT station.
        if lrt == "SK" and label == "SENGKANG MRT STATION":
            interchange.append(row["properties"]["EXIT_CODE"])
            stations.append((row["geometry"]["coordinates"], "Sengkang"))
        elif lrt == "SK" and label == "SENGKANG LRT STATION":
            raise ValueError("Review the new LRT exits at Sengkang interchange before updating.")
        elif label.endswith(suffix):
            name = label.removesuffix(suffix).title().replace("Macpherson", "MacPherson")
            if stops is None or name in stops:
                stations.append((row["geometry"]["coordinates"], name))
    if lrt == "SK" and sorted(interchange) != ["Exit A", "Exit B", "Exit C", "Exit D"]:
        raise ValueError("Check Sengkang interchange exits A to D before updating the map and guide.")
    if lrt and {name for _, name in stations} != stops:
        raise ValueError(f"Check that the exit file covers the whole {town} LRT line.")
    blocks = {}
    for row in hdb:
        town = towns.get(row["bldg_contract_town"])
        if town and row["residential"] == "Y":
            street = row["street"]
            key = (" ".join(ROADS.get(w, w) for w in street.split()), row["blk_no"])
            blocks[key] = (town, street)
    points = defaultdict(set)
    for row in addresses:
        # SLA uses both ST. and SAINT for St. George's Lane. Check every
        # address point for agreement before assigning the block to an exit.
        road = row["ROAD_NAME"].replace("ST. GEORGE'S ", "SAINT GEORGE'S ")
        key = road, row["BLK_NO"]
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
    line = parser.add_mutually_exclusive_group()
    line.add_argument("--bukit-panjang-lrt", dest="lrt", action="store_const", const="BP",
                      help="Match Bukit Panjang blocks only to exits on the LRT line.")
    line.add_argument("--punggol-lrt", dest="lrt", action="store_const", const="PG",
                      help="Match Punggol blocks only to exits on the LRT line.")
    line.add_argument("--sengkang-lrt", dest="lrt", action="store_const", const="SK",
                      help="Match Sengkang blocks only to exits on the LRT line.")
    args = parser.parse_args()
    with args.hdb.open(encoding="utf-8-sig", newline="") as hdb, zipfile.ZipFile(args.addresses) as archive:
        with archive.open("sg_countrywide.csv") as raw:
            addresses = io.TextIOWrapper(raw, encoding="utf-8-sig", newline="")
            rows = build(csv.DictReader(hdb), csv.DictReader(addresses),
                         json.loads(args.exits.read_text()), args.lrt)
    print('{\n  "accessed": "' + args.accessed.isoformat() + '",\n  "groups": [')
    print(",\n".join("    " + json.dumps(row) for row in rows))
    print("  ]\n}")
