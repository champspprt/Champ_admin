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
