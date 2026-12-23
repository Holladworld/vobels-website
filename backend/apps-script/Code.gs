// ==========================
//  MAIN ENTRY POINTS
// ==========================
// Update your doPost function to handle contact form
function doPost(request) {
  try {
    const body = JSON.parse(request.postData.contents);

    // New website actions are authenticated independently. Existing action
    // contracts for payments, transactions, contact and Flipbook stay intact.
    if (body.action === "CREATE_ENQUIRY" || body.action === "SUBSCRIBE_MARKETING") {
      const expectedSecret = PropertiesService.getScriptProperties().getProperty("VOBELS_ENQUIRY_SECRET");
      if (!expectedSecret || !constantTimeEquals(String(body.token || ""), expectedSecret)) {
        return json({ success: false, error: "Unauthorized" });
      }
      if (body.action === "CREATE_ENQUIRY") return createWebsiteEnquiry(body.payload || {});
      return subscribeWebsiteMarketing(body.payload || {});
    }
    
    // Handle contact form email
    if (body.action === "SEND_CONTACT_EMAIL") {
      const result = sendContactEmail(body.payload);
      return json({
        success: result.success,
        message: result.success ? "Email sent" : "Failed to send"
      });
    }
    
    // Handle lead capture
    if (body.action === "SAVE_LEAD") {
      const result = saveLead(body.payload);
      return json({
        success: true,
        message: "Lead saved",
        emailSent: result.emailSent
      });
    }
    
    // Handle transaction
    if (body.action === "SAVE_TRANSACTION") {
      const result = saveTransaction(body.payload.transaction);
      return json({
        success: true,
        message: "Transaction saved",
        ...result
      });
    }
    
    // 🆕 Handle flipbook upload
    if (body.action === "UPLOAD_FLIPBOOK") {
      const result = saveFlipbook(body.payload.pdfData, body.payload.fileName);
      return json(result);
    }
    
    // 🆕 Handle get flipbook
    if (body.action === "GET_FLIPBOOK") {
      const result = getFlipbook(body.payload.bookId);
      return json(result);
    }
    
    // 🆕 Handle list user flipbooks
    if (body.action === "LIST_FLIPBOOKS") {
      const result = listUserFlipbooks(body.payload.email);
      return json({ success: true, books: result });
    }
    
    return json({
      success: false,
      error: "Unknown action"
    });
    
  } catch (err) {
    return json({
      success: false,
      error: err.toString()
    });
  }
}

function doGet(e) {
  // Protect financial and customer data. The website's server-side admin
  // endpoints provide this token; it is never exposed to browser JavaScript.
  const expectedSecret = PropertiesService.getScriptProperties().getProperty("VOBELS_ENQUIRY_SECRET");
  const suppliedSecret = String((e && e.parameter && e.parameter.token) || "");
  if (!expectedSecret || !constantTimeEquals(suppliedSecret, expectedSecret)) {
    return json({ success: false, error: "Unauthorized" });
  }

  const action = e.parameter.action;
  if (action === "health") return healthCheck();
  if (action === "transactions") return getTransactions();
  if (action === "stats") return getStats();
  if (action === "customers") return getCustomers();

  return json({ success: false, error: "Invalid action" });
}

// ==========================
// 💾 SAVE LEAD
// ==========================

function saveLead(data) {
  const ss = getOrCreateSpreadsheet();
  let sheet = ss.getSheetByName("Leads");
  
  if (!sheet) {
    sheet = ss.insertSheet("Leads");
    sheet.appendRow(["Timestamp", "Email", "Business Type", "Share Capital", "Source", "Status"]);
    sheet.getRange(1, 1, 1, 6).setFontWeight("bold");
  }
  
  sheet.appendRow([
    data.timestamp || new Date().toISOString(),
    data.email || "N/A",
    data.businessType || "N/A",
    data.shareCapital || "N/A",
    data.source || "website",
    "new"
  ]);
  
  return json({ 
    success: true, 
    message: "Lead saved",
    leadEmail: data.email 
  });
}

// ==========================
// 💾 SAVE TRANSACTION
// ==========================

function saveTransaction(transaction) {
  const ss = getOrCreateSpreadsheet();
  
  // Clean up any default sheets on first run
  cleanupDefaultSheets(ss);

  const category = (transaction.Category || "courses").toLowerCase();
  const sheetName = getSheetName(category);

  const sheet = getOrCreateSheet(ss, sheetName);
  const ref = transaction.Ref;

  // 🔒 Prevent duplicate (by Paystack reference)
  const lastRow = sheet.getLastRow();

  if (lastRow > 1) {
    const refs = sheet.getRange(2, 7, lastRow - 1).getValues().flat();

    if (refs.includes(ref)) {
      return {
        status: "ignored_duplicate",
        sheet: sheetName
      };
    }
  }

  // ✅ Save transaction
  sheet.appendRow([
    transaction.Date || new Date().toLocaleDateString('en-GB'),
    transaction.Name || "N/A",
    transaction.Email || "N/A",
    transaction.WhatsApp || "N/A",
    transaction.Amount || 0,
    transaction.Description || "N/A",
    ref,
    new Date().toLocaleString(),
    transaction.ProductId || "N/A"
  ]);

  return {
    status: "success",
    sheet: sheetName,
    ref
  };
}

