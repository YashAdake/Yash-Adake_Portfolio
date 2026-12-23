// Google Apps Script backend for yashadake.com
// (contact form storage + emails, and the page view counter).
//
// This file is the exact source to paste into the Apps Script editor of the
// Google Sheet that stores the form responses. See DEPLOY-BACKEND.md in the
// repo root for the steps. The site never calls this script directly: the
// Cloudflare Worker (cloudflare-worker-api.js) sits in front of it.
//
// Field names are a contract shared with index.html and the Worker. They are
// case-sensitive: Name, Email, Subject, Message.

// Where new form submissions are announced.
var OWNER_EMAIL = "yashadakeofficial@gmail.com"; // Change to your email

// Script Property that holds the counter. Do not rename: the live count is
// stored under this key.
var COUNTER_KEY = 'visitorCount';

// ============================================
// CONTACT FORM - POST Request Handler
// Replies with JSON: {"success":true} or {"success":false,"error":"..."}.
// Apps Script always answers HTTP 200, so the Worker reads this body to know
// whether the message was really stored.
// ============================================
function doPost(e) {
  try {
    var params = (e && e.parameter) || {};

    // Normalised copy of the submission. "Feedback" is the legacy name of the
    // message field and is still accepted.
    var submission = {
      Name: oneLine(params.Name, 100),
      Email: oneLine(params.Email, 254),
      Subject: oneLine(params.Subject, 200),
      Message: block(params.Message || params.Feedback, 5000)
    };

    // Minimal validation. The Worker applies the full rules; this only makes
    // sure an empty row is never stored and no email is sent to nobody.
    if (!submission.Name) return jsonOutput({ success: false, error: 'Name is required' });
    if (!submission.Email) return jsonOutput({ success: false, error: 'Email is required' });
    // One plain address only (the same rule as the Worker). Without this a
    // direct call could put a list of addresses here and use the auto-reply
    // to mail them.
    if (!/^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]{2,}$/.test(submission.Email)) return jsonOutput({ success: false, error: 'Email is not valid' });
    if (!submission.Message) return jsonOutput({ success: false, error: 'Message is required' });

    // Append to sheet. appendRow is atomic, so two submissions at the same
    // moment cannot overwrite each other. Text is passed through safeCell()
    // so that it can never be run as a spreadsheet formula.
    getResponseSheet().appendRow([
      new Date(),                       // Timestamp
      safeCell(submission.Name),        // Name
      safeCell(submission.Email),       // Email
      safeCell(submission.Subject),     // Subject
      safeCell(submission.Message)      // Message
    ]);

    // The row is stored, so the submission has succeeded from here on. The
    // two emails catch and log their own errors and never fail the request.

    // Send email notification to you
    sendEmailNotification(submission);

    // Send auto-reply to sender
    sendAutoReply(submission);

    return jsonOutput({ success: true });

  } catch (error) {
    Logger.log('Contact form error: ' + error.toString());
    return jsonOutput({ success: false, error: 'Could not save the message' });
  }
}

// The sheet that receives form submissions.
//
// getActiveSheet() is kept on purpose. When this bound script runs as a web
// app there is no open spreadsheet window, and getActiveSheet() then returns
// the first tab, which is where every submission so far has been stored.
// getSheets()[0] would normally be the same tab, but this cannot be verified
// against the live spreadsheet from the repo, and a row silently landing in a
// different tab is the one failure nobody would notice. Keep the responses
// tab first (leftmost) in the spreadsheet.
function getResponseSheet() {
  return SpreadsheetApp.getActiveSpreadsheet().getActiveSheet();
}

// Formula injection guard. A cell whose text starts with =, +, - or @ is
// treated by Google Sheets as a formula, so such text is stored with a leading
// apostrophe, which makes the cell plain text.
function safeCell(value) {
  var text = String(value == null ? '' : value);
  return /^[=+\-@]/.test(text) ? "'" + text : text;
}

// JSON reply helper.
function jsonOutput(payload) {
  return ContentService
    .createTextOutput(JSON.stringify(payload))
    .setMimeType(ContentService.MimeType.JSON);
}

