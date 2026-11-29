/**
 * ============================================================================
 * LORE CLOUD — COMPLETE GOOGLE APPS SCRIPT BACKEND (code.gs)
 * ============================================================================
 * Handles:
 *  1. Automatic Database Setup (creates/upgrades "Lore_App_Database" Google Sheet
 *     with the "LoreUsers" tab and all profile columns).
 *  2. Author Accounts & Authentication (Full Name, Pen Name, Email, Username,
 *     salted SHA-256 password hashing with seamless legacy account upgrade).
 *  3. Per-Author Google Drive Library Folders (syncUp & syncDown of book JSONs).
 *  4. Google Docs Manuscript & Children's Book Export (with Author Credit).
 *
 * FIRST-TIME SETUP / UPDATE INSTRUCTIONS:
 *  1. Open https://script.google.com and open your Lore project (or click
 *     "New project" and name it "Lore Cloud Backend").
 *  2. Replace everything in Code.gs with this entire file and press Save.
 *  3. Select the `setup` function in the top toolbar and click Run once to
 *     grant Google Sheets, Drive, and Docs permissions and initialize/upgrade
 *     the "LoreUsers" sheet automatically.
 *  4. Click Deploy -> New deployment (or Manage deployments -> Edit -> New version
 *     if updating an existing deployment):
 *       - Type: Web app
 *       - Execute as: Me
 *       - Who has access: Anyone
 *  5. Copy the Web App URL (ends in /exec) into `BACKEND_URL` in `services/cloud.ts`
 *     (if creating a brand-new deployment). Existing deployments keep the same URL
 *     when updated via Manage deployments -> Edit -> New version.
 * ============================================================================
 */

const SCRIPT_PROP = PropertiesService.getScriptProperties();
const SHEET_NAME = "LoreUsers";
const PROP_SS_ID = "DB_SS_ID";
const DATABASE_NAME = "Lore_App_Database";
const USER_HEADERS = [
  "Created",
  "Username",
  "PasswordHash",
  "FolderID",
  "FullName",
  "PenName",
  "Email"
];

// ============================================================================
// 1. DATABASE INITIALIZATION & SCHEMA MIGRATION
// ============================================================================

/**
 * Finds or creates the Lore_App_Database spreadsheet and caches its ID
 * in Script Properties so standalone and container-bound scripts both work.
 */
function getDbSpreadsheet() {
  const cachedId = SCRIPT_PROP.getProperty(PROP_SS_ID);
  if (cachedId) {
    try {
      return SpreadsheetApp.openById(cachedId);
    } catch (err) {
      console.warn("Cached spreadsheet ID was invalid or inaccessible; re-resolving.");
    }
  }

  // If this script is bound to a spreadsheet, use that spreadsheet.
  try {
    const active = SpreadsheetApp.getActiveSpreadsheet();
    if (active) {
      SCRIPT_PROP.setProperty(PROP_SS_ID, active.getId());
      return active;
    }
  } catch (err) {}

  // Otherwise check Drive for an existing Lore_App_Database spreadsheet before creating one.
  try {
    const existingFiles = DriveApp.getFilesByName(DATABASE_NAME);
    while (existingFiles.hasNext()) {
      const candidate = existingFiles.next();
      if (!candidate.isTrashed() && candidate.getMimeType() === MimeType.GOOGLE_SHEETS) {
        SCRIPT_PROP.setProperty(PROP_SS_ID, candidate.getId());
        return SpreadsheetApp.openById(candidate.getId());
      }
    }
  } catch (err) {
    console.warn("Could not search Drive for existing database spreadsheet: " + err);
  }

  // Create a brand-new database spreadsheet.
  try {
    const newSS = SpreadsheetApp.create(DATABASE_NAME);
    SCRIPT_PROP.setProperty(PROP_SS_ID, newSS.getId());
    return newSS;
  } catch (err) {
    throw new Error("Fatal: Could not create database spreadsheet. Check Google Drive permissions.");
  }
}

/**
 * Ensures the LoreUsers sheet exists and contains all 7 required header columns.
 * Safely upgrades existing 4-column sheets in place without losing any user rows.
 */
