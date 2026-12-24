// Ready-to-paste snippet for the existing ACS Upload Apps Script `tracking` action.
// Merge these 4 extra fields (columns L-O) into your catalog row reader so
// /admin/tracking shows PENDING, READY, SYNCING, ERROR, Retry Count & Synced At.
/*
function readCatalogTracking_(catalogSheetId) {
  var sheet = SpreadsheetApp.openById(catalogSheetId).getSheetByName('Products');
  if (!sheet || sheet.getLastRow() < 2) return [];
  var lastCol = Math.min(15, sheet.getLastColumn());
  var rows = sheet.getRange(1, 1, sheet.getLastRow(), lastCol).getValues();
  var header = rows.shift().map(function (h) { return String(h || '').trim(); });
  var idx = function (name) { return header.indexOf(name); };
  var iId = idx('Product ID');
  var iCover = idx('Main Image (Edited)');
  var iTitle = idx('Product Name');
  var iStatus = idx('Sync Status');
  var iError = idx('Sync Error');
  var iRetry = idx('Retry Count');
  var iSynced = idx('Synced At');
  if (iId < 0) throw new Error('Missing Product ID column');

  return rows.map(function (r) {
    var code = String(r[iId] || '').trim();
    if (!code) return null;
    var retries = iRetry >= 0 ? Number(r[iRetry] || 0) : 0;
    var syncedRaw = iSynced >= 0 ? r[iSynced] : '';
    var syncedAt = syncedRaw instanceof Date
      ? syncedRaw.toISOString()
      : String(syncedRaw || '').trim();
    return {
      code: code,
      title: iTitle >= 0 ? String(r[iTitle] || '').trim() : '',
      cover: iCover >= 0 && !!String(r[iCover] || '').trim(),
      syncStatus: iStatus >= 0 ? String(r[iStatus] || '').trim().toUpperCase() : '',
      syncError: iError >= 0 ? String(r[iError] || '').trim() : '',
      retries: Number.isFinite(retries) ? retries : 0,
      syncedAt: syncedAt
    };
  }).filter(Boolean);
}
*/