// ==========================
// 📊 READ: TRANSACTIONS
// ==========================

function getTransactions() {
  const ss = getOrCreateSpreadsheet();
  const sheets = ss.getSheets();

  let allData = [];

  sheets.forEach(sheet => {
    const category = sheet.getName();
    
    // Skip Leads sheet and default sheets
    if (category === "Leads") return;
    if (shouldSkipSheet(category)) return;
    
    const rows = sheet.getDataRange().getValues();
    
    if (rows.length < 2) return;

    for (let i = 1; i < rows.length; i++) {
      if (!rows[i][0] && !rows[i][1]) continue;
      
      allData.push({
        date: rows[i][0],
        name: rows[i][1],
        email: rows[i][2],
        whatsapp: rows[i][3],
        amount: rows[i][4],
        description: rows[i][5],
        ref: rows[i][6],
        time: rows[i][7],
        productId: rows[i][8],
        category: getDisplayCategory(category)
      });
    }
  });

  return json(allData);
}

// ==========================
// 📊 READ: STATS
// ==========================

function getStats() {
  const ss = getOrCreateSpreadsheet();
  const sheets = ss.getSheets();

  let revenue = 0;
  let transactions = 0;
  let customers = new Set();

  sheets.forEach(sheet => {
    const category = sheet.getName();
    
    if (category === "Leads") return;
    if (shouldSkipSheet(category)) return;
    
    const rows = sheet.getDataRange().getValues();

    for (let i = 1; i < rows.length; i++) {
      if (rows[i][4]) {
        revenue += Number(rows[i][4]) || 0;
        transactions++;
        if (rows[i][2]) customers.add(rows[i][2]);
      }
    }
  });

  return json({
    revenue,
    transactions,
    customers: customers.size
  });
}

// ==========================
// 👤 READ: CUSTOMERS
// ==========================

function getCustomers() {
  const ss = getOrCreateSpreadsheet();
  const sheets = ss.getSheets();

  let map = {};

  sheets.forEach(sheet => {
    const category = sheet.getName();
    
    if (category === "Leads") return;
    if (shouldSkipSheet(category)) return;
    
    const rows = sheet.getDataRange().getValues();

    for (let i = 1; i < rows.length; i++) {
      const email = rows[i][2];

      if (email && !map[email]) {
        map[email] = {
          name: rows[i][1] || email,
          email,
          total: 0,
          purchases: 0
        };
      }

      if (email) {
        map[email].total += Number(rows[i][4]) || 0;
        map[email].purchases++;
      }
    }
  });

  return json(Object.values(map));
}

// ==========================
// 📧 SEND WELCOME EMAIL WITH EBOOK LINK
// ==========================