function ensureUsersSheet(doc) {
  let sheet = doc.getSheetByName(SHEET_NAME);
  if (!sheet) {
    sheet = doc.insertSheet(SHEET_NAME);
    sheet.appendRow(USER_HEADERS);
    sheet.getRange(1, 1, 1, USER_HEADERS.length).setFontWeight("bold");
    sheet.setFrozenRows(1);
    return sheet;
  }

  // Upgrade legacy 4-column sheets in place without disturbing existing data rows
  const currentCols = Math.max(sheet.getLastColumn(), 0);
  if (currentCols < USER_HEADERS.length) {
    for (let col = currentCols + 1; col <= USER_HEADERS.length; col++) {
      sheet.getRange(1, col).setValue(USER_HEADERS[col - 1]).setFontWeight("bold");
    }
  }
  if (sheet.getFrozenRows() < 1) {
    sheet.setFrozenRows(1);
  }
  return sheet;
}

/**
 * Run this function once from the Apps Script editor to authorize permissions
 * and initialize (or upgrade) the LoreUsers database spreadsheet.
 */
function setup() {
  const doc = getDbSpreadsheet();
  if (!doc) throw new Error("Database Spreadsheet could not be opened or created.");

  const sheet = ensureUsersSheet(doc);
  // Touch DriveApp & DocumentApp metadata scopes during setup authorization
  const rootName = DriveApp.getRootFolder().getName();

  const summary =
    "Setup Complete! Sheet: " +
    sheet.getName() +
    " | Columns: " +
    USER_HEADERS.join(", ") +
    " | Drive Root: " +
    rootName +
    " | Database URL: " +
    doc.getUrl();

  Logger.log(summary);
  return summary;
}

// ============================================================================
// 2. SECURITY & SANITIZATION HELPERS
// ============================================================================

/**
 * Sanitizes text before storing in Google Sheets to prevent formula injection.
 */
function sanitizeSheetCell(value, maxLen) {
  let str = String(value || "").trim();
  if (maxLen && str.length > maxLen) {
    str = str.slice(0, maxLen);
  }
  if (/^[=+\-@\t\r]/.test(str)) {
    str = "'" + str;
  }
  return str;
}

/**
 * Restores a sanitized sheet cell value when reading back to the client.
 */
function unsanitizeSheetCell(value) {
  const str = String(value || "").trim();
  return str.indexOf("'") === 0 ? str.slice(1) : str;
}

function bytesToHex(bytes) {
  return bytes
    .map(function (b) {
      const v = (b < 0 ? b + 256 : b).toString(16);
      return v.length === 1 ? "0" + v : v;
    })
    .join("");
}

function computeSaltedSha256(salt, password) {
  const digest = Utilities.computeDigest(
    Utilities.DigestAlgorithm.SHA_256,
    salt + ":" + password,
    Utilities.Charset.UTF_8
  );
  return "sha256$" + salt + "$" + bytesToHex(digest);
}

function hashPassword(password) {
  const salt = Utilities.getUuid().replace(/-/g, "");
  return computeSaltedSha256(salt, password);
}

function constantTimeEquals(a, b) {
  const strA = String(a || "");
  const strB = String(b || "");
  if (strA.length !== strB.length) return false;
  let diff = 0;
  for (let i = 0; i < strA.length; i++) {
    diff |= strA.charCodeAt(i) ^ strB.charCodeAt(i);
  }
  return diff === 0;
}

/**
 * Verifies a password against a salted SHA-256 hash, with backward compatibility
 * for legacy base64-encoded accounts (flagging them for transparent upgrade).
 */
function verifyPassword(password, storedHash) {
  const hashStr = String(storedHash || "");
  if (hashStr.indexOf("sha256$") === 0) {
    const parts = hashStr.split("$");
    if (parts.length !== 3) return { valid: false, needsUpgrade: false };
    const expected = computeSaltedSha256(parts[1], password);
    return { valid: constantTimeEquals(expected, hashStr), needsUpgrade: false };
  }

  // Backward compatibility for existing accounts created with legacy base64 encoding
  const legacyHash = Utilities.base64Encode(password);
  const valid = constantTimeEquals(legacyHash, hashStr);
  return { valid: valid, needsUpgrade: valid };
}

// ============================================================================
// 3. HTTP ENTRY POINTS (doGet & doPost)
// ============================================================================

/**
 * Simple health check when opening the deployed Web App URL in a browser.
 */
