# Image URL upload

Adds **Add from URL** to Jellyfin's Upload Image dialog, so you can set artwork from a link instead of saving the file first.

Works anywhere Edit images does: movies, shows, seasons, episodes, albums, artists, collections.

## Needs

- Jellyfin 10.11+ web (Tested on Jellyfin 12.4)
- [JavaScript Injector](https://github.com/IAmParadox27/jellyfin-plugin-javascript-injector)
- An administrator account (Jellyfin requires it for this API)

## Install

1. JavaScript Injector → new entry.
2. Paste `image-url-upload.js`, enable, turn on **Requires Authentication**, save.
3. Restart Jellyfin / hard refresh (Ctrl+Shift+R).

Console check: `window.__JF_IMAGE_URL_UPLOAD__ === 1`

## Use

1. Item menu → Edit images → **+**.
2. Paste the URL, pick the image type, then **Add from URL**.

Edit images refreshes with the new art. Backdrops are added to the existing ones; other types replace the current image.

## Notes

- Use a direct image link, not the page the image is on.
- The Jellyfin server downloads the image, so it needs to be able to reach the URL. Sites that block hotlinking or bots may fail.
- Uses the same `Items/{id}/RemoteImages/Download` call as the built-in image search.
- The normal file upload is unchanged.
