"""to_date formats on ops.apply_transform.

The live function only sent the format 'MM/DD/YY' to ops.to_date_fmt. A map whose arg is
'Month FMDD, YYYY' has to parse 'April 13, 2018' and 'September 3, 2024', and a value that
does not match that format has to come back null.

When psql can create a database, the migration is applied to a scratch database.
"""

import os
import shutil
import subprocess
import unittest
from pathlib import Path


class ApplyTransformDateTests(unittest.TestCase):
    def test_sql_function_on_postgres(self):
        if shutil.which("psql") is None:
            self.skipTest("psql is not installed; the migration is unchecked here")
        if os.environ.get("FACTLOT_MATCH_PG_SKIP") == "1":
            self.skipTest("FACTLOT_MATCH_PG_SKIP=1")
        script = Path(__file__).resolve().parents[2] / "supabase" / "tests" / "apply_transform_dates.sql"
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
                    "DROP DATABASE IF EXISTS factlot_date_test WITH (FORCE)",
                ],
                check=True,
                capture_output=True,
                text=True,
            )
            subprocess.run(
                ["psql", "-d", "postgres", "-v", "ON_ERROR_STOP=1", "-c", "CREATE DATABASE factlot_date_test"],
                check=True,
                capture_output=True,
                text=True,
            )
        except subprocess.CalledProcessError as exc:
            self.skipTest("could not create a scratch database:\n" + (exc.stderr or exc.stdout or ""))
        ran = subprocess.run(
            ["psql", "-d", "factlot_date_test", "-v", "ON_ERROR_STOP=1", "-f", str(script)],
            capture_output=True,
            text=True,
        )
        if ran.returncode != 0:
            self.fail(ran.stdout + "\n" + ran.stderr)


if __name__ == "__main__":
    unittest.main()
