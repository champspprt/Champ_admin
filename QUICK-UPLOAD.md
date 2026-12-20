# ACS Quick upload

Open **Admin → Quick upload** at `/admin/quick-upload`. This captures inventory for review. It does not create a shop listing, change a live product or publish an image. Use the existing Products editor to publish.

## Upload without Google

Sign into ACS Admin and select **Quick upload → Private storage** before capturing a product. When no upload owner is configured, this is the only destination. Each browser remembers the choice per admin. Quick Upload does not load Google sign-in. The optional Google integration lives under **Owner settings**.

Set the server-only `SUPABASE_SERVICE_ROLE_KEY` for the existing Supabase project. The server creates a dedicated private `acs-private-intake` bucket on first upload. Restrict its storage policies to the service role and review any existing broad storage policies. The app refuses a public bucket. Keep storage quotas in mind. Signed-in admins can browse all private folders in **Private files**. Individual file links expire after five minutes. Keep those links private.

Each product has its own folder. The server signs uploads for the specific paths and checks file names, sizes and types before showing **Saved privately**. A retry skips matching files. Private uploads do not create Drive files, spreadsheet rows, catalog entries or product drafts. Switching the destination applies to new items. For old items without a Drive assignment, choose **Save privately instead**. Items assigned to Drive stay with their original destination.

## One owner connection for every admin

Use the same HTTPS origin on every device. In the admin server environment set `ACS_UPLOAD_OWNER_EMAIL` to one allowlisted **admin login**. Only that admin can connect or disconnect the site's Google account. Also set `SUPABASE_SERVICE_ROLE_KEY`, `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`. Use a trusted admin deployment and keep secrets off the client. Review the other admin routes before enabling the service key since they also use it. Keep previews isolated.

Use the existing Drive and Sheets APIs, web client, authorized JavaScript origin and `drive.file` consent described below. Pin the existing private folder and upload spreadsheet using both IDs below. Without IDs, connection looks for the unique app-created pair. It never creates replacement files or initializes tabs in this mode. The app needs existing access to both files. Check the five ACS Uploads headers. Never use the separate catalog spreadsheet here.

Redeploy and use **Quick upload → Owner settings → Connect Google for all admins** as the designated admin. Select the Google account that owns both files. The server saves the refresh token and destination encrypted in a private Supabase Storage bucket named `acs-private-google` created on first connection. Keep bucket access restricted to the service role. No SQL migration or Apps Script is required. The connection is tied to the deployment origin, admin email, OAuth client and secret. Only connect on trusted production or isolated test origins. Google Testing may expire access after seven days. If Google refuses offline access, review existing grants before revoking the app in Google Account and reconnecting. Revocation can affect other uses of the same app.

After **Automatic sync is on**, signed-in admins can queue photos and voice. The server relays 3 MiB parts to Drive with short-lived upload tickets. Operators receive links and the destination email, without Google tokens or new access to browse private Drive files. Google still checks access when opening links. Product IDs and reserved Drive IDs are reused on retry. A changed destination blocks mismatched pending items. Return to the same browser and retry after a failure. Logging out leaves the shared connection active. Use **Disconnect for all admins** to remove the stored grant before retiring a site or changing the owner. Disconnecting does not revoke Google permissions. Catalog Import uses separate consent.

## Google Cloud setup for optional Drive sync

1. Deploy the standalone admin to its own HTTPS origin with the existing Supabase settings and the admin email in [README](README.md). Confirm that the correct Supabase admin can log in. Leave the original store running.
2. In [Google Cloud](https://console.cloud.google.com/) create or select a project. Enable the [Drive API](https://console.cloud.google.com/apis/library/drive.googleapis.com) and [Sheets API](https://console.cloud.google.com/apis/library/sheets.googleapis.com). Standard quota is sufficient for ordinary use. Drive storage is charged to the Google account you select.
3. In Google Auth Platform set up Branding, support email and Audience. For a personal Gmail account choose External. In Testing, add the Google account that owns the product files as a test user. In Data Access select `https://www.googleapis.com/auth/drive.file`. This grants access to app-created files and files you explicitly select.
4. In Clients create a **Web application** OAuth client. In **Authorized JavaScript origins**, add the exact admin origin, such as `https://admin.example.com`, without a path or trailing slash. Add `http://localhost:3000` separately if developing locally. Set the matching GOOGLE_CLIENT_SECRET on the server.
5. Put the OAuth **Client ID** in the new Vercel project's `GOOGLE_CLIENT_ID`. Keep it separate from the Supabase admin credentials. The OAuth client ID is visible in the browser by design.
6. Redeploy after changing settings. Never share passwords, tokens or keys in chat.

## Each product

1. Use Camera or Gallery to add 1–12 images. The first image becomes main. Tap any other photo to make it the edit target. Remove accidental shots with ×.
2. Record a short Malayalam, Manglish or English note. Include name, price in rupees, size, and any condition issues. Stop, listen, re-record, attach an existing audio file or skip audio. Recording stops at five minutes. Files are limited to 30 MB each.
3. Tap **Next product**. The form clears after local storage confirms the write. Capture the next item while uploads run. Keep this page open until the pending count reaches zero. If interrupted, return to the same browser, admin account and origin. Retry failed items. Browser data is local and may be evicted. Do not clear it before uploads finish or use private browsing. Removing a pending record discards local media. It does not delete any Drive files already created.
4. For private uploads, open **Private files**. For Drive uploads, check the product folder and spreadsheet. Each product has its own ID. **ACS Uploads** contains only Product ID, Edit Image, Extra Images (one link per line), Voice and Status. Open the folder with **Files** in the admin. New items start as NEW. After approval, Gemini is asked to write Product ID, Edited Image, Name, Price INR, Size, Condition and Notes to **ACS Details** in the same spreadsheet, verify that row and change only the upload status to REVIEWED. Blank optional cells are intentional.
5. Optionally, for Drive uploads select **Copy Gemini prompt**, open Gemini using the same Google account and paste the prompt. If the Gemini app cannot access a private file, attach it from the product folder. Check all proposed edits and approve only if correct. Verify the actual row and edited file before listing. No schedule, background Gemini agent or automatic publishing is enabled.

Run the offline Quick upload checks with Node 24 using `node --experimental-transform-types --test tests/quick-upload.test.mjs`.

### Use one destination on every device

Set both ACS_UPLOAD_FOLDER_ID and ACS_UPLOAD_SHEET_ID in the admin deployment and redeploy. Use the private upload folder ID and the spreadsheet ID containing ACS Uploads, separate from the Products catalog. The Google account must own both and the OAuth app must already have drive.file access. The lock disables switching and file creation. If either ID is missing or inaccessible, sync stops. Existing files and queued items are never migrated. Resolve pending uploads for a different destination before enabling the lock.
