# Quick Upload • ഫോണിൽ Google login ഒഴിവാക്കാൻ

ഇത് Quick Upload-ന് മാത്രം. Catalog Import-ലെ സ്വകാര്യ ചിത്രങ്ങൾ വായിക്കാൻ ഇപ്പോഴും Google അനുമതി വേണം. Admin login എല്ലാവർക്കും നിർബന്ധമാണ്. നിലവിലെ Sheet, ഫോട്ടോകൾ, voice എന്നിവ മാറ്റേണ്ടതില്ല.

## 1. Google അക്കൗണ്ട് ഉടമ ഒരിക്കൽ ചെയ്യേണ്ടത്

1. കമ്പ്യൂട്ടറിൽ **ACS Product Database** തുറക്കുക. **ACS Product Catalog** വേറെ ഫയലാണ്. Spreadsheet **ACS Product Uploads** എന്ന private folder-ൽ ആയിരിക്കണം. Folder, Sheet എന്നിവയുടെ owner ഒരേ Google account ആയിരിക്കണം. **ACS Uploads** tab-ലെ ആദ്യ അഞ്ച് തലക്കെട്ടുകൾ ക്രമത്തിൽ **Product ID**, **Edit Image**, **Extra Images**, **Voice**, **Status** എന്നിവയാണ്.
2. **Extensions → Apps Script** തുറക്കുക. പുതിയ project ആണെങ്കിൽ Code.gs-ലെ sample function മാത്രം മാറ്റി [Code.gs](Code.gs) മുഴുവനായി paste ചെയ്ത് Save ചെയ്യുക. നേരത്തേ scripts ഉണ്ടെങ്കിൽ അവ മായ്ക്കരുത്. അതേ project-ൽ മറ്റൊരു doPost അല്ലെങ്കിൽ setup ഉണ്ടെങ്കിൽ ആദ്യം പേര് പരിശോധിക്കുക.
3. **Services → + → Drive API → v3 → Add**. ഇത് Apps Script editor-ലെ Services ആണ്. വേറെ standard Google Cloud project ബന്ധിപ്പിച്ചിട്ടുണ്ടെങ്കിൽ അതിലും Drive API enable ചെയ്യുക.
4. മുകളിൽ function പട്ടികയിൽ **setup** തിരഞ്ഞെടുത്ത് **Run** അമർത്തുക. Code വായിച്ച് Drive, Sheets, external requests എന്നിവയ്ക്കുള്ള അനുമതികൾ പരിശോധിച്ച് owner account കൊണ്ട് അനുവദിക്കുക. Execution completed എന്ന് ഉറപ്പാക്കുക. setup ഈ Sheet-ന്റെയും folder-ന്റെയും ID കണ്ടെത്തി സൂക്ഷിക്കും.
5. **Project Settings ⚙ → Script Properties** തുറക്കുക. ആവശ്യമെങ്കിൽ പേജ് reload ചെയ്യുക. അവിടെ വന്ന **ACS_SCRIPT_SECRET** സുരക്ഷിതമായി copy ചെയ്യുക. ഇത് Google Client Secret-ൽ നിന്ന് വേറെയാണ്. Chat, GitHub, screenshot എന്നിവയിൽ പങ്കിടരുത്. ഈ Sheet-ന് പുതിയ editors നൽകരുത്. അവർക്ക് bound script മാറ്റാനും secret വായിക്കാനും കഴിയും.
6. **Deploy → New deployment → Select type ⚙ → Web app**. **Execute as → Me**, **Who has access → Anyone** തിരഞ്ഞെടുക്കുക. Deploy അമർത്തി അവസാനം **/exec** ഉള്ള Web app URL copy ചെയ്യുക. Google login ഇല്ലാതെ server-ന് വിളിക്കാൻ web app മാത്രം ഈ രീതിയിൽ deploy ചെയ്യണം. Script ശരിയായ signature ഉള്ള അഭ്യർഥനകൾ മാത്രമേ സ്വീകരിക്കൂ. Drive folder, Sheet, ചിത്രങ്ങൾ എന്നിവ private ആയി വയ്ക്കുക. Workspace policy കാരണം Anyone കാണാനായില്ലെങ്കിൽ നിലവിലെ login ഉപയോഗിക്കുക.

## 2. Vercel • Champ_admin

**Settings → Environment Variables → Production** തുറന്ന് താഴെയുള്ളവ ചേർക്കുക.

| Name | Value |
| --- | --- |
| ACS_SCRIPT_URL | Apps Script Web app URL, അവസാനം /exec |
| ACS_SCRIPT_SECRET | Script Properties-ൽ നിന്ന് copy ചെയ്ത അതേ രഹസ്യ മൂല്യം |

രണ്ടും server-only ആണ്. NEXT_PUBLIC_ ചേർക്കരുത്. നിലവിലെ Google, Supabase settings സൂക്ഷിക്കുക. ACS_UPLOAD_FOLDER_ID അല്ലെങ്കിൽ ACS_UPLOAD_SHEET_ID നേരത്തേ കൊടുത്തിട്ടുണ്ടെങ്കിൽ അവ Script Properties-ലെ ROOT_ID, SHEET_ID എന്നിവയുമായി പൊരുത്തപ്പെടണം. **Save → Deployments → Production → Redeploy** ചെയ്യുക.

## 3. ഫോണിൽ പരിശോധിക്കാൻ

- Pending product ഉള്ള അതേ ഫോണിലെ അതേ browser-ൽ admin website തുറന്ന് **Quick upload** reload ചെയ്യുക. Browser data clear ചെയ്യരുത്. പഴയ pending items ഉണ്ടെങ്കിൽ അവ ആദ്യം sync ആകട്ടെ. **Needs attention** കാണിച്ചാൽ error വായിച്ച് **Retry** അമർത്തുക.
- **Automatic sync is on** കണ്ടാൽ **Next product** അമർത്തിയാൽ മതി. **0 pending** കാണുന്നത് വരെ പേജ് തുറന്ന് വയ്ക്കുക. ഫോട്ടോകൾക്കും voice-നും Drive-ൽ ഒരു product folder, ACS Uploads-ൽ അതേ Product ID-ക്ക് ഒരു row എന്നിവ പരിശോധിക്കുക.
- തിരികെ പഴയ രീതിയിലേക്ക് മാറാൻ Vercel-ലെ ACS_SCRIPT_URL, ACS_SCRIPT_SECRET രണ്ടും നീക്കി redeploy ചെയ്യുക. Apps Script സേവനം ഇനി വേണ്ടെങ്കിൽ **Deploy → Manage deployments** വഴി archive ചെയ്യുക.
