
import { BookProject, SignupProfile, User, VaultCharacter } from "../types";

// --- CONFIGURATION ---
// PASTE YOUR GOOGLE APPS SCRIPT WEB APP URL INSIDE THE QUOTES BELOW:
export const BACKEND_URL: string = "https://script.google.com/macros/s/AKfycbzBzxdAPrubu69XQP1BVt_ZTClIi9DTSry1MqRhkOKIiBE7-3PYBQfeibnlF5GvOZ9N/exec"; 
// Example: "https://script.google.com/macros/s/AKfycbx.../exec"
// ---------------------

/**
 * Returns the default author credit derived from the signed-in user's account
 * (prefers penName if set, otherwise fullName).
 */
export function getUserDefaultAuthorName(user?: User): string {
  if (!user) return '';
  return (user.penName || user.fullName || '').trim();
}

export const CloudService = {
  
  async login(url: string, username: string, password: string): Promise<User> {
    const targetUrl = url || BACKEND_URL;
    if (!targetUrl) throw new Error("Backend URL is missing.");

    const response = await fetch(targetUrl, {
      method: 'POST',
      body: JSON.stringify({ action: 'login', username: username.trim(), password })
    });
    const data = await response.json();
    if (data.status === 'error') throw new Error(data.message);
    
    return {
      username: data.username,
      folderId: data.folderId,
      backendUrl: targetUrl,
      fullName: typeof data.fullName === 'string' && data.fullName.trim() ? data.fullName.trim() : undefined,
      penName: typeof data.penName === 'string' && data.penName.trim() ? data.penName.trim() : undefined,
      email: typeof data.email === 'string' && data.email.trim() ? data.email.trim() : undefined,
      sessionToken: typeof data.sessionToken === 'string' && data.sessionToken.trim() ? data.sessionToken.trim() : undefined,
    };
  },

  async signup(
    url: string,
    username: string,
    password: string,
    profile: SignupProfile
  ): Promise<User> {
    const targetUrl = url || BACKEND_URL;
    if (!targetUrl) throw new Error("Backend URL is missing.");

    const cleanFullName = (profile.fullName || '').trim();
    const cleanPenName = (profile.penName || '').trim();
    const cleanEmail = (profile.email || '').trim();

    const response = await fetch(targetUrl, {
      method: 'POST',
      body: JSON.stringify({
        action: 'signup',
        username: username.trim(),
        password,
        fullName: cleanFullName,
        penName: cleanPenName,
        email: cleanEmail,
      })
    });
    const data = await response.json();
    if (data.status === 'error') throw new Error(data.message);

    // Fall back to submitted profile fields so author auto-fill works immediately
    // even before the user redeploys their updated Apps Script web app.
    const resolvedFullName =
      (typeof data.fullName === 'string' && data.fullName.trim()) || cleanFullName || undefined;
    const resolvedPenName =
      (typeof data.penName === 'string' && data.penName.trim()) || cleanPenName || undefined;
    const resolvedEmail =
      (typeof data.email === 'string' && data.email.trim()) || cleanEmail || undefined;

    return {
      username: data.username || username.trim(),
      folderId: data.folderId,
      backendUrl: targetUrl,
      fullName: resolvedFullName,
      penName: resolvedPenName,
      email: resolvedEmail,
      sessionToken: typeof data.sessionToken === 'string' && data.sessionToken.trim() ? data.sessionToken.trim() : undefined,
    };
  },

  async syncUp(user: User, project: BookProject): Promise<void> {
    const targetUrl = BACKEND_URL || user.backendUrl;
    const response = await fetch(targetUrl, {
      method: 'POST',
      body: JSON.stringify({ 
        action: 'syncUp', 
        username: user.username,
        sessionToken: user.sessionToken || '',
        folderId: user.folderId, 
        project: project 
      })
    });
    const data = await response.json();
    if (data.status === 'error') throw new Error(data.message);
  },

  async syncDown(user: User): Promise<BookProject[]> {
    const targetUrl = BACKEND_URL || user.backendUrl;
    const response = await fetch(targetUrl, {
      method: 'POST',
      body: JSON.stringify({ 
        action: 'syncDown', 
        username: user.username,
        sessionToken: user.sessionToken || '',
        folderId: user.folderId 
      })
    });
    const data = await response.json();
    if (data.status === 'error') throw new Error(data.message);
    
    return data.projects || [];
  },

  async deleteProject(user: User, projectId: string): Promise<void> {
    const targetUrl = BACKEND_URL || user.backendUrl;
    const response = await fetch(targetUrl, {
      method: 'POST',
      body: JSON.stringify({
        action: 'deleteProject',
        username: user.username,
        sessionToken: user.sessionToken || '',
        folderId: user.folderId,
        projectId,
      })
    });
    const data = await response.json();
    if (data.status === 'error') throw new Error(data.message);
  },

  async syncCharacterUp(user: User, character: VaultCharacter): Promise<void> {
    const targetUrl = BACKEND_URL || user.backendUrl;
    const response = await fetch(targetUrl, {
      method: 'POST',
      body: JSON.stringify({
        action: 'saveCharacter',
        username: user.username,
        sessionToken: user.sessionToken || '',
        folderId: user.folderId,
        character,
      })
    });
    const data = await response.json();
    if (data.status === 'error') {
      if (String(data.message || '').toLowerCase().includes('invalid action')) {
        console.warn('Apps Script deployment does not yet include saveCharacter; keeping local copy.');
        return;
      }
      throw new Error(data.message);
    }
  },

  async syncCharactersDown(user: User): Promise<VaultCharacter[]> {
    const targetUrl = BACKEND_URL || user.backendUrl;
    const response = await fetch(targetUrl, {
      method: 'POST',
      body: JSON.stringify({
        action: 'loadCharacters',
        username: user.username,
        sessionToken: user.sessionToken || '',
        folderId: user.folderId,
      })
    });
    const data = await response.json();
    if (data.status === 'error') {
      if (String(data.message || '').toLowerCase().includes('invalid action')) {
        return [];
      }
      throw new Error(data.message);
    }
    return Array.isArray(data.characters) ? data.characters : [];
  },

  async deleteCharacter(user: User, characterId: string): Promise<void> {
    const targetUrl = BACKEND_URL || user.backendUrl;
    const response = await fetch(targetUrl, {
      method: 'POST',
      body: JSON.stringify({
        action: 'deleteCharacter',
        username: user.username,
        sessionToken: user.sessionToken || '',
        folderId: user.folderId,
        characterId,
      })
    });
    const data = await response.json();
    if (data.status === 'error') {
      if (String(data.message || '').toLowerCase().includes('invalid action')) {
        return;
      }
      throw new Error(data.message);
    }
  },

  async exportToDoc(
    user: User,
    title: string,
    description: string,
    chapters: any[],
    authorName?: string
  ): Promise<string> {
    const targetUrl = BACKEND_URL || user.backendUrl;
    const resolvedAuthor = (authorName || getUserDefaultAuthorName(user) || '').trim();
    const response = await fetch(targetUrl, {
      method: 'POST',
      body: JSON.stringify({
        action: 'exportDoc',
        username: user.username,
        sessionToken: user.sessionToken || '',
        folderId: user.folderId,
        title,
        description,
        authorName: resolvedAuthor,
        chapters
      })
    });
    const data = await response.json();
    if (data.status === 'error') throw new Error(data.message);
    return data.url;
  }
};
