import { ReactNode, useEffect, useRef, useState } from "react";
import { StorageUtil } from "../utils/StorageUtil";
import { FONT_FAMILY } from "../utils/FontUtil";
import { ACCENT, BUTTON_STYLE, ICON_BUTTON_STYLE, WARNING_COLOR } from "./panelStyles";

export interface IHelpProps {
    open: boolean;
    onOpenChange: (open: boolean) => void;
}


const backdropStyle: React.CSSProperties = {
    position: 'absolute',
    inset: 0,
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(0, 0, 0, 0.45)',
    zIndex: 20,
};
const dialogStyle: React.CSSProperties = {
    display: 'flex',
    flexDirection: 'column',
    width: 'min(640px, calc(100% - 24px))',
    maxHeight: 'calc(100% - 24px)',
    backgroundColor: 'rgba(30, 30, 28, 0.96)',
    border: '1px solid rgba(255, 255, 255, 0.15)',
    borderRadius: '4px',
    color: '#e6e6e6',
    fontFamily: FONT_FAMILY,
    fontSize: '12px',
    lineHeight: '18px',
    boxSizing: 'border-box',
};
const headerStyle: React.CSSProperties = {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: '8px 12px',
    borderBottom: '1px solid rgba(255, 255, 255, 0.15)',
};
const bodyStyle: React.CSSProperties = {
    overflowY: 'auto',
    padding: '4px 12px 12px 12px',
};
const keyStyle: React.CSSProperties = {
    display: 'inline-block',
    minWidth: '14px',
    padding: '0 4px',
    border: '1px solid rgba(255, 255, 255, 0.3)',
    borderRadius: '2px',
    textAlign: 'center',
    color: ACCENT,
};
const tableStyle: React.CSSProperties = {
    borderCollapse: 'collapse',
};
const termCellStyle: React.CSSProperties = {
    padding: '2px 12px 2px 0',
    verticalAlign: 'top',
    whiteSpace: 'nowrap',
};

const Key = (props: { children: ReactNode }) => <span style={keyStyle}>{props.children}</span>;

const Section = (props: { title: string, children: ReactNode }) => (
    <section>
        <h3 style={{ margin: '14px 0 4px 0', fontSize: '12px', color: ACCENT, fontWeight: 'normal' }}>{props.title}</h3>
        {props.children}
    </section>
);

/**
 * term / description rows
 */
const Terms = (props: { rows: [ReactNode, ReactNode][] }) => (
    <table style={tableStyle}>
        <tbody>
            {props.rows.map(([term, description], index) => (
                <tr key={index}>
                    <td style={termCellStyle}>{term}</td>
                    <td style={{ padding: '2px 0', opacity: 0.85 }}>{description}</td>
                </tr>
            ))}
        </tbody>
    </table>
);

const P = (props: { children: ReactNode }) => <p style={{ margin: '4px 0', opacity: 0.85 }}>{props.children}</p>;

/**
 * closable help popup describing navigation, shortcuts and panels
 * opened with the toolbar button or "h", closed with the close button, "esc", "h" or a click outside
 * rendered as dom (outside the webgl canvas), so it does not appear in captured frames
 *
 * @author deprojected
 * @since 05.12.2026
 */