function doGet() {
  try {
    const doc = getDbSpreadsheet();
    ensureUsersSheet(doc);
    return response({
      status: "ok",
      service: "Lore Cloud Backend",
      schemaColumns: USER_HEADERS,
      message: "Lore Cloud Web App is live and ready."
    });
  } catch (err) {
    return response({ status: "error", message: err.toString() });
  }
}

/**
 * Main JSON API router for the Lore web application.
 */
function doPost(e) {
  const lock = LockService.getScriptLock();
  lock.tryLock(30000);

  try {
    if (!e || !e.postData || !e.postData.contents) {
      return response({ status: "error", message: "No post data received" });
    }

    const data = JSON.parse(e.postData.contents);
    const action = data.action;
    const doc = getDbSpreadsheet();

    if (action === "signup") return signUp(data, doc);
    if (action === "login") return login(data, doc);
    if (action === "syncUp") return saveProject(data);
    if (action === "syncDown") return loadProjects(data);
    if (action === "exportDoc") return exportToDoc(data);

    return response({ status: "error", message: "Invalid action: " + action });
  } catch (err) {
    return response({ status: "error", message: err.message || err.toString() });
  } finally {
    lock.releaseLock();
  }
}

// ============================================================================
// 4. AUTHENTICATION & AUTHOR PROFILES
// ============================================================================

function signUp(data, doc) {
  const rawUsername = String(data.username || "").trim();
  const rawPassword = String(data.password || "");
  const rawFullName = String(data.fullName || "").trim();
  const rawPenName = String(data.penName || "").trim();
  const rawEmail = String(data.email || "").trim();

  if (!rawUsername || !rawPassword) {
    throw new Error("Please enter a username and password.");
  }
  if (rawUsername.length < 3 || rawUsername.length > 40) {
    throw new Error("Username must be between 3 and 40 characters.");
  }
  if (!/^[a-zA-Z0-9._-]+$/.test(rawUsername)) {
    throw new Error("Username may only contain letters, numbers, dots, hyphens, and underscores.");
  }
  if (rawPassword.length < 6) {
    throw new Error("Password must be at least 6 characters.");
  }
  if (!rawFullName) {
    throw new Error("Please enter your full name so Lore can auto-fill your author credit.");
  }
  if (rawEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(rawEmail)) {
    throw new Error("Please enter a valid email address.");
  }

  const sheet = ensureUsersSheet(doc);
  const users = sheet.getDataRange().getValues();
  const normalizedUsername = rawUsername.toLowerCase();

  // Check duplicate usernames case-insensitively (row 0 is the header row)
  for (let i = 1; i < users.length; i++) {
    if (unsanitizeSheetCell(users[i][1]).toLowerCase() === normalizedUsername) {
      throw new Error("Username already taken");
    }
  }

  // Create dedicated Google Drive folder for this author's books
  const folder = DriveApp.createFolder("Lore_Library_" + rawUsername);
  const folderId = folder.getId();

  const passHash = hashPassword(rawPassword);
  const safeUsername = sanitizeSheetCell(rawUsername, 40);
  const safeFullName = sanitizeSheetCell(rawFullName, 120);
  const safePenName = sanitizeSheetCell(rawPenName, 120);
  const safeEmail = sanitizeSheetCell(rawEmail, 160);

  sheet.appendRow([
    new Date(),
    safeUsername,
    passHash,
    folderId,
    safeFullName,
    safePenName,
    safeEmail
  ]);

  return response({
    status: "success",
    username: rawUsername,
    folderId: folderId,
    fullName: rawFullName,
    penName: rawPenName,
    email: rawEmail,
    message: "Account created successfully"
  });
}

function login(data, doc) {
  const rawUsername = String(data.username || "").trim();
  const rawPassword = String(data.password || "");
  if (!rawUsername || !rawPassword) {
    throw new Error("Invalid username or password");
  }

  const sheet = ensureUsersSheet(doc);
  const users = sheet.getDataRange().getValues();
  const normalizedUsername = rawUsername.toLowerCase();

  let matchedRow = null;
  let matchedRowIndex = -1;

  for (let i = 1; i < users.length; i++) {
    const rowUsername = unsanitizeSheetCell(users[i][1]);
    if (rowUsername.toLowerCase() === normalizedUsername) {
      const check = verifyPassword(rawPassword, users[i][2]);
      if (check.valid) {
        matchedRow = users[i];
        matchedRowIndex = i + 1; // 1-indexed sheet row
        // Transparently upgrade legacy password hashes to salted SHA-256
        if (check.needsUpgrade) {
          sheet.getRange(matchedRowIndex, 3).setValue(hashPassword(rawPassword));
        }
        break;
      }
    }
  }

  if (!matchedRow) {
    throw new Error("Invalid username or password");
  }

  return response({
    status: "success",
    username: unsanitizeSheetCell(matchedRow[1]),
    folderId: String(matchedRow[3] || ""),
    fullName: unsanitizeSheetCell(matchedRow[4] || ""),
    penName: unsanitizeSheetCell(matchedRow[5] || ""),
    email: unsanitizeSheetCell(matchedRow[6] || "")
  });
}

