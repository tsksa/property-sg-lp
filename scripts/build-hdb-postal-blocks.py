#!/usr/bin/env python3
"""Make a dated suggestion index for the public HDB sales tools, offline.

python3 scripts/build-hdb-postal-blocks.py building.geojson info.csv sg_countrywide.zip \
    --accessed YYYY-MM-DD > netlify/functions/lib/hdb-postal-blocks.json

Use the original HDB downloads and the OpenAddresses 'data' archive listed at
https://github.com/openaddresses/openaddresses/blob/master/sources/sg/countrywide.json
Check the download dates, attribution and coverage before replacing a snapshot.
Do not copy the inputs, coordinates, building names or unit data into the site.
"""
import argparse
import csv
import datetime
import hashlib
import io
import json
import re
import zipfile
from collections import defaultdict
from pathlib import Path


# Whole words only. Preserve the exact HDB spelling used by the sales query.
ABBREVIATIONS = dict(
    AVENUE="AVE", BUKIT="BT", CENTRAL="CTRL", CLOSE="CL", COMMONWEALTH="C'WEALTH",
    CRESCENT="CRES", DRIVE="DR", GARDEN="GDN", GARDENS="GDNS", HEIGHTS="HTS",
    JALAN="JLN", KAMPONG="KG", LORONG="LOR", MARKET="MKT", NORTH="NTH", PARK="PK",
    PLACE="PL", ROAD="RD", SAINT="ST.", SOUTH="STH", SQUARE="SQ", STREET="ST",
    TANJONG="TG", TERRACE="TER", UPPER="UPP",
)


def build(buildings, properties, addresses):
    residential = {(r["blk_no"], r["street"]) for r in properties if r["residential"] == "Y"}
    blocks = {}
    for feature in buildings["features"]:
        row = feature["properties"]
        postal = row["POSTAL_COD"]
        if not re.fullmatch(r"[0-9]{6}", postal) or postal in blocks:
            raise ValueError("Expected distinct six-digit HDB building postcodes")
        blocks[postal] = row["BLK_NO"]

    # One postcode can have many address points. All must agree on one block
    # and street. Never infer either from a postcode prefix or street code.
    candidates = defaultdict(set)
    for row in addresses:
        postal = row["POSTAL"]
        if postal in blocks:
            road = " ".join(ABBREVIATIONS.get(w, w) for w in row["ROAD_NAME"].upper().split())
            candidates[postal].add((row["BLK_NO"], road))

    groups = defaultdict(dict)
    seen = set()
    for postal, options in sorted(candidates.items()):
        if len(options) != 1:
            continue
        block, street = next(iter(options))
        if block != blocks[postal] or (block, street) not in residential:
            continue
        if (block, street) in seen:
            raise ValueError("Multiple postcodes for the same residential block")
        seen.add((block, street))
        groups[street][postal] = block
    if len(seen) < 10000:
        raise ValueError("Unexpected loss of HDB coverage. Check the source files.")
    return groups


def source(name, url, path):
    return dict(name=name, url=url, sha256=hashlib.sha256(path.read_bytes()).hexdigest())


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("buildings", type=Path)
    parser.add_argument("properties", type=Path)
    parser.add_argument("addresses", type=Path)
    parser.add_argument("--accessed", type=datetime.date.fromisoformat, required=True)
    args = parser.parse_args()
    with args.properties.open(encoding="utf-8-sig", newline="") as info, zipfile.ZipFile(args.addresses) as archive:
        with io.TextIOWrapper(archive.open("sg_countrywide.csv"), encoding="utf-8-sig", newline="") as addresses:
            groups = build(json.loads(args.buildings.read_bytes()), csv.DictReader(info), csv.DictReader(addresses))
    metadata = dict(
        accessed=args.accessed.isoformat(),
        licence="https://data.gov.sg/open-data-licence",
        slaLicence="https://www.onemap.gov.sg/legal/opendatalicence.html",
        sources=[
            source("HDB Existing Building", "https://data.gov.sg/datasets/d_16b157c52ed637edd6ba1232e026258d/view", args.buildings),
            source("HDB Property Information", "https://data.gov.sg/datasets/d_17f5382f26140b1fdae0ba2ef6239d2f/view", args.properties),
            source("Singapore Land Authority addresses via OpenAddresses",
                   "https://data.openaddresses.io/cache/uploads/jeffdefacto/2026-06-04-eor2h/sg_countrywide.csv.zip", args.addresses),
        ],
    )
    print('{\n  "source": ' + json.dumps(metadata, indent=2).replace("\n", "\n  ") + ',\n  "streets": {')
    print(",\n".join("    " + json.dumps(road) + ": " + json.dumps(groups[road]) for road in sorted(groups)))
    print("  }\n}")
