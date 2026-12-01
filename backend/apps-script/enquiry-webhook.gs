/**
 * Vobels Website Enquiry Web App
 *
 * Deploy as a NEW Apps Script project. Do not replace the existing shared
 * Vobels webhook: that deployment also supports payments and Flipbook.
 *
 * Required Script Properties:
 *   VOBELS_ENQUIRY_SECRET
 *   VOBELS_ENQUIRY_SPREADSHEET_ID
 *   VOBELS_ENQUIRY_NOTIFY_EMAIL
 */
function doPost(e) {
  try {
    var body = JSON.parse((e && e.postData && e.postData.contents) || "{}");
    var expected = PropertiesService.getScriptProperties().getProperty("VOBELS_ENQUIRY_SECRET");
    if (!expected || !constantTimeEquals(String(body.token || ""), expected)) {
      return output({ success: false, error: "Unauthorized" });
    }

    if (body.action === "CREATE_ENQUIRY") return createEnquiry(body.payload || {});
    if (body.action === "SUBSCRIBE_MARKETING") return subscribeMarketing(body.payload || {});
    return output({ success: false, error: "Unknown action" });
  } catch (error) {
    console.error("Enquiry webhook error", error && error.message);
    return output({ success: false, error: "Unable to process submission" });
  }
}

function createEnquiry(data) {
  var name = text(data.name, 160);
  var email = text(data.email, 254).toLowerCase();
  var phone = text(data.phone, 80);
  if (name.length < 2 || (!email && !phone)) {
    return output({ success: false, error: "Name and a contact method are required" });
  }
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return output({ success: false, error: "Invalid email address" });
  }

  var lock = LockService.getScriptLock();
  lock.waitLock(10000);
  var recordId;
  try {
    var sheet = getSheet("Enquiries", [
      "Record ID", "Submitted At", "Type", "Service", "Name", "Email", "Phone",
      "Message", "Details JSON", "Page URL", "Referrer", "Notification Status"
    ]);
    recordId = Utilities.getUuid();
    var submittedAt = text(data.submittedAt, 50) || new Date().toISOString();
    var details = data.fields && typeof data.fields === "object"
      ? JSON.stringify(data.fields).slice(0, 20000)
      : "{}";

    sheet.appendRow([
      recordId, submittedAt, text(data.kind, 40), text(data.service, 100),
      name, email, phone, text(data.message, 5000), details,
      text(data.pageUrl, 1000), text(data.referrer, 1000), "PENDING"
    ]);
  } finally {
    lock.releaseLock();
  }

  var notificationStatus = "NOT_CONFIGURED";
  try {
    var notifyTo = PropertiesService.getScriptProperties().getProperty("VOBELS_ENQUIRY_NOTIFY_EMAIL");
    if (notifyTo) {
      var subject = "New Vobels enquiry: " + text(data.service || data.kind, 100);
      var body = [
        "A new enquiry has been saved.",
        "",
        "Record: " + recordId,
        "Type: " + text(data.kind, 40),
        "Service: " + text(data.service, 100),
        "Name: " + name,
        "Email: " + (email || "Not provided"),
        "Phone: " + (phone || "Not provided"),
        "Message: " + text(data.message, 5000),
        "",
        "Details: " + JSON.stringify(data.fields || {}),
        "Page: " + text(data.pageUrl, 1000)
      ].join("\n");
      MailApp.sendEmail(notifyTo, subject, body);
      notificationStatus = "SENT";
    }
  } catch (mailError) {
    console.error("Enquiry saved; notification failed", mailError && mailError.message);
    notificationStatus = "FAILED";
  }

  updateNotificationStatus(recordId, notificationStatus);
  return output({ success: true, saved: true, recordId: recordId, notificationStatus: notificationStatus });
}

