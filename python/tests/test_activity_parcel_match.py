"""Parcel matching for business-location and permit rows.

The live matcher is ``ops.standardize_activity`` in the registry database. This repository
does not run that database. ``activity_parcel_match`` is the same linking rule, and the cases
below are the ones the migration has to keep. Fixtures are invented streets and organisations.
No natural person is named.

When ``psql`` can create a database, ``test_sql_function_on_postgres`` runs the migration
against those same cases.
"""

import os
import shutil
import subprocess
import unittest
from pathlib import Path


def _norm(value):
    if value is None:
        return None
    out = []
    spaced = False
    for ch in value.upper():
        if ch.isalnum():
            out.append(ch)
            spaced = False
        elif out and not spaced:
            out.append(" ")
            spaced = True
    text = "".join(out).strip()
    return text or None


def _zip5(value):
    if value is None:
        return None
    digits = "".join(ch for ch in str(value) if ch.isdigit())[:5]
    return digits or None


def activity_parcel_match(variants, parcels, *, state, county, city, zip_code, coordinate_parcel=None):
    """Link one activity row to a parcel, or to none.

    ``variants`` is ``(address key, ordinal)`` in ``ops.addr_variants`` order. ``county`` None
    searches the state. A city suffix is tried only when the plain key missed and no coordinate
    parcel was chosen. More than one remaining parcel links nothing.
    """
    city_key = _norm(city)
    zip5 = _zip5(zip_code)

    def eligible(parcel, key):
        if parcel.get("retired") or parcel["state"] != state or parcel["address_key"] != key:
            return False
        if county is not None and parcel["county"] != county:
            return False
        parcel_zip = _zip5(parcel.get("zip"))
        if zip5 is not None and parcel_zip is not None and parcel_zip != zip5:
            return False
        parcel_city = _norm(parcel.get("city"))
        if zip5 is None and city_key is not None and parcel_city is not None and parcel_city != city_key:
            return False
        return True

    def collect(keys):
        found = {}
        for key, ordinal in keys:
            for parcel in parcels:
                if not eligible(parcel, key):
                    continue
                slot = found.setdefault(parcel["parcel_id"], {"ord": ordinal})
                slot["ord"] = min(slot["ord"], ordinal)
        return found

    def decide(found, city_suffix):
        if len(found) != 1:
            return {"parcel_id": None, "method": "ambiguous_address"}
        parcel_id, slot = next(iter(found.items()))
        method = "address_variant" if city_suffix or slot["ord"] > 2 else "address_exact"
        return {"parcel_id": parcel_id, "method": method}

    plain = collect(variants)
    if plain:
        return decide(plain, False)
    if coordinate_parcel is not None:
        return {"parcel_id": coordinate_parcel, "method": "coordinates"}
    alts = []
    for key, ordinal in variants:
        if not city_key:
            continue
        if len(key) > len(city_key) + 1 and key.endswith(" " + city_key):
            alt = key[: -(len(city_key) + 1)]
        else:
            alt = key + " " + city_key
        if alt and alt != key:
            alts.append((alt, ordinal + 4))
    suffix = collect(alts)
    if not suffix:
        return {"parcel_id": None, "method": "unmatched"}
    return decide(suffix, True)


def _parcel(parcel_id, state, county, key, city=None, zip_code=None, retired=False):
    return {
        "parcel_id": parcel_id,
        "state": state,
        "county": county,
        "address_key": key,
        "city": city,
        "zip": zip_code,
        "retired": retired,
    }


