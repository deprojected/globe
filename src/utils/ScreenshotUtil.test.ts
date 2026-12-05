import { describe, expect, it } from 'vitest';
import { ScreenshotUtil } from './ScreenshotUtil';

describe('ScreenshotUtil sequence names', () => {

    const prefix = ScreenshotUtil.createSequencePrefix(new Date(2026, 11, 5, 9, 3, 7));

    it('builds the prefix from the local date and time', () => {
        expect(prefix).toBe('globe_20261205-090307');
    });

    it('numbers the frames with zero padding', () => {
        expect(ScreenshotUtil.toSequenceFileName(prefix, 0)).toBe('globe_20261205-090307_0000.png');
        expect(ScreenshotUtil.toSequenceFileName(prefix, 1234)).toBe('globe_20261205-090307_1234.png');
    });

    it('builds a matching ffmpeg command', () => {
        expect(ScreenshotUtil.toFfmpegCommand(prefix, 30)).toBe(
            'ffmpeg -framerate 30 -i globe_20261205-090307_%04d.png -c:v libx264 -pix_fmt yuv420p globe_20261205-090307.mp4'
        );
    });

});