// ============================================================================
// 5. GOOGLE DRIVE LIBRARY SYNC & GOOGLE DOCS EXPORT
// ============================================================================

function saveProject(data) {
  const folderId = data.folderId;
  const project = data.project;
  if (!folderId || !project || !project.id) {
    throw new Error("Missing folder ID or project data");
  }

  const folder = DriveApp.getFolderById(folderId);
  const safeId = String(project.id).replace(/[^a-zA-Z0-9_-]/g, "");
  const fileName = "lore_backup_" + safeId + ".json";
  const serialized = JSON.stringify(project);

  // Update existing backup file if present, otherwise create a new one
  const files = folder.getFilesByName(fileName);
  if (files.hasNext()) {
    const file = files.next();
    file.setContent(serialized);
  } else {
    folder.createFile(fileName, serialized, "application/json");
  }

  return response({ status: "success", message: "Saved to Drive" });
}

function loadProjects(data) {
  const folderId = data.folderId;
  if (!folderId) throw new Error("Missing folder ID");

  const folder = DriveApp.getFolderById(folderId);
  const files = folder.searchFiles("title contains 'lore_backup_' and trashed = false");
  const projects = [];

  while (files.hasNext()) {
    const file = files.next();
    try {
      const json = JSON.parse(file.getBlob().getDataAsString());
      if (!json.id) {
        json.id = file.getName().replace("lore_backup_", "").replace(".json", "");
      }
      projects.push(json);
    } catch (err) {
      // Skip malformed JSON files so one bad file never breaks sync
    }
  }

  return response({ status: "success", projects: projects });
}

function exportToDoc(data) {
  const folderId = data.folderId;
  const title = data.title;
  const description = data.description;
  const authorName = data.authorName;
  const chapters = data.chapters;

  if (!folderId) throw new Error("Missing folder ID");

  const folder = DriveApp.getFolderById(folderId);
  const docName = String(title || "Untitled Manuscript").trim() || "Untitled Manuscript";

  const doc = DocumentApp.create(docName);
  const file = DriveApp.getFileById(doc.getId());
  file.moveTo(folder);

  const body = doc.getBody();
  body.insertParagraph(0, docName).setHeading(DocumentApp.ParagraphHeading.TITLE);

  if (authorName && String(authorName).trim()) {
    body
      .appendParagraph("By " + String(authorName).trim())
      .setHeading(DocumentApp.ParagraphHeading.SUBTITLE);
  }

  if (description && String(description).trim()) {
    body
      .appendParagraph(String(description).trim())
      .setHeading(DocumentApp.ParagraphHeading.SUBTITLE);
  }

  body.appendPageBreak();

  if (chapters && Array.isArray(chapters)) {
    chapters.forEach(function (chap) {
      const chapTitle =
        (chap.chapterNumber === 0 ? "Introduction" : "Chapter " + chap.chapterNumber) +
        (chap.title ? ": " + chap.title : "");

      body.appendParagraph(chapTitle).setHeading(DocumentApp.ParagraphHeading.HEADING1);

      if (chap.content) {
        // Strip basic markdown symbols for a clean Google Doc manuscript
        const text = String(chap.content)
          .replace(/#{1,6}\s/g, "")
          .replace(/\*\*/g, "")
          .replace(/\*/g, "");
        body.appendParagraph(text).setHeading(DocumentApp.ParagraphHeading.NORMAL);
      }
      body.appendPageBreak();
    });
  }

  doc.saveAndClose();
  return response({
    status: "success",
    url: doc.getUrl(),
    message: "Google Doc Created"
  });
}

function response(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(
    ContentService.MimeType.JSON
  );
}
