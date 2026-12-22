# ACS Admin

Standalone Next.js admin extracted from champspprt/acs at 3da76c3. Deploy it as a separate Vercel project. Its pages call the admin API on the same origin. They use the existing ACS Supabase project for authentication, inventory, images, slides and waitlist data. The customer website reads that same data. No database copy, migrations, cron jobs or storefront API are required.

## Set up

1. Use Node 22 or 24 and run `npm ci`.
2. Copy `.env.example` to `.env.local` for local use, or enter the values in the new project's environment settings before building on Vercel. Use the existing project's URL and anon key (or NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY). Add the email of the existing admin login to ADMIN_EMAIL. Access is denied if the allowlist is blank.
3. Use the existing storage bucket. The admin uses signed uploads. If elevated access is needed, set SUPABASE_SERVICE_ROLE_KEY in server environments only. Never put it in client variables or version control. The app allowlist controls these routes only. Keep database and storage policies and Supabase signup settings restricted to trusted admins.
4. Start with `npm run dev` for development, or run `npm run build` then `npm start`. The root opens /admin, which sends signed-out users to /admin/login.
5. Open the dashboard and compare inventory and a product preview with the shop. Use a separate test project for write tests. Changes against production affect the real store, including file deletions. The storefront may show cached data until its next refresh.

## Deployment boundaries

Import this repository into a new project with the Next.js preset, repository root and a distinct hostname. Use separate preview environment settings to avoid unintended production writes. The storefront URL is used only for navigation. This repository contains no customer routes. It leaves the original site and its /admin routes untouched.

The original inventory editor includes camera capture, multiple photos and cover selection. For the separate photo and voice intake page, see [Quick upload setup](QUICK-UPLOAD.md).

[മലയാളത്തിൽ setup നിർദേശങ്ങൾ](SETUP-ML.md)

For one Google connection across phones, see [owner setup](QUICK-UPLOAD.md#one-owner-connection-for-every-admin). A single allowlisted admin is the default upload owner. With multiple admins set `ACS_UPLOAD_OWNER_EMAIL` explicitly. Sharing the grant across devices requires the server service key.

## Catalog import

For a Products sheet with Sync Status use the [READY queue](automation/PRIVATE-BLOB.md). The browser importer below is for legacy sheets only.

Open /admin/catalog after signing in. Keep the existing Supabase settings and GOOGLE_CLIENT_ID. In Google Auth Platform → Data Access add the restricted scope https://www.googleapis.com/auth/drive.readonly alongside drive.file. Enable Drive and Sheets APIs, add the exact admin origin to the web OAuth client and add the operator as a test user in Testing. Public use of restricted scopes may require verification. Use a dedicated Google account with access only to the necessary catalog and images. This scope can read all Drive files available to that account.

Paste the Sheets URL, connect, preview, select rows and save drafts. The Products tab must contain the headers in lib/catalog.ts within A–Z. Use plain Drive file URLs with extra links separated by newlines. The browser reads Drive directly with an in-memory access token and sends optimized images and row data to the signed-in admin API. No AI service, Picker, scheduled job, sheet writes or new migration is needed. Keep the tab open. Reconnect to refresh expired access.

Check review messages before leaving the preview. Empty names use Product ID, empty or invalid prices use ₹999 and unknown conditions use Good. New valid brand and category names are created when saving drafts. Match by name and complete missing details in Products before publishing. Keep the catalog- slug unchanged for duplicate protection. Reimport skips existing rows even after editing. Missing photos are allowed. Broken links, inaccessible photos and invalid IDs require correction. Limit photos to JPEG/PNG/WebP, 30 MB each and 4 MB combined after optimization. Use a test Supabase project for initial checks. Use the matching storefront branch for direct delivery of protected photos.

Run node --experimental-transform-types --test tests/*.mjs with Node 24.

### Automatic drafts

For private uploads use [Vercel catalog sync](automation/PRIVATE-BLOB.md). Both manual and scheduled catalog imports require private Vercel Blob in this version. The older direct-to-Supabase script uploads public images and must be disabled.
