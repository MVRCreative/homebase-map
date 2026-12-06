# Style backups

Read-only JSON snapshots of the original Studio style (`HB_SOURCE_STYLE_ID`), written by
`npm run fetch` as `<date>-<style id>-draft.json` and `<date>-<style id>-published.json`.
Never edit these files or push them back to Mapbox. They're the restore point for the
pre-repository style.