function sendWelcomeEmail(email, source) {
  const subject = "Your Free E-book: From Small Business to Enterprise - Vobels Limited";
  
  // Your Google Drive PDF links
  const fileId = "11fQ5pJ7k5JrQmeuF7WpZ82Ar9RvxzgzC";
  const pdfPreviewLink = `https://drive.google.com/file/d/${fileId}/preview`;
  const pdfDownloadLink = `https://drive.google.com/uc?export=download&id=${fileId}`;
  
  const htmlBody = `
    <!DOCTYPE html>
    <html>
    <head>
      <style>
        body { font-family: Arial, sans-serif; line-height: 1.6; color: #333; }
        .container { max-width: 600px; margin: 0 auto; padding: 20px; }
        .header { background: #000; color: white; padding: 20px; text-align: center; }
        .content { padding: 20px; background: #f9f9f9; }
        .button { background: #000; color: white; padding: 12px 24px; text-decoration: none; border-radius: 5px; display: inline-block; margin: 5px; }
        .button-preview { background: #2563eb; color: white; padding: 12px 24px; text-decoration: none; border-radius: 5px; display: inline-block; margin: 5px; }
        .footer { text-align: center; padding: 20px; font-size: 12px; color: #666; }
      </style>
    </head>
    <body>
      <div class="container">
        <div class="header">
          <h2>Vobels Limited</h2>
        </div>
        <div class="content">
          <h3>Thank You for Subscribing!</h3>
          <p>Here's your free e-book: <strong>"From Small Business to Enterprise: A Practical Growth Guide for Nigerian Entrepreneurs"</strong></p>
          
          <div style="text-align: center; margin: 30px 0;">
            <a href="${pdfPreviewLink}" class="button-preview" style="color: white;" target="_blank">
              Read Online (Flipbook)
            </a>
            <a href="${pdfDownloadLink}" class="button" style="color: white;">
              ⬇️ Download PDF
            </a>
          </div>
          
          <h4>What you'll learn in this e-book:</h4>
          <ul>
            <li>The 5 stages of business growth</li>
            <li>Legal foundation & CAC registration options</li>
            <li>Protecting your brand with trademarks</li>
            <li>Building a premium brand that commands higher prices</li>
            <li>Digital presence that converts visitors to customers</li>
            <li>Systems that scale beyond the founder</li>
            <li>Funding options for Nigerian businesses</li>
            <li>Your 90-day growth action plan</li>
          </ul>
          
          <p style="margin-top: 30px;">Need help implementing these strategies? <a href="https://vobels.com.ng/contact" style="color: #000;">Talk to our team →</a></p>
          
          <p>Best regards,<br>
          <strong>The Vobels Team</strong><br>
          Vobels Limited - Building businesses from idea to maturity</p>
        </div>
        <div class="footer">
          <p>© 2026 Vobels Limited. All rights reserved.</p>
          <p><small>You received this because you requested a free e-book from our website.</small></p>
        </div>
      </div>
    </html>
  `;
  
  const plainText = `
    Thank You for Subscribing!
    
    Here's your free e-book: "From Small Business to Enterprise: A Practical Growth Guide for Nigerian Entrepreneurs"
    
    Read online (flipbook): ${pdfPreviewLink}
    Download PDF: ${pdfDownloadLink}
    
    What you'll learn:
    - The 5 stages of business growth
    - Legal foundation & CAC registration options
    - Protecting your brand with trademarks
    - Building a premium brand that commands higher prices
    - Digital presence that converts visitors to customers
    - Systems that scale beyond the founder
    - Funding options for Nigerian businesses
    - Your 90-day growth action plan
    
    Need help? Contact us: https://vobels.com.ng/contact
    
    Best regards,
    The Vobels Team
    Vobels Limited - Building businesses from idea to maturity
  `;
  
  try {
    const pdfFile = DriveApp.getFileById(fileId);
    if (pdfFile.getMimeType() !== MimeType.PDF) {
      throw new Error("The configured e-book file is not a PDF.");
    }
    const pdfAttachment = pdfFile.getBlob().setName("Vobels-Business-Growth-Guide.pdf");
    GmailApp.sendEmail(
      email,
      subject,
      plainText,
      {
        htmlBody: htmlBody,
        name: "Vobels Limited",
        attachments: [pdfAttachment]
      }
    );
    
    Logger.log(`Welcome email sent to ${email}`);
    return { success: true, message: "Email sent" };
  } catch (error) {
    Logger.log(`Error sending email: ${error}`);
    return { success: false, error: error.toString() };
  }
}

// Your saveLead function remains the same
function saveLead(data) {
  const ss = getOrCreateSpreadsheet();
  let sheet = ss.getSheetByName("Leads");
  
  if (!sheet) {
    sheet = ss.insertSheet("Leads");
    sheet.appendRow(["Timestamp", "Email", "Source", "Status", "Email Sent", "Email Error"]);
    sheet.getRange(1, 1, 1, 6).setFontWeight("bold");
  }
  
  sheet.appendRow([
    data.timestamp || new Date().toISOString(),
    data.email || "N/A",
    data.source || "website",
    "new",
    "pending",
    ""
  ]);
  
  const rowNumber = sheet.getLastRow();
  
  // Send welcome email
  const emailResult = sendWelcomeEmail(data.email, data.source);
  
  if (emailResult.success) {
    sheet.getRange(rowNumber, 5).setValue("sent");
  } else {
    sheet.getRange(rowNumber, 5).setValue("failed");
    sheet.getRange(rowNumber, 6).setValue(emailResult.error);
  }
  
  return { 
    success: true, 
    message: "Lead saved",
    emailSent: emailResult.success
  };
}


// ==========================
// 📧 SEND CONTACT FORM EMAIL & SAVE TO SHEET
// ==========================

