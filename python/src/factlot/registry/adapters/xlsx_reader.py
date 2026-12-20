"""A small standard-library reader for the first worksheet of an ``.xlsx`` file.

The registry's runtime uses the Python standard library only, and a few publishers (NYC Department of
Finance's sales files) post Excel workbooks. This reads cell values from ``xl/worksheets/sheet1.xml`` (the
first sheet listed in the workbook) with shared strings, inline strings and numbers, streaming the rows;
it does not evaluate formulas, read styles or handle dates specially (a date cell comes back as its Excel
serial number, a string as text). ``excel_date`` converts a serial number.
"""

from __future__ import annotations

import re
import zipfile
from collections.abc import Iterator
from datetime import date, timedelta
from pathlib import Path
from xml.etree import ElementTree as ET

_NS = "{http://schemas.openxmlformats.org/spreadsheetml/2006/main}"
_REL = "{http://schemas.openxmlformats.org/officeDocument/2006/relationships}"
_COL = re.compile(r"([A-Z]+)")
_MAX_COL_INDEX = 16_384  # Excel's 16,384 columns (A..XFD -> 0..16383)
_MAX_ENTRY_BYTES = 256 * 1024 * 1024  # 256 MiB per XML entry


def _col_index(ref: str) -> int:
    m = _COL.match(ref)
    n = 0
    for ch in m.group(1) if m else "":
        n = n * 26 + (ord(ch) - 64)
        if n > _MAX_COL_INDEX:
            raise ValueError(f"xlsx column reference exceeds Excel maximum: {ref!r}")
    return n - 1


def _check_entry_info(zf: zipfile.ZipFile, name: str) -> zipfile.ZipInfo:
    info = zf.getinfo(name)
    if info.file_size > _MAX_ENTRY_BYTES:
        raise ValueError(f"xlsx entry {name!r} exceeds {_MAX_ENTRY_BYTES} bytes ({info.file_size})")
    return info


def _read_entry_capped(zf: zipfile.ZipFile, name: str) -> bytes:
    info = _check_entry_info(zf, name)
    with zf.open(info) as fp:
        data = fp.read(_MAX_ENTRY_BYTES + 1)
    if len(data) > _MAX_ENTRY_BYTES:
        raise ValueError(f"xlsx entry {name!r} exceeds {_MAX_ENTRY_BYTES} bytes")
    return data


class _CappedStream:
    """Wraps a zip entry stream so spoofed ZipInfo.file_size headers still abort past _MAX_ENTRY_BYTES."""

    def __init__(self, fp, name: str, limit: int = _MAX_ENTRY_BYTES) -> None:
        self._fp = fp
        self._name = name
        self._limit = limit
        self._total = 0

    def read(self, size: int = -1) -> bytes:
        chunk = self._fp.read(size)
        self._total += len(chunk)
        if self._total > self._limit:
            raise ValueError(f"xlsx entry {self._name!r} exceeds {self._limit} bytes")
        return chunk


def _first_sheet_path(zf: zipfile.ZipFile) -> str:
    try:
        wb = ET.fromstring(_read_entry_capped(zf, "xl/workbook.xml"))
        rels = ET.fromstring(_read_entry_capped(zf, "xl/_rels/workbook.xml.rels"))
        first = wb.find(f"{_NS}sheets/{_NS}sheet")
        rid = first.get(f"{_REL}id") if first is not None else None
        for rel in rels:
            if rel.get("Id") == rid:
                target = rel.get("Target") or ""
                return target.lstrip("/") if target.startswith("/") else "xl/" + target
    except (KeyError, ET.ParseError):
        pass
    return "xl/worksheets/sheet1.xml"


def _shared_strings(zf: zipfile.ZipFile) -> list[str]:
    try:
        raw = _read_entry_capped(zf, "xl/sharedStrings.xml")
    except KeyError:
        return []
    out: list[str] = []
    for si in ET.fromstring(raw).iter(f"{_NS}si"):
        out.append("".join(t.text or "" for t in si.iter(f"{_NS}t")))
    return out


def rows(path: str | Path) -> Iterator[list[str | float | None]]:
    """Rows of the first worksheet as lists of cell values (text or number; ``None`` for an empty cell),
    padded on the left to column A. Blank rows are yielded as empty lists."""
    with zipfile.ZipFile(path) as zf:
        strings = _shared_strings(zf)
        sheet_name = _first_sheet_path(zf)
        sheet_info = _check_entry_info(zf, sheet_name)
        with zf.open(sheet_info) as raw_sheet:
            sheet = _CappedStream(raw_sheet, sheet_name)
            for _event, el in ET.iterparse(sheet, events=("end",)):
                if el.tag != f"{_NS}row":
                    continue
                row: list[str | float | None] = []
                for c in el.findall(f"{_NS}c"):
                    idx = _col_index(c.get("r") or "")
                    if idx >= _MAX_COL_INDEX:
                        raise ValueError(f"xlsx column index out of range: {c.get('r')!r}")
                    while len(row) < idx:
                        row.append(None)
                    kind = c.get("t")
                    v = c.find(f"{_NS}v")
                    value: str | float | None = None
                    if kind == "s" and v is not None and v.text is not None:
                        value = strings[int(v.text)]
                    elif kind == "inlineStr":
                        value = "".join(t.text or "" for t in c.iter(f"{_NS}t"))
                    elif kind in ("str", "e", "b"):
                        value = v.text if v is not None else None
                    elif v is not None and v.text not in (None, ""):
                        try:
                            value = float(v.text)
                        except ValueError:
                            value = v.text
                    row.append(value)
                yield row
                el.clear()


def excel_date(serial: float | str | None) -> date | None:
    """An Excel serial day number (1900 date system) as a date; ``None`` when it is not a number."""
    if isinstance(serial, str):
        try:
            serial = float(serial)
        except ValueError:
            return None
    if serial is None or serial < 1:
        return None
    return date(1899, 12, 30) + timedelta(days=int(serial))
