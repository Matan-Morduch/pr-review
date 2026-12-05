# Color and attention: research for the PR Review dashboard

Contrast numbers come from a local script. WCAG 2.x is the ratio. APCA Lc is from a simplified 0.0.98G-style formula, so treat it as accurate to about ±2. Negative Lc means light text on a dark background.

## 1. Key findings

**Well-supported**

- **Hue is pre-attentive.** A single item in a distinct hue pops out in under about 250 ms, before focused attention. The effect weakens as more items, or more hues, compete with it. Healey also found that mixing several features (hue plus shape) can interfere with each other. https://www.csc2.ncsu.edu/faculty/healey/PP/index.html , https://www.csc2.ncsu.edu/faculty/healey/download/tvcg.12a.pdf
- **Von Restorff (isolation) effect.** The item that differs is the one people notice and remember. What makes it work is that everything around it looks the same, not that the target is especially loud. Use it with restraint. https://lawsofux.com/von-restorff-effect/ , https://blog.logrocket.com/ux-design/von-restorff-effect-in-ux
- **Urgency should scale with salience. Keep red for "act now".** Atlassian uses the aviation model: the louder the alert, the more urgent the action, and red only for immediate action. False and low-value alerts teach people to ignore real ones. https://www.atlassian.com/incident-management/on-call/alert-fatigue , https://www.ibm.com/think/topics/alert-fatigue , https://www.nngroup.com/videos/alert-fatigue-user-interfaces/
- **Never use color as the only signal (WCAG 1.4.1, Level A).** Pair color with a shape, icon or text. Color coding is fine as long as something else carries the same meaning. https://www.w3.org/WAI/WCAG22/Understanding/use-of-color.html
- **On dark surfaces, use desaturated, lighter tones.** Saturated colors on dark backgrounds "vibrate" and strain the eyes. Material says to desaturate brand colors in dark themes. https://m2.material.io/design/color/dark-theme.html
- **Dark mode is not inverted light mode.** It uses dimmer backgrounds and brighter foregrounds, and custom colors also need an increased-contrast variant. https://developer.apple.com/design/human-interface-guidelines/dark-mode
- **APCA reading targets.** Lc 75 minimum for body text (90 preferred). Lc 60 for other content text. Light-on-dark text also has a ceiling: about Lc 90 for text under 24px, because of halation. https://github.com/Myndex/SAPC-APCA/blob/master/documentation/WhyAPCA.md , https://github.com/Myndex/SAPC-APCA/discussions/111
- **Name colors by meaning, not by hue.** Primer uses accent = blue, success = green, attention = yellow, danger = red, severe = orange, done = purple. Each role has muted and emphasis variants. https://primer.style/foundations/color/overview
- **Calm technology.** Use the smallest possible amount of attention and inform from the periphery. Move something to the center of attention only when action is needed. https://en.wikipedia.org/wiki/Calm_technology , https://www.oreilly.com/content/principles-calm-technology-we-are-not-bad-at-technology-technology-is-bad-at-us
- **Industry direction.** Linear's 2026 refresh aimed for a "calmer, more consistent" interface to help people scan and stay focused. https://linear.app/changelog/2026-03-12-ui-refresh

**Weak or contested (do not design around these)**

- **"Red impairs performance" (Elliot and Maier, color-in-context theory).** Several replications failed, and color standardization in these studies is poor. https://pmc.ncbi.nlm.nih.gov/articles/PMC10480976 , https://f1000research.com/articles/2-247/v1
- **"Red helps detail work, blue helps creativity" (Mehta and Zhu 2009).** This was a single set of lab studies with small samples. Later work found the effect depends on the task. It is fun, but not a basis for UI decisions. https://pubmed.ncbi.nlm.nih.gov/19197022/ , https://pmc.ncbi.nlm.nih.gov/articles/PMC4880552
- **Popular "color psychology"** (for example "blue = trust", "green = calm") is mostly marketing lore. The reliable levers are salience, contrast, consistency and redundancy, not the emotion a hue is supposed to carry.

## 2. Current tokens: measured contrast

On bg #1c1c1e / surface #2c2c2e:

- text #f5f5f7: 15.6 / 12.8, Lc about −100 / −97. This is above the APCA dark-mode ceiling, so there is a halation risk on long reading.
- secondary #aeaeb2: 7.7 / 6.3, Lc −57 / −54. This passes WCAG but is below APCA Lc 60 on surface. Fine for metadata, too dim for anything the user must read.
- accentText #4aa3ff: 6.5 / 5.3, Lc −49 / −47. Use it for links and labels, not for paragraphs.
- accentFill #0071e3: white text on it is 4.70 (passes AA). Against surface it is only 2.97, just under the 3:1 non-text threshold. That is acceptable because the button's label identifies it.
- success #5fd6c4 9.6 / 7.9, warning #ffb340 9.5 / 7.8, merged #cba6ff 8.5 / 6.9, danger #ff8078 7.0 / 5.7. All of these are bright and high-chroma, and nearly equal in salience. That is the core problem: green, amber, red and purple all compete equally.
- Separation between layers: surface vs bg is 1.22, fill vs surface 1.23, inset vs bg 1.08. The steps are very subtle, so the boundaries of borderless cards depend almost entirely on the content inside them.