function sendContactEmail(data) {
  const subject = `New Contact Form Message from ${data.name}`;
  const recipientEmail = "hello@vobels.com.ng,support@vobels.com.ng";
  
  // FIRST: Save to Contacts/Inquiries sheet
  const ss = getOrCreateSpreadsheet();
  let sheet = ss.getSheetByName("Contacts");
  
  // Create Contacts sheet if it doesn't exist
  if (!sheet) {
    sheet = ss.insertSheet("Contacts");
    sheet.appendRow([
      "Timestamp", 
      "Name", 
      "Email", 
      "Phone", 
      "Message", 
      "Status", 
      "Replied"
    ]);
    sheet.getRange(1, 1, 1, 7).setFontWeight("bold");
  }
  
  // Save the contact inquiry
  sheet.appendRow([
    data.timestamp || new Date().toISOString(),
    data.name || "N/A",
    data.email || "N/A",
    data.phone || "Not provided",
    data.message || "N/A",
    "new",
    "false"
  ]);
  
  Logger.log(`Contact saved to sheet: ${data.email}`);
  
  // SECOND: Send email notification
  const htmlBody = `
    <!DOCTYPE html>
    <html>
    <head>
      <style>
        body { font-family: Arial, sans-serif; line-height: 1.6; }
        .container { max-width: 600px; margin: 0 auto; padding: 20px; }
        .header { background: #000; color: white; padding: 15px; text-align: center; }
        .content { padding: 20px; background: #f9f9f9; }
        .field { margin-bottom: 15px; }
        .label { font-weight: bold; color: #333; }
        .value { color: #555; margin-top: 5px; }
      </style>
    </head>
    <body>
      <div class="container">
        <div class="header">
          <h2>Vobels Limited - New Contact Form Submission</h2>
        </div>
        <div class="content">
          <div class="field">
            <div class="label">Name:</div>
            <div class="value">${escapeHtml(data.name) || "N/A"}</div>
          </div>
          <div class="field">
            <div class="label">Email:</div>
            <div class="value">${escapeHtml(data.email) || "N/A"}</div>
          </div>
          <div class="field">
            <div class="label">Phone:</div>
            <div class="value">${escapeHtml(data.phone) || "Not provided"}</div>
          </div>
          <div class="field">
            <div class="label">Message:</div>
            <div class="value">${escapeHtml(data.message || "N/A").replace(/\n/g, '<br>')}</div>
          </div>
          <div class="field">
            <div class="label">Time:</div>
            <div class="value">${new Date().toLocaleString()}</div>
          </div>
          <div class="field">
            <div class="label">Spreadsheet:</div>
            <div class="value"><a href="${ss.getUrl()}" target="_blank">View in Contacts Sheet</a></div>
          </div>
        </div>
      </div>
    </body>
    </html>
  `;
  
  const plainText = `
    New Contact Form Message
    
    Name: ${data.name || "N/A"}
    Email: ${data.email || "N/A"}
    Phone: ${data.phone || "Not provided"}
    Message: ${data.message || "N/A"}
    Time: ${new Date().toLocaleString()}
    
    View in spreadsheet: ${ss.getUrl()}
  `;
  
  try {
    // Use GmailApp (since you have the permission)
    GmailApp.sendEmail(
      recipientEmail,
      subject,
      plainText,
      {
        htmlBody: htmlBody,
        from: "vobels.co@gmail.com",
        name: "Vobels Contact Form"
      }
    );
    
    Logger.log(`Contact email sent to ${recipientEmail} from ${data.email}`);
    return { success: true };
  } catch (error) {
    Logger.log(`Error sending contact email: ${error.toString()}`);
    // Even if email fails, the contact was saved to the sheet
    return { success: false, error: error.toString(), butSaved: true };
  }
}

// ==========================
// 📚 FLIPBOOK FUNCTIONS
// ==========================

// Create a folder for flipbooks if it doesn't exist
function getFlipbookFolder() {
  const folderName = "Vobels_Flipbooks";
  let folder = DriveApp.getFoldersByName(folderName);
  
  if (folder.hasNext()) {
    return folder.next();
  } else {
    return DriveApp.createFolder(folderName);
  }
}

// Save uploaded PDF to Google Drive and return shareable link
function saveFlipbook(pdfData, fileName) {
  try {
    const folder = getFlipbookFolder();
    
    // Decode base64 PDF data
    const decodedData = Utilities.base64Decode(pdfData.split(',')[1]);
    const blob = Utilities.newBlob(decodedData, 'application/pdf', fileName);
    
    // Save to Google Drive
    const file = folder.createFile(blob);
    
    // Set sharing to "Anyone with link can view"
    file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
    
    // Get the shareable link
    const fileId = file.getId();
    const shareableLink = `https://drive.google.com/file/d/${fileId}/preview`;
    
    // Also store metadata in your spreadsheet
    const ss = getOrCreateSpreadsheet();
    let sheet = ss.getSheetByName("Flipbooks");
    
    if (!sheet) {
      sheet = ss.insertSheet("Flipbooks");
      sheet.appendRow([
        "Book ID", 
        "File Name", 
        "File ID", 
        "Shareable Link", 
        "Uploaded By", 
        "Upload Date", 
        "Views",
        "Status"
      ]);
      sheet.getRange(1, 1, 1, 8).setFontWeight("bold");
    }
    
    const bookId = generateBookId();
    sheet.appendRow([
      bookId,
      fileName,
      fileId,
      shareableLink,
      Session.getActiveUser().getEmail() || "anonymous",
      new Date().toISOString(),
      0,
      "active"
    ]);
    
    return {
      success: true,
      bookId: bookId,
      shareUrl: `https://vobels.com.ng/flipbook/view.html?id=${bookId}`,
      directUrl: shareableLink,
      fileId: fileId
    };
    
  } catch (error) {
    Logger.log(`Error saving flipbook: ${error}`);
    return { success: false, error: error.toString() };
  }
}

