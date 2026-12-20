# ACS Admin സജ്ജമാക്കാം

## 1. Vercel-ൽ വേറെ project

1. [Vercel New Project](https://vercel.com/new) തുറന്ന് `champspprt/Champ_admin` import ചെയ്യുക. നിലവിലുള്ള shop project അതേപടി വയ്ക്കുക.
2. Framework **Next.js**. Root directory മാറ്റേണ്ടതില്ല.
3. നിലവിലെ shop project-ൽ നിന്നുള്ള `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY` (അല്ലെങ്കിൽ `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`) അതേ പേരുകളിൽ ചേർക്കുക. `ADMIN_EMAIL` എന്നതിൽ നിലവിലെ Supabase admin login email കൊടുക്കുക. Google Pro account വേറെയാകാം.
4. നിലവിലുള്ള bucket `product-images` ആണെങ്കിൽ അതിന്റെ പേര് മാറ്റേണ്ടതില്ല. ആവശ്യമായാൽ മാത്രം നിലവിലെ `SUPABASE_SERVICE_ROLE_KEY` server environment-ൽ നൽകുക. യഥാർഥ keys GitHub-ലോ chat-ലോ ഇടരുത്.
5. Deploy അമർത്തുക. ലഭിക്കുന്ന സ്ഥിരം admin URL സൂക്ഷിക്കുക. പഴയ admin, പുതിയ admin രണ്ടിലും Products ഉപയോഗിച്ചുള്ള മാറ്റങ്ങൾ ഒരേ shop-നെ ബാധിക്കും.

## 2. Google login ഇല്ലാതെ Quick Upload

1. Vercel-ൽ admin project-ന്റെ server environment-ൽ `SUPABASE_SERVICE_ROLE_KEY` ഉണ്ടെന്ന് ഉറപ്പാക്കുക. ആദ്യ upload-ൽ app `acs-private-intake` എന്ന private bucket ഉണ്ടാക്കും. ഇത് public ആക്കരുത്.
2. Admin login ചെയ്ത് **Quick upload → Private storage** തിരഞ്ഞെടുക്കുക. ഇതേ browser-ൽ ഈ തിരഞ്ഞെടുപ്പ് ഓർത്തുവയ്ക്കും. Owner email ക്രമീകരിച്ചിട്ടില്ലെങ്കിൽ private storage സ്വയം തിരഞ്ഞെടുക്കും.
3. ഫോട്ടോയും ആവശ്യമെങ്കിൽ voice note-ഉം ചേർത്ത് **Next product** അമർത്തുക. **Saved privately** എന്ന് കാണുന്നതുവരെ പേജ് തുറന്നുവയ്ക്കുക. **Private files** വഴി admin-മാർക്ക് ഫയലുകൾ തുറക്കാം. ഇവ Google Drive, Sheet, shop എന്നിവയിലേക്ക് സ്വയം പോകില്ല.
4. Pending ഫയലുകൾ ഉള്ളപ്പോൾ browser data മായ്ക്കരുത്. ആവശ്യമെങ്കിൽ **Retry** അമർത്തുക. Drive നിശ്ചയിച്ചിട്ടില്ലാത്ത പഴയ item-ന് **Save privately instead** ഉപയോഗിക്കാം.

## 3. Drive-ലേക്കും Sheet-ലേക്കും upload വേണമെങ്കിൽ

നിലവിലെ private **ACS Product Uploads** folder-ഉം **ACS Product Database** spreadsheet-ഉം തുടർന്നും ഉപയോഗിക്കാം. Apps Script തുറക്കുകയോ പുതിയ Sheet സൃഷ്ടിക്കുകയോ വേണ്ട. **ACS Product Catalog** വേറെ ഫയലാണ്.

1. Google Cloud-ൽ Drive API, Sheets API എന്നിവ enable ചെയ്യുക. **Google Auth Platform → Data Access**-ൽ `https://www.googleapis.com/auth/drive.file` ചേർക്കുക. **Clients → Web client → Authorized JavaScript origins**-ൽ സ്ഥിരമായ admin site വിലാസം മാത്രം നൽകുക. അവസാനം slash, path എന്നിവ വേണ്ട. നിലവിലെ ഫയലുകൾക്ക് access ഉള്ള അതേ Google Cloud project ഉപയോഗിക്കുക.
2. **Vercel → Admin project → Settings → Environment Variables** തുറക്കുക. `ACS_UPLOAD_OWNER_EMAIL` ആയി `ADMIN_EMAIL` ലിസ്റ്റിലുള്ള ഉടമയുടെ **admin login email** നൽകുക. Drive Gmail വേറെയാകാം. `GOOGLE_CLIENT_ID`, അതേ client-ന്റെ `GOOGLE_CLIENT_SECRET`, അതേ Supabase project-ന്റെ `SUPABASE_SERVICE_ROLE_KEY` എന്നിവ ഉറപ്പാക്കുക. Secret-കൾ server-ൽ മാത്രം സൂക്ഷിക്കുക. Supabase Dashboard → Project Settings → API Keys-ൽ service_role key ലഭിക്കും.
3. ഒരേ സ്ഥലത്തേക്ക് അയയ്ക്കാൻ `ACS_UPLOAD_FOLDER_ID`-യിൽ Drive URL-ലെ `/folders/` കഴിഞ്ഞുള്ള ID-യും `ACS_UPLOAD_SHEET_ID`-യിൽ Sheets URL-ലെ `/d/` കഴിഞ്ഞുള്ള ID-യും നൽകുക. രണ്ടും ഒഴിവാക്കിയാൽ ഈ app നേരത്തെ സൃഷ്ടിച്ച folder-ഉം അതിലെ spreadsheet-ഉം കണ്ടെത്താൻ ശ്രമിക്കും. പുതിയ file ഉണ്ടാക്കില്ല. ആ Google account രണ്ടിന്റെയും owner ആയിരിക്കണം. Sharing private ആയി നിലനിർത്തുക. `ACS Uploads` tab-ൽ ആദ്യത്തെ അഞ്ച് തലക്കെട്ടുകൾ Product ID, Edit Image, Extra Images, Voice, Status എന്ന ക്രമത്തിൽ വേണം.
4. പുതിയ code ഉള്ള deployment-ൽ settings പ്രയോഗിക്കാൻ **Redeploy** ചെയ്യുക. അതേ വിലാസത്തിൽ owner ആയി admin login ചെയ്ത് **Quick upload → Owner settings → Connect Google for all admins** അമർത്തുക. Drive ഉടമയുടെ Google account തിരഞ്ഞെടുത്ത് Allow നൽകുക. Google permission encrypt ചെയ്ത് `acs-private-google` എന്ന private Supabase bucket-ൽ app സൂക്ഷിക്കും. SQL, Apps Script, പുതിയ Picker key എന്നിവ ഈ ഘട്ടത്തിൽ വേണ്ട.
5. **Automatic sync is on** കണ്ടാൽ മറ്റൊരു ഫോണിൽ അതേ site-ൽ admin login ചെയ്ത് photo, voice ചേർത്ത് **Next product** അമർത്തുക. **0 pending** വരെ പേജ് തുറന്നുവയ്ക്കുക. പഴയ pending items ഉള്ള browser-ൽ തന്നെ അവ പൂർത്തിയാക്കുക. വേറെ destination ഉള്ള items സ്വയം മാറ്റില്ല. Browser data മായ്ക്കരുത്.
6. **Audience → External → Testing** ആണെങ്കിൽ Drive Gmail **Test users**-ൽ ചേർക്കണം. സാധാരണ ഏഴ് ദിവസത്തിന് ശേഷം owner വീണ്ടും അനുമതി നൽകേണ്ടിവരും. സ്ഥിരമായ ഉപയോഗത്തിന് Branding പൂർത്തിയാക്കി Publishing status, verification ആവശ്യങ്ങൾ പരിശോധിക്കുക. Google access റദ്ദാക്കിയാലോ secret മാറ്റിയാലോ ഉടമ വീണ്ടും connect ചെയ്യണം. **Disconnect for all admins** എല്ലാ ഫോണുകളിലെയും sync നിർത്തും. **Catalog Import**-ന് വേറെ Google permission വേണം.
