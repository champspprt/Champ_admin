# ACS Quick upload

Open **Admin → Quick upload** at `/admin/quick-upload`. This captures inventory for review. It does not create a shop listing, change a live product or publish an image. Use the existing Products editor to publish.

## Apps Script uploads with admin login only

Follow [the owner setup steps](apps-script/SETUP-ML.md) with [Code.gs](apps-script/Code.gs) in the private upload workbook. This is separate from the Products catalog automation. Only the authenticated Admin backend signs control requests to the owner-run web app. Keep anonymous access limited to the signed Web App endpoint and keep the workbook and folder owner-only. Never expose its secret or share editor access. Invalid requests can still consume Apps Script execution quota. Rotate a leaked key in Script Properties and Admin Production.

Set ACS_SCRIPT_URL and ACS_SCRIPT_SECRET together in the Admin deployment. Setting either selects script mode and disables Google connect controls. A partial configuration blocks uploads. With neither set, existing OAuth mode is unchanged. The script reserves IDs, the phone persists them, and the server relays encrypted-ticket uploads to Drive in 3 MiB parts. No originals are stored in Vercel Blob. Leave the page open. Retry interrupted jobs on the same device. A destination mismatch or conflicting file stops the upload. An original upload with a different destination must be resolved separately. Only a verified folder, matching Drive files and one confirmed row produce a receipt. Retry after any lost acknowledgement before manually recreating products.

## One owner connection for every admin

Use the same HTTPS origin on every device. A single distinct address in ADMIN_EMAIL is the default owner. For multiple admins set `ACS_UPLOAD_OWNER_EMAIL` to one allowlisted **admin login**. An explicit mismatch blocks setup. Only that admin can connect or disconnect the site's Google account. Also set `SUPABASE_SERVICE_ROLE_KEY`, `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`. Use a trusted admin deployment and keep secrets off the client. Review the other admin routes before enabling the service key since they also use it. Keep previews isolated.

Use the existing Drive and Sheets APIs, web client, authorized JavaScript origin and `drive.file` consent described below. Pin the existing private folder and upload spreadsheet using both IDs below. Without IDs, connection looks for the unique app-created pair. It never creates replacement files or initializes tabs in this mode. The app needs existing access to both files. Check the five ACS Uploads headers. Never use the separate catalog spreadsheet here.

Redeploy and use **Quick upload → Owner settings → Connect Google for all admins** as the designated admin. Select the Google account that owns both files. The server saves the refresh token and destination encrypted in a private Supabase Storage bucket named `acs-private-google` created on first connection. Keep bucket access restricted to the service role. No SQL migration or Apps Script is required. The connection is tied to the deployment origin, admin email, OAuth client and secret. Only connect on trusted production or isolated test origins. Google Testing may expire access after seven days. If Google refuses offline access, review existing grants before revoking the app in Google Account and reconnecting. Revocation can affect other uses of the same app.

After **Automatic sync is on**, signed-in admins can queue photos and voice. The server relays 3 MiB parts to Drive with short-lived upload tickets. Operators receive links and the destination email, without Google tokens or new access to browse private Drive files. Google still checks access when opening links. Product IDs and reserved Drive IDs are reused on retry. A changed destination blocks mismatched pending items. Return to the same browser and retry after a failure. Logging out leaves the shared connection active. Use **Disconnect for all admins** to remove the stored grant before retiring a site or changing the owner. Disconnecting does not revoke Google permissions. Catalog Import uses separate consent.

## Google Cloud setup for the owner

