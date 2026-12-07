#!/usr/bin/env python3
"""Append newly published triple j Like A Version videos to the local JSON archive."""
import json
import os
import re
import sys
import urllib.parse
import urllib.request
from datetime import datetime
from pathlib import Path
from zoneinfo import ZoneInfo
from archive_utils import artist_key, dedupe_records, normalize

DATA = Path("data/covers.json")
CHANNEL_ID = "UCd2KNtfphz8HvYzM4pwtHmg"  # verified triple j channel
API_KEY = os.environ.get("YOUTUBE_API_KEY")


def api_search():
    if not API_KEY:
        raise RuntimeError("Set the YOUTUBE_API_KEY repository secret to enable the weekly updater.")
    params = urllib.parse.urlencode({
        "part": "snippet", "channelId": CHANNEL_ID, "type": "video",
        "q": "Like A Version", "order": "date", "maxResults": 50,
        "key": API_KEY,
    })
    url = "https://www.googleapis.com/youtube/v3/search?" + params
    with urllib.request.urlopen(url, timeout=30) as res:
        return json.load(res).get("items", [])


def parse_title(title):
    # Official titles usually follow: ARTIST covers ORIGINAL's 'SONG' for Like A Version.
    match = re.search(r"^\s*#?\s*(.*?)\s+covers?\s+(.+?)\s+['‘“](.+?)['’”](?:\s+Ft\.?\s+.+?)?\s+for Like A Version", title, re.I)
    if not match:
        return None
    artist, original, song = (part.strip() for part in match.groups())
    artist = re.sub(r"^\s*#\s*", "", artist).strip()
    original = re.sub(r"(?:['’]s|’s)$", "", original).strip()
    return artist, original, song


def au_date(value):
    stamp = datetime.fromisoformat(value.replace("Z", "+00:00"))
    return stamp.astimezone(ZoneInfo("Australia/Sydney")).date().isoformat()


def main():
    rows = dedupe_records(json.loads(DATA.read_text(encoding="utf-8")))
    known = {row.get("youtubeId") for row in rows if row.get("youtubeId")}
    by_song = {(artist_key(r.get("artist")), normalize(r.get("song"))): r for r in rows}
    additions, unmatched = [], []
    for item in api_search():
        video_id = item.get("id", {}).get("videoId")
        snippet = item.get("snippet", {})
        title = snippet.get("title", "")
        if not video_id or video_id in known or "like a version" not in title.lower() or re.match(r"^\s*behind\b", title, re.I):
            continue
        parsed = parse_title(title)
        if not parsed:
            unmatched.append(title)
            continue
        artist, original, song = parsed
        published = snippet.get("publishedAt", "")
        date = au_date(published) if published else ""
        if not date:
            unmatched.append(title)
            continue
        record = {
            "song": song, "artist": artist, "original": original,
            "date": date, "youtubeId": video_id, "title": title,
        }
        existing = by_song.get((artist_key(artist), normalize(song)))
        if existing:
            existing["youtubeId"] = video_id
            existing["title"] = title
        else:
            additions.append(record)
    rows = dedupe_records([*rows, *additions])
    DATA.write_text(json.dumps(rows, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"Added {len(additions)} new cover(s).")
    if unmatched:
        print("Titles needing manual metadata review:", file=sys.stderr)
        for title in unmatched:
            print(f"- {title}", file=sys.stderr)


if __name__ == "__main__":
    main()
