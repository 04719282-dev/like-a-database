"""Shared cleanup helpers for the Like A Version archive."""
import re
import unicodedata


def normalize(value):
    value = unicodedata.normalize("NFKD", str(value or "")).encode("ascii", "ignore").decode().casefold()
    return re.sub(r"[^a-z0-9]+", "", value)


def artist_key(value):
    key = normalize(value)
    if key == "theveronica":
        return "theveronicas"
    if key == "dma":
        return "dmas"
    return key


def canonical_artist(value):
    key = artist_key(value)
    if key == "theveronicas":
        return "The Veronica's"
    if key == "dmas":
        return "DMA's"
    return str(value or "").strip()


def _name_quality(value):
    words = str(value or "").strip().split()
    title_case = sum(bool(word) and word[0].isupper() and word[1:].islower() for word in words)
    name = str(value or "")
    return title_case - (2 if name == name.lower() else 0) - (3 if len(name) > 3 and name == name.upper() else 0)


def canonicalize_artist_names(rows):
    names = {}
    for row in rows:
        for field in ("artist", "original"):
            value = canonical_artist(row.get(field))
            key = artist_key(value)
            if not key or key in ("theveronicas", "dmas"):
                continue
            if key not in names or _name_quality(value) > _name_quality(names[key]):
                names[key] = value
    result = []
    for source in rows:
        row = dict(source)
        for field in ("artist", "original"):
            value = canonical_artist(row.get(field))
            row[field] = canonical_artist(value) if artist_key(value) in ("theveronicas", "dmas") else names.get(artist_key(value), value)
        result.append(row)
    return result


def record_key(row):
    year = row.get("coveredYear") or str(row.get("date") or "")[:4]
    return (artist_key(row.get("artist")), normalize(row.get("song")), artist_key(row.get("original")), str(year))


def record_quality(row):
    names = [str(row.get(field) or "").strip() for field in ("artist", "song", "original")]
    title_case = sum(bool(word) and word[0].isupper() and word[1:].islower() for value in names for word in value.split())
    all_caps = any(len(value) > 3 and value.isupper() for value in names)
    exact_date = bool(re.fullmatch(r"\d{4}-\d{2}-\d{2}", str(row.get("date") or ""))) and row.get("datePrecision") != "year"
    return title_case - (5 if all_caps else 0) + (5 if row.get("youtubeId") else 0) + (2 if exact_date else 0) + (1 if " " in str(row.get("song") or "") else 0)


def dedupe_records(rows):
    unique = {}
    for source in canonicalize_artist_names(rows):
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
