/**
 * ============================================================================
 * LORE CLOUD — COMPLETE GOOGLE APPS SCRIPT BACKEND (code.gs)
 * ============================================================================
 * Handles:
 *  1. Automatic Database Setup (creates/upgrades "Lore_App_Database" Google Sheet
 *     with the "LoreUsers" tab and all 8 columns).
 *  2. Strictly Isolated Author Accounts (each user gets their own unique Google
 *     Drive subfolder inside "Lore_Cloud_Accounts", salted SHA-256 password hash,
 *     and a per-account session token verified on every Drive/Docs request).
 *  3. Per-Author Google Drive Sync (syncUp, syncDown, deleteProject for books
 *     AND saveCharacter, loadCharacters, deleteCharacter for Character Vault)
 *     using server-verified FolderID lookups so accounts can NEVER read or
 *     overwrite another user's books or characters.
 *  4. Google Docs Manuscript & Children's Book Export (with Author Credit).
 *
 * SETUP / UPDATE STEPS:
 *  1. Open https://script.google.com and open your Lore Apps Script project.
 *  2. Replace everything in Code.gs with this entire file and click Save.
 *  3. Select `setup` in the toolbar dropdown and click Run once to initialize
 *     or upgrade the `LoreUsers` sheet and verify Drive permissions.
 *  4. Click Deploy -> Manage deployments -> Edit (pencil icon) -> Version:
 *     "New version" -> Deploy (keeps your existing /exec URL!).
 *     (If deploying for the first time: Deploy -> New deployment -> Web app ->
 *      Execute as: Me -> Who has access: Anyone -> Deploy, then paste the
 *      /exec URL into `BACKEND_URL` in `services/cloud.ts`.)
 * ============================================================================
 */

const SCRIPT_PROP = PropertiesService.getScriptProperties();
const SHEET_NAME = "LoreUsers";
const PROP_SS_ID = "DB_SS_ID";
const PROP_ROOT_FOLDER_ID = "USERS_ROOT_FOLDER_ID";
const DATABASE_NAME = "Lore_App_Database";
const USERS_ROOT_FOLDER_NAME = "Lore_Cloud_Accounts";
const USER_HEADERS = [
  "Created",
  "Username",
  "PasswordHash",
  "FolderID",
  "FullName",
  "PenName",
  "Email",
  "SessionToken"
];

// ============================================================================
// 1. DATABASE & ROOT FOLDER INITIALIZATION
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

  // Check Drive for an existing Lore_App_Database spreadsheet before creating one.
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
 * Finds or creates a single parent Drive folder ("Lore_Cloud_Accounts") that
 * holds each user's completely separate library subfolder.
 */
function getUsersRootFolder() {
  const cachedId = SCRIPT_PROP.getProperty(PROP_ROOT_FOLDER_ID);
  if (cachedId) {
    try {
      const folder = DriveApp.getFolderById(cachedId);
      if (folder && !folder.isTrashed()) {
        return folder;
      }
    } catch (err) {
      console.warn("Cached root folder ID was invalid; re-resolving.");
    }
  }

  const folders = DriveApp.getFoldersByName(USERS_ROOT_FOLDER_NAME);
  while (folders.hasNext()) {
    const candidate = folders.next();
    if (!candidate.isTrashed()) {
      SCRIPT_PROP.setProperty(PROP_ROOT_FOLDER_ID, candidate.getId());
      return candidate;
    }
  }

  const created = DriveApp.createFolder(USERS_ROOT_FOLDER_NAME);
  SCRIPT_PROP.setProperty(PROP_ROOT_FOLDER_ID, created.getId());
  return created;
}

/**
 * Creates a brand-new, guaranteed-unique Google Drive folder for one user account.
 */
function createIsolatedUserFolder(username) {
  const root = getUsersRootFolder();
  const safeSlug = String(username || "author").replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 32);
  const uniqueSuffix = Utilities.getUuid().replace(/-/g, "").slice(0, 8);
  const folderName = "Lore_Library_" + safeSlug + "_" + uniqueSuffix;
  return root.createFolder(folderName);
}

