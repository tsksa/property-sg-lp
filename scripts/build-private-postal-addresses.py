#!/usr/bin/env python3
"""Make a dated address index for the valuation forms, offline.

python3 scripts/build-private-postal-addresses.py sg_countrywide.zip \
    --archived YYYY-MM-DD > netlify/functions/lib/private-postal-addresses.json

Use the OpenAddresses 'data' archive listed at
https://github.com/openaddresses/openaddresses/blob/master/sources/sg/countrywide.json
It covers condos, landed homes and other buildings that are not in
hdb-postal-blocks.json. Check the licence and coverage before replacing a snapshot.
Do not copy the input, coordinates, building names or unit data into the site.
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

HDB = Path(__file__).parent.parent / "netlify/functions/lib/hdb-postal-blocks.json"
URL = "https://data.openaddresses.io/cache/uploads/jeffdefacto/2026-06-04-eor2h/sg_countrywide.csv.zip"


def build(addresses, hdb):
    candidates = defaultdict(set)
    for row in addresses:
        postal = row["POSTAL"]
        if re.fullmatch(r"[0-9]{6}", postal) and postal not in hdb:
            road = " ".join(row["ROAD_NAME"].upper().split())
            candidates[postal].add((row["BLK_NO"].strip().upper(), road))
    roads = defaultdict(dict)
    for postal, options in sorted(candidates.items()):
        # Skip a postcode with several addresses instead of guessing which one.
        if len(options) != 1:
            continue
        number, road = next(iter(options))
        if re.fullmatch(r"[0-9]+[A-Z]*", number) and re.fullmatch(r"[A-Z0-9][A-Z0-9 '.()/&-]+", road) and road != "NIL":
            roads[road][postal] = number
    if sum(map(len, roads.values())) < 100000:
        raise ValueError("Unexpected loss of coverage. Check the source file.")
    return roads


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("addresses", type=Path)
    parser.add_argument("--archived", type=datetime.date.fromisoformat, required=True)
    args = parser.parse_args()
    hdb = {postal for rows in json.loads(HDB.read_text())["streets"].values() for postal in rows}
    with zipfile.ZipFile(args.addresses) as archive:
        with io.TextIOWrapper(archive.open("sg_countrywide.csv"), encoding="utf-8-sig", newline="") as addresses:
            roads = build(csv.DictReader(addresses), hdb)
    source = dict(
        archived=args.archived.isoformat(),
        name="Singapore Land Authority addresses via OpenAddresses",
        url=URL,
        sha256=hashlib.sha256(args.addresses.read_bytes()).hexdigest(),
        licence="https://www.onemap.gov.sg/legal/opendatalicence.html",
    )
    print('{\n  "source": ' + json.dumps(source, indent=2).replace("\n", "\n  ") + ',\n  "roads": {')
    print(",\n".join("    " + json.dumps(road) + ": " + json.dumps(roads[road], separators=(",", ":")) for road in sorted(roads)))
    print("  }\n}")