class ActivityParcelMatchTests(unittest.TestCase):
    def test_ok_city_suffix_links_the_one_live_parcel(self):
        # Oklahoma County stores the city on the address key. The row's street does not.
        parcels = [
            _parcel(101, "40", "109", "500 FACTLOT AVE EDMOND", "Edmond", "73034"),
            _parcel(102, "40", "109", "500 FACTLOT AVE EDMOND", "Edmond", "73034", retired=True),
        ]
        got = activity_parcel_match(
            [("500 FACTLOT AVE", 1)], parcels, state="40", county="109", city="Edmond", zip_code="73034"
        )
        self.assertEqual(got, {"parcel_id": 101, "method": "address_variant"})

    def test_null_county_links_only_when_one_parcel_in_the_state_matches(self):
        parcels = [_parcel(201, "40", "143", "10 EXAMPLE RD", "Tulsa")]
        got = activity_parcel_match(
            [("10 EXAMPLE RD", 1)], parcels, state="40", county=None, city="Tulsa", zip_code=None
        )
        self.assertEqual(got, {"parcel_id": 201, "method": "address_exact"})

    def test_null_county_two_parcels_do_not_link(self):
        parcels = [
            _parcel(301, "40", "109", "20 SHARED RD"),
            _parcel(302, "40", "143", "20 SHARED RD"),
        ]
        got = activity_parcel_match(
            [("20 SHARED RD", 1)], parcels, state="40", county=None, city="Edmond", zip_code=None
        )
        self.assertEqual(got, {"parcel_id": None, "method": "ambiguous_address"})

    def test_tx_plain_match_is_not_moved_by_a_city_suffix_key(self):
        # The plain key already names one Harris parcel. A second key that merely ends with the
        # city, and the same street in another county, must not change that link.
        parcels = [
            _parcel(401, "48", "201", "100 MAIN ST", "Houston", "77002"),
            _parcel(402, "48", "201", "100 MAIN ST HOUSTON", "Houston", "77002"),
            _parcel(403, "48", "157", "100 MAIN ST", "Fort Worth", "76102"),
        ]
        got = activity_parcel_match(
            [("100 MAIN ST", 1)], parcels, state="48", county="201", city="Houston", zip_code="77002"
        )
        self.assertEqual(got, {"parcel_id": 401, "method": "address_exact"})

    def test_trailing_city_on_the_row_is_stripped_when_the_parcel_key_has_none(self):
        parcels = [_parcel(601, "40", "143", "11 STRIP RD", "Tulsa")]
        got = activity_parcel_match(
            [("11 STRIP RD TULSA", 1)], parcels, state="40", county="143", city="Tulsa", zip_code=None
        )
        self.assertEqual(got, {"parcel_id": 601, "method": "address_variant"})

    def test_two_city_suffix_parcels_do_not_link(self):
        parcels = [
            _parcel(701, "40", "109", "30 DOUBLE AVE EDMOND", "Edmond"),
            _parcel(702, "40", "109", "30 DOUBLE AVE EDMOND", "Edmond"),
        ]
        got = activity_parcel_match(
            [("30 DOUBLE AVE", 1)], parcels, state="40", county="109", city="Edmond", zip_code=None
        )
        self.assertEqual(got, {"parcel_id": None, "method": "ambiguous_address"})

    def test_coordinate_link_is_not_replaced_by_a_city_suffix(self):
        parcels = [
            _parcel(501, "48", "113", "1 OTHER ST", "Austin"),
            _parcel(502, "48", "113", "9 COORD AVE AUSTIN", "Austin"),
        ]
        got = activity_parcel_match(
            [("9 COORD AVE", 1)],
            parcels,
            state="48",
            county="113",
            city="Austin",
            zip_code=None,
            coordinate_parcel=501,
        )
        self.assertEqual(got, {"parcel_id": 501, "method": "coordinates"})

    def test_sql_function_on_postgres(self):
        if shutil.which("psql") is None:
            self.skipTest("psql is not installed; the cases above cover the rule")
        if os.environ.get("FACTLOT_MATCH_PG_SKIP") == "1":
            self.skipTest("FACTLOT_MATCH_PG_SKIP=1")
        script = Path(__file__).resolve().parents[2] / "supabase" / "tests" / "activity_address_match.sql"
        probe = subprocess.run(
            ["psql", "-d", "postgres", "-v", "ON_ERROR_STOP=1", "-c", "select 1"],
            capture_output=True,
            text=True,
        )
        if probe.returncode != 0:
            self.skipTest("local postgres is not reachable")
        try:
            subprocess.run(
                [
                    "psql",
                    "-d",
                    "postgres",
                    "-v",
                    "ON_ERROR_STOP=1",
                    "-c",
                    "DROP DATABASE IF EXISTS factlot_match_test WITH (FORCE)",
                ],
                check=True,
                capture_output=True,
                text=True,
            )
            subprocess.run(
                ["psql", "-d", "postgres", "-v", "ON_ERROR_STOP=1", "-c", "CREATE DATABASE factlot_match_test"],
                check=True,
                capture_output=True,
                text=True,
            )
        except subprocess.CalledProcessError as exc:
            self.skipTest("could not create a scratch database:\n" + (exc.stderr or exc.stdout or ""))
        ran = subprocess.run(
            ["psql", "-d", "factlot_match_test", "-v", "ON_ERROR_STOP=1", "-f", str(script)],
            capture_output=True,
            text=True,
        )
        if ran.returncode != 0:
            self.fail(ran.stdout + "\n" + ran.stderr)


if __name__ == "__main__":
    unittest.main()