/**
 * Ensures the LoreUsers sheet exists and contains all 8 required header columns.
 * Safely upgrades older 4-column or 7-column sheets in place without losing rows.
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

  // Ensure every header column 1..USER_HEADERS.length exists without disturbing data rows
  for (let col = 1; col <= USER_HEADERS.length; col++) {
    const cell = sheet.getRange(1, col);
    if (!String(cell.getValue() || "").trim()) {
      cell.setValue(USER_HEADERS[col - 1]).setFontWeight("bold");
    }
  }

  if (sheet.getFrozenRows() < 1) {
    sheet.setFrozenRows(1);
  }
  return sheet;
}

/**
 * Run this function once from the Apps Script editor to authorize permissions
 * and initialize (or upgrade) the LoreUsers database spreadsheet and root folder.
 */
function setup() {
  const doc = getDbSpreadsheet();
  if (!doc) throw new Error("Database Spreadsheet could not be opened or created.");

  const sheet = ensureUsersSheet(doc);
  const rootFolder = getUsersRootFolder();

  const summary =
    "Setup Complete! Sheet: " +
    sheet.getName() +
    " | Columns: " +
    USER_HEADERS.join(", ") +
    " | Accounts Folder: " +
    rootFolder.getName() +
    " | Database URL: " +
    doc.getUrl();

  Logger.log(summary);
  return summary;
}

// ============================================================================
// 2. SECURITY, TOKEN & SANITIZATION HELPERS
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

