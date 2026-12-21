# ACS Admin സജ്ജമാക്കാം

## 1. Vercel-ൽ വേറെ project

1. [Vercel New Project](https://vercel.com/new) തുറന്ന് `champspprt/Champ_admin` import ചെയ്യുക. നിലവിലുള്ള shop project അതേപടി വയ്ക്കുക.
2. Framework **Next.js**. Root directory മാറ്റേണ്ടതില്ല.
3. നിലവിലെ shop project-ൽ നിന്നുള്ള `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY` (അല്ലെങ്കിൽ `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`) അതേ പേരുകളിൽ ചേർക്കുക. `ADMIN_EMAIL` എന്നതിൽ നിലവിലെ Supabase admin login email കൊടുക്കുക. Google Pro account വേറെയാകാം.
4. നിലവിലുള്ള bucket `product-images` ആണെങ്കിൽ അതിന്റെ പേര് മാറ്റേണ്ടതില്ല. ആവശ്യമായാൽ മാത്രം നിലവിലെ `SUPABASE_SERVICE_ROLE_KEY` server environment-ൽ നൽകുക. യഥാർഥ keys GitHub-ലോ chat-ലോ ഇടരുത്.
5. Deploy അമർത്തുക. ലഭിക്കുന്ന സ്ഥിരം admin URL സൂക്ഷിക്കുക. പഴയ admin, പുതിയ admin രണ്ടിലും Products ഉപയോഗിച്ചുള്ള മാറ്റങ്ങൾ ഒരേ shop-നെ ബാധിക്കും.

## 2. Quick Upload എല്ലാ ഫോണിലും ഒരേ Google account വഴി

നിലവിലെ private **ACS Product Uploads** folder-ഉം **ACS Product Database** spreadsheet-ഉം തുടർന്നും ഉപയോഗിക്കാം. Apps Script തുറക്കുകയോ പുതിയ Sheet സൃഷ്ടിക്കുകയോ വേണ്ട. **ACS Product Catalog** വേറെ ഫയലാണ്.

1. Google Cloud-ൽ Drive API, Sheets API എന്നിവ enable ചെയ്യുക. **Google Auth Platform → Data Access**-ൽ `https://www.googleapis.com/auth/drive.file` ചേർക്കുക. **Clients → Web client → Authorized JavaScript origins**-ൽ സ്ഥിരമായ admin site വിലാസം മാത്രം നൽകുക. അവസാനം slash, path എന്നിവ വേണ്ട. നിലവിലെ ഫയലുകൾക്ക് access ഉള്ള അതേ Google Cloud project ഉപയോഗിക്കുക.
2. **Vercel → Admin project → Settings → Environment Variables** തുറക്കുക. `ADMIN_EMAIL`-ൽ ഒറ്റ email മാത്രമാണെങ്കിൽ അതാണ് owner. ഒന്നിലധികം പേരുണ്ടെങ്കിൽ മാത്രം `ACS_UPLOAD_OWNER_EMAIL` ആയി ലിസ്റ്റിലെ ഉടമയുടെ **admin login email** നൽകണം. Drive Gmail വേറെയാകാം. `GOOGLE_CLIENT_ID`, അതേ client-ന്റെ `GOOGLE_CLIENT_SECRET`, അതേ Supabase project-ന്റെ `SUPABASE_SERVICE_ROLE_KEY` എന്നിവ ഉറപ്പാക്കുക. Secret-കൾ server-ൽ മാത്രം സൂക്ഷിക്കുക. Supabase Dashboard → Project Settings → API Keys-ൽ service_role key ലഭിക്കും.
3. ഒരേ സ്ഥലത്തേക്ക് അയയ്ക്കാൻ `ACS_UPLOAD_FOLDER_ID`-യിൽ Drive URL-ലെ `/folders/` കഴിഞ്ഞുള്ള ID-യും `ACS_UPLOAD_SHEET_ID`-യിൽ Sheets URL-ലെ `/d/` കഴിഞ്ഞുള്ള ID-യും നൽകുക. രണ്ടും ഒഴിവാക്കിയാൽ ഈ app നേരത്തെ സൃഷ്ടിച്ച folder-ഉം അതിലെ spreadsheet-ഉം കണ്ടെത്താൻ ശ്രമിക്കും. പുതിയ file ഉണ്ടാക്കില്ല. ആ Google account രണ്ടിന്റെയും owner ആയിരിക്കണം. Sharing private ആയി നിലനിർത്തുക. `ACS Uploads` tab-ൽ ആദ്യത്തെ അഞ്ച് തലക്കെട്ടുകൾ Product ID, Edit Image, Extra Images, Voice, Status എന്ന ക്രമത്തിൽ വേണം.
4. പുതിയ code ഉള്ള deployment-ൽ settings പ്രയോഗിക്കാൻ **Redeploy** ചെയ്യുക. അതേ വിലാസത്തിൽ owner ആയി admin login ചെയ്ത് **Quick upload → Owner settings → Connect Google for all admins** അമർത്തുക. Drive ഉടമയുടെ Google account തിരഞ്ഞെടുത്ത് Allow നൽകുക. Google permission encrypt ചെയ്ത് `acs-private-google` എന്ന private Supabase bucket-ൽ app സൂക്ഷിക്കും. SQL, Apps Script, പുതിയ Picker key എന്നിവ ഈ ഘട്ടത്തിൽ വേണ്ട.
5. **Automatic sync is on** കണ്ടാൽ മറ്റൊരു ഫോണിൽ അതേ site-ൽ admin login ചെയ്ത് photo, voice ചേർത്ത് **Next product** അമർത്തുക. **0 pending** വരെ പേജ് തുറന്നുവയ്ക്കുക. പഴയ pending items ഉള്ള browser-ൽ തന്നെ അവ പൂർത്തിയാക്കുക. വേറെ destination ഉള്ള items സ്വയം മാറ്റില്ല. Browser data മായ്ക്കരുത്.
6. **Audience → External → Testing** ആണെങ്കിൽ Drive Gmail **Test users**-ൽ ചേർക്കണം. സാധാരണ ഏഴ് ദിവസത്തിന് ശേഷം owner വീണ്ടും അനുമതി നൽകേണ്ടിവരും. സ്ഥിരമായ ഉപയോഗത്തിന് Branding പൂർത്തിയാക്കി Publishing status, verification ആവശ്യങ്ങൾ പരിശോധിക്കുക. Google access റദ്ദാക്കിയാലോ secret മാറ്റിയാലോ ഉടമ വീണ്ടും connect ചെയ്യണം. **Disconnect for all admins** എല്ലാ ഫോണുകളിലെയും sync നിർത്തും. **Catalog Import**-ന് വേറെ Google permission വേണം.

## പഴയ connection വീണ്ടെടുക്കാൻ

**Google rejected the web client (invalid_client)** കണ്ടാൽ Google Auth Platform → Clients-ൽ നിലവിലെ Web client തുറക്കുക. അതിലെ Client ID-യും അതേ client-ന്റെ Secret-ഉം Vercel → Admin project → Environment Variables → Production-ൽ യഥാക്രമം `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` ആയി ചേർത്ത് Redeploy ചെയ്യുക. Secret കിട്ടുന്നില്ലെങ്കിൽ അതേ Web client-ൽ പുതിയ secret ഉണ്ടാക്കാം. ചാറ്റിൽ അയയ്ക്കരുത്.

Single-admin mode-ൽ ഉടൻ അയയ്ക്കാൻ **Quick upload → Owner settings → Upload directly with Google** അമർത്തുക. പഴയ Drive account തിരഞ്ഞെടുത്ത് വിലാസം പരിശോധിച്ച് സമ്മതിക്കുക. ഈ സൗകര്യത്തിന് Google permission വേണം. Client Secret ആവശ്യമില്ല. താൽക്കാലിക അനുമതി ഈ tab-ൽ മാത്രമേ ഉപയോഗിക്കൂ. **0 pending** വരുംവരെ പേജ് അടയ്ക്കുകയോ refresh ചെയ്യുകയോ ചെയ്യരുത്.

Pending items ഉള്ള അതേ ഫോണിലും browser-ലും **Quick upload → Drive & Sheets → Owner settings** അമർത്തുക. അതേ പേജിൽ settings തുറക്കും. ബട്ടൺ കാണുന്നില്ലെങ്കിൽ `/admin/quick-upload/settings` തുറന്ന് നിലവിലെ admin login-ന് അനുമതിയുണ്ടോ എന്ന് നോക്കുക. **Use previous Google connection** കാണുന്നുണ്ടെങ്കിൽ ആദ്യം അത് ഉപയോഗിക്കാം. പഴയ browser അനുമതി ഇപ്പോഴും സാധുവാണെങ്കിൽ വീണ്ടും Google login വേണ്ട. **Automatic sync is on** വന്നാൽ **Resume queued uploads** അമർത്തുക.

ഒറ്റ admin മാത്രം ഉള്ളപ്പോൾ `SUPABASE_SERVICE_ROLE_KEY` നൽകിയിട്ടില്ലെങ്കിൽ **Connect Google on this device** ഉപയോഗിക്കാം. ആ browser-ൽ പരമാവധി 30 ദിവസം അല്ലെങ്കിൽ admin logout വരെ മാത്രമേ അനുമതി സൂക്ഷിക്കൂ. മറ്റു ഫോണിലും ഒരേ connection ലഭിക്കാൻ server key ആവശ്യമാണ്. രണ്ടു രീതിയിലും ഫോട്ടോയും voice-ഉം Drive-ലേക്കും അവയുടെ links Sheet-ലേക്കും പോകും.

## Upload പരിശോധിക്കാൻ

**Quick upload** പേജിൽ admin login മാത്രം മതി. ഉടമ ആദ്യം **Owner settings** വഴി Drive ബന്ധിപ്പിക്കണം. Google അനുമതി ലഭിക്കാത്ത സമയത്ത് എടുത്ത ഫോട്ടോയും voice-ഉം അതേ ഉപകരണത്തിൽ കാത്തിരിക്കും. Browser data മായ്ക്കരുത്.

**Saved to Drive & Sheets** എന്ന് കാണാൻ Drive-ൽ ഫയലുകളും **ACS Uploads**-ൽ അതേ Product ID ഉള്ള ഒരു row-യും സ്ഥിരീകരിക്കണം. Sheet എഴുതാൻ കഴിഞ്ഞില്ലെങ്കിൽ അതേ browser-ൽ **Retry** അമർത്തുക. Drive-ൽ നേരത്തേ എത്തിയ ഫയലുകൾ വീണ്ടും അയയ്ക്കാതെ പരിശോധിച്ച് ഉപയോഗിക്കും.

## Catalog → Automatic Draft

[Setup guide](automation/README.md) അനുസരിച്ച് പുതിയ private Apps Script project-ൽ [CatalogSync.gs](automation/CatalogSync.gs) ചേർക്കുക. Script properties-ൽ Supabase URL, ഈ ജോലിക്ക് മാത്രം സൃഷ്ടിച്ച server secret key, Catalog ID, Upload folder ID എന്നിവ നൽകണം. Secret ആർക്കും അയയ്ക്കരുത്. Project share ചെയ്യരുത്.

ആദ്യം **previewCatalog** Run ചെയ്ത് Execution log പരിശോധിക്കുക. **installCatalogSync** Run ചെയ്താൽ ഇപ്പോഴും തുടർന്ന് ഏകദേശം 15 മിനിറ്റിലൊരിക്കലും പുതിയ Products പരിശോധിക്കും. ഓരോ തവണയും പരമാവധി അഞ്ച് പുതിയ items. വില ഇല്ലെങ്കിൽ താൽക്കാലികമായി ₹999 വരും. പഴയ ID വീണ്ടും import ചെയ്യില്ല. നിർത്താൻ **stopCatalogSync** Run ചെയ്യുക.

Admin → Products → Draft-ൽ വിവരങ്ങൾ പരിശോധിച്ചശേഷം മാത്രം Available ആക്കുക. Draft-ലെ ചിത്രങ്ങൾ public storage-ലാണ്. സൈറ്റിലെ Dropping Soon ഭാഗത്ത് preview വരാം.
