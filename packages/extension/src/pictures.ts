// Gets a picture ready for the web: phone photos are far bigger than a page needs.
export type Picture = { base64: string; extension: string };

const KINDS: Record<string, string> = {
    'image/png': 'png',
    'image/jpeg': 'jpg',
    'image/webp': 'webp',
    'image/gif': 'gif',
    'image/avif': 'avif',
    'image/svg+xml': 'svg',
};
export const ACCEPT = Object.keys(KINDS).join(',');

const LONGEST_SIDE = 2000;
const LIGHT = 1_000_000;
const HEAVIEST = 10_000_000;

async function toBase64(blob: Blob): Promise<string> {
    const url = await new Promise<string>((done, fail) => {
        const reader = new FileReader();
        reader.onload = () => done(reader.result as string);
        reader.onerror = () => fail(new Error("That file can't be read."));
        reader.readAsDataURL(blob);
    });
    return url.slice(url.indexOf(',') + 1);
}

export async function readPicture(file: File): Promise<Picture> {
    const extension = KINDS[file.type];
    if (!extension) throw new Error('Choose a JPG, PNG, WebP, GIF, AVIF or SVG picture.');

    const small = await shrink(file);
    if (small) return { base64: await toBase64(small), extension: KINDS[small.type]! };
    if (file.size > HEAVIEST) throw new Error('That picture is too big. Choose one under 10 MB.');
    return { base64: await toBase64(file), extension };
}

/** nothing when the picture is fine as it is, or would lose its movement or sharpness */
async function shrink(file: File): Promise<Blob | undefined> {
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) return;
    let bitmap: ImageBitmap;
    try {
        bitmap = await createImageBitmap(file);
    } catch {
        throw new Error("That picture can't be opened. Try another one.");
    }
    const scale = Math.min(1, LONGEST_SIDE / Math.max(bitmap.width, bitmap.height));
    if (scale === 1 && file.size <= LIGHT) return;

    const canvas = new OffscreenCanvas(Math.round(bitmap.width * scale), Math.round(bitmap.height * scale));
    canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const result = await canvas.convertToBlob({ type: file.type, quality: 0.85 });
    return scale < 1 || result.size < file.size ? result : undefined;
}