## 3. Design ideas for this app

1. **One attention color for "needs you".** Anything waiting on the user (review requested, own PR with changes requested, your ticket blocked) gets the accent blue as a 3px left rail plus a filled dot. Nothing else in the list uses blue. Why: Von Restorff and hue pop-out only work when the surrounding items look alike. CSS: `.card[data-needs-you]{box-shadow: inset 3px 0 0 #4aa3ff;}`
2. **Saturation budget.** Full-chroma status colors appear only on items that are actionable now. Passive statuses (CI passing on someone else's PR, queued, waiting on author) use muted variants or plain secondary text. Why: Primer's muted/emphasis split, and alert fatigue.
3. **Keep red for production alerts that are firing, and failures that block you.** CI failing on someone else's PR becomes muted (#b98a86 text with a ✕ glyph), not #ff8078. Why: the aviation model, where red means act now.
4. **Fade finished work.** Merged and closed cards drop to text #aeaeb2, and the merged purple becomes #a59fb8 (6.7 / 5.5 : 1, still readable). Optionally add `opacity:.72` on the card body. Why: done items should sit in the periphery (calm technology).
5. **Redundant shape plus color for every status** (WCAG 1.4.1, color-blind safety): ● open/needs you, ✓ success, ✕ failed, ▲ warning, ⧗ queued/pending, ⇢ or the merge icon for merged. Danger (#ff8078) and success (#5fd6c4) also differ strongly in lightness and blue-green tilt, so they still separate under protanopia, but the glyph is the guarantee.
6. **Lower the text ceiling.** Change primary text to #e5e5ea (13.6 / 11.1, Lc about −90 / −87). That sits right at the APCA dark-mode maximum, which reduces halation over a full day. Keep #f5f5f7 only for headings, at 20px and above.
7. **Two secondary levels.** Readable secondary becomes #c7c7cc (10.1 / 8.3, Lc about −69, clears the Lc 60 target). A new tertiary #98989d (5.9 / 4.9) covers timestamps and IDs. Why: APCA content-text floor, and it gives a hierarchy that does not use color.
8. **Hover and affordance on clickable cards, without underlines.** `.card{transition:background .12s}` `.card:hover{background:#3a3a3c}` `.card:focus-visible{outline:2px solid #4aa3ff;outline-offset:2px}`, plus `cursor:pointer` and a chevron that appears on hover. The hover step (1.23 : 1) is subtle but discoverable. The focus ring has to be strong.
9. **Focus mode (toggle, for example `F`).** Everything that does not need the user dims: `.focus-mode .card:not([data-needs-you]){opacity:.4;filter:saturate(0)}`. The sidebar collapses. Why: a uniform field makes the targets pop out.
10. **Motion as a one-time alarm, never ambient.** A newly firing production alert gets one 600ms pulse of its rail (`@keyframes ping{from{box-shadow:inset 3px 0 0 #ff8078,0 0 0 0 #ff807866}to{box-shadow:inset 3px 0 0 #ff8078,0 0 0 8px #ff807800}}`), then stays static. Respect `prefers-reduced-motion`. Why: motion is strongly pre-attentive, and repeated motion turns into noise.
11. **Neutral count badges.** Sidebar counts use fill #3a3a3c with secondary text. A badge goes accent only when the count includes needs-you items, and danger only for firing alerts. That way the badge color itself tells the user whether to look.
12. **Tinted backgrounds for the single top item.** Only the one most urgent banner (a firing alert, or a merge-queue failure on your PR) gets a tinted surface, for example `background:#3a2422` with a #ff8078 rail. Ordinary cards never get tinted backgrounds.

## 4. Proposed revised tokens

- bg #1c1c1e (unchanged)
- surface #2c2c2e (unchanged)
- surface-hover #3a3a3c (was fill)
- inset #141416 (unchanged)
- fill #3a3a3c (unchanged)
- sidebar #161618 (unchanged)
- text-strong #f5f5f7 (headings of 20px and above only)
- text #e5e5ea (new body default)
- text-secondary #c7c7cc (new, readable meta)
- text-tertiary #98989d (new, timestamps and IDs; replaces most uses of #aeaeb2)
- accent-fill #0071e3 (unchanged; white label 4.7 : 1)
- accent / attention #4aa3ff (the only "needs you" color: rail, dot, links)
- danger #ff8078 (firing alerts and blocking failures only)
- danger-muted #b98a86 (non-blocking failures, used with the ✕ glyph)
- danger-bg #3a2422 (the single top-alert banner)
- warning #ffb340 (actionable warnings only)
- warning-muted #b8a07a (passive warnings)
- success #5fd6c4 (just turned green, while still actionable, for example ready to merge)
- success-muted #8fb3ad (settled or passing, not actionable)
- merged / done #a59fb8 (desaturated from #cba6ff)
- focus-ring #4aa3ff at 2px, offset 2px

The muted values were chosen by eye from the strong hues. Before adopting them, check each one at 4.5 : 1 or higher on surface: #8fb3ad is 6.1 and #a59fb8 is 5.5. #b98a86 and #b8a07a were not computed.
