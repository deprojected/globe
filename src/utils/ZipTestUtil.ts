/**
 * zip archives built in memory for the tests of ZipUtil and FileImportUtil (not a test file itself, so importing it does not run tests twice)
 *
 * @author deprojected
 * @since 23.12.2026
 */

/**
 * raw deflate with the web streams api, as a zip archive holds it
 */
export const deflateRaw = async (data: Uint8Array): Promise<Uint8Array> => {
    const stream = new Blob([data as BlobPart]).stream().pipeThrough(new CompressionStream('deflate-raw'));
    return new Uint8Array(await new Response(stream).arrayBuffer());
};

/**
 * a zip archive of the given files, stored or deflated, the checksums left 0 (they are not verified), with an optional comment after the central directory
 */
export const buildZip = async (files: { name: string, text: string, deflate?: boolean, extra?: number }[], comment = ''): Promise<Uint8Array> => {
    const encoder = new TextEncoder();
    const locals: Uint8Array[] = [];
    const centrals: Uint8Array[] = [];
    let offset = 0;
    for (const file of files) {
        const name = encoder.encode(file.name);
        const raw = encoder.encode(file.text);
        const data = file.deflate ? await deflateRaw(raw) : raw;
        // an extra field in the local header only, as some zip tools write
        const extra = file.extra ?? 0;
        const local = new Uint8Array(30 + name.length + extra + data.length);
        const lv = new DataView(local.buffer);
        lv.setUint32(0, 0x04034b50, true);
        lv.setUint16(8, file.deflate ? 8 : 0, true);
        lv.setUint32(18, data.length, true);
        lv.setUint32(22, raw.length, true);
        lv.setUint16(26, name.length, true);
        lv.setUint16(28, extra, true);
        local.set(name, 30);
        local.set(data, 30 + name.length + extra);
        const central = new Uint8Array(46 + name.length);
        const cv = new DataView(central.buffer);
        cv.setUint32(0, 0x02014b50, true);
        cv.setUint16(10, file.deflate ? 8 : 0, true);
        cv.setUint32(20, data.length, true);
        cv.setUint32(24, raw.length, true);
        cv.setUint16(28, name.length, true);
        cv.setUint32(42, offset, true);
        central.set(name, 46);
        locals.push(local);
        centrals.push(central);
        offset += local.length;
    }
    const centralSize = centrals.reduce((sum, c) => sum + c.length, 0);
    const commentBytes = encoder.encode(comment);
    const eocd = new Uint8Array(22 + commentBytes.length);
    const ev = new DataView(eocd.buffer);
    ev.setUint32(0, 0x06054b50, true);
    ev.setUint16(8, files.length, true);
    ev.setUint16(10, files.length, true);
    ev.setUint32(12, centralSize, true);
    ev.setUint32(16, offset, true);
    ev.setUint16(20, commentBytes.length, true);
    eocd.set(commentBytes, 22);
    const parts = [...locals, ...centrals, eocd];
    const zip = new Uint8Array(parts.reduce((sum, p) => sum + p.length, 0));
    let at = 0;
    parts.forEach(p => {
        zip.set(p, at);
        at += p.length;
    });
    return zip;
};
