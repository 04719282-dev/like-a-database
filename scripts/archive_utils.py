"""Shared cleanup helpers for the Like A Version archive."""
import re
import unicodedata


def normalize(value):
    value = unicodedata.normalize("NFKD", str(value or "")).encode("ascii", "ignore").decode().casefold()
    return re.sub(r"[^a-z0-9]+", "", value)


def record_key(row):
    year = row.get("coveredYear") or str(row.get("date") or "")[:4]
    return tuple(normalize(row.get(field)) for field in ("artist", "song", "original")) + (str(year),)


def record_quality(row):
    names = [str(row.get(field) or "").strip() for field in ("artist", "song", "original")]
    title_case = sum(bool(word) and word[0].isupper() and word[1:].islower() for value in names for word in value.split())
    all_caps = any(len(value) > 3 and value.isupper() for value in names)
    exact_date = bool(re.fullmatch(r"\d{4}-\d{2}-\d{2}", str(row.get("date") or ""))) and row.get("datePrecision") != "year"
    return title_case - (5 if all_caps else 0) + (5 if row.get("youtubeId") else 0) + (2 if exact_date else 0) + (1 if " " in str(row.get("song") or "") else 0)


def dedupe_records(rows):
    unique = {}
    for source in rows:
        row = dict(source)
        if re.match(r"^\s*behind\b", str(row.get("title") or ""), re.I):
            continue
        key = record_key(row)
        prior = unique.get(key)
        if prior is None:
            unique[key] = row
            continue
        preferred, secondary = (row, prior) if record_quality(row) > record_quality(prior) else (prior, row)
        merged = {**secondary, **preferred}
        merged["youtubeId"] = preferred.get("youtubeId") or secondary.get("youtubeId")
        dates = [candidate for candidate in (preferred, secondary) if re.fullmatch(r"\d{4}-\d{2}-\d{2}", str(candidate.get("date") or "")) and candidate.get("datePrecision") != "year"]
        if dates:
            merged["date"] = dates[0]["date"]
            merged.pop("datePrecision", None)
        else:
            merged["datePrecision"] = preferred.get("datePrecision") or secondary.get("datePrecision")
        merged["title"] = preferred.get("title") or secondary.get("title")
        unique[key] = merged
    return sorted(unique.values(), key=lambda row: str(row.get("date") or ""), reverse=True)