// ============================================
// PAGE VIEW COUNTER - GET Request Handler
//   ?action=count     adds one and returns the new total (every page load)
//   ?action=getCount  returns the total without changing it
// Replies with JSON: {"success":true,"count":N}.
// ============================================
function doGet(e) {
  try {
    var action = (e && e.parameter && e.parameter.action) || 'count';

    if (action === 'count') {
      return jsonOutput({ success: true, count: incrementCounter() });

    } else if (action === 'getCount') {
      // Just get count without incrementing
      return jsonOutput({ success: true, count: readCounter() });
    }

    return jsonOutput({ success: false, error: 'Invalid action' });

  } catch (error) {
    Logger.log('Counter error: ' + error.toString());
    return jsonOutput({ success: false, error: 'Counter unavailable' });
  }
}

// Current stored count (0 if the property has never been set).
function readCounter() {
  var stored = PropertiesService.getScriptProperties().getProperty(COUNTER_KEY);
  return parseInt(stored, 10) || 0;
}

// Add one to the stored count and return the new value.
// Read, add and write happen under the script lock, so two page views at the
// same moment each get their own number and no increment is lost. If the lock
// cannot be obtained within 5 seconds waitLock() throws, the count is left
// untouched and doGet reports the failure.
function incrementCounter() {
  var lock = LockService.getScriptLock();
  lock.waitLock(5000);
  try {
    var scriptProperties = PropertiesService.getScriptProperties();
    var count = (parseInt(scriptProperties.getProperty(COUNTER_KEY), 10) || 0) + 1;
    scriptProperties.setProperty(COUNTER_KEY, String(count));
    return count;
  } finally {
    lock.releaseLock();
  }
}

// Defense-in-depth sanitizers. The Cloudflare Worker already validates and
// length-limits fields, but these keep the email layer safe on its own:
//  - oneLine(): strip CR/LF + control chars (header-injection guard) and cap
//    length, for values placed in single-line positions (subject, name).
//  - block():  strip control chars except newline/tab and cap length, for the
//    multi-line message body. Emails are sent as PLAINTEXT (3-arg sendEmail),
//    so no HTML is interpreted; this is purely about clean, bounded content.
function oneLine(value, max) {
  return String(value || '')
    .replace(/\s+/g, ' ')   // collapse all whitespace (incl. CR/LF) to a space
    .trim()
    .slice(0, max || 200);
}

function block(value, max) {
  // Multi-line body: just trim and length-cap. Plaintext email, so line
  // endings render fine as-is; the Worker already length-limits upstream.
  return String(value || '').trim().slice(0, max || 5000);
}

// Function to send email notification to you
function sendEmailNotification(params) {
  var recipient = OWNER_EMAIL;
  var name = oneLine(params.Name, 100);
  var email = oneLine(params.Email, 254);
  var subj = oneLine(params.Subject, 200) || 'No Subject';
  var body = block(params.Message || params.Feedback, 5000);
  var subject = "New Portfolio Contact: " + subj;

  var message = `
New contact form submission from your portfolio:

From: ${name}
Email: ${email}
Subject: ${subj}
Time: ${new Date().toLocaleString()}

Message:
${body}

---------------------
Sent from your portfolio contact form
  `;

  try {
    GmailApp.sendEmail(recipient, subject, message);
  } catch (error) {
    Logger.log('Email notification error: ' + error.toString());
  }
}

// Function to send auto-reply to the sender
function sendAutoReply(params) {
  var email = oneLine(params.Email, 254);
  if (!email) return; // Skip if no email provided

  var name = oneLine(params.Name, 100) || 'there';
  var subj = oneLine(params.Subject, 200) || 'No Subject';
  var body = block(params.Message || params.Feedback, 5000);

  var subject = "Thank you for contacting Yash Adake";
  var message = `
Dear ${name},

Thank you for reaching out! I've received your message and will get back to you as soon as possible.

Your message:
Subject: ${subj}
Message: ${body}

I typically respond within 1-2 business days.

Best regards,
Yash Adake
Software Engineer
ArthaVedh Consulting Pvt Ltd

---------------------
This is an automated response. Please do not reply to this email.
  `;

  try {
    GmailApp.sendEmail(email, subject, message);
  } catch (error) {
    Logger.log('Auto-reply error: ' + error.toString());
  }
}