// Get flipbook by ID
function getFlipbook(bookId) {
  try {
    const ss = getOrCreateSpreadsheet();
    const sheet = ss.getSheetByName("Flipbooks");
    
    if (!sheet) {
      return { success: false, error: "No flipbooks found" };
    }
    
    const data = sheet.getDataRange().getValues();
    
    for (let i = 1; i < data.length; i++) {
      if (data[i][0] === bookId && data[i][7] === "active") {
        // Increment view count
        sheet.getRange(i + 1, 7).setValue(data[i][6] + 1);
        
        return {
          success: true,
          fileId: data[i][2],
          shareableLink: data[i][3],
          fileName: data[i][1],
          views: data[i][6] + 1
        };
      }
    }
    
    return { success: false, error: "Flipbook not found" };
    
  } catch (error) {
    return { success: false, error: error.toString() };
  }
}

// List user's flipbooks (for "My Flipbooks" feature)
function listUserFlipbooks(email) {
  try {
    const ss = getOrCreateSpreadsheet();
    const sheet = ss.getSheetByName("Flipbooks");
    
    if (!sheet) {
      return [];
    }
    
    const data = sheet.getDataRange().getValues();
    const userBooks = [];
    
    for (let i = 1; i < data.length; i++) {
      if (data[i][4] === email && data[i][7] === "active") {
        userBooks.push({
          bookId: data[i][0],
          fileName: data[i][1],
          shareUrl: `https://vobels.com.ng/flipbook/view.html?id=${data[i][0]}`,
          uploadDate: data[i][5],
          views: data[i][6]
        });
      }
    }
    
    return userBooks;
    
  } catch (error) {
    return [];
  }
}

