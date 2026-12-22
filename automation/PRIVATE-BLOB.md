# Private catalog drafts on Vercel

The Sheet sends the Products row to the production admin API first. The admin checks the catalog slug in Supabase. For a new row the Sheet sends only photos under the matching Product ID folder. The Node function resizes each photo to fit 1600 px, strips metadata and encodes WebP targeting 300 KiB. It stores the result in a **private** Vercel Blob store. Supabase stores the draft and ordered image references. Drive keeps the originals and voice. No Google token, voice recording or Supabase server key is sent to the customer site.

## Initial rollout

1. Keep both projects on the same Supabase project. Limit Supabase signup and write policies to trusted admins. Deploy the matching storefront version first. It disables draft teasers and renders protected photos without the Next image optimizer. Keep access to inventory edits in the standalone admin.
2. In Vercel Storage create a **Private Blob** store connected to the production admin project only. Use its automatically configured BLOB_READ_WRITE_TOKEN or BLOB_STORE_ID with Vercel OIDC. An old public store cannot be used. Avoid production secrets in previews.
3. In the admin Production environment set CATALOG_SUPABASE_SECRET_KEY to a new dedicated Supabase server secret for the same database. If SUPABASE_SERVICE_ROLE_KEY is already configured the endpoint can use it instead. Do not set a shared Quick Upload key solely for catalog sync. Never use NEXT_PUBLIC_ for a secret.
4. Disable older import timers using stopCatalogSync in every old script. Revoke any old dedicated Supabase script key after migration. Do not run the legacy public uploader. In the owner-only ACS Product Catalog choose Extensions → Apps Script. Back up existing code. Replace just the older ACS sync code with VercelCatalog.gs, leaving unrelated functions intact. Fill in CATALOG_ID, UPLOAD_ROOT_ID and ADMIN_ORIGIN with the spreadsheet ID, original Drive folder ID and stable HTTPS production admin origin (without a trailing slash). If there is another onOpen, merge its menu setup. Save, reload and keep the Sheet private.
5. Select ACS Sync → Create sync key. Approve the owner's Google access. Copy the generated value into CATALOG_SYNC_SECRET on the same Vercel admin project. Deploy the admin branch to the matching production origin. Do not paste the key into cells, client code or chat.
6. Choose Preview only. Check the log, missing prices (INR 999), photo links and references. Test Sync now with one reviewed READY row. Verify one draft and open its photo in an admin session. Confirm the same URL returns 404 in a signed-out window. Once approved, set Available and verify the shop can load the photo. Select Start READY sync every 5 minutes to replace the old timer. Stop automatic sync removes both triggers.

## Operations

- Every run attempts up to five new items. Missing images, duplicate IDs, invalid rows or a disconnected store are reported. Execution logs show row numbers. Completed IDs are skipped, including products later edited or deleted. Manually edited products are never overwritten. Keep the same account and script project for retry state.
- Use plain Drive links to JPEG, PNG or WebP files, up to 12 per product and 30 MiB per photo. The sender stays below the default Vercel body limit by using 3 MiB segments. Temporary segments expire after one day. The final image can exceed the target size. Large files are subject to Apps Script execution and memory limits.
- Photos use URLs on the admin origin. Keep it reachable without Vercel deployment protection in production. The media endpoint accepts a verified admin session or a database link to an Available product and returns private, no-store responses. Other states withhold the photo from shoppers. A previously downloaded copy cannot be recalled. The user site never receives a Blob credential.
- Existing public Supabase images, non-catalog uploads and earlier drafts are not migrated. For older public images, restrict or migrate them separately. Failed or abandoned imports and unsaved edits can leave detached private objects. Inspect them before cleanup. The storefront archive job keeps private references for later cleanup in the admin. An interrupted insert can briefly leave an incomplete draft. Retry before publishing.
- Vercel Functions, Blob operations, data transfer and storage have usage limits and potential charges. See https://vercel.com/docs/vercel-blob/usage-and-pricing and check your team's commercial terms.


### Activate the READY queue

Use the existing bound project, keeping the same user properties, secret and three configuration values.
In Products keep A–K unchanged. Set L1:O1 to Sync Status, Sync Error, Retry Count, Synced At.
Stop old timers before replacing the script. Save and reload the spreadsheet. Select ACS Sync → Start READY sync every 5 minutes, then approve the install. This replaces the previous sync and edit triggers. Saving alone does not change the schedule.

- Leave historical rows blank. A blank status or PENDING never starts an import. Never mark existing drafts READY for an update.
- Gemini should verify all available values, including extra photos, then write READY to L last. Product ID, edited image and name are required. Gemini still needs a user prompt.
- A human edit to L can start immediately. For API edits, allow a scheduled poll or use ACS Sync → Sync now. Idle polls read column L without calling Vercel. Use the Sheet menu for managed catalogs. The browser importer remains for legacy sheets only.
- Do not edit or sort a SYNCING row. The script lock prevents overlapping runs. A later poll can resume an interrupted upload using its saved photo receipts. SYNCED and the timestamp require a confirmed import. A conflicting existing product requires manual review.
- Temporary failures return to READY with a note in M. After three retries the row stops at ERROR. Invalid or duplicate IDs require correction immediately. Verify Admin first. To retry an unimported corrected row clear M–O and set L to READY last. For changed links after partial upload inspect the stored job before retrying. Never clear all script properties.
- Check Apps Script Executions for authorization or quota failures. The five-minute interval is approximate. Preview does not change rows or save drafts.

### Visible sparkle correction

Catalog sync checks opaque regions of upright 8-bit sRGB PNGs (at least 512 px per
side and up to 2 megapixels) before encoding WebP. The detector matches the
48 px white four-point mark centred 120 px from the right and bottom edges of
the sample. All four quadrants must pass contrast, shape and opacity checks.
The upload protocol does not identify the main photo, so the same checks apply
to eligible extra PNGs. Check drafts for similar logos and other false matches.
Different layouts may retain their mark. This does not crop, modify Drive
originals, replace existing Blob files or target invisible provenance signals.
