import { buildZip } from './ZipTestUtil';
import { ZipUtil } from './ZipUtil';

const decode = (bytes: Uint8Array) => new TextDecoder().decode(bytes);

describe('ZipUtil', () => {

    it('reads stored and deflated entries in order', async () => {
        const zip = await buildZip([
            { name: 'doc.kml', text: '<kml>ä track</kml>'.repeat(20), deflate: true },
            { name: 'files/readme.txt', text: 'stored as is' },
        ]);
        const entries = await ZipUtil.entries(zip);
        expect(entries.map(e => e.name)).toEqual(['doc.kml', 'files/readme.txt']);
        expect(decode(entries[0].bytes)).toBe('<kml>ä track</kml>'.repeat(20));
        expect(decode(entries[1].bytes)).toBe('stored as is');
    });

    it('leaves folders out', async () => {
        const zip = await buildZip([{ name: 'files/', text: '' }, { name: 'files/a.kml', text: 'a' }]);
        expect((await ZipUtil.entries(zip)).map(e => e.name)).toEqual(['files/a.kml']);
    });

    it('finds the directory behind a comment and the data behind a local extra field', async () => {
        const zip = await buildZip([{ name: 'a.kml', text: 'inside', deflate: true, extra: 12 }], 'a comment at the end');
        const entries = await ZipUtil.entries(zip);
        expect(decode(entries[0].bytes)).toBe('inside');
    });

    it('refuses what is no zip archive', async () => {
        await expect(ZipUtil.entries(new TextEncoder().encode('<kml></kml> is plain text, not a zip'))).rejects.toThrow('not a zip archive');
    });

    it('refuses compression methods other than deflate', async () => {
        const zip = await buildZip([{ name: 'a.kml', text: 'x' }]);
        // the method in the central directory, after the one local header (30 + 5 + 1 bytes)
        new DataView(zip.buffer).setUint16(36 + 10, 12, true);
        await expect(ZipUtil.entries(zip)).rejects.toThrow('method 12');
    });

});