function HelpComponent(props: IHelpProps) {

    const { open, onOpenChange } = props;

    const closeRef = useRef<HTMLButtonElement>(null);

    /**
     * the reset asks for confirmation inline, the question is withdrawn whenever the help closes
     */
    const [resetConfirm, setResetConfirm] = useState<boolean>(false);
    useEffect(() => {
        if (!open) {
            setResetConfirm(false);
        }
    }, [open]);
    const reset = () => {
        StorageUtil.clearAll();
        window.location.reload();
    };

    // focus the close button, so "enter" / "space" close and the dialog is announced by screen readers
    useEffect(() => {
        if (open) {
            closeRef.current?.focus();
        }
    }, [open]);

    if (!open) {
        return null;
    }

    return (
        <div style={backdropStyle} onClick={() => onOpenChange(false)}>
            <div
                role="dialog"
                aria-modal="true"
                aria-labelledby="help-title"
                style={dialogStyle}
                onClick={e => e.stopPropagation()}
            >

                <div style={headerStyle}>
                    <span id="help-title">help</span>
                    <button ref={closeRef} style={ICON_BUTTON_STYLE} onClick={() => onOpenChange(false)} title="close [esc]">✕</button>
                </div>

                <div style={bodyStyle}>

                    <Section title="about">
                        <P>
                            A 3D globe showing the earth at any moment in time, with daylight, night lights and the day / night terminator.
                            Flight routes can be added from KML files and turned into camera animations, which are exported as numbered PNG frames.
                            Everything runs in the browser, files are never uploaded to a server.
                        </P>
                    </Section>

                    <Section title="navigation">
                        <Terms rows={[
                            ['left drag', 'rotate around the globe'],
                            ['right drag', 'move the view'],
                            ['mouse wheel', 'zoom in and out, down to about 3 km over the ground (over the terrain at its relief); the closer to the ground, the smaller the steps of the wheel and of dragging'],
                        ]} />
                    </Section>

                    <Section title="keyboard">
                        <Terms rows={[
                            [<Key>h</Key>, 'show / hide this help'],
                            [<Key>esc</Key>, 'close this help'],
                            [<><Key>a</Key> <Key>d</Key></>, 'rotate a small step left / right'],
                            [<Key>p</Key>, 'save the current view as a single PNG (camera button of the capture panel, top right)'],
                        ]} />
                        <P>Shortcuts are ignored while typing into a field and while a sequence is rendering.</P>
                    </Section>

                    <Section title="view (top left)">
                        <Terms rows={[
                            ['instant', 'the moment shown, in UTC (↻ sets the current time)'],
                            ['curvature', '0° shows a flat map, 180° the full globe'],
                            ['azimuth, elevation', 'camera angles around the globe: the azimuth around the vertical, the elevation is the camera\'s height above the scene\'s horizontal plane: 90° looking straight down, 0° level, -90° looking straight up; on the globe the horizontal plane is the ecliptic (the earth\'s axis leans by about 23.4°), on the flat disc it is the equator; neither is a geographic coordinate, the earth turns under the camera'],
                            ['center', 'crosshair button next to "view": center the globe in the view, after moving it with right drag; a tilted flat disk is shifted until its outline is in the middle (its near half looks larger than its far half, so its center point then sits a little above the middle)'],
                            ['rotation', 'motion: the earth turns under a resting sun, so on the globe its tilted axis only moves with the seasons; off: the globe rests with its axis tilted to the right, the sun and the terminator move around it, on the flat disc the shadow turns under the sun; like the display settings not stored in keys'],
                            ['style', 'the dropdown applies a style: the display settings below it (not the rotation), the look of the geodata (colors, opacities, widths, bands, dashes, names and their label field) and of the content (flights, labels, great circles, eclipses, the levels of the wind), and what is shown: which layers, flights, labels and great circles, which eclipses and which ranges of the wind; flights are matched by their file name, labels and great circles are those placed in this browser; elements the style does not know (loaded or placed after it was saved) are shown, eclipses and ranges of the wind only where the style lists them; "satellite" and "atlas" come with the app; "(changed)" once the globe no longer looks as the style says, ↻ applies it again; ▾ opens the display settings and the items below and a name to save the current look under: ✓ with the chosen saved style\'s own name updates it, with a new name (or for a built-in style) saves a new style (a saved style of that name is replaced), ✕ deletes the chosen saved style; uploaded layers are matched by their file name, a style\'s look for a file that is not loaded is ignored; saved styles are remembered in this browser'],
                            ['day / night', 'display: the sun lights the day side, twilight darkens the ground towards the night side, where the city lights show, a solar eclipse darkens the ground under the moon\'s shadow; off: daylight everywhere, the globe lit evenly from the viewer\'s side like a globe on a desk, with a lamp above to the left, and glossy, reflecting a studio around it (the terminator and the atmosphere have their own switches)'],
                            ['terminator', 'display: the line between day and night, and fainter lines where civil, nautical and astronomical twilight end (the sun 6°, 12° and 18° below the horizon)'],
                            ['atmosphere', 'display: the glow of the air, a blue rim on the day side, a faint line at night'],
                            ['relief', 'display: height of the terrain, from 0 % (a smooth sphere at sea level) to 100 % (as by the elevation data, already about 11 times exaggerated); coasts stay in place, layers, labels, great circles and eclipse paths on the ground follow it'],
                            ['shading', 'display: light and shadow on the slopes of the terrain, from 0 % (none) to 100 %, independent of the relief\'s height'],
                            ['wash', 'display: the color image washed out, less saturated and mixed towards the wash color (the swatch before the slider, white by default), from 0 % (as it is) to 100 % (faint), for a calmer base under the geodata: white gives a bright base, i.e. parchment an old atlas, a dark slate a dark one; polygon fills keep their colors; the atmosphere takes on the wash color as far as the wash goes, at its usual brightness'],
                            ['axis', "display: on the globe the earth's axis (solid, blue-white, N and S at its ends, with the ecliptic ring, and dashed lines towards the sun, yellow, and the moon, grey), fading out towards the flat map, which shows the sun's daily path instead (dashed, yellow, with an arrow in the direction the sun moves) and the moon's track over a lunar day (dashed, grey, the past half day behind the moon and the next half day ahead, ending in an arrow opposite the moon)"],
                            ['items', 'what of the content is shown and how it looks, all elements of a kind alike: flights (☑ shows each flight; the line of route and marker, and their labels: ☑ shown, the length of the leader lines in pixels of the exported frame, the swatches of the text and the leader line, which takes the line\'s color by default), labels (☑ shows each label, the length of the leader lines, the swatches), great circles like flights, eclipses like flights (also where the label attaches, in percent of the center line), and the eclipses shown: the list holds the total and annular solar eclipses and the lunar eclipses from 3 years ago to 7 years ahead, and any shown before, ☑ shows the one chosen, its path is built then, "go" sets the instant to its greatest eclipse, ↻ hides it and removes its keyframes; "time ranges" of the wind (☑ shows the particles whenever the instant lies in the range, "go" sets the instant to its start), each level of the wind (☑ shown, "opacity" of the particles and their trails, "advance" how far they move per step, more gives longer trails and faster motion in videos, "color" (the level\'s default until set, ↻ goes back to it), "count" the number of particles; by default the main level is shown, white at 75 %, further levels not, grey at 25 % and fewer, so the jets stay in front), and each geodata layer (☑ shows it, then its look, see geodata below)'],
                            ['wind', 'shown by its time ranges in the style\'s items, only where wind was fetched locally ("npm run fetch:weather -- <from> <to>" fetches the wind of every level, the storms and the clouds at once, "npm run fetch:wind -- <from> <to>" the wind alone, NOAA GFS, from 2021 on, not part of the live version): particles moving with the wind at 250 hPa (about 10.5 km, where airliners cruise), at that height on the scale of the relief, so above the mountains (never below the flight routes), between the 3 hourly steps around the instant, faster ones brighter; the look of each level set in the style\'s items; a still for each instant (the same each time), moving from frame to frame when rendering or previewing keys, the slower the less time passes per frame (faster than the real wind, slower than in a still, the trails as long)'],
                            ['clouds', 'shown wherever clouds were fetched locally for the instant ("npm run fetch:clouds -- <from> <to>", NOAA GFS, not part of the live version), a proof of concept: the cloud cover GFS gives in three layers, low (at about 1.5 km), middle (4.5 km) and high (9.5 km), each a shell around the globe, in the style\'s color by day (white by default) and a faint dark grey by night (lit everywhere without day and night), between the 3 hourly steps each layer moves with its level of the wind where it was fetched (low with 850 hPa, middle with 500 hPa, high with 250 hPa), so clouds drift rather than fade (clouds forming or dissolving still fade), else they only blend; in the style\'s items "clouds" shows or hides each layer, sets its opacity where the sky is fully covered and its color by day'],
                            ['storms', 'display, only where the wind was fetched with the reflectivity (fetched again by "npm run fetch:wind" where it is missing): storms as on a radar map, from the composite reflectivity GFS simulates (a model, not observed radar), fading in from 25 dBZ to fully shown at 35 dBZ (moderate to heavy rain, showers and thunderstorms, not the light rain and snow of fronts), green up to 40 dBZ, yellow, orange and red above, magenta for the strongest cells; just above the highest peak, below the wind and the flight routes, between the 3 hourly steps the cells move with the wind at 500 hPa (the level thunderstorms move with; with the 250 hPa wind where 500 hPa was not fetched) and blend, cells forming or dying still fade'],
                        ]} />
                        <P>The moon's phase is always shown on the right border of the captured area, also in screenshots and rendered frames; it follows the polar angle of the view: at the top as seen from the north (waxing lit on the right) when looking down, turning on the way to the bottom, where it is seen from the south (lit on the left); in a lunar eclipse the earth's shadow moves across it, the half shadow faint, the full shadow dark.</P>
                        <P>Keys store the instant, curvature and camera. Display settings are not part of keys, they apply to every rendered frame and are remembered in this browser.</P>
                    </Section>

                    <Section title="content (bottom left)">
                        <P>
                            The content panel loads flights and geodata, places labels and great circles and removes them; what of it is shown and how it looks is part of the style (items in the view panel's style section): all flights look the same, as do all labels, great circles and eclipses.
                            Each section (flights, geodata, labels, great circles) shows its name and a hint while it is empty, else a dropdown of its elements: choose one to see it below, the empty entry at the top (with the count) closes it again.
                            An element just dropped or placed is chosen at once, and shown.
                            Clicking an element on the globe chooses it too (the pointer turns into a hand over it): a flight's marker or label, a label, a great circle's line or labels, a solar eclipse's label.
                        </P>
                        <P>
                            Flights: drop a KML flight track onto the panel, or click it to choose files.
                            KML track logs as downloaded from FlightAware are supported.
                            Each flight is shown with its departure and arrival time.
                            Flights are remembered in this browser, ✕ removes a flight and its keyframes. "go" next to the list sets the instant to the takeoff of the flight chosen.
                        </P>
                        <Terms rows={[
                            ['label', 'the flight number and, smaller, its ground speed in knots (estimated from the track over 4 minutes, while airborne), connected to the marker by a leader line, so it moves along the route with the marker'],
                            ['px', 'length of the leader lines (in the style\'s items), in pixels of the exported frame; the lines point away from the surface, so they are shorter when seen from above'],
                        ]} />
                        <P>
                            Geodata: the countries, the oceans, the cities, the rivers, the tropics and polar circles, the graticule and the mgrs grid come with the app; the oceans, seas and gulfs start without fill and outline, there for their names. Layers are listed by their kind of geometry, points first, then lines, then polygons; a layer higher in the list is drawn over those below it.
                            The countries are outlines at first (their fill starts at 0 %). Their field "mapcolor" (1 to 6) never has the same value in two neighbouring countries: color by it with a categorical scheme (i.e. pastel), with a fill and a band, for a political map.
                            The graticule's lines have a "type", 15° or 5°, and are colored by it, so each type can get its own color; it stays at sea level, over the clouds. Its lines are named by their latitude or longitude (30°N, 45°E, the Equator, 0° for the prime meridian); with names turned on, the meridians are named on the equator and the parallels every 90° from the prime meridian, so a column of them is in every view; the 15° lines are named first, the 5° lines where there is room.
                            The mgrs grid (military grid reference system, off at first) is made for the view: as it moves, the grid is rebuilt for what is on screen, at the finest level whose cells are large enough to see (at least 40 px) and not too many: the grid zones (6° by 8°, i.e. 33U, the polar caps as A, B, Y and Z), the 100 km squares (i.e. XP) or the 10 km squares (i.e. 47, the digits of the easting and northing); beyond 84°N and 80°S the squares are those of the polar stereographic grid (UPS), a square grid around each pole, west of 0° / 180° in Y (north) and A (south), east of it in Z and B, i.e. ZAH at the north pole; the names of the few squares right at a pole are left out, they would wrap around it; every cell is named, the letters scaled to its level (the size is that of the grid zones' names); the field "mgrs" holds a cell's full reference (i.e. 33UXP47). The squares are clipped to their grid zone, with the exceptions around Norway and Svalbard. White lines hardly show on the ice of Antarctica in daylight: give the layer a darker outline there.
                            The tropics lie at the tilt of the earth's axis (about 23.44°, taken for the day the app is opened), the polar circles at 90° less that; the sun stands overhead at noon somewhere between the tropics only, and within the polar circles there is at least one day a year when it does not set, and one when it does not rise. They are dashed, colored by their "type", tropic or polar circle, and can be named by a label (+ in labels).
                            Further layers: drop a GeoJSON file (.geojson or .json, up to 2 MB, longitude / latitude in WGS84) onto the same panel.
                            Points, lines and polygons are drawn on the terrain, polygons outlined in a lighter shade of their color; in the sea they lie on the seafloor and are dimmed by the depth of the water. Polygon fills are painted onto the ground itself, so they are lit, shaded and shadowed like it and fade into the night with it.
                            Layers are remembered in this browser, ✕ removes an uploaded layer. Whether a layer is shown and how it looks is set in the style's items (view panel), where ↻ sets a built-in layer back to its default look:
                        </P>
                        <Terms rows={[
                            ['color', 'a single color, or "by" a field: every distinct value of the field gets a color from the scheme, click a swatch to change it'],
                            ['scheme', 'categorical schemes give distinct colors in turn; continuous ramps (viridis, magma, ...) run from the lowest to the highest value, numbers by their value, text in order; "reverse" runs a ramp the other way'],
                            ['cyclic', 'ramps that end in the color they start with (hue-wheel, dusk), for values that wrap around like time zones or directions; with a numeric field, "period" sets the values one turn covers (24 for time zones in hours), so UTC-12 and UTC+12 get the same color at the date line'],
                            ['label', 'the field a new label (+ in labels) takes the name of a feature from, "none" leaves the layer out; the ☑ after it shows these names on the ground, like printed on a globe, and the swatch sets their font (a serif like on a printed globe, or B612 Mono, the font of the frame info), style (plain, italic, bold or bold italic; lines start in italics, points and polygons plain), color, opacity and size (the height of the letters in km): points are named beside the point, on the first free side of it; lines above the line (the swatch\'s offset, in letter heights, moves them: 0 on the line, negative below it; the graticule\'s are on their lines; a line leaves a gap under a name on it, as do the outlines of polygons under their names), along a smoothed stretch of it that bends little, over the sea where it can, by the elevation of the terrain (i.e. the circles of latitude), names longer than the line are left out; polygons in capitals along the parallel through a point deep inside the largest polygon, larger polygons get larger letters (the size is that of the largest), names may reach into the water beside their polygon (up to the next coast, at most as far as the polygon is wide), over land a name is no wider than its polygon, it gets smaller to fit, names that would get too small are left out, where a name placed before is in the way the name moves to another place well inside its polygon, or gets smaller; the names of all layers are placed together, the names of large areas (250 000 km² and more, about the size of Germany or Japan) first, then a layer higher in the list first, within a layer by the rank, else points in their order and longer lines first, larger polygons first, names that would overlap one placed before are left out, unless the few names of points and lines in the way can move to other places of theirs (the names of areas stay where they are)'],
                            ['rank', 'for points and lines, the numeric field that decides which names go first where they would overlap, ↓ the highest values first (i.e. the population of cities), ↑ the lowest first (i.e. the scale rank of rivers); none: points in their order, the longer lines first'],
                            ['marker', 'opacity of points in %, their diameter in pixels'],
                            ['line', 'opacity of lines and polygon outlines in %, their width in pixels; "dashed" draws them in dashes of about 55 km with gaps of about 35 km on the ground'],
                            ['fill', 'opacity of polygon fills in %'],
                            ['band', 'a band along the inside of polygon borders, as on a political globe: its opacity at the border in %, fading into the fill over its width in km (0 km for none); near the poles it is stretched east to west so it keeps its width on the ground'],
                        ]} />
                        <P>
                            Labels: +, then click on the globe to place a label there (dragging still turns the view, esc or + again cancels). The layers are searched from the top of the list down, among those with a label field: the first point or line within 6 pixels of the click, or polygon containing it, names the label, and hovering shows that name first.
                            Without a name the text starts as the coordinates; type to replace it.
                            ✕ removes it.
                            Whether labels are shown, the length of the leader lines and the text of the labels are set in the style's items: the font (B612 Mono, the font of the frame info, by default, or the serif of the names on the ground), style (plain, italic, bold or bold italic), color, opacity, size and halo.
                            Labels are remembered in this browser.
                        </P>
                        <P>
                            Great circles: +, then click its start and its end on the globe, both found like labels (esc or + again cancels). The short way between them is drawn like a flight route, the rest of the circle as a thin line in the same color, both on the ground, and each end gets a label.
                            "from" and "to" change the texts of the labels, ✕ removes it.
                            Great circles are remembered in this browser.
                        </P>
                        <P>
                            Eclipses and wind are not content to load: which are shown is chosen in the style's items.
                            A solar eclipse shows its path: the center line, the thinner limits of totality or annularity, and, while it is under way, the outline of the moon's full shadow on the ground and, fainter, of its half shadow, inside which the eclipse is seen partial, with lines where the moon covers 0.2, 0.4, 0.6 and 0.8 of the sun's diameter (the eclipse's magnitude, as on NASA's maps), fainter towards the outer edge. The ground darkens where the moon covers the sun, at any instant, also for eclipses not shown: slightly in a partial eclipse, fading in towards the path, about as dark as late dusk under the full shadow, where the night lights come up; the glow of the air above it dims alike.
                            A lunar eclipse shows the track of the place where the moon stands overhead from its start to its end; the eclipse is seen around it, on the night side. The earth's shadow on the moon shows in the moon graphic.
                            Eclipses are drawn in orange by default. Eclipses shown once are remembered in this browser.
                            Wind: only where wind was fetched locally (see "wind" in the view panel); its time ranges are those of all levels together (further levels: {'"npm run fetch:wind -- <from> <to> --level 850"'}, about 1.5 km, the winds below the jets: trade winds, monsoons, the spirals of lows). The particles of a level are fully opaque at its strong winds, 50 m/s at 250 hPa, 17 m/s at 850 hPa. The ranges shown are remembered in this browser.
                        </P>
                    </Section>

                    <Section title="capture (top right)">
                        <Terms rows={[
                            ['camera', 'save the current view as a single PNG [p], also shown while the panel is closed'],
                            ['frames', 'frames from a newly added key to the next one'],
                            ['add key from view', 'store the instant, curvature and camera of the view panel as a key'],
                            ['title', 'the title in the top left corner of exported images, above the keys; "add keys" under "follow" sets it to the path\'s name, empty shows no title at all'],
                            ['subtitle', 'the small line below the title; "add keys" under "follow" sets it to "follow", empty shows none'],
                            ['↓ frames', 'number of frames from a key to the next one'],
                            ['smooth / stop', 'pass through a key, or slow down and stop at it'],
                            ['go', 'jump to a key'],
                        ]} />
                        <P>
                            With a flight or a great circle loaded or placed, or an eclipse shown once, choose it under "follow", then "add keys" appends keys that follow it ("remove all keys" first to start over).
                            For flights and eclipses "key every" sets the simulated minutes between keys; the camera can follow from behind, follow it with north up, or keep the current view; when following, "dist" sets its distance, "tilt" its angle from straight down and "side" moves the view's center that many degrees away from what is followed, at right angles to its direction (positive to the right, east with north up), the camera turning with it, so the whole route is seen from its side, bending like the great circle it approximately follows.
                            A great circle has no times of its own: its keys stay at the current instant and only the camera moves along it, "keys" sets how many.
                            A lunar eclipse has nothing on the ground to follow: its keys keep the current view and only move the time from the start to the end of the eclipse.
                        </P>
                        <P>
                            The preview slider steps through the animation.
                            "render" creates the animation, the output is chosen above the render button:
                        </P>
                        <Terms rows={[
                            ['mp4 video', 'encoded in the browser, downloads as one file (globe_<date-time>.mp4) once complete, no other software needed'],
                            ['png frames', 'every frame downloads as its own image (globe_<date-time>_0000.png, ...), for the highest quality or further editing; the browser may ask once whether to allow multiple downloads'],
                        ]} />
                        <P>
                            Exported images and videos show the entered title and subtitle, if any (while a key follows a path, i.e. a flight, the title with its date of departure), the time, a progress bar under the title (how far the current frame, or else the current time, is through its keys),
                            and instruments for the view: the elevation on a scale along the moon's track (90 looking straight down, 0 level, -90 looking straight up), below it the azimuth on a dial (an arc from 0° at the top to the current value), and the curvature as a profile of the surface (a straight line when flat, a circle as a globe), its value above it and FLAT or GLOBE inside the circle.
                            The dashed capture frame marks the area that ends up in exported images, the overlay inside it previews them.
                            "export" and "import" save and load the keys as a JSON file.
                        </P>
                        <P>PNG frames can be joined into a video with ffmpeg. After a render, the capture panel shows the command for its files with a copy button, for example:</P>
                        <pre style={{ margin: '4px 0', padding: '6px 8px', backgroundColor: 'rgba(255, 255, 255, 0.06)', borderRadius: '2px', whiteSpace: 'pre-wrap', wordBreak: 'break-all' }}>
                            ffmpeg -framerate 30 -i globe_20261205-153000_%04d.png -c:v libx264 -pix_fmt yuv420p globe_20261205-153000.mp4
                        </pre>
                    </Section>

                    <Section title="more">
                        <P>
                            Source code and data sources:{' '}
                            <a href="https://github.com/deprojected/globe" target="_blank" rel="noreferrer" style={{ color: ACCENT }}>github.com/deprojected/globe</a>
                        </P>
                    </Section>

                    <Section title="reset">
                        <P>
                            Layers, display settings, keyframes and flights are kept in this browser only.
                            A reset removes all of them and starts over like a first visit.
                        </P>
                        {resetConfirm ? (
                            <div style={{ margin: '6px 0', padding: '6px 8px', border: '1px solid rgba(230, 116, 74, 0.6)', borderRadius: '2px' }}>
                                <P>Remove all flights, keyframes and settings? Export the keyframes first to keep them. This can not be undone.</P>
                                <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '6px', marginTop: '4px' }}>
                                    <button style={BUTTON_STYLE} onClick={() => setResetConfirm(false)}>cancel</button>
                                    <button style={{ ...BUTTON_STYLE, borderColor: WARNING_COLOR, color: WARNING_COLOR }} onClick={reset}>reset and reload</button>
                                </div>
                            </div>
                        ) : (
                            <button style={{ ...BUTTON_STYLE, marginTop: '4px' }} onClick={() => setResetConfirm(true)}>reset app …</button>
                        )}
                    </Section>

                </div>

            </div>
        </div>
    );

}

export default HelpComponent;
