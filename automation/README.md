> Legacy instructions for public images. Use [private catalog sync](PRIVATE-BLOB.md) instead. Do not run both timers.

# ACS Catalog → automatic drafts

This optional standalone Google Apps Script checks the **Products** tab about every 15 minutes, even with the admin site closed. It uses the Apps Script owner's Drive access and a dedicated Supabase server key. No web app deployment, Vercel cron, Gemini, Google Cloud web client secret or shop changes are involved. The manual import screen remains available.

## One-time setup

1. Sign in as the owner of the private ACS Product Catalog and the product photos. Open [a new standalone Apps Script project](https://script.google.com/home/projects/create). Keep the project private, outside shared folders. Never paste a Supabase secret into a Sheet, chat, GitHub, client code or a script shared with other people. Anyone who can edit the script could read the key and access your entire database.
2. Replace the starter code in Code.gs with [CatalogSync.gs](CatalogSync.gs) and save. Use a new project so existing scripts and triggers stay intact.
3. In Project Settings → Script properties, add these values. Save the properties. Do not add quotes.
   - `SUPABASE_URL` is the same project URL as the admin's `NEXT_PUBLIC_SUPABASE_URL`, typically https://your-project.supabase.co.
   - `SUPABASE_SECRET_KEY` is a **new, dedicated** server key beginning with `sb_secret_` from [Supabase Dashboard](https://supabase.com/dashboard) → project → Settings → API Keys → Secret keys. Name it ACS Catalog Sync so you can revoke it independently. It bypasses RLS. Never share this project. The script only sends this key to your Supabase project.
   - `CATALOG_ID` is the spreadsheet ID between /d/ and /edit of ACS Product Catalog.
   - `UPLOAD_ROOT_ID` is the ID after /folders/ of ACS Product Uploads. The two IDs can be omitted in Script properties if already filled into the script.
   - Optional `STORAGE_BUCKET` defaults to product-images. Use the same bucket as ACS Admin. The script checks the existing public image bucket and never changes its permissions.
4. Select **previewCatalog** in the function dropdown and click Run. Approve access using the owner's Google account. Review the execution log. Preview reads the Sheet, image metadata, Supabase inventory and lookups. It creates no drafts or triggers. Correct row errors first. If the editor refers to a deleted myFunction, save and select previewCatalog again.
5. To start, select **installCatalogSync** and click Run. This starts the first batch and creates one recurring trigger. Check Executions and [Admin Products](https://champadmin.vercel.app/admin/products) under Draft. Confirm that photos, price, name, size, brand and category match. Change Status to Available only when ready to sell.
6. **syncCatalog** runs a batch manually. **stopCatalogSync** removes this script's recurring import trigger. To retire it, also revoke its dedicated key and remove the secret from Script properties. Disabling the trigger keeps previous drafts and images.

## Behavior and limits

- The 11 standard headers must be unique and within A–Z. Use a unique Product ID. Use raw Drive file links, with extra links separated by newlines. A missing edited image waits for a later run. Each file must be a JPEG, PNG or WebP under the exact ACS Product Uploads / Product ID folder. Up to 12 images, 30 MB each. Voice stays in Drive. No spreadsheet edits or file permission changes.
- This uploads original image bytes, without the browser importer's compression. Product image URLs are public. Drafts do not go on sale, but the storefront has a Dropping Soon preview for drafts when permitted by database policies. Only include images cleared for public display.
- The same defaults apply as in the admin form. A blank or invalid price becomes INR 999, a missing name uses Product ID and an unknown condition becomes Good. Unmatched brands and categories remain empty. See the execution log for fields to review.
- New IDs only. A completed ID stays skipped even after deletion. Renaming an ID is a new product. Edit existing products in the admin. No automatic price updates, deletions or publication. Different IDs may point to identical photo content. Check before selling.
- Up to five new attempts per batch. Uses a script lock, a per-user retry journal and the existing unique catalog slug. If an API response is lost, the next batch checks the same product and image paths. Unconfirmed drafts can temporarily lack images. Fix persistent errors in Executions. Inspect orphaned files after abandoned transfers. Do not change source files or edit a partial draft while a retry is pending.
- No paid scheduler is required within [Apps Script quotas](https://developers.google.com/apps-script/guides/services/quotas). Allow for Google Drive storage and [Supabase usage](https://supabase.com/pricing), especially image storage and egress. At 15 minutes the trigger runs approximately 96 times a day. The timer is approximate. Large catalogs can exceed quotas. The trigger runs under the installing account.
- Exercise the offline mock integration tests with Node 24 using `node --experimental-transform-types tests/catalog-sync.test.mjs`.