1. Deploy the standalone admin to its own HTTPS origin with the existing Supabase settings and the admin email in [README](README.md). Confirm that the correct Supabase admin can log in. Leave the original store running.
2. In [Google Cloud](https://console.cloud.google.com/) create or select a project. Enable the [Drive API](https://console.cloud.google.com/apis/library/drive.googleapis.com) and [Sheets API](https://console.cloud.google.com/apis/library/sheets.googleapis.com). Standard quota is sufficient for ordinary use. Drive storage is charged to the Google account you select.
3. In Google Auth Platform set up Branding, support email and Audience. For a personal Gmail account choose External. In Testing, add the Google account that owns the product files as a test user. In Data Access select `https://www.googleapis.com/auth/drive.file`. This grants access to app-created files and files you explicitly select.
4. In Clients create a **Web application** OAuth client. In **Authorized JavaScript origins**, add the exact admin origin, such as `https://admin.example.com`, without a path or trailing slash. Add `http://localhost:3000` separately if developing locally. Set the matching GOOGLE_CLIENT_SECRET on the server.
5. Put the OAuth **Client ID** in the new Vercel project's `GOOGLE_CLIENT_ID`. Keep it separate from the Supabase admin credentials. The OAuth client ID is visible in the browser by design.
6. Redeploy after changing settings. Never share passwords, tokens or keys in chat.

## Recovery on the original device

Open **Owner settings** inside the Drive & Sheets panel. This keeps the capture form open. The separate page at `/admin/quick-upload/settings` also explains missing permissions if the signed-in admin is not the upload owner.

If an earlier per-browser Google grant exists, the owner can explicitly select **Use previous Google connection**. The server checks the original admin, origin, OAuth client, token and destination before saving the connection. After connecting it reads back the saved grant, requests a fresh access token and checks the folder and sheet. Select **Resume queued uploads** to recheck access and continue on this device. Never clear browser storage while uploads are pending.

One allowlisted admin without a service key can choose **Connect Google on this device**. The encrypted HttpOnly cookie lasts up to 30 days, ends at admin logout, and works on that browser only. Google revocation or Testing expiry can end it earlier. Configure the service key and use shared owner setup for multiple devices. Both modes send media to Drive and verify the same five columns in Sheets.

### If Google rejects the web client

An `invalid_client` response means Google rejected the server's OAuth client authentication. In Google Auth Platform → Clients open the web client for the production site. Set both `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` from that same client in the admin project's Vercel Production environment and redeploy. Check the exact HTTPS origin under Authorized JavaScript origins. If the original secret is unavailable, create another secret on that client. Do not share it in chat or set a public environment variable.

For a single admin in device mode, **Quick upload → Owner settings → Upload directly with Google** uses a short-lived Google browser grant. Choose the original account and confirm the address before sending. This still requires a valid browser client ID, authorized origin and Google permission. It skips server token exchange. The token is held in memory and is lost on reload. Keep the tab open. **End direct upload and open settings** stops using that grant. For a long recording or large photo, a retry may restart the unfinished file.

Direct mode checks the pinned folder and spreadsheet, or uses a previous destination from this queue. Only when neither is available does it look up the unique existing app-created pair. It never creates a replacement sheet. Both modes reuse reserved file IDs and verify the media and a single matching row before removing local media.

## When uploads are pending

Only the designated owner can manage Google access at `/admin/quick-upload/settings`. Capture uses the admin login alone. If the connection is missing, files stay queued on their original device. The open page checks again when visible and once a minute while the connection is unavailable. Choose **Retry** on failed items once access is restored.

**Saved to Drive & Sheets** means the server checked the private folder and each file and found exactly one matching ACS Uploads row with its status populated. If Sheets fails after Drive succeeds, retry from the same browser. Existing files are verified and reused. No separate media store is used. Keep the Product ID and links intact. Resolve conflicting or duplicate rows before retrying.

## Each product

1. Use Camera or Gallery to add 1–12 images. The first image becomes main. Tap any other photo to make it the edit target. Remove accidental shots with ×.
2. Record a short Malayalam, Manglish or English note. Include name, price in rupees, size, and any condition issues. Stop, listen, re-record, attach an existing audio file or skip audio. Recording stops at five minutes. Files are limited to 30 MB each.
3. Tap **Next product**. The form clears after local storage confirms the write. Capture the next item while uploads run. Keep this page open until the pending count reaches zero. If interrupted, return to the same browser, admin account and origin. Retry failed items. Browser data is local and may be evicted. Do not clear it before uploads finish or use private browsing. Removing a pending record discards local media. It does not delete any Drive files already created.
4. Check the private product folder and spreadsheet. Each product has its own ID. **ACS Uploads** contains only Product ID, Edit Image, Extra Images (one link per line), Voice and Status. Open the folder with **Files** in the admin. New items start as NEW. The prompt asks Gemini to mark PROCESSING, wait for approval, verify the private edited file and a PENDING row in **ACS Product Catalog → Products**, then mark that row READY and the intake PROCESSED. Follow automation/PRIVATE-BLOB.md to install the queue. ACS Details is a legacy tab. Blank optional cells are intentional.
5. Optionally, for Drive uploads select **Copy Gemini prompt**, open Gemini using the same Google account and paste the prompt. If the Gemini app cannot access a private file, attach it from the product folder. Check all proposed edits and approve only if correct. Verify the actual row and edited file before listing. No schedule, background Gemini agent or automatic publishing is enabled.

Run the offline Quick upload checks with Node 24 using `node --experimental-transform-types --test tests/quick-upload.test.mjs`.

### Use one destination on every device

Set both ACS_UPLOAD_FOLDER_ID and ACS_UPLOAD_SHEET_ID in the admin deployment and redeploy. Use the private upload folder ID and the spreadsheet ID containing ACS Uploads, separate from the Products catalog. The Google account must own both and the OAuth app must already have drive.file access. The lock disables switching and file creation. If either ID is missing or inaccessible, sync stops. Existing files and queued items are never migrated. Resolve pending uploads for a different destination before enabling the lock.