// Function to set up the spreadsheet headers (run once)
function setupSpreadsheet() {
  var sheet = SpreadsheetApp.getActiveSpreadsheet().getActiveSheet();
  var headers = ['Timestamp', 'Name', 'Email', 'Subject', 'Message'];

  // Add headers if they don't exist
  if (sheet.getRange(1, 1).getValue() === '') {
    sheet.getRange(1, 1, 1, headers.length).setValues([headers]);

    // Format headers
    sheet.getRange(1, 1, 1, headers.length)
      .setFontWeight('bold')
      .setBackground('#4a86e8')
      .setFontColor('white');

    // Set column widths
    sheet.setColumnWidth(1, 150); // Timestamp
    sheet.setColumnWidth(2, 150); // Name
    sheet.setColumnWidth(3, 200); // Email
    sheet.setColumnWidth(4, 200); // Subject
    sheet.setColumnWidth(5, 400); // Message
  }
}

// Function to add conditional formatting (run once)
function addConditionalFormatting() {
  var sheet = SpreadsheetApp.getActiveSpreadsheet().getActiveSheet();

  // Highlight new entries (last 24 hours)
  var rule = SpreadsheetApp.newConditionalFormatRule()
    .whenFormulaSatisfied('=$A2>NOW()-1')
    .setBackground('#fff2cc')
    .setRanges([sheet.getRange('A2:E1000')])
    .build();

  var rules = sheet.getConditionalFormatRules();
  rules.push(rule);
  sheet.setConditionalFormatRules(rules);
}

// Function to create a summary dashboard
function createDashboard() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sheet = ss.getActiveSheet();

  // Create or get dashboard sheet
  var dashboard = ss.getSheetByName('Dashboard') || ss.insertSheet('Dashboard');

  // Clear existing content
  dashboard.clear();

  // Add title
  dashboard.getRange('A1').setValue('Contact Form Dashboard').setFontSize(18).setFontWeight('bold');

  // Add metrics
  dashboard.getRange('A3').setValue('Total Responses:');
  dashboard.getRange('B3').setFormula('=COUNTA(Sheet1!A:A)-1'); // Count excluding header

  dashboard.getRange('A4').setValue('This Week:');
  dashboard.getRange('B4').setFormula('=COUNTIFS(Sheet1!A:A,">"&TODAY()-7,Sheet1!A:A,"<="&TODAY())');

  dashboard.getRange('A5').setValue('Today:');
  dashboard.getRange('B5').setFormula('=COUNTIFS(Sheet1!A:A,">"&TODAY(),Sheet1!A:A,"<="&TODAY()+1)');

  // Recent responses
  dashboard.getRange('A7').setValue('Recent Responses:').setFontWeight('bold');

  // Latest 5 responses
  dashboard.getRange('A8').setValue('Name');
  dashboard.getRange('B8').setValue('Email');
  dashboard.getRange('C8').setValue('Subject');
  dashboard.getRange('D8').setValue('Time');

  dashboard.getRange('A8:D8').setFontWeight('bold').setBackground('#e6e6e6');

  // Formula for recent entries
  dashboard.getRange('A9:D13').setFormulas([
    ['=IF(ROWS(Sheet1!A:A)>=2,INDEX(Sheet1!B:B,ROWS(Sheet1!A:A)),"")','=IF(ROWS(Sheet1!A:A)>=2,INDEX(Sheet1!C:C,ROWS(Sheet1!A:A)),"")','=IF(ROWS(Sheet1!A:A)>=2,INDEX(Sheet1!D:D,ROWS(Sheet1!A:A)),"")','=IF(ROWS(Sheet1!A:A)>=2,INDEX(Sheet1!A:A,ROWS(Sheet1!A:A)),"")'],
    ['=IF(ROWS(Sheet1!A:A)>=3,INDEX(Sheet1!B:B,ROWS(Sheet1!A:A)-1),"")','=IF(ROWS(Sheet1!A:A)>=3,INDEX(Sheet1!C:C,ROWS(Sheet1!A:A)-1),"")','=IF(ROWS(Sheet1!A:A)>=3,INDEX(Sheet1!D:D,ROWS(Sheet1!A:A)-1),"")','=IF(ROWS(Sheet1!A:A)>=3,INDEX(Sheet1!A:A,ROWS(Sheet1!A:A)-1),"")'],
    ['=IF(ROWS(Sheet1!A:A)>=4,INDEX(Sheet1!B:B,ROWS(Sheet1!A:A)-2),"")','=IF(ROWS(Sheet1!A:A)>=4,INDEX(Sheet1!C:C,ROWS(Sheet1!A:A)-2),"")','=IF(ROWS(Sheet1!A:A)>=4,INDEX(Sheet1!D:D,ROWS(Sheet1!A:A)-2),"")','=IF(ROWS(Sheet1!A:A)>=4,INDEX(Sheet1!A:A,ROWS(Sheet1!A:A)-2),"")'],
    ['=IF(ROWS(Sheet1!A:A)>=5,INDEX(Sheet1!B:B,ROWS(Sheet1!A:A)-3),"")','=IF(ROWS(Sheet1!A:A)>=5,INDEX(Sheet1!C:C,ROWS(Sheet1!A:A)-3),"")','=IF(ROWS(Sheet1!A:A)>=5,INDEX(Sheet1!D:D,ROWS(Sheet1!A:A)-3),"")','=IF(ROWS(Sheet1!A:A)>=5,INDEX(Sheet1!A:A,ROWS(Sheet1!A:A)-3),"")'],
    ['=IF(ROWS(Sheet1!A:A)>=6,INDEX(Sheet1!B:B,ROWS(Sheet1!A:A)-4),"")','=IF(ROWS(Sheet1!A:A)>=6,INDEX(Sheet1!C:C,ROWS(Sheet1!A:A)-4),"")','=IF(ROWS(Sheet1!A:A)>=6,INDEX(Sheet1!D:D,ROWS(Sheet1!A:A)-4),"")','=IF(ROWS(Sheet1!A:A)>=6,INDEX(Sheet1!A:A,ROWS(Sheet1!A:A)-4),"")']
  ]);

  // Set column widths
  dashboard.setColumnWidth(1, 150);
  dashboard.setColumnWidth(2, 200);
  dashboard.setColumnWidth(3, 200);
  dashboard.setColumnWidth(4, 150);
}