// Helper: Generate unique book ID
function generateBookId() {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
  let result = '';
  for (let i = 0; i < 12; i++) {
    result += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return result;
}

// Delete flipbook (soft delete or permanent)
function deleteFlipbook(bookId, email) {
  try {
    const ss = getOrCreateSpreadsheet();
    const sheet = ss.getSheetByName("Flipbooks");
    
    if (!sheet) {
      return { success: false, error: "No flipbooks found" };
    }
    
    const data = sheet.getDataRange().getValues();
    
    for (let i = 1; i < data.length; i++) {
      if (data[i][0] === bookId && data[i][4] === email) {
        // Soft delete - mark as deleted
        sheet.getRange(i + 1, 8).setValue("deleted");
        return { success: true, message: "Flipbook deleted" };
      }
    }
    
    return { success: false, error: "Not found or not authorized" };
    
  } catch (error) {
    return { success: false, error: error.toString() };
  }
}

// Helper function to escape HTML
function escapeHtml(text) {
  if (!text) return "";
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}
// ==========================
// 🧠 HELPERS
// ==========================

function getSheetName(category) {
  if (category === "business") return "Business_Services";
  if (category === "gadgets") return "Gadgets";
  if (category === "courses") return "Courses";
  if (category === "cac") return "CAC_Registration";
  if (category === "agent") return "Agent_Registration";
  return "Courses";
}

function getDisplayCategory(sheetName) {
  const mapping = {
    "Business_Services": "Business Services",
    "Gadgets": "Gadgets",
    "Courses": "Courses",
    "CAC_Registration": "CAC Registration",
    "Agent_Registration": "Agent Registration"
  };
  
  return mapping[sheetName] || sheetName;
}

function shouldSkipSheet(sheetName) {
  // Skip sheets
  if (sheetName === "Leads") return true;
  if (sheetName === "Contacts") return true;
  
  const skipPatterns = ["Sheets", "Untitled", "My Sheet"];
  const isDefaultSheet = skipPatterns.some(pattern => sheetName.includes(pattern));
  
  const validSheets = ["Business_Services", "Gadgets", "Courses", "CAC_Registration", "Agent_Registration"];
  const isValidSheet = validSheets.includes(sheetName);
  
  return isDefaultSheet || !isValidSheet;
}

function cleanupDefaultSheets(ss) {
  const defaultSheet = ss.getSheetByName("Sheet1");
  if (defaultSheet && defaultSheet.getLastRow() <= 1) {
    ss.deleteSheet(defaultSheet);
  }
  
  const sheets = ss.getSheets();
  sheets.forEach(sheet => {
    const name = sheet.getName();
    if (name.includes("Sheet") && sheet.getLastRow() <= 1 && name !== "Leads") {
      try {
        ss.deleteSheet(sheet);
      } catch(e) {
        // Can't delete last sheet, ignore
      }
    }
  });
}

function getOrCreateSpreadsheet() {
  const folderName = "VOBELS_LIMITED";
  const fileName = "Vobels_Master_Finance";

  let folder = DriveApp.getFoldersByName(folderName);
  folder = folder.hasNext() ? folder.next() : DriveApp.createFolder(folderName);

  const files = folder.getFilesByName(fileName);

  if (files.hasNext()) {
    return SpreadsheetApp.open(files.next());
  }

  const ss = SpreadsheetApp.create(fileName);
  const file = DriveApp.getFileById(ss.getId());

  folder.addFile(file);
  DriveApp.getRootFolder().removeFile(file);
  
  createCategorySheets(ss);

  return ss;
}

function createCategorySheets(ss) {
  const categories = [
    "Courses",
    "Business_Services", 
    "Gadgets",
    "CAC_Registration",
    "Agent_Registration"
  ];
  
  categories.forEach(categoryName => {
    getOrCreateSheet(ss, categoryName);
  });
}

function getOrCreateSheet(ss, name) {
  let sheet = ss.getSheetByName(name);

  if (!sheet) {
    sheet = ss.insertSheet(name);
    
    ss.setActiveSheet(sheet);
    ss.moveActiveSheet(1);
    
    const headers = [
      "Date",
      "Name",
      "Email",
      "WhatsApp",
      "Amount",
      "Description",
      "Reference",
      "Time",
      "ProductId"
    ];
    
    sheet.getRange(1, 1, 1, headers.length).setValues([headers]);
    sheet.getRange(1, 1, 1, headers.length).setFontWeight("bold");
  }

  return sheet;
}

function json(data) {
  return ContentService
    .createTextOutput(JSON.stringify(data))
    .setMimeType(ContentService.MimeType.JSON);
}
function testWelcomeEmail() {
  const result = sendWelcomeEmail("your-test-email@gmail.com", "test");
  Logger.log("Result: " + JSON.stringify(result));
}

function testContactEmail() {
  const testData = {
    name: "Test User",
    email: "test@example.com",
    phone: "1234567890",
    message: "This is a test message from the contact form.",
    timestamp: new Date().toISOString()
  };
  
  const result = sendContactEmail(testData);
  Logger.log(`Test result: ${JSON.stringify(result)}`);
}


function testAuth() {
  // Test sheet access
  const ss = getOrCreateSpreadsheet();
  Logger.log("Sheet accessed: " + ss.getName());
  
  // Test email access
  GmailApp.sendEmail(
    Session.getActiveUser().getEmail(),
    "Test Email",
    "If you receive this, email permissions work!"
  );
  
  Logger.log("Test complete");
}


// ============================================================
// VOBELS WEBSITE ENQUIRIES AND EXPLICIT MARKETING SUBSCRIPTIONS
// These actions reuse the existing Vobels_Master_Finance spreadsheet.
// ============================================================

function createWebsiteEnquiry(data) {
  const name = websiteText(data.name, 160);
  const email = websiteText(data.email, 254).toLowerCase();
  const phone = websiteText(data.phone, 80);
  if (name.length < 2 || (!email && !phone)) {
    return json({ success: false, error: "Name and a contact method are required" });
  }
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return json({ success: false, error: "Invalid email address" });
  }

  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  const recordId = Utilities.getUuid();
  let sheet;
  try {
    const ss = getOrCreateSpreadsheet();
    sheet = getOrCreateWebsiteSheet(ss, "Enquiries", [
      "Record ID", "Submitted At", "Type", "Service", "Name", "Email", "Phone",
      "Message", "Details JSON", "Page URL", "Referrer", "Notification Status"
    ]);
    const fields = data.fields && typeof data.fields === "object" && !Array.isArray(data.fields)
      ? JSON.stringify(data.fields).slice(0, 20000)
      : "{}";
    sheet.appendRow([
      recordId,
      websiteText(data.submittedAt, 50) || new Date().toISOString(),
      websiteSheetValue(data.kind, 40),
      websiteSheetValue(data.service, 100),
      websiteSheetValue(name, 160),
      websiteSheetValue(email, 254),
      websiteSheetValue(phone, 80),
      websiteSheetValue(data.message, 5000),
      websiteSheetValue(fields, 20000),
      websiteSheetValue(data.pageUrl, 1000),
      websiteSheetValue(data.referrer, 1000),
      "PENDING"
    ]);
  } finally {
    lock.releaseLock();
  }

  let notificationStatus = "NOT_CONFIGURED";
  try {
    const properties = PropertiesService.getScriptProperties();
    const notifyTo = "hello@vobels.com.ng,support@vobels.com.ng";
    const subject = "New Vobels enquiry: " + websiteText(data.service || data.kind, 100);
    const notification = [
      "A new website enquiry has been saved.",
      "Reference: " + recordId,
      "Type: " + websiteText(data.kind, 40),
      "Service: " + websiteText(data.service, 100),
      "Name: " + name,
      "Email: " + (email || "Not provided"),
      "Phone: " + (phone || "Not provided"),
      "Message: " + websiteText(data.message, 5000),
      "Details: " + JSON.stringify(data.fields || {}),
      "Page: " + websiteText(data.pageUrl, 1000)
    ].join("\n");
    GmailApp.sendEmail(notifyTo, subject, notification);
    notificationStatus = "SENT";
  } catch (mailError) {
    Logger.log("Enquiry saved; notification failed: " + mailError);
    notificationStatus = "FAILED";
  }

  updateWebsiteEnquiryNotification(recordId, notificationStatus);
  return json({ success: true, saved: true, recordId: recordId, notificationStatus: notificationStatus });
}

