// What the sheet keeps in this browser's localStorage:
//   sheet            the character, as cleanSheet() leaves it
//   sheet-history    up to 6 earlier versions, newest first
//   characters       the other characters, kept while one is open: [{ name, s }], s the sheet as JSON
//   sheet-exported   when a backup was last downloaded or exported (milliseconds)
//   roll-min         a display preference, read and written by main.js
// Storage can be full or blocked (a private window, a browser setting), so no read or write here
// ever throws: the sheet keeps working, it just isn't saved.
import { cleanSheet } from './sheet.js';

const HISTORY_SIZE = 6;
const AUTOSAVE_EVERY = 30 * 60 * 1000;
// How long the downloaded file's address stays valid, so the browser has time to start saving it.
const DOWNLOAD_LINK_LIFETIME_MS = 1000;

export function readKey(key) {
    try {
        return localStorage.getItem(key);
    } catch {
        return null;
    }
}

// Returns false when the browser refused to store it (usually because storage is full).
export function writeKey(key, value) {
    try {
        localStorage.setItem(key, value);
        return true;
    } catch {
        return false;
    }
}

// The saved character, or null if there is none or it can't be read.
export function loadSaved() {
    try {
        const saved = readKey('sheet');
        return saved ? cleanSheet(JSON.parse(saved)) : null;
    } catch {
        return null;
    }
}

// Every save goes through the same limits as loading (scores 1-30, current HP no more than max,
// and so on), so what you see while editing is what you get after a reload.
// Returns the cleaned sheet, which the caller should keep in place of the one it passed.
export function saveSheet(sheet) {
    const clean = cleanSheet(sheet);
    writeKey('sheet', JSON.stringify(clean));
    snapshot(clean, 'autosave');
    return clean;
}

// Earlier versions kept in this browser, newest first: { at, why, name, s }, where s is the sheet as JSON.
export function snapshots() {
    try {
        const list = JSON.parse(readKey('sheet-history') || '[]');
        return Array.isArray(list) ? list.filter(version => version && typeof version.s === 'string') : [];
    } catch {
        return [];
    }
}

// Adds a version to the history: one when the page opens, one per 30 minutes of editing, and one right
// before Import, Restore or New character replaces the sheet (force skips the 30-minute wait).
// A version identical to the newest one is never added twice.
export function snapshot(sheet, why, force = false) {
    const list = snapshots();
    const now = Date.now();
    const json = JSON.stringify(sheet);
    const newest = list[0];
    if (newest && newest.s === json) return;
    if (!force && newest && now - newest.at < AUTOSAVE_EVERY) return;
    list.unshift({ at: now, why, name: sheet.name, s: json });
    // If storage is full, drop the oldest versions until the rest fit.
    while (list.length && !writeKey('sheet-history', JSON.stringify(list.slice(0, HISTORY_SIZE)))) list.pop();
}

// The other characters kept in this browser, in the order they were put away.
export function shelvedCharacters() {
    try {
        const list = JSON.parse(readKey('characters') || '[]');
        return Array.isArray(list) ? list.filter(character => character && typeof character.s === 'string') : [];
    } catch {
        return [];
    }
}

// Puts the open character away and takes out the one at this place in the list (-1 for none).
// Returns the character taken out (null for none), or undefined, changing nothing, if storage is full.
export function putAwayAndTakeOut(openSheet, index) {
    const list = shelvedCharacters();
    const [taken] = index >= 0 ? list.splice(index, 1) : [];
    list.push({ name: openSheet.name, s: JSON.stringify(openSheet) });
    if (!writeKey('characters', JSON.stringify(list))) return undefined;
    return taken ? readBackup(taken.s) || {} : null;
}

// Takes the character at this place out of the list for good, and returns it as a sheet (null if there is none).
export function deleteShelvedCharacter(index) {
    const list = shelvedCharacters();
    const [removed] = list.splice(index, 1);
    if (!removed) return null;
    writeKey('characters', JSON.stringify(list));
    return readBackup(removed.s) || { name: removed.name };
}

// When a backup was last downloaded or exported, or 0 for never.
export function lastBackup() {
    return Number(readKey('sheet-exported')) || 0;
}

export function markBackedUp() {
    writeKey('sheet-exported', String(Date.now()));
}

// Saves the sheet as <character name>.json through the browser's downloads.
export function downloadSheet(sheet) {
    const url = URL.createObjectURL(new Blob([JSON.stringify(sheet, null, 1)], { type: 'application/json' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = (sheet.name || 'character').replace(/[^\w-]+/g, '-') + '.json';
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), DOWNLOAD_LINK_LIFETIME_MS);
    markBackedUp();
}

// The sheet in a backup file or pasted export, or null if the text isn't one.
// It isn't cleaned yet: replacing the sheet does that.
export function readBackup(text) {
    try {
        const sheet = JSON.parse(text);
        return sheet && typeof sheet === 'object' && sheet.ab ? sheet : null;
    } catch {
        return null;
    }
}
