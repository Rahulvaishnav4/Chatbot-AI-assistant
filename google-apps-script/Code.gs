/**
 * AarogyaCare — Patient Registration → Google Sheets sync (Apps Script).
 *
 * SETUP (one time):
 * 1. Open your Google Sheet → Extensions → Apps Script.
 * 2. Delete any boilerplate, paste this entire file, Save.
 * 3. Deploy → New deployment → Web app:
 *      - Execute as: Me
 *      - Who has access: Anyone
 *    Click Deploy, authorize, and copy the Web app URL.
 * 4. In Vercel → Settings → Environment Variables add:
 *      GOOGLE_APPS_SCRIPT_URL = <copied URL>
 *    Then redeploy. New registrations will append rows by themselves.
 *
 * Behaviour: appends ONE row per Registration ID (column A is checked first,
 * so retries from the Admin Dashboard never create duplicates), creates the
 * header row automatically if the sheet is empty, and never touches
 * existing rows.
 */

const SHEET_NAME = 'Sheet1'; // change if your tab has a different name

const HEADERS = [
  'Registration ID', 'Patient Name', 'Age', 'Gender', 'Email Address',
  'Mobile Number', 'Blood Group', 'Disease / Health Concern', 'Address',
  'Additional Message', 'Registration Date', 'Registration Time',
  'Google Sheets Sync Status',
];

/** Health check: open the deployed URL in a browser → {"ok":true,...} */
function doGet() {
  return json_({ ok: true, service: 'aarogyacare-sheets-sync' });
}

/** Receives one registration JSON per POST and appends it (idempotent). */
function doPost(e) {
  var lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    var data = JSON.parse(e.postData.contents);
    var registrationId = String(data.registrationId || '').trim();
    if (!registrationId) return json_({ ok: false, error: 'registrationId required' });

    var sheet = getSheet_();

    // Idempotency: if this Registration ID already has a row, do nothing.
    var lastRow = sheet.getLastRow();
    if (lastRow > 1) {
      var ids = sheet.getRange(2, 1, lastRow - 1, 1).getValues();
      for (var i = 0; i < ids.length; i++) {
        if (String(ids[i][0]).trim() === registrationId) {
          return json_({ ok: true, duplicate: true, row: i + 2 });
        }
      }
    }

    sheet.appendRow([
      registrationId,
      data.patientName || '',
      data.age !== undefined && data.age !== null ? data.age : '',
      data.gender || '',
      data.email || '',
      data.phone || '',
      data.bloodGroup || '',
      data.disease || '',
      data.address || '',
      data.message || '',
      data.registrationDate || '',
      data.registrationTime || '',
      data.syncStatus || 'Synced',
    ]);

    return json_({ ok: true, duplicate: false, row: sheet.getLastRow() });
  } catch (err) {
    return json_({ ok: false, error: String(err) });
  } finally {
    lock.releaseLock();
  }
}

function getSheet_() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sheet = ss.getSheetByName(SHEET_NAME);
  if (!sheet) sheet = ss.insertSheet(SHEET_NAME);
  if (sheet.getLastRow() === 0) sheet.appendRow(HEADERS);
  return sheet;
}

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}
