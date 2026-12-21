# Quick Upload സജ്ജമാക്കാൻ

## 1. Google Drive

- ACS Product Uploads folder തുറക്കുക. Share → General access → **Restricted** → Done.
- അതേ folder-ലെ ACS Product Database Sheet-ലും Restricted ആണെന്ന് ഉറപ്പാക്കുക. രണ്ടിലും ഉടമയുടെ account മാത്രം ഉണ്ടായിരിക്കണം. മുമ്പ് നേരിട്ട് share ചെയ്ത ഫയലുകളുണ്ടെങ്കിൽ ആ permissions പ്രത്യേകം പരിശോധിക്കുക.
- ACS Uploads tab-ൽ A1 മുതൽ E1 വരെ Product ID, Edit Image, Extra Images, Voice, Status എന്ന ക്രമത്തിലായിരിക്കണം. നിലവിലുള്ള ഡാറ്റ കളയേണ്ടതില്ല.
- ACS Product Catalog-ലെ script മാറ്റരുത്.

## 2. Apps Script

1. Desktop browser-ൽ ഉടമയുടെ Google account ഉപയോഗിച്ച് **ACS Product Database → Extensions → Apps Script** തുറക്കുക.
2. പഴയ Quick Upload code ഉണ്ടെങ്കിൽ അതിന്റെ backup എടുത്ത് ആ code മാത്രം മാറ്റുക. മറ്റൊരു doPost ഉണ്ടെങ്കിൽ രണ്ടാമതൊന്ന് ചേർക്കരുത്. Project പുതുതാണെങ്കിൽ default myFunction മാറ്റാം. Code.gs മുഴുവൻ paste ചെയ്ത് Save അമർത്തുക.
3. ഇടതുവശത്ത് **Services → + → Drive API → v3 → Add**. Drive നേരത്തേ ഉണ്ടെങ്കിൽ വീണ്ടും വേണ്ട. Custom Google Cloud project ആണെങ്കിൽ അതിലും Drive API enable ചെയ്യുക.
4. മുകളിൽ function dropdown-ൽ **setup** തിരഞ്ഞെടുത്ത് Run അമർത്തുക. ഉടമയുടെ account-ലും നിങ്ങൾ പരിശോധിച്ച script-ലും മാത്രം permissions അനുവദിക്കുക. Execution completed വരണം.
5. **Project Settings → Script properties** തുറക്കുക. ആവശ്യമെങ്കിൽ reload ചെയ്യുക. ACS_SCRIPT_SECRET സ്വയം ഉണ്ടാകും. അത് chat-ലോ Sheet-ലോ GitHub-ലോ ഇടരുത്.
6. **Deploy → New deployment → Select type → Web app** തിരഞ്ഞെടുക്കുക. Execute as **Me**, Who has access **Anyone**, തുടർന്ന് Deploy. Web app URL (/exec) copy ചെയ്യുക. Anyone എന്നത് Web app-ന് മാത്രം. Drive folder-നും Sheet-നും Restricted തുടരണം. Script ഒപ്പ് പരിശോധിച്ച ശേഷമേ ഫയൽ കൈകാര്യം ചെയ്യൂ. Anyone ലഭ്യമല്ലെങ്കിൽ ഈ രീതി ഉപയോഗിക്കാൻ കഴിയില്ല.
7. പഴയ Quick Upload Web app ഉണ്ടെങ്കിൽ **Manage deployments → Edit → New version** വഴി അതേ deployment update ചെയ്യാം. പുതിയ code paste ചെയ്താൽ മാത്രം പഴയ deployment മാറില്ല.

## 3. Vercel

Champ_admin → Settings → Environment Variables → Production-ൽ ഇവ ചേർക്കുക.

| Name | Value |
|---|---|
| ACS_SCRIPT_URL | Web app URL, /exec-ൽ അവസാനിക്കണം |
| ACS_SCRIPT_SECRET | Script properties-ലെ അതേ പേരുള്ള രഹസ്യ value |

ACS_UPLOAD_FOLDER_ID, ACS_UPLOAD_SHEET_ID നേരത്തേ നൽകിയിട്ടുണ്ടെങ്കിൽ അവ Script properties-ലെ ROOT_ID, SHEET_ID എന്നിവയുമായി ഒത്തുനോക്കുക. രണ്ടും നൽകിയില്ലെങ്കിൽ script-ൽ ബന്ധിപ്പിച്ച അതേ destination ഉപയോഗിക്കും. CATALOG_SYNC_SECRET മാറ്റരുത്. പഴയ OAuth keys മാറ്റേണ്ടതില്ല.

## 4. പരിശോധന

പുതിയ Admin code-ഉം മേലെയുള്ള Production variables-ഉം ഒരുമിച്ച് deploy ആയശേഷം മാത്രം പരീക്ഷിക്കുക. പഴയ browser-ലെ pending items ഉണ്ടെങ്കിൽ Quick Upload തുറക്കുമ്പോൾ അവ sync ആകാം. ഒരേ browser-ഉം admin account-ഉം ഉപയോഗിക്കുക. Saved to Drive & Sheets കാണുംവരെ page തുറന്നുവയ്ക്കുക. പഴയ error ഉള്ള item-ന് Retry അമർത്തുക. Local data clear ചെയ്യരുത്.

Drive-ൽ Product ID folder, ഫോട്ടോ, voice എന്നിവയും ACS Uploads-ൽ അതേ Product ID-യുടെ ഒരൊറ്റ row-ഉം പരിശോധിക്കുക. Google Drive links കൈകൊണ്ട് തുറക്കുമ്പോൾ Google sign-in ചോദിക്കാം. Admin-ൽ upload ചെയ്യാൻ അത് ആവശ്യമില്ല.
