"""Security regression tests for Python input limits, Excel/CFB readers, and multi-threaded registry isolation."""

from __future__ import annotations

from concurrent.futures import ThreadPoolExecutor
import io
import struct
import subprocess
import sys
import tempfile
import threading
import unittest
import zipfile
from pathlib import Path

import factlot
from factlot._core import input_shape_issue
from factlot.registry.adapters import xls_reader, xlsx_reader
from factlot.tools import configure_registry


SPEC_REGISTRY = Path(__file__).resolve().parents[2] / "spec" / "registry"
END, FREE, FATSECT = 0xFFFFFFFE, 0xFFFFFFFF, 0xFFFFFFFD


class InputShapeProtoRegressionTest(unittest.TestCase):
    def test_rejects_dunder_proto_at_root_and_nested_paths(self) -> None:
        issue = input_shape_issue({"__proto__": {"polluted": True}})
        self.assertIsNotNone(issue)
        assert issue is not None
        self.assertEqual(issue["path"], "__proto__")
        self.assertIn("__proto__", issue["message"])

        nested = input_shape_issue({"items": [{"ok": 1}, {"__proto__": 1}]})
        self.assertIsNotNone(nested)
        assert nested is not None
        self.assertEqual(nested["path"], "items.1.__proto__")


class XlsxReaderSecurityRegressionTest(unittest.TestCase):
    def _build_xlsx(self, sheet_xml: str) -> bytes:
        buf = io.BytesIO()
        with zipfile.ZipFile(buf, "w", compression=zipfile.ZIP_DEFLATED) as zf:
            zf.writestr(
                "xl/workbook.xml",
                '<?xml version="1.0"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
                '<sheets><sheet name="Sheet1" sheetId="1" r:id="rId1" '
                'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"/></sheets></workbook>',
            )
            zf.writestr(
                "xl/_rels/workbook.xml.rels",
                '<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
                '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" '
                'Target="worksheets/sheet1.xml"/></Relationships>',
            )
            zf.writestr("xl/worksheets/sheet1.xml", sheet_xml)
        return buf.getvalue()

    def test_rejects_column_index_past_excel_max_xfd(self) -> None:
        # XFD (16384) is valid; XFE (16385) and AAAA must raise ValueError instead of allocating huge lists.
        ok_bytes = self._build_xlsx(
            '<?xml version="1.0"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
            '<sheetData><row r="1"><c r="XFD1" t="inlineStr"><is><t>edge</t></is></c></row></sheetData></worksheet>'
        )
        with tempfile.TemporaryDirectory() as td:
            ok_path = Path(td) / "ok.xlsx"
            ok_path.write_bytes(ok_bytes)
            rows = list(xlsx_reader.rows(ok_path))
            self.assertEqual(len(rows), 1)
            self.assertEqual(len(rows[0]), 16_384)
            self.assertEqual(rows[0][-1], "edge")

            for bad_ref in ("XFE1", "ZZZZZ1"):
                bad_path = Path(td) / f"{bad_ref}.xlsx"
                bad_path.write_bytes(
                    self._build_xlsx(
                        '<?xml version="1.0"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
                        f'<sheetData><row r="1"><c r="{bad_ref}"><v>1</v></c></row></sheetData></worksheet>'
                    )
                )
                with self.assertRaisesRegex(ValueError, "exceeds Excel maximum"):
                    list(xlsx_reader.rows(bad_path))

    def test_enforces_entry_byte_cap_on_oversize_zip_entries(self) -> None:
        raw = self._build_xlsx(
            '<?xml version="1.0"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
            '<sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>'
            + ("A" * 4096)
            + "</t></is></c></row></sheetData></worksheet>"
        )
        with tempfile.TemporaryDirectory() as td:
            path = Path(td) / "capped.xlsx"
            path.write_bytes(raw)
            orig_cap = xlsx_reader._MAX_ENTRY_BYTES
            xlsx_reader._MAX_ENTRY_BYTES = 1024
            try:
                with self.assertRaisesRegex(ValueError, "exceeds"):
                    list(xlsx_reader.rows(path))
            finally:
                xlsx_reader._MAX_ENTRY_BYTES = orig_cap


class XlsReaderSecurityRegressionTest(unittest.TestCase):
    def _cfb_header(
        self,
        *,
        shift: int = 9,
        mini_shift: int = 6,
        n_fat: int = 1,
        difat_start: int = END,
        n_difat: int = 0,
    ) -> bytes:
        header = (
            b"\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1"
            + b"\x00" * 16
            + struct.pack("<HHHHH", 0x3E, 3, 0xFFFE, shift, mini_shift)
            + b"\x00" * 6
            + struct.pack("<I", 0)
            + struct.pack("<IIIIIIII", n_fat, 1, 0, 4096, END, 0, difat_start, n_difat)
            + struct.pack("<109I", 0, *([FREE] * 108))
        )
        self.assertEqual(len(header), 512)
        return header

    def test_rejects_invalid_sector_shifts(self) -> None:
        for bad_shift, bad_mini in ((8, 6), (20, 6), (9, 12)):
            raw = self._cfb_header(shift=bad_shift, mini_shift=bad_mini) + b"\x00" * 1024
            with self.assertRaisesRegex(ValueError, "sector shifts"):
                xls_reader.workbook_stream(raw)

    def test_rejects_cyclic_difat_chain_without_infinite_loop(self) -> None:
        # Sector 0 belongs to FAT; sector 2 is a DIFAT sector whose next-pointer points back to sector 2!
        header = self._cfb_header(n_fat=120, difat_start=2, n_difat=2)
        sector0 = b"\xff" * 512
        sector1 = b"\x00" * 512
        cyclic_difat = struct.pack("<128I", *([FREE] * 127), 2)  # self-cycle -> sector 2
        with self.assertRaisesRegex(ValueError, "cyclic DIFAT"):
            xls_reader.workbook_stream(header + sector0 + sector1 + cyclic_difat)


class ToolsThreadSafetyRegressionTest(unittest.TestCase):
    def test_multithreaded_registry_cache_and_lookup_answered_isolation(self) -> None:
        with tempfile.TemporaryDirectory() as td:
            db_path = Path(td) / "fixture.db"
            subprocess.run(
                [sys.executable, str(SPEC_REGISTRY / "build_fixture.py"), str(db_path)],
                check=True,
                capture_output=True,
            )

            configure_registry(str(db_path))
            self.addCleanup(lambda: configure_registry(None))

            barrier = threading.Barrier(4)

            def worker(idx: int) -> tuple[bool, int]:
                barrier.wait(timeout=5)
                if idx % 2 == 0:
                    out = factlot.run_tool(
                        "registry_lookup_batch",
                        {"items": [{"ref": "hit", "urn": "fl:parcel:us-48999:0001-000-0001"}]},
                    )
                else:
                    out = factlot.run_tool(
                        "registry_lookup_batch",
                        {"items": [{"ref": "miss", "urn": "fl:parcel:us-48999:9999-999-9999"}]},
                    )
                summary = out["summary"]
                return (idx % 2 == 0, summary["found"])

            with ThreadPoolExecutor(max_workers=4) as pool:
                futures = [pool.submit(worker, i) for i in range(24)]
                for f in futures:
                    expected_hit, answered = f.result(timeout=10)
                    self.assertEqual(answered, 1 if expected_hit else 0)


if __name__ == "__main__":
    unittest.main()
