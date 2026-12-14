# UI audit and the scales

Round 3 of the Software Factory work. The first part counts what the CSS used before (commit ceacdd0, 28 files, 12,721 lines). The second part is what it uses now.

## Before

| What | Distinct values | Counts |
| --- | --- | --- |
| Font sizes | 60 | `calc(12px * var(--fs))` 80, `12px` 50, `13px` 39, `calc(13px * var(--fs))` 34, `calc(11px * var(--fs))` 25, `calc(14px * var(--fs))` 15, `11px` 11, `15px` 11, `14px` 9, `16px` 7, `calc(16px * var(--fs))` 6, `calc(15px * var(--fs))` 6, `0.9em` 6, `0.92em` 5, `0.86em` 5, `0.93em` 5, `18px` 4, `0.88em` 4, `20px` 3, `0.82em` 3, `1.2em` 3, `calc(26px * var(--fs))` 2, `2em` 2, `1.5em` 2 and 36 more |
| Weights | 5 | `600` 128, `500` 18, `400` 17, `700` 17, `650` 3 |
| Line heights | 19 | `1.5` 11, `1.55` 6, `1.45` 6, `calc(18px * var(--fs))` 5, `1.6` 5, `1.25` 4, `1.4` 4, `1.35` 3, `1` 2, `1.1` 2, `20px` 2, `18px` 2, `1.3` 2, `calc(20px * var(--fs))` 1, `calc(21px * var(--fs))` 1, `calc(28px * var(--fs))` 1, `1.65` 1, `inherit` 1, `1.2` 1 |
| Padding, margin, gap (each side) | 55 | `8px` 388, `10px` 228, `12px` 223, `6px` 200, `4px` 167, `16px` 102, `14px` 94, `2px` 87, `24px` 50, `18px` 34, `3px` 33, `20px` 26, `5px` 22, `7px` 21, `1px` 18, `28px` 13, `9px` 11, `22px` 8, `48px` 7, `64px` 6, `44px` 6, `32px` 5, `96px` 4, `60px` 4, `40px` 4, `13px` 3, `150px` 3, `-12px` 3, `11px` 3, `-1px` 2, `110px` 2, `38px` 2, `26px` 2, `0px` 2, `-8px` 2, `36px` 2 and 19 more |
| Corner radii | 15 | `6px` 116, `10px` 48, `8px` 38, `999px` 31, `14px` 20, `4px` 14, `7px` 13, `12px` 10, `5px` 7, `16px` 4, `3px` 3, `2px` 3, `1px` 2, `18px` 1, `20px` 1 |
| Colours | 174 | `#fff` 25, `#4aa3ff` 22, `#ffb340` 14, `#6cb6ff` 13, `#e0823d` 12, `#1c1c1e` 8, `#48484a` 8, `#000` 8, `#3a3a3c` 7, `rgb(120 120 128 / 22%)` 7, `rgb(1 4 9 / 55%)` 7, `#8fb3ad` 7, `#5a5a5e` 6, `#2c2c2e` 5, `#ff8078` 5, `#f85149` 5, `#162a44` 5, `rgb(0 0 0 / 50%)` 5, `#4493f8` 5, `#636366` 4, `#f47067` 4, `#636e7b` 4, `#45201e` 4, `#363638` 4, `rgb(0 0 0 / 45%)` 4, `#0071e3` 3, `#161618` 3, `rgb(65 132 228 / 40%)` 3, `#1c2128` 3, `#40300f` 3, `#8e8e93` 3, `rgb(10 132 255 / 12%)` 3, `#c7c7cc` 3, `rgb(0 0 0 / 60%)` 3, `#141416` 2, `#e5e5ea` 2, `#f5f5f7` 2, `#a59fb8` 2, `#0a64c4` 2, `rgb(65 132 228 / 10%)` 2 and 134 more |
| Shadows | 41 | `0 8px 24px rgb(1 4 9 / 55%)` 5, `inset 2px 0 0 var(--accent)` 4, `0 10px 30px rgb(0 0 0 / 50%)` 4, `inset 0 0 0 1px var(--border)` 3, `0 20px 60px rgb(0 0 0 / 60%)` 3, `0 24px 80px rgb(1 4 9 / 70%)` 2, `0 4px 16px rgba(0, 0, 0, 0.4)` 1, `0 0 0 1px var(--border-muted)` 1, `0 0 0 2px var(--bg)` 1, `0 8px 24px rgb(1 4 9 / 40%)` 1 and 31 more |

There were three palettes at the same time: the first one (`--bg-muted`, `--yellow`), the one of the new pages (`--sf-…`) and one for dev test pages (`--ap-…`). Each had its own red, orange, green and blue. About 80 CSS classes were used nowhere; their rules are deleted.

## Now

All values live in `src/ui/tokens.css`.

| Scale | Values |
| --- | --- |
| Spacing | `--sp-4 8 12 16 24 32 48` |
| Text | `--text-caption` 11, `--text-small` 12, `--text-body` 13, `--text-strong` 15, `--text-section` 17, `--text-title` 22, `--text-large` 28, `--text-code` 12, `--text-diff` 13 (lines of a diff) |
| Weight | 400 and 600 |
| Line height | `--lh-tight` 1.25 titles, `--lh` 1.4 normal, `--lh-text` 1.5 long text, `--lh-code` 1.6 code blocks, `--lh-diff` 24 px for a line of a diff |
| Radius | `--r-small` 6 (controls), `--r-group` 10 (cards, groups), `--r-sheet` 14 (sheets), `--r-full` (pills), `--r-glyph` 2 (status shapes of a few pixels only) |
| Surfaces | `--bg`, `--bg-side`, `--card`, `--raised` (a card on a sheet, a menu), `--inset` (code), `--control` |
| Labels | `--text`, `--muted` (secondary), `--faint` (glyphs only, not text) |
| Colours | one accent blue, and green, orange, red for status; each has a `-tint` for a quiet background and a `-fill` for white text on top |
| Shadow | `--shadow-float` (menus, toasts), `--shadow-sheet` |
| Motion | `--fast` 150 ms, `--slow` 250 ms |

The text sizes are named again in every part of the app that has its own size in Settings > This device.

### How old values were mapped

Every old value went to the nearest step by one script. Vertical padding of 10 px became 8, horizontal 10 px became 12, and 14 px became 12 and 16. Ties went down for vertical padding and up for gaps. Text of 14 px became 13 (body), 500 became 600, or 400 on buttons. Capital-letter headings became normal headings, as in the flow player.

## The ratchet

`src/ui/tokens.test.ts` fails when a `.css` or `.tsx` file uses a raw size, weight, radius or colour. `src/ui/baseline.json` lists the few that are allowed: indents of trees, room for a fixed bar, and widths that line up with a column. After removing one, run `node src/ui/baseline.mjs`; it refuses to let a file grow.

## Measuring

`npx vite build && node e2e/ui/run.mjs [page...]` opens every page of the large data set at 1440×900 and 390×844 and measures it: nothing sticks out or is cut, text sizes and weights of the scale, marks, titles and buttons of a list in one line, equal rows equally high, contrast, one blue button, and 44 px for a finger on a phone. What only one page needs is in `e2e/ui/areas/`.
