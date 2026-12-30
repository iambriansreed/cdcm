// What the editor keeps in this browser: the sign-in and unsent changes. The web app has its own: see web/store.ts
export const load = async <T>(key: string) => (await chrome.storage.local.get(key))[key] as T | undefined;
export const save = (key: string, value: unknown) => chrome.storage.local.set({ [key]: value });
export const forget = (...keys: string[]) => chrome.storage.local.remove(keys);
