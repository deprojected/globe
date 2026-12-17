import { GroundLabelUtil } from './GroundLabelUtil';
import { GreatCircleUtil } from './GreatCircleUtil';
import { LabelSymbolUtil } from './LabelSymbolUtil';
import { SymbolUtil } from './SymbolUtil';

describe('LabelSymbolUtil', () => {

    afterEach(() => {
        delete (globalThis as { window?: unknown }).window;
    });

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
        expect(LabelSymbolUtil.resolve('flight', undefined, 0xff0000).leader.color).toBe(0xff0000);
        expect(LabelSymbolUtil.resolve('flight', undefined).leader.color).toBe(0xe6e6e6);
        expect(LabelSymbolUtil.resolve('ground', undefined, 0xff0000).leader.color).toBe(0xe6e6e6);
        expect(LabelSymbolUtil.resolve('flight', { leader: { color: 0x00ff00, colorFromOwner: false } }, 0xff0000).leader.color).toBe(0x00ff00);
        expect(LabelSymbolUtil.resolve('circle', { leader: { colorFromOwner: true } }, 0xff0000).leader.color).toBe(0xff0000);
        const resolved = LabelSymbolUtil.resolve('ground', { text: { size: 24 }, leader: { dashed: true } });
        expect(resolved.text).toMatchObject({ type: 'text', size: 24, color: 0xe6e6e6 });
        expect(resolved.leader).toMatchObject({ type: 'leader', dashed: true, dotSize: 6 });
    });

    it('sanitizes overrides, keeping valid values only, undefined if none is', () => {
        expect(LabelSymbolUtil.sanitizeOverride({ text: { size: 20, type: 'x' }, leader: { colorFromOwner: false, dotSize: -1 } })).toEqual({ text: { size: 20 }, leader: { colorFromOwner: false } });
        expect(LabelSymbolUtil.sanitizeOverride({ leader: { dashed: 'yes' } })).toBeUndefined();
        expect(LabelSymbolUtil.sanitizeOverride(42)).toBeUndefined();
    });

    it('writes labels in the font of the frame info unless a label sets the serif, an unknown font is dropped', () => {
        expect(LabelSymbolUtil.defaults('ground').text.font).toBe('hud');
        expect(LabelSymbolUtil.resolve('flight', { text: { font: 'serif' } }).text.font).toBe('serif');
        expect(LabelSymbolUtil.sanitizeOverride({ text: { font: 'serif' } })).toEqual({ text: { font: 'serif' } });
        expect(LabelSymbolUtil.sanitizeOverride({ text: { font: 'comic' } })).toBeUndefined();
    });

    it('writes labels plain unless a label sets a style, an unknown style is dropped', () => {
        expect(LabelSymbolUtil.defaults('flight').text.fontStyle).toBe('plain');
        expect(LabelSymbolUtil.resolve('ground', { text: { fontStyle: 'boldItalic' } }).text.fontStyle).toBe('boldItalic');
        expect(LabelSymbolUtil.sanitizeOverride({ text: { fontStyle: 'italic' } })).toEqual({ text: { fontStyle: 'italic' } });
        expect(LabelSymbolUtil.sanitizeOverride({ text: { fontStyle: 'oblique' } })).toBeUndefined();
    });

    it('keeps overrides with stored labels and great circles', () => {
        const map = new Map<string, string>();
        (globalThis as { window?: unknown }).window = { localStorage: { getItem: (k: string) => map.get(k) ?? null, setItem: (k: string, v: string) => { map.set(k, v); } } };
        GroundLabelUtil.save([{ id: 'a', text: 't', lon: 1, lat: 2, visible: true, length: 50, labelSymbol: { text: { color: 0xff0000, bogus: 1 } as any } }]);
        expect(GroundLabelUtil.load()[0].labelSymbol).toEqual({ text: { color: 0xff0000 } });
        const circle = GreatCircleUtil.sanitize({ id: 'c', from: { text: 'a', lon: 0, lat: 0 }, to: { text: 'b', lon: 10, lat: 10 }, labelSymbol: { leader: { width: 2 } } });
        expect(circle?.labelSymbol).toEqual({ leader: { width: 2 } });
        const plain = GreatCircleUtil.sanitize({ id: 'c', from: { text: 'a', lon: 0, lat: 0 }, to: { text: 'b', lon: 10, lat: 10 } });
        expect(plain).not.toHaveProperty('labelSymbol');
    });

    it('edits text and leader symbols and their overrides through SymbolUtil', () => {
        const { text, leader } = LabelSymbolUtil.defaults('ground');
        expect(SymbolUtil.set(text, 'haloWidth', 8).haloWidth).toBe(8);
        expect(SymbolUtil.set(leader, 'dotSize', 0).dotSize).toBe(0);
        // not a property of a leader
        expect(SymbolUtil.set(leader, 'haloWidth', 8)).toBe(leader);
        const override = SymbolUtil.setOverride(undefined, 'haloColor', 0xffffff);
        expect(override).toEqual({ haloColor: 0xffffff });
        expect(SymbolUtil.resetOverride(override, 'haloColor')).toBeUndefined();
    });

});
