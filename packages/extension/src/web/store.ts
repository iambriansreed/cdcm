// store.ts for the web app. Pictures are too big for localStorage
const open = new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open('cdcm', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('kept');
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
});

async function run<T>(mode: IDBTransactionMode, action: (kept: IDBObjectStore) => IDBRequest<T> | void): Promise<T | undefined> {
    const transaction = (await open).transaction('kept', mode);
    return new Promise((resolve, reject) => {
        const request = action(transaction.objectStore('kept'));
        transaction.oncomplete = () => resolve(request?.result);
        transaction.onerror = transaction.onabort = () => reject(transaction.error);
    });
}

export const load = <T>(key: string) => run<T>('readonly', (kept) => kept.get(key));
export const save = async (key: string, value: unknown) => void (await run('readwrite', (kept) => kept.put(value, key)));
export const forget = async (...keys: string[]) => void (await run('readwrite', (kept) => keys.forEach((key) => kept.delete(key))));
