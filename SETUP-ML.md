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
2. **Vercel → Admin project → Settings → Environment Variables** തുറക്കുക. `ACS_UPLOAD_OWNER_EMAIL` ആയി `ADMIN_EMAIL` ലിസ്റ്റിലുള്ള ഉടമയുടെ **admin login email** നൽകുക. Drive Gmail വേറെയാകാം. `GOOGLE_CLIENT_ID`, അതേ client-ന്റെ `GOOGLE_CLIENT_SECRET`, അതേ Supabase project-ന്റെ `SUPABASE_SERVICE_ROLE_KEY` എന്നിവ ഉറപ്പാക്കുക. Secret-കൾ server-ൽ മാത്രം സൂക്ഷിക്കുക. Supabase Dashboard → Project Settings → API Keys-ൽ service_role key ലഭിക്കും.
3. ഒരേ സ്ഥലത്തേക്ക് അയയ്ക്കാൻ `ACS_UPLOAD_FOLDER_ID`-യിൽ Drive URL-ലെ `/folders/` കഴിഞ്ഞുള്ള ID-യും `ACS_UPLOAD_SHEET_ID`-യിൽ Sheets URL-ലെ `/d/` കഴിഞ്ഞുള്ള ID-യും നൽകുക. രണ്ടും ഒഴിവാക്കിയാൽ ഈ app നേരത്തെ സൃഷ്ടിച്ച folder-ഉം അതിലെ spreadsheet-ഉം കണ്ടെത്താൻ ശ്രമിക്കും. പുതിയ file ഉണ്ടാക്കില്ല. ആ Google account രണ്ടിന്റെയും owner ആയിരിക്കണം. Sharing private ആയി നിലനിർത്തുക. `ACS Uploads` tab-ൽ ആദ്യത്തെ അഞ്ച് തലക്കെട്ടുകൾ Product ID, Edit Image, Extra Images, Voice, Status എന്ന ക്രമത്തിൽ വേണം.
4. പുതിയ code ഉള്ള deployment-ൽ settings പ്രയോഗിക്കാൻ **Redeploy** ചെയ്യുക. അതേ വിലാസത്തിൽ owner ആയി admin login ചെയ്ത് **Quick upload → Connect Google for all admins** അമർത്തുക. Drive ഉടമയുടെ Google account തിരഞ്ഞെടുത്ത് Allow നൽകുക. Google permission encrypt ചെയ്ത് `acs-private-google` എന്ന private Supabase bucket-ൽ app സൂക്ഷിക്കും. SQL, Apps Script, പുതിയ Picker key എന്നിവ ഈ ഘട്ടത്തിൽ വേണ്ട.
5. **Automatic sync is on** കണ്ടാൽ മറ്റൊരു ഫോണിൽ അതേ site-ൽ admin login ചെയ്ത് photo, voice ചേർത്ത് **Next product** അമർത്തുക. **0 pending** വരെ പേജ് തുറന്നുവയ്ക്കുക. പഴയ pending items ഉള്ള browser-ൽ തന്നെ അവ പൂർത്തിയാക്കുക. വേറെ destination ഉള്ള items സ്വയം മാറ്റില്ല. Browser data മായ്ക്കരുത്.
6. **Audience → External → Testing** ആണെങ്കിൽ Drive Gmail **Test users**-ൽ ചേർക്കണം. സാധാരണ ഏഴ് ദിവസത്തിന് ശേഷം owner വീണ്ടും അനുമതി നൽകേണ്ടിവരും. സ്ഥിരമായ ഉപയോഗത്തിന് Branding പൂർത്തിയാക്കി Publishing status, verification ആവശ്യങ്ങൾ പരിശോധിക്കുക. Google access റദ്ദാക്കിയാലോ secret മാറ്റിയാലോ ഉടമ വീണ്ടും connect ചെയ്യണം. **Disconnect for all admins** എല്ലാ ഫോണുകളിലെയും sync നിർത്തും. **Catalog Import**-ന് വേറെ Google permission വേണം.

## പകരം ഓരോ browser-ലും Google ബന്ധിപ്പിക്കാൻ

`ACS_UPLOAD_OWNER_EMAIL` ഒഴിവാക്കിയാൽ താഴെ പറയുന്ന പഴയ രീതിയാണ് ഉപയോഗിക്കുന്നത്.


