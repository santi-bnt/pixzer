#!/usr/bin/env python3
"""Copy Playwright failure evidence while stripping exact fixture ROM bodies."""

from __future__ import annotations

import argparse
import hashlib
import shutil
import tempfile
import zipfile
from pathlib import Path


def fixture_fingerprints(directory: Path) -> set[tuple[int, str]]:
    if not directory.is_dir():
        raise RuntimeError("Fixture directory is missing; refusing to publish raw test artifacts")
    fingerprints = set()
    for item in directory.iterdir():
        if item.is_file():
            digest = hashlib.sha256(item.read_bytes()).hexdigest()
            fingerprints.add((item.stat().st_size, digest))
    if not fingerprints:
        raise RuntimeError("No verified fixture files found; refusing to publish raw test artifacts")
    return fingerprints


def digest_matches(data: bytes, fingerprints: set[tuple[int, str]]) -> bool:
    return (len(data), hashlib.sha256(data).hexdigest()) in fingerprints


def sanitize(source: Path, destination: Path, fingerprints: set[tuple[int, str]]) -> int:
    removed = 0
    destination.mkdir(parents=True, exist_ok=True)
    for item in source.rglob("*"):
        relative = item.relative_to(source)
        target = destination / relative
        if item.is_dir():
            target.mkdir(parents=True, exist_ok=True)
            continue
        target.parent.mkdir(parents=True, exist_ok=True)
        if zipfile.is_zipfile(item):
            with zipfile.ZipFile(item, "r") as original, zipfile.ZipFile(target, "w") as clean:
                for member in original.infolist():
                    if member.is_dir():
                        clean.writestr(member, b"")
                        continue
                    payload = original.read(member)
                    if digest_matches(payload, fingerprints):
                        removed += 1
                        continue
                    clean.writestr(member, payload)
        else:
            payload = item.read_bytes()
            if digest_matches(payload, fingerprints):
                removed += 1
                continue
            shutil.copy2(item, target)
    if removed == 0:
        # A failed test may not have produced a trace. Still scan copied files so
        # an unexpected fixture leak cannot silently enter the artifact.
        for item in destination.rglob("*"):
            if not item.is_file():
                continue
            if digest_matches(item.read_bytes(), fingerprints):
                item.unlink()
                removed += 1
    for item in destination.rglob("*"):
        if item.is_file() and digest_matches(item.read_bytes(), fingerprints):
            raise RuntimeError(f"Fixture payload remains in sanitized artifact: {item.name}")
        if item.is_file() and zipfile.is_zipfile(item):
            with zipfile.ZipFile(item, "r") as archive:
                for member in archive.infolist():
                    if not member.is_dir() and digest_matches(archive.read(member), fingerprints):
                        raise RuntimeError(f"Fixture payload remains inside trace: {member.filename}")
    return removed


def self_test() -> None:
    with tempfile.TemporaryDirectory(prefix="pixzer-artifact-sanitize-") as temporary:
        root = Path(temporary)
        fixtures = root / "fixtures"
        results = root / "results"
        output = root / "safe"
        fixtures.mkdir()
        rom = b"synthetic fixture bytes, not a ROM"
        (fixtures / "fixture.bin").write_bytes(rom)
        results.mkdir()
        (results / "diagnostic.json").write_text('{"event":"failure"}', encoding="utf-8")
        with zipfile.ZipFile(results / "trace.zip", "w") as archive:
            archive.writestr("trace.trace", '{"type":"trace"}')
            archive.writestr("resources/fixture.bin", rom)
        removed = sanitize(results, output, fixture_fingerprints(fixtures))
        if removed != 1 or (output / "diagnostic.json").read_text(encoding="utf-8") != '{"event":"failure"}':
            raise RuntimeError("Sanitizer self-test failed to preserve diagnostics and strip fixture data")
        with zipfile.ZipFile(output / "trace.zip", "r") as archive:
            if archive.namelist() != ["trace.trace"]:
                raise RuntimeError("Sanitizer self-test left a fixture resource in the trace")


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--fixtures", type=Path, required=True)
    parser.add_argument("--source", type=Path, required=True)
    parser.add_argument("--destination", type=Path, required=True)
    parser.add_argument("--self-test", action="store_true")
    args = parser.parse_args()
    if args.self_test:
        self_test()
    removed = sanitize(args.source, args.destination, fixture_fingerprints(args.fixtures))
    print(f"Sanitized Playwright evidence; removed {removed} exact fixture resource(s).")


if __name__ == "__main__":
    main()
