"""Organisation names on business-location rows.

The live classifier is ``ops.is_organization_strict`` in the registry database. This repository
does not run that database. The cases below are the ones the migration has to keep. Fixtures use
the reported business examples and two synthetic personal names. No other natural person is named.

When ``psql`` can create a database, the migration is applied to a scratch database and the cases
run there.
"""

import os
import shutil
import subprocess
import unittest
from pathlib import Path


class ActivityOrgNameTests(unittest.TestCase):
    def test_sql_function_on_postgres(self):
        if shutil.which("psql") is None:
            self.skipTest("psql is not installed; the migration is unchecked here")
        if os.environ.get("FACTLOT_MATCH_PG_SKIP") == "1":
            self.skipTest("FACTLOT_MATCH_PG_SKIP=1")
        script = Path(__file__).resolve().parents[2] / "supabase" / "tests" / "activity_org_names.sql"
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
                    "DROP DATABASE IF EXISTS factlot_org_test WITH (FORCE)",
                ],
                check=True,
                capture_output=True,
                text=True,
            )
            subprocess.run(
                ["psql", "-d", "postgres", "-v", "ON_ERROR_STOP=1", "-c", "CREATE DATABASE factlot_org_test"],
                check=True,
                capture_output=True,
                text=True,
            )
        except subprocess.CalledProcessError as exc:
            self.skipTest("could not create a scratch database:\n" + (exc.stderr or exc.stdout or ""))
        ran = subprocess.run(
            ["psql", "-d", "factlot_org_test", "-v", "ON_ERROR_STOP=1", "-f", str(script)],
            capture_output=True,
            text=True,
        )
        if ran.returncode != 0:
            self.fail(ran.stdout + "\n" + ran.stderr)


if __name__ == "__main__":
    unittest.main()