1. [Google Cloud Console](https://console.cloud.google.com/) തുറന്ന് ഒരു project തിരഞ്ഞെടുക്കുക. [Drive API](https://console.cloud.google.com/apis/library/drive.googleapis.com), [Sheets API](https://console.cloud.google.com/apis/library/sheets.googleapis.com) എന്നിവ Enable ചെയ്യുക.
2. **Google Auth Platform → Branding** തുറന്ന് app name, support email ചേർക്കുക. Personal account ആണെങ്കിൽ Audience **External** തിരഞ്ഞെടുക്കുക. Testing ഘട്ടത്തിൽ Pro Gmail address **Test users** ലിസ്റ്റിൽ ചേർക്കുക.
3. **Data Access → Add or remove scopes** വഴി `https://www.googleapis.com/auth/drive.file` തിരഞ്ഞെടുക്കുക.
4. **Clients → Create client → Web application** തിരഞ്ഞെടുക്കുക. **Authorized JavaScript origins** എന്നതിൽ admin site-ന്റെ `https://` മുതൽ domain വരെയുള്ള ഭാഗം മാത്രം ചേർക്കുക. അവസാനം slash അല്ലെങ്കിൽ `/admin` ചേർക്കേണ്ടതില്ല.
5. **Client ID** copy ചെയ്ത് പുതിയ Vercel project-ൽ **Settings → Environment Variables** വഴി `GOOGLE_CLIENT_ID` ആയി ചേർക്കുക. Client secret ആവശ്യമില്ല.
6. **നിലവിലെ Sheet അല്ലെങ്കിൽ folder തിരഞ്ഞെടുക്കാൻ മാത്രം** അതേ project-ൽ Google Picker API enable ചെയ്യുക. Browser API key സൃഷ്ടിച്ച് Websites restriction-ൽ admin site URL-നു ശേഷം `/*` ചേർക്കുക. API restrictions-ൽ Google Picker API മാത്രം അനുവദിക്കുക. Vercel-ൽ `GOOGLE_PICKER_KEY` ചേർക്കുക. പുതിയ folder, Sheet എന്നിവ app സൃഷ്ടിച്ചാൽ മതിയെങ്കിൽ ഈ step ഒഴിവാക്കാം.
7. Vercel-ൽ **Redeploy** ചെയ്യുക. ഈ workflow-യ്ക്ക് Gemini API key ആവശ്യമില്ല.

## ഓരോ browser-ലും Google ബന്ധിപ്പിക്കുമ്പോൾ

- പുതിയ admin-ൽ login ചെയ്ത് **Quick upload → Connect Google** അമർത്തുക. Pro account തിരഞ്ഞെടുക്കുക. കാണിക്കുന്ന email പരിശോധിക്കുക.
- സ്വന്തം private folder, Sheet എന്നിവ ഉപയോഗിക്കുന്നെങ്കിൽ Picker വഴി ഓരോന്നും തിരഞ്ഞെടുക്കുക. **Start sync** അമർത്തുക. ഒന്നും തിരഞ്ഞെടുത്തില്ലെങ്കിൽ app സ്വന്തം folder-ഉം spreadsheet-ഉം കണ്ടെത്തുകയോ പുതുതായി സൃഷ്ടിക്കുകയോ ചെയ്യും. ഒരേ spreadsheet-ൽ **ACS Uploads**, **ACS Details** എന്നീ രണ്ടു tabs app തയ്യാറാക്കും. പഴയ 13 columns ഉള്ള ACS Uploads ആണെങ്കിൽ F–M മറയ്ക്കും. പഴയ വിവരങ്ങൾ മായ്ക്കില്ല.
- **Camera / Gallery** വഴി ഫോട്ടോകൾ ചേർക്കുക. Edit ചെയ്യേണ്ടത് tap ചെയ്ത് Main ആക്കുക. **Record voice** അമർത്തി പേര്, വില, size, condition പറയുക. **Stop → Next product** അമർത്തി അടുത്ത item എടുക്കാം.
- **0 pending** ആകുന്നതുവരെ പേജ് തുറന്നുവയ്ക്കുക. ഇടയ്ക്ക് നിർത്തിയാൽ അതേ browser-ൽ അതേ account, folder, Sheet എന്നിവയുമായി reconnect ചെയ്ത് Start sync ചെയ്യുക. ആവശ്യമെങ്കിൽ Retry അമർത്തുക. Browser data clear ചെയ്താൽ upload ആയിട്ടില്ലാത്ത ഫോട്ടോയും voice-ഉം നഷ്ടപ്പെടാം.
- **Copy Gemini prompt → Open Gemini**. അതേ Google account-ൽ paste ചെയ്യുക. Private link വായിക്കാൻ Gemini-ക്ക് സാധിക്കുന്നില്ലെങ്കിൽ **Files** വഴി ഫോട്ടോയും audio-യും എടുത്ത് attach ചെയ്യുക. പഴയ jacket reference ആവശ്യമെങ്കിൽ floor, lighting മാതൃകയായി മാത്രം ചേർക്കുക.
- Edited photo, പേര്, വില, size എന്നിവ പരിശോധിച്ച് approve ചെയ്യുക. **ACS Uploads**-ൽ Product ID, Edit Image, Extra Images, Voice, Status എന്നീ അഞ്ച് columns മാത്രം കാണാം. Folder തുറക്കാൻ **Files** അമർത്തുക. അതേ Product ID ഉപയോഗിച്ച് **ACS Details** tab-ൽ edited photo link, പേര്, വില, size, condition, notes എന്നിവ വന്നിട്ടുണ്ടോ എന്നും തുടർന്ന് upload status REVIEWED ആയോ എന്നും പരിശോധിക്കുക. Quick upload വഴി shop-ൽ ഒന്നും സ്വയം publish ചെയ്യില്ല. വിൽപ്പനയ്ക്ക് ചേർക്കാൻ **Products → Add product** ഉപയോഗിക്കുക.
