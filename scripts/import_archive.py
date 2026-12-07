#!/usr/bin/env python3
"""Import Like A Version videos from triple j's public yearly YouTube playlists."""
import json
import os
import re
import urllib.parse
import urllib.request
from datetime import datetime
from pathlib import Path
from zoneinfo import ZoneInfo
from archive_utils import artist_key, dedupe_records, normalize

DATA = Path("data/covers.json")
CHANNEL_ID = "UCd2KNtfphz8HvYzM4pwtHmg"
API_KEY = os.environ.get("YOUTUBE_API_KEY")
BASE = "https://www.googleapis.com/youtube/v3/"

# Backfill known Like A Version videos that may be missing from the channel's yearly playlists.
MANUAL_BACKFILL = [
    {"song": "Adam's Song", "artist": "Nick Ward", "original": "blink-182",
     "date": "2022-03-03", "coveredYear": 2022, "youtubeId": "9BWgcyJHGhw",
     "title": "# Nick Ward covers blink-182 'Adam's Song' Ft. E^ST for Like A Version"},
    {"song": "Dumb Things", "artist": "A.B. Original", "original": "Paul Kelly",
     "date": "2016-11-25", "coveredYear": 2016, "youtubeId": "ICcewg7fxho",
     "title": "A.B. Original & Paul Kelly cover 'Dumb Things' for Like A Version"},
]


def get(endpoint, **params):
    if not API_KEY:
        raise RuntimeError("Set YOUTUBE_API_KEY before importing the full archive.")
    params["key"] = API_KEY
    url = BASE + endpoint + "?" + urllib.parse.urlencode(params)
    with urllib.request.urlopen(url, timeout=30) as res:
        return json.load(res)


def parse_title(title):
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


def pages(endpoint, key, **params):
    token = None
    while True:
        if token:
            params["pageToken"] = token
        response = get(endpoint, **params)
        yield response
        token = response.get("nextPageToken")
        if not token:
            break


def main():
    rows = dedupe_records(json.loads(DATA.read_text(encoding="utf-8")))
    by_id = {r.get("youtubeId"): r for r in rows if r.get("youtubeId")}
    for record in MANUAL_BACKFILL:
        existing = by_id.get(record["youtubeId"])
        if existing:
            existing.update(record)
        else:
            rows.append(record.copy())
            by_id[record["youtubeId"]] = rows[-1]
    by_song_year = {(artist_key(r.get("artist")), normalize(r.get("song")), int(r.get("coveredYear") or r.get("date", "0000")[:4])): r for r in rows}
    playlists = []
    for page in pages("playlists", "items", part="snippet", channelId=CHANNEL_ID, maxResults=50):
        for item in page.get("items", []):
            title = item.get("snippet", {}).get("title", "")
            match = re.search(r"Like A Version\s+(20\d\d)\b", title, re.I)
            if match:
                playlists.append((int(match.group(1)), item["id"]))
    reviewed = 0
    for covered_year, playlist_id in sorted(playlists):
        video_ids = []
        for page in pages("playlistItems", "items", part="snippet,contentDetails", playlistId=playlist_id, maxResults=50):
            for item in page.get("items", []):
                video_id = item.get("contentDetails", {}).get("videoId")
                if video_id:
                    video_ids.append(video_id)
        for start in range(0, len(video_ids), 50):
            batch = video_ids[start:start+50]
            videos = get("videos", part="snippet", id=",".join(batch)).get("items", [])
            for video in videos:
                vid = video["id"]
                snippet = video.get("snippet", {})
                title = snippet.get("title", "")
                if vid in by_id or "like a version" not in title.lower() or re.match(r"^\s*behind\b", title, re.I):
                    continue
                parsed = parse_title(title)
                if not parsed:
                    print(f"Needs manual metadata: {title}")
                    continue
                artist, original, song = parsed
                record = {"song":song, "artist":artist, "original":original,
                          "date":au_date(snippet["publishedAt"]) if snippet.get("publishedAt") else "",
                          "coveredYear":covered_year, "youtubeId":vid, "title":title}
                if record["date"]:
                    existing = by_song_year.get((artist_key(artist), normalize(song), covered_year))
                    if existing:
                        existing["youtubeId"] = vid
                        existing["title"] = title
                    else:
                        rows.append(record)
                        by_song_year[(artist_key(artist), normalize(song), covered_year)] = record
                    by_id[vid] = record
                    reviewed += 1
    rows = dedupe_records(rows)
    DATA.write_text(json.dumps(rows, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"Imported {reviewed} covers from {len(playlists)} yearly playlist(s).")


if __name__ == "__main__":
    main()