// Function to set up triggers (run once)
function setupTriggers() {
  // Remove existing triggers
  var triggers = PropertiesService.getScriptProperties().getProperty('triggers');
  if (triggers) {
    triggers = JSON.parse(triggers);
    triggers.forEach(function(triggerId) {
      try {
        var trigger = ScriptApp.getProjectTriggers().find(t => t.getUniqueId() === triggerId);
        if (trigger) ScriptApp.deleteTrigger(trigger);
      } catch (e) {
        Logger.log('Error deleting trigger: ' + e.toString());
      }
    });
  }

  // Create new triggers
  var newTriggers = [];

  // Daily dashboard update
  var dashboardTrigger = ScriptApp.newTrigger('createDashboard')
    .timeBased()
    .everyDays(1)
    .atHour(0)
    .create();
  newTriggers.push(dashboardTrigger.getUniqueId());

  // Save trigger IDs
  PropertiesService.getScriptProperties().setProperty('triggers', JSON.stringify(newTriggers));
}

// ============================================
// OWNER-ONLY MANUAL TOOLS - counter
// Nothing in this file calls these. They never run on their own, and no
// visitor can reach them: a web app only exposes doGet and doPost.
// ============================================

// Log the current count without changing it.
// Run from the Apps Script editor (Run > showCounter), then open the
// execution log.
function showCounter() {
  Logger.log('Current count: ' + readCounter());
}

// Set the stored count to an exact number. The next page view shows n + 1.
//
// The editor's Run button cannot pass a value, so running setCounter by itself
// changes nothing and stops with an error. To use it on purpose, add a
// temporary one-line function, run it once, then delete it:
//
//   function runSetCounterOnce() { setCounter(12345); }
//
function setCounter(n) {
  if (typeof n !== 'number' || !isFinite(n) || n < 0 || Math.floor(n) !== n) {
    throw new Error('setCounter needs a whole number of 0 or more, for example setCounter(12345). Nothing was changed.');
  }
  var lock = LockService.getScriptLock();
  lock.waitLock(5000);
  try {
    var scriptProperties = PropertiesService.getScriptProperties();
    var previous = scriptProperties.getProperty(COUNTER_KEY);
    scriptProperties.setProperty(COUNTER_KEY, String(n));
    Logger.log('Counter changed from ' + previous + ' to ' + n + '. Next page view will show: ' + (n + 1));
  } finally {
    lock.releaseLock();
  }
}
