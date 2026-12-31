import { CartoucheUtil } from './CartoucheUtil';

describe('CartoucheUtil', () => {

    // every letter 10 wide
    const toLines = (title: string, maxWidth: number, maxLines = 4) => CartoucheUtil.toLines(title, text => text.length * 10, maxWidth, maxLines);

    it('writes dates out', () => {
        expect(CartoucheUtil.toLongDate('2026-08-12')).toBe('12 August 2026');
        expect(CartoucheUtil.toLongDate('2027-01-01')).toBe('1 January 2027');
        expect(CartoucheUtil.toLongDate('2026-12-31')).toBe('31 December 2026');
    });

    it('writes the date of a followed path after the caption', () => {
        expect(CartoucheUtil.toCaption(undefined)).toBe('');
        expect(CartoucheUtil.toCaption({ title: 'QF7' })).toBe('');
        expect(CartoucheUtil.toCaption({ title: 'QF7', caption: 'follow' })).toBe('follow');
        expect(CartoucheUtil.toCaption({ title: 'QF7', date: '2026-10-11' })).toBe('11 October 2026');
        expect(CartoucheUtil.toCaption({ title: 'QF7', caption: 'follow', date: '2026-10-11' })).toBe('follow, 11 October 2026');
    });

    it('breaks a title between words', () => {
        expect(toLines('', 100)).toEqual([]);
        expect(toLines('blue marble', 200)).toEqual(['blue marble']);
        expect(toLines('blue marble', 100)).toEqual(['blue', 'marble']);
        expect(toLines('  around  the cape ', 100)).toEqual(['around the', 'cape']);
    });

    it('keeps a word that is too long on a line of its own', () => {
        expect(toLines('to Llanfairpwllgwyngyll now', 100)).toEqual(['to', 'Llanfairpwllgwyngyll', 'now']);
    });

    it('leaves out what does not fit', () => {
        expect(toLines('one two three four five six', 70, 2)).toEqual(['one two', 'three…']);
        // the last line makes room for the dots
        expect(toLines('aaa bbb ccc ddd', 70, 1)).toEqual(['aaa…']);
    });

});
