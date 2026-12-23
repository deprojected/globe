/**
 * a file inside a zip archive
 */
export interface IZipEntry {
    name: string;
    bytes: Uint8Array;
}

const EOCD_SIGNATURE = 0x06054b50;
const CENTRAL_SIGNATURE = 0x02014b50;
const LOCAL_SIGNATURE = 0x04034b50;
/**
 * the end of central directory record is 22 bytes, followed by a comment of up to 65535 bytes
 */
const EOCD_SIZE = 22;
const MAX_COMMENT = 65535;

/**
 * reading of zip archives (i.e. kmz files) in the browser, without a library: stored entries are taken as they are, deflated ones are inflated by the browser's DecompressionStream
 * no zip64, no encryption, the checksums are not verified (what is read is parsed afterwards, which fails on broken content anyway)
 *
 * @author deprojected
 * @since 23.12.2026
 */
export class ZipUtil {

    /**
     * the files of a zip archive, in the order of its central directory (folders left out)
     * @throws if the bytes are no zip archive or an entry is compressed by a method other than deflate
     */
    static async entries(bytes: Uint8Array): Promise<IZipEntry[]> {
        const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
        const eocd = ZipUtil.findEndOfCentralDirectory(view);
        if (eocd < 0) {
            throw new Error('not a zip archive');
        }
        const count = view.getUint16(eocd + 10, true);
        let offset = view.getUint32(eocd + 16, true);
        const decoder = new TextDecoder();
        const entries: IZipEntry[] = [];
        for (let i = 0; i < count; i++) {
            if (offset + 46 > view.byteLength || view.getUint32(offset, true) !== CENTRAL_SIGNATURE) {
                throw new Error('the zip archive is damaged');
            }
            const method = view.getUint16(offset + 10, true);
            const compressedSize = view.getUint32(offset + 20, true);
            const nameLength = view.getUint16(offset + 28, true);
            const extraLength = view.getUint16(offset + 30, true);
            const commentLength = view.getUint16(offset + 32, true);
            const localOffset = view.getUint32(offset + 42, true);
            const name = decoder.decode(bytes.subarray(offset + 46, offset + 46 + nameLength));
            offset += 46 + nameLength + extraLength + commentLength;
            if (name.endsWith('/')) {
                continue;
            }
            // the local header has its own lengths of name and extra field, they may differ from the central directory's
            if (localOffset + 30 > view.byteLength || view.getUint32(localOffset, true) !== LOCAL_SIGNATURE) {
                throw new Error('the zip archive is damaged');
            }
            const dataStart = localOffset + 30 + view.getUint16(localOffset + 26, true) + view.getUint16(localOffset + 28, true);
            const data = bytes.subarray(dataStart, dataStart + compressedSize);
            if (method === 0) {
                entries.push({ name, bytes: data });
            } else if (method === 8) {
                entries.push({ name, bytes: await ZipUtil.inflate(data) });
            } else {
                throw new Error(`${name} is compressed in a way that can not be read (method ${method})`);
            }
        }
        return entries;
    }

    /**
     * the offset of the end of central directory record, searched from the end (it is followed by the archive's comment), -1 if there is none
     */
    private static findEndOfCentralDirectory(view: DataView): number {
        const last = view.byteLength - EOCD_SIZE;
        const first = Math.max(0, last - MAX_COMMENT);
        for (let offset = last; offset >= first; offset--) {
            if (view.getUint32(offset, true) === EOCD_SIGNATURE) {
                return offset;
            }
        }
        return -1;
    }

    private static async inflate(data: Uint8Array): Promise<Uint8Array> {
        const stream = new Blob([data as BlobPart]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
        return new Uint8Array(await new Response(stream).arrayBuffer());
    }

}