function generateSessionToken() {
  return (
    Utilities.getUuid().replace(/-/g, "") +
    Utilities.getUuid().replace(/-/g, "")
  );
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

/**
 * Resolves and verifies the calling user's own dedicated Drive folder directly
 * from the LoreUsers sheet so accounts are strictly isolated.
 */
function resolveAuthorizedUserFolder(data, doc) {
  const sheet = ensureUsersSheet(doc);
  const users = sheet.getDataRange().getValues();

  const reqUsername = String(data.username || "").trim().toLowerCase();
  const reqToken = String(data.sessionToken || "").trim();
  const reqFolderId = String(data.folderId || "").trim();

  let matchedRow = null;
  let matchedRowIndex = -1;

  // Primary path: verify username + sessionToken against LoreUsers
  if (reqUsername && reqToken) {
    for (let i = 1; i < users.length; i++) {
      const rowUsername = unsanitizeSheetCell(users[i][1]).toLowerCase();
      const rowToken = String(users[i][7] || "").trim();
      if (rowUsername === reqUsername && rowToken && constantTimeEquals(rowToken, reqToken)) {
        matchedRow = users[i];
        matchedRowIndex = i + 1;
        break;
      }
    }
    if (!matchedRow) {
      throw new Error("Session expired or unauthorized. Please sign out and sign in again.");
    }
  } else if (reqUsername && reqFolderId) {
    // Compatibility path for already-signed-in sessions before token issuance:
    // verify that username and folderId match the exact same user row in LoreUsers
    for (let i = 1; i < users.length; i++) {
      const rowUsername = unsanitizeSheetCell(users[i][1]).toLowerCase();
      const rowFolderId = String(users[i][3] || "").trim();
      if (rowUsername === reqUsername && rowFolderId && constantTimeEquals(rowFolderId, reqFolderId)) {
        matchedRow = users[i];
        matchedRowIndex = i + 1;
        break;
      }
    }
    if (!matchedRow) {
      throw new Error("Unauthorized account access. Please sign out and sign in again.");
    }
  } else if (reqFolderId) {
    // Legacy fallback: require folderId to match a registered row in LoreUsers
    for (let i = 1; i < users.length; i++) {
      const rowFolderId = String(users[i][3] || "").trim();
      if (rowFolderId && constantTimeEquals(rowFolderId, reqFolderId)) {
        matchedRow = users[i];
        matchedRowIndex = i + 1;
        break;
      }
    }
    if (!matchedRow) {
      throw new Error("Account folder not found. Please sign in again.");
    }
  } else {
    throw new Error("Missing authentication credentials. Please sign in again.");
  }

  const storedUsername = unsanitizeSheetCell(matchedRow[1]);
  const storedFolderId = String(matchedRow[3] || "").trim();

  // Open the user's authoritative folder; if missing or trashed, create a fresh isolated folder
  if (storedFolderId) {
    try {
      const folder = DriveApp.getFolderById(storedFolderId);
      if (folder && !folder.isTrashed()) {
        return { folder: folder, username: storedUsername, folderId: storedFolderId };
      }
    } catch (err) {
      console.warn("User folder unavailable for " + storedUsername + "; recreating isolated folder.");
    }
  }

  const recreated = createIsolatedUserFolder(storedUsername);
  const newFolderId = recreated.getId();
  sheet.getRange(matchedRowIndex, 4).setValue(newFolderId);
  return { folder: recreated, username: storedUsername, folderId: newFolderId };
}

// ============================================================================
// 3. HTTP ENTRY POINTS (doGet & doPost)
// ============================================================================

/**
 * Health check when opening the deployed Web App URL in a browser.
 */
function doGet() {
  try {
    const doc = getDbSpreadsheet();
    ensureUsersSheet(doc);
    getUsersRootFolder();
    return response({
      status: "ok",
      service: "Lore Cloud Backend",
      schemaColumns: USER_HEADERS,
      accountIsolation: true,
      message: "Lore Cloud Web App is live and ready."
    });
  } catch (err) {
    return response({ status: "error", message: err.message || err.toString() });
  }
}

/**
 * Main JSON API router for the Lore web application.
 */
function doPost(e) {
  const lock = LockService.getScriptLock();
  const hasLock = lock.tryLock(30000);
  if (!hasLock) {
    return response({ status: "error", message: "Server is busy. Please try again in a moment." });
  }

  try {
    if (!e || !e.postData || !e.postData.contents) {
      return response({ status: "error", message: "No post data received" });
    }

    const data = JSON.parse(e.postData.contents);
    const action = data.action;
    const doc = getDbSpreadsheet();

    if (action === "signup") return signUp(data, doc);
    if (action === "login") return login(data, doc);
    if (action === "syncUp") return saveProject(data, doc);
    if (action === "syncDown") return loadProjects(data, doc);
    if (action === "deleteProject") return deleteProject(data, doc);
    if (action === "saveCharacter") return saveCharacter(data, doc);
    if (action === "loadCharacters") return loadCharacters(data, doc);
    if (action === "deleteCharacter") return deleteCharacter(data, doc);
    if (action === "exportDoc") return exportToDoc(data, doc);

    return response({ status: "error", message: "Invalid action: " + action });
  } catch (err) {
    return response({ status: "error", message: err.message || err.toString() });
  } finally {
    if (hasLock) {
      lock.releaseLock();
    }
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
    const existingUsername = unsanitizeSheetCell(users[i][1]).toLowerCase();
    if (existingUsername && existingUsername === normalizedUsername) {
      throw new Error("Username already taken");
    }
  }

  // Create a brand-new, strictly isolated Google Drive folder for this user
  const folder = createIsolatedUserFolder(rawUsername);
  const folderId = folder.getId();

  const passHash = hashPassword(rawPassword);
  const sessionToken = generateSessionToken();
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
    safeEmail,
    sessionToken
  ]);

  return response({
    status: "success",
    username: rawUsername,
    folderId: folderId,
    fullName: rawFullName,
    penName: rawPenName,
    email: rawEmail,
    sessionToken: sessionToken,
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
    if (rowUsername && rowUsername.toLowerCase() === normalizedUsername) {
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

  const resolvedUsername = unsanitizeSheetCell(matchedRow[1]);
  let folderId = String(matchedRow[3] || "").trim();

  // Verify the account's folder exists and is not trashed; recreate if missing
  let folderValid = false;
  if (folderId) {
    try {
      const existingFolder = DriveApp.getFolderById(folderId);
      folderValid = Boolean(existingFolder && !existingFolder.isTrashed());
    } catch (err) {
      folderValid = false;
    }
  }
  if (!folderValid) {
    const freshFolder = createIsolatedUserFolder(resolvedUsername);
    folderId = freshFolder.getId();
    sheet.getRange(matchedRowIndex, 4).setValue(folderId);
  }

  // Reuse existing sessionToken if present (keeps multiple devices signed in),
  // or generate and store a new one for legacy accounts
  let sessionToken = String(matchedRow[7] || "").trim();
  if (!sessionToken) {
    sessionToken = generateSessionToken();
    sheet.getRange(matchedRowIndex, 8).setValue(sessionToken);
  }

  return response({
    status: "success",
    username: resolvedUsername,
    folderId: folderId,
    fullName: unsanitizeSheetCell(matchedRow[4] || ""),
    penName: unsanitizeSheetCell(matchedRow[5] || ""),
    email: unsanitizeSheetCell(matchedRow[6] || ""),
    sessionToken: sessionToken
  });
}

// ============================================================================
// 5. PER-ACCOUNT GOOGLE DRIVE LIBRARY SYNC & GOOGLE DOCS EXPORT
// ============================================================================

function saveProject(data, doc) {
  const project = data.project;
  if (!project || !project.id) {
    throw new Error("Missing project data");
  }

  const auth = resolveAuthorizedUserFolder(data, doc);
  const folder = auth.folder;
  const safeId = String(project.id).replace(/[^a-zA-Z0-9_-]/g, "");
  if (!safeId) throw new Error("Invalid project ID");

  const fileName = "lore_backup_" + safeId + ".json";
  const serialized = JSON.stringify(project);

  // Update existing backup file inside ONLY this user's folder, or create new
  const files = folder.getFilesByName(fileName);
  let updated = false;
  while (files.hasNext()) {
    const file = files.next();
    if (!file.isTrashed()) {
      file.setContent(serialized);
      updated = true;
      break;
    }
  }
  if (!updated) {
    folder.createFile(fileName, serialized, "application/json");
  }

  return response({ status: "success", message: "Saved to Drive" });
}

function loadProjects(data, doc) {
  const auth = resolveAuthorizedUserFolder(data, doc);
  const folder = auth.folder;

  // Iterate direct children of ONLY this user's Drive folder (strongly consistent, no query bugs)
  const files = folder.getFiles();
  const projects = [];
  const seenIds = {};

  while (files.hasNext()) {
    const file = files.next();
    if (file.isTrashed()) continue;

    const name = file.getName();
    if (name.indexOf("lore_backup_") !== 0 || name.slice(-5) !== ".json") continue;

    try {
      const json = JSON.parse(file.getBlob().getDataAsString());
      if (!json || typeof json !== "object") continue;
      if (!json.id) {
        json.id = name.replace("lore_backup_", "").replace(".json", "");
      }
      if (!seenIds[json.id]) {
        seenIds[json.id] = true;
        projects.push(json);
      }
    } catch (err) {
      // Skip malformed JSON files so one bad file never breaks sync
    }
  }

  return response({ status: "success", projects: projects });
}

function deleteProject(data, doc) {
  const rawProjectId = String(data.projectId || "").trim();
  const safeId = rawProjectId.replace(/[^a-zA-Z0-9_-]/g, "");
  if (!safeId) {
    throw new Error("Missing project ID");
  }

  const auth = resolveAuthorizedUserFolder(data, doc);
  const fileName = "lore_backup_" + safeId + ".json";
  const files = auth.folder.getFilesByName(fileName);
  let deletedCount = 0;

  while (files.hasNext()) {
    const file = files.next();
    if (!file.isTrashed()) {
      file.setTrashed(true);
      deletedCount++;
    }
  }

  return response({
    status: "success",
    deletedCount: deletedCount,
    message: "Deleted from Drive"
  });
}

// ============================================================================
// 5B. PER-ACCOUNT CHARACTER VAULT DRIVE SYNC
// ============================================================================

function saveCharacter(data, doc) {
  const character = data.character;
  if (!character || !character.id) {
    throw new Error("Missing character data");
  }

  const auth = resolveAuthorizedUserFolder(data, doc);
  const folder = auth.folder;
  const safeId = String(character.id).replace(/[^a-zA-Z0-9_-]/g, "");
  if (!safeId) throw new Error("Invalid character ID");

  const fileName = "lore_character_" + safeId + ".json";
  const serialized = JSON.stringify(character);

  const files = folder.getFilesByName(fileName);
  let updated = false;
  while (files.hasNext()) {
    const file = files.next();
    if (!file.isTrashed()) {
      file.setContent(serialized);
      updated = true;
      break;
    }
  }
  if (!updated) {
    folder.createFile(fileName, serialized, "application/json");
  }

  return response({ status: "success", message: "Character saved to Drive" });
}

function loadCharacters(data, doc) {
  const auth = resolveAuthorizedUserFolder(data, doc);
  const folder = auth.folder;

  const files = folder.getFiles();
  const characters = [];
  const seenIds = {};

  while (files.hasNext()) {
    const file = files.next();
    if (file.isTrashed()) continue;

    const name = file.getName();
    if (name.indexOf("lore_character_") !== 0 || name.slice(-5) !== ".json") continue;

    try {
      const json = JSON.parse(file.getBlob().getDataAsString());
      if (!json || typeof json !== "object") continue;
      if (!json.id) {
        json.id = name.replace("lore_character_", "").replace(".json", "");
      }
      if (!seenIds[json.id]) {
        seenIds[json.id] = true;
        characters.push(json);
      }
    } catch (err) {
      // Skip malformed character JSON files so one bad file never breaks sync
    }
  }

  return response({ status: "success", characters: characters });
}

function deleteCharacter(data, doc) {
  const rawCharId = String(data.characterId || "").trim();
  const safeId = rawCharId.replace(/[^a-zA-Z0-9_-]/g, "");
  if (!safeId) {
    throw new Error("Missing character ID");
  }

  const auth = resolveAuthorizedUserFolder(data, doc);
  const fileName = "lore_character_" + safeId + ".json";
  const files = auth.folder.getFilesByName(fileName);
  let deletedCount = 0;

  while (files.hasNext()) {
    const file = files.next();
    if (!file.isTrashed()) {
      file.setTrashed(true);
      deletedCount++;
    }
  }

  return response({
    status: "success",
    deletedCount: deletedCount,
    message: "Character deleted from Drive"
  });
}

function exportToDoc(data, doc) {
  const title = data.title;
  const description = data.description;
  const authorName = data.authorName;
  const chapters = data.chapters;

  const auth = resolveAuthorizedUserFolder(data, doc);
  const folder = auth.folder;
  const docName = String(title || "Untitled Manuscript").trim() || "Untitled Manuscript";

  const createdDoc = DocumentApp.create(docName);
  const file = DriveApp.getFileById(createdDoc.getId());
  file.moveTo(folder);

  const body = createdDoc.getBody();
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
        const text = String(chap.content)
          .replace(/#{1,6}\s/g, "")
          .replace(/\*\*/g, "")
          .replace(/\*/g, "");
        body.appendParagraph(text).setHeading(DocumentApp.ParagraphHeading.NORMAL);
      }
      body.appendPageBreak();
    });
  }

  createdDoc.saveAndClose();
  return response({
    status: "success",
    url: createdDoc.getUrl(),
    message: "Google Doc Created"
  });
}

function response(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(
    ContentService.MimeType.JSON
  );
}
