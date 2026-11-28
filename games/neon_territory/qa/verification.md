# NEON TERRITORY 0.6.0 verification

Date: 2026-11-28 (Asia/Seoul).

- `npm test` (= `node --test tests/*.test.cjs`): 78 tests passed (engine, items, input, persistence, integrated application).
- Local static server, in-app browser: stage art loads; captured ground shows the picture at full brightness, unclaimed ground shows a faint preview, initial safe islands show it slightly dimmed with a mint tint.
- Small capture showed the radial reveal and floating score; restored 55% save on stage 5 rendered the lighthouse picture across the captured half.
- Injected save with an item and all three effects: shield icon on the board, frozen enemies drawn in ice blue, HUD chips for freeze/boost timers and shield.
- Gallery: cleared stage opens full-size with medal, score and time; uncleared stages show as locked.
- Layouts checked at 1280×800, 320×568, 568×320, 390×404: no horizontal overflow; board keeps a minimum 16:10 size on very short portrait screens.
- No console errors.
- Independent review by GPT (two rounds): 7 + 3 findings, all fixed with regression tests; fixes re-verified by GPT in headless Chromium.

Not verified: physical iPhone/Android devices, iOS Safari audio recovery after tab switch, music/sound mix by ear, a full manual clear of all ten stages.