function subscribeWebsiteMarketing(data) {
  const email = websiteText(data.email, 254).toLowerCase();
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return json({ success: false, error: "A valid email address is required" });
  }
  if (data.consent !== true) {
    return json({ success: false, error: "Consent is required for the requested email" });
  }

  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  let sheet;
  let row = 0;
  try {
    const ss = getOrCreateSpreadsheet();
    const marketingHeaders = [
      "Email", "Name", "Source", "Consent", "Subscribed At", "Status",
      "Welcome Email Status", "WhatsApp", "Business Type", "Business Stage",
      "Biggest Challenge", "Timestamp"
    ];
    sheet = getOrCreateWebsiteSheet(ss, "Marketing_Subscribers", marketingHeaders);
    // Preserve the existing seven-column layout and append the new lead fields
    // when upgrading an already-created Marketing_Subscribers sheet.
    sheet.getRange(1, 1, 1, marketingHeaders.length).setValues([marketingHeaders]);
    const rows = sheet.getDataRange().getValues();
    for (let i = 1; i < rows.length; i++) {
      if (String(rows[i][0]).toLowerCase() === email) {
        const existingRow = i + 1;
        const updates = [
          websiteSheetValue(data.name, 160),
          websiteSheetValue(data.whatsapp, 40),
          websiteSheetValue(data.businessType, 80),
          websiteSheetValue(data.businessStage, 80),
          websiteSheetValue(data.biggestChallenge, 200),
          websiteSheetValue(data.timestamp, 50) || new Date().toISOString()
        ];
        // Keep previously stored values when a returning subscriber leaves a field blank.
        const columns = [2, 8, 9, 10, 11, 12];
        updates.forEach((value, index) => {
          if (value) sheet.getRange(existingRow, columns[index]).setValue(value);
        });
        const existingEmailStatus = rows[i][6] || "UNKNOWN";
        try {
          upsertGrowthPopupLead(data, existingEmailStatus, "");
        } catch (leadError) {
          Logger.log("Could not update Leads sheet for returning subscriber: " + leadError);
        }
        return json({ success: true, saved: true, alreadySubscribed: true, emailStatus: existingEmailStatus });
      }
    }
    sheet.appendRow([
      websiteSheetValue(email, 254),
      websiteSheetValue(data.name, 160),
      websiteSheetValue(data.source, 120),
      "YES - REQUESTED FREE E-BOOK",
      new Date().toISOString(),
      "ACTIVE",
      "PENDING",
      websiteSheetValue(data.whatsapp, 40),
      websiteSheetValue(data.businessType, 80),
      websiteSheetValue(data.businessStage, 80),
      websiteSheetValue(data.biggestChallenge, 200),
      websiteSheetValue(data.timestamp, 50) || new Date().toISOString()
    ]);
    row = sheet.getLastRow();
  } finally {
    lock.releaseLock();
  }

  let emailStatus = "FAILED";
  let emailError = "";
  try {
    const result = sendWelcomeEmail(email, websiteText(data.source, 120));
    emailStatus = result && result.success ? "SENT" : "FAILED";
    emailError = result && result.error ? String(result.error) : "";
  } catch (mailError) {
    emailError = String(mailError);
    Logger.log("Subscriber saved; welcome email failed: " + mailError);
  }
  try {
    sheet.getRange(row, 7).setValue(emailStatus);
  } catch (statusError) {
    Logger.log("Could not update welcome email status: " + statusError);
  }
  try {
    upsertGrowthPopupLead(data, emailStatus, emailError);
  } catch (leadError) {
    // The subscriber record and welcome email remain valid even if the CRM mirror fails.
    Logger.log("Subscriber saved, but Leads sheet update failed: " + leadError);
  }
  return json({ success: true, saved: true, emailStatus: emailStatus });
}

