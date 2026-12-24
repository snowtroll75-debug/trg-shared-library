# TRG Prime – Shared Library: shared content (private)

This repository is written by the TRG Prime – Shared Library module. Do not edit files here by hand:
an entry that no longer matches its checksum is refused by every installation.

- `manifest.json` — the library's format version. Written at the first publication.
- `index.json` — one line per entry (name, category, version, author), rebuilt in the same commit as every publication.
- `actors/…`, `items/…`, `journals/`, `tables/` — one JSON file per shared document, named by its permanent shared ID.
- `assets/portraits|tokens|icons|other/` — custom artwork, named by SHA-256 checksum, stored once however many entries use it.

Keep this repository private.
