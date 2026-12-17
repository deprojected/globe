import { LabelSymbolUtil } from './LabelSymbolUtil';
import { SymbolUtil } from './SymbolUtil';

describe('LabelSymbolUtil', () => {

    it('has the same text for every kind, a dot on the ground and at great circles, the owner color for flights and eclipses', () => {
        expect(LabelSymbolUtil.defaults('ground').leader).toMatchObject({ dotSize: 6, colorFromOwner: false, width: 1.5 });
        expect(LabelSymbolUtil.defaults('flight').leader).toMatchObject({ dotSize: 0, colorFromOwner: true });
        expect(LabelSymbolUtil.defaults('eclipse').leader.colorFromOwner).toBe(true);
        expect(LabelSymbolUtil.defaults('circle').text).toEqual(LabelSymbolUtil.defaults('flight').text);
        expect(LabelSymbolUtil.defaults('circle').text).toMatchObject({ size: 17, opacity: 0.9, haloWidth: 4 });
        // a copy every time
        LabelSymbolUtil.defaults('ground').text.size = 30;
        expect(LabelSymbolUtil.defaults('ground').text.size).toBe(17);
    });

    it('resolves the leader color: the owner\'s while it takes it and there is one, else its own', () => {
        const flight = LabelSymbolUtil.defaults('flight');
        expect(LabelSymbolUtil.resolve(flight, 0xff0000).leader.color).toBe(0xff0000);
        expect(LabelSymbolUtil.resolve(flight).leader.color).toBe(0xe6e6e6);
        expect(LabelSymbolUtil.resolve(LabelSymbolUtil.defaults('ground'), 0xff0000).leader.color).toBe(0xe6e6e6);
        expect(LabelSymbolUtil.resolve({ ...flight, leader: { ...flight.leader, color: 0x00ff00, colorFromOwner: false } }, 0xff0000).leader.color).toBe(0x00ff00);
        // the symbols themselves are not changed
        expect(LabelSymbolUtil.resolve(flight, 0xff0000).text).toBe(flight.text);
    });

    it('sanitizes stored symbols over the defaults of their kind, keeping valid values only', () => {
        const symbols = LabelSymbolUtil.sanitize({ text: { size: 20, type: 'x', font: 'serif', fontStyle: 'oblique' }, leader: { colorFromOwner: false, dotSize: -1 } }, 'circle');
        expect(symbols.text).toEqual({ ...LabelSymbolUtil.defaults('circle').text, size: 20, font: 'serif' });
        expect(symbols.leader).toEqual({ ...LabelSymbolUtil.defaults('circle').leader, colorFromOwner: false });
        expect(LabelSymbolUtil.sanitize(42, 'flight')).toEqual(LabelSymbolUtil.defaults('flight'));
        expect(LabelSymbolUtil.sanitize({ text: { fontStyle: 'boldItalic' } }, 'ground').text.fontStyle).toBe('boldItalic');
        expect(LabelSymbolUtil.sanitize({ text: { font: 'comic' } }, 'ground').text.font).toBe('hud');
    });

    it('edits text and leader symbols through SymbolUtil', () => {
        const { text, leader } = LabelSymbolUtil.defaults('ground');
        expect(SymbolUtil.set(text, 'haloWidth', 8).haloWidth).toBe(8);
        expect(SymbolUtil.set(leader, 'dotSize', 0).dotSize).toBe(0);
        // not a property of a leader
        expect(SymbolUtil.set(leader, 'haloWidth', 8)).toBe(leader);
    });

});
