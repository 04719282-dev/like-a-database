# Like A Database

A responsive searchable frontend for triple j Like A Version cover records. Open `index.html` in a local web server (the page fetches `data/covers.json`).

## Weekly updates

The GitHub Actions workflow checks triple j's yearly YouTube playlists and channel every Friday morning in Australian Eastern time. To enable it, add a YouTube Data API v3 key as a repository Actions secret named `YOUTUBE_API_KEY` and set GitHub Pages' build source to **GitHub Actions**. The workflow imports listed archive videos and newly published videos into `data/covers.json`, commits the update, and publishes the latest site and data to GitHub Pages. Run it manually from the Actions tab with **Update Like A Version archive → Run workflow**. The first successful run attempts a bulk import from the yearly playlists.

The importer recognizes the usual official video title format. It reports videos whose title does not expose the song and original artist cleanly, so those records can be completed by hand. ABC/triple j publication times may be added to records separately if hour-level recency is needed.

## Data coverage

The included JSON is a working starter sample until the bulk importer runs against the official yearly playlists. The importer only adds videos it can parse automatically; any titles with unusual formats are printed for manual review. The interface computes cover counts and artist activity from records currently loaded. It uses the video's publication date as the session date; older catalogue videos may have been uploaded after their original broadcast.