function upsertGrowthPopupLead(data, emailStatus, emailError) {
  const ss = getOrCreateSpreadsheet();
  let sheet = ss.getSheetByName("Leads");
  const requiredHeaders = [
    "Timestamp", "Email", "Business Type", "Share Capital", "Source",
    "Status", "Email Sent", "Email Error", "Name", "WhatsApp",
    "Business Stage", "Biggest Challenge", "Consent"
  ];

  if (!sheet) {
    sheet = ss.insertSheet("Leads");
    sheet.appendRow(requiredHeaders);
    sheet.getRange(1, 1, 1, requiredHeaders.length).setFontWeight("bold");
    sheet.setFrozenRows(1);
  } else if (sheet.getLastRow() === 0) {
    sheet.appendRow(requiredHeaders);
    sheet.getRange(1, 1, 1, requiredHeaders.length).setFontWeight("bold");
    sheet.setFrozenRows(1);
  } else {
    const lastColumn = Math.max(sheet.getLastColumn(), 1);
    const currentHeaders = sheet.getRange(1, 1, 1, lastColumn).getValues()[0].map(String);
    const missingHeaders = requiredHeaders.filter(header => !currentHeaders.includes(header));
    if (missingHeaders.length) {
      sheet.getRange(1, lastColumn + 1, 1, missingHeaders.length).setValues([missingHeaders]);
    }
  }

  const headers = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0].map(String);
  const column = {};
  headers.forEach((header, index) => { column[header] = index + 1; });
  const email = websiteText(data.email, 254).toLowerCase();
  const source = websiteText(data.source, 120) || "growth_popup";
  let targetRow = 0;
  if (sheet.getLastRow() > 1) {
    const rows = sheet.getRange(2, 1, sheet.getLastRow() - 1, sheet.getLastColumn()).getValues();
    for (let i = 0; i < rows.length; i++) {
      const rowEmail = String(rows[i][column.Email - 1] || "").toLowerCase();
      const rowSource = String(rows[i][column.Source - 1] || "");
      if (rowEmail === email && rowSource === source) {
        targetRow = i + 2;
        break;
      }
    }
  }

  const values = {
    "Timestamp": websiteText(data.timestamp, 50) || new Date().toISOString(),
    "Email": email,
    "Business Type": websiteSheetValue(data.businessType, 80),
    "Share Capital": "",
    "Source": websiteSheetValue(source, 120),
    "Status": "new",
    "Email Sent": emailStatus === "SENT" ? "sent" : emailStatus === "FAILED" ? "failed" : "pending",
    "Email Error": websiteSheetValue(emailError, 500),
    "Name": websiteSheetValue(data.name, 160),
    "WhatsApp": websiteSheetValue(data.whatsapp, 40),
    "Business Stage": websiteSheetValue(data.businessStage, 80),
    "Biggest Challenge": websiteSheetValue(data.biggestChallenge, 200),
    "Consent": data.consent === true ? "YES - REQUESTED FREE E-BOOK" : "NO"
  };

  if (!targetRow) {
    const newRow = Array(headers.length).fill("");
    Object.keys(values).forEach(header => { newRow[column[header] - 1] = values[header]; });
    sheet.appendRow(newRow);
  } else {
    Object.keys(values).forEach(header => {
      const value = values[header];
      if (header === "Timestamp" || header === "Email" || header === "Source" ||
          header === "Status" || header === "Email Sent" || header === "Email Error" ||
          value !== "") {
        sheet.getRange(targetRow, column[header]).setValue(value);
      }
    });
  }
}

function getOrCreateWebsiteSheet(ss, name, headers) {
  let sheet = ss.getSheetByName(name);
  if (!sheet) sheet = ss.insertSheet(name);
  if (sheet.getLastRow() === 0) {
    sheet.appendRow(headers);
    sheet.getRange(1, 1, 1, headers.length).setFontWeight("bold");
    sheet.setFrozenRows(1);
  }
  return sheet;
}

function updateWebsiteEnquiryNotification(recordId, status) {
  try {
    const ss = getOrCreateSpreadsheet();
    const sheet = ss.getSheetByName("Enquiries");
    if (!sheet || sheet.getLastRow() < 2) return;
    const ids = sheet.getRange(2, 1, sheet.getLastRow() - 1, 1).getValues();
    for (let i = 0; i < ids.length; i++) {
      if (ids[i][0] === recordId) {
        sheet.getRange(i + 2, 12).setValue(status);
        return;
      }
    }
  } catch (error) {
    Logger.log("Could not update enquiry notification status: " + error);
  }
}

function websiteText(value, max) {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

function websiteSheetValue(value, max) {
  const valueText = websiteText(value, max);
  // Prevent user-submitted strings from being interpreted as spreadsheet formulas.
  return /^[=+\-@]/.test(valueText) ? "'" + valueText : valueText;
}

function constantTimeEquals(a, b) {
  if (a.length !== b.length) return false;
  let mismatch = 0;
  for (let i = 0; i < a.length; i++) mismatch |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return mismatch === 0;
}

