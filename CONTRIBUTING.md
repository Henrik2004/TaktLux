# Contributing to TaktLux

Thank you for helping make **TaktLux** better for DJs, lighting operators, and venues!
**Every contribution is welcome — including brand-new features, ideas, and improvements of any size.**

All contributions are licensed under the **GNU GPL-3.0** (see [LICENSE](./LICENSE)).

---

## Ways to Contribute

You don't need to be a DMX expert or write massive PRs to help — every contribution counts:

- **New Features & Functionality:** New show/movement patterns, Beamer/LED-wall visualizers, audio analysis enhancements, hardware/protocol integrations (DMX, Art-Net, sACN, MIDI, OSC, DJ software bridges), mobile/remote workflow improvements, or editor tools.
- **Fixture Profiles (`fixtures/`):** Real-world DMX profiles for Moving Heads, PARs, LED Bars, Strobos, Blinders, Lasers, or Fog machines.
- **UI / UX & Mobile Improvements:** Accessibility, ergonomics, responsive tweaks, and workflow polish.
- **Bug Fixes & Hardware Testing:** Fixes, compatibility reports, or test results with real USB-DMX adapters, Art-Net/sACN nodes, or controllers.
- **Translations & Documentation:** Improvements to German/English strings (`public/js/i18n.js`), new languages, guides, or README clarity.

---

## Contributing Features & Code

1. **Fork & Branch:** Create a feature or fix branch from `master`.
2. **Keep it Minimal-Dependency & Local-First:** TaktLux runs locally on Node.js (`>= 22.18`) with a modular TypeScript backend (`src/server/*.ts` using `ws` and built-in `node:sqlite`, executed natively without a bundler) and modular browser ES modules (`public/js/` & `public/js/modules/`). Avoid adding unnecessary npm dependencies unless discussed in an issue first.
3. **Add/Update Translations:** When adding visible UI text, add both `de` and `en` keys in `public/js/i18n.js` (the test suite checks key parity automatically).
4. **Run TypeCheck & Verification Suite:** Make sure all checks pass locally before opening your PR:
   ```bash
   npm run typecheck
   npm test
   ```
5. **Open a Pull Request:** Describe what your change does and why it's useful. If you want feedback on a larger feature idea before coding, feel free to open a **Feature Request** issue first!

---

## Adding Fixture Profiles (`fixtures/`)

You can contribute DMX profiles for any real-world fixture in two ways:
1. Build the profile inside TaktLux (**EDITOR → + Eigenes Fixture**), click **Export JSON**, and place the `.json` file inside `fixtures/`.
2. Or export a fixture directly from the [Open Fixture Library](https://open-fixture-library.org/) and test it with **OFL / QLC+ Import**.

### Fixture JSON Format
```json
{
  "id": "brand-model-8ch",
  "manufacturer": "Brand",
  "name": "Model Name (8ch)",
  "category": "head",
  "visualType": 0,
  "channels": [
    { "role": "pan" },
    { "role": "tilt" },
    { "role": "dimmer" },
    { "role": "strobe" },
    { "role": "r" },
    { "role": "g" },
    { "role": "b" },
    { "role": "w" }
  ]
}
```

Supported channel roles:
- Movement & Optics: `pan`, `pan_fine`, `tilt`, `tilt_fine`, `speed`, `zoom`, `focus`, `frost`, `iris`
- Intensity / Shutter: `dimmer`, `dimmer_fine`, `strobe`, `shutter`, `halogen_dim`, `halogen_dim_2`
- Color & Effects: `r`, `g`, `b`, `w`, `amber`, `uv`, `cyan`, `magenta`, `yellow`, `cto`, `color_wheel`, `gobo`, `gobo_rot`, `prism`, `prism_rot`
- Multi-segment / Multi-ring: `seg_r`, `seg_g`, `seg_b`, `seg_w` (with `"segment": 0..7`)
- Multi-FX & Utility: `fx_speed`, `fx_rotation`, `fx_program`, `laser_mode`, `laser_pattern`, `fog`, `control`, `fixed` (with `"value": 0..255`)

---

## Running Checks & Tests
```bash
npm install
npm run typecheck
npm test
```