function subscribeMarketing(data) {
  var email = text(data.email, 254).toLowerCase();
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return output({ success: false, error: "A valid email address is required" });
  }
  if (data.consent !== true) {
    return output({ success: false, error: "Consent is required for the requested email" });
  }

  var lock = LockService.getScriptLock();
  lock.waitLock(10000);
  var row;
  var sheet;
  try {
    sheet = getSheet("Marketing_Subscribers", [
      "Email", "Name", "Source", "Consent", "Subscribed At", "Status", "Welcome Email Status"
    ]);
    var values = sheet.getDataRange().getValues();
    for (var i = 1; i < values.length; i++) {
      if (String(values[i][0]).toLowerCase() === email) {
        return output({ success: true, saved: true, alreadySubscribed: true, emailStatus: values[i][6] || "UNKNOWN" });
      }
    }
    sheet.appendRow([
      email, text(data.name, 160), text(data.source, 120),
      "YES - REQUESTED FREE E-BOOK", new Date().toISOString(), "ACTIVE", "PENDING"
    ]);
    row = sheet.getLastRow();
  } finally {
    lock.releaseLock();
  }

  var emailStatus = "FAILED";
  try {
    sendEbookEmail(email);
    emailStatus = "SENT";
  } catch (mailError) {
    console.error("Subscriber saved; ebook email failed", mailError && mailError.message);
  }
  try {
    sheet.getRange(row, 7).setValue(emailStatus);
  } catch (statusError) {
    console.error("Could not update welcome email status", statusError && statusError.message);
  }
  return output({ success: true, saved: true, emailStatus: emailStatus });
}

function sendEbookEmail(email) {
  var preview = "https://drive.google.com/file/d/11fQ5pJ7k5JrQmeuF7WpZ82Ar9RvxzgzC/preview";
  var download = "https://drive.google.com/uc?export=download&id=11fQ5pJ7k5JrQmeuF7WpZ82Ar9RvxzgzC";
  var subject = "Your Free E-book: From Small Business to Enterprise - Vobels Limited";
  var plain = [
    "Thank you for requesting the Vobels business growth e-book.",
    "",
    "Read online: " + preview,
    "Download PDF: " + download,
    "",
    "The guide covers business growth stages, CAC registration, trademarks, branding, digital presence, scalable systems and a 90-day action plan.",
    "",
    "Need help? https://vobels.com.ng/contact",
    "",
    "The Vobels Team"
  ].join("\n");
  var html = '<div style="font-family:Arial,sans-serif;line-height:1.6;color:#222;max-width:600px;margin:auto;padding:24px">' +
    '<h2>Vobels Limited</h2><h3>Your free business growth guide</h3>' +
    '<p>Thank you for requesting <strong>From Small Business to Enterprise: A Practical Growth Guide for Nigerian Entrepreneurs</strong>.</p>' +
    '<p><a href="' + preview + '">Read online</a> &nbsp;|&nbsp; <a href="' + download + '">Download PDF</a></p>' +
    '<p>The guide covers business growth stages, CAC registration, trademarks, branding, digital presence, scalable systems and a 90-day action plan.</p>' +
    '<p>Need help implementing these strategies? <a href="https://vobels.com.ng/contact">Talk to our team</a>.</p>' +
    '<p>Best regards,<br><strong>The Vobels Team</strong></p></div>';
  MailApp.sendEmail({ to: email, subject: subject, body: plain, htmlBody: html, name: "Vobels Limited" });
}

function getSheet(name, headers) {
  var id = PropertiesService.getScriptProperties().getProperty("VOBELS_ENQUIRY_SPREADSHEET_ID");
  if (!id) throw new Error("Missing VOBELS_ENQUIRY_SPREADSHEET_ID");
  var spreadsheet = SpreadsheetApp.openById(id);
  var sheet = spreadsheet.getSheetByName(name);
  if (!sheet) sheet = spreadsheet.insertSheet(name);
  if (sheet.getLastRow() === 0) {
    sheet.appendRow(headers);
    sheet.setFrozenRows(1);
  }
  return sheet;
}

function updateNotificationStatus(recordId, status) {
  try {
    var sheet = getSheet("Enquiries", [
      "Record ID", "Submitted At", "Type", "Service", "Name", "Email", "Phone",
      "Message", "Details JSON", "Page URL", "Referrer", "Notification Status"
    ]);
    var rowCount = sheet.getLastRow();
    if (rowCount < 2) return;
    var ids = sheet.getRange(2, 1, rowCount - 1, 1).getValues();
    for (var i = 0; i < ids.length; i++) {
      if (ids[i][0] === recordId) {
        sheet.getRange(i + 2, 12).setValue(status);
        return;
      }
    }
  } catch (error) {
    console.error("Could not update notification status", error && error.message);
  }
}

function text(value, max) {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

function constantTimeEquals(a, b) {
  if (a.length !== b.length) return false;
  var mismatch = 0;
  for (var i = 0; i < a.length; i++) mismatch |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return mismatch === 0;
}

function output(value) {
  return ContentService.createTextOutput(JSON.stringify(value))
    .setMimeType(ContentService.MimeType.JSON);
}
