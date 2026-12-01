# Contributing to TaktLux

Thank you for helping make **TaktLux** better for DJs, lighting operators, and venues!
All contributions are licensed under the **GNU GPL-3.0** (see [LICENSE](./LICENSE)).

## Adding Fixture Profiles (`fixtures/`)
You can contribute DMX profiles for any real-world fixture in two ways:
1. Build the profile inside TaktLux (**DMX → Fixture-Builder**), click **Export JSON**, and place the `.json` file inside `fixtures/`.
2. Or export a fixture directly from the [Open Fixture Library](https://open-fixture-library.org/) and test it with **Import OFL / QLC+**.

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
- Movement: `pan`, `pan_fine`, `tilt`, `tilt_fine`, `speed`
- Intensity / Shutter: `dimmer`, `dimmer_fine`, `strobe`, `halogen_dim`, `halogen_dim_2`
- Color: `r`, `g`, `b`, `w`, `amber`, `uv`, `color_wheel`, `gobo`
- Multi-segment bars: `seg_r`, `seg_g`, `seg_b` (with `"segment": 0..7`)
- Utility: `laser_mode`, `laser_pattern`, `fog`, `fixed` (with `"value": 0..255`)

## Running Tests
```bash
node tests/verify.mjs
```
