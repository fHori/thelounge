# Shared CSS primitives

`client/css/primitives.css` defines the shared design tokens, card/section layout, form-row layout, and button variants used across settings and network forms.

## Design tokens

All semantic colour tokens derive from the active theme variables in `client/css/style.css`, so existing themes work without changes.

### Spacing and radius

| Variable        | Default | Used for                     |
| --------------- | ------- | ---------------------------- |
| `--space-1`     | `4px`   | Tight gaps and small padding |
| `--space-2`     | `8px`   | Button and control gaps      |
| `--space-3`     | `12px`  | Row padding and grid gaps    |
| `--space-4`     | `16px`  | Card horizontal padding      |
| `--space-5`     | `24px`  | Row column gap, page margins |
| `--space-6`     | `32px`  | Swatch and search heights    |
| `--radius-sm`   | `4px`   | Keycaps, inline code         |
| `--radius-md`   | `6px`   | Search inputs, nav items     |
| `--radius-lg`   | `8px`   | Cards, theme tiles, swatches |
| `--radius-pill` | `999px` | Pill badges                  |

`--border-radius` in `client/css/style.css` stays untouched for chat and theme compatibility.

### Semantic colours and aliases

| Variable                   | Default                                                               | Legacy alias             |
| -------------------------- | --------------------------------------------------------------------- | ------------------------ |
| `--ui-text-muted`          | `var(--body-color-muted)`                                             | —                        |
| `--ui-accent`              | `var(--accent-color)`                                                 | —                        |
| `--ui-danger`              | `var(--error-color)`                                                  | —                        |
| `--ui-border`              | `color-mix(in srgb, var(--body-color) 10%, var(--window-bg-color))`   | `--settings-line`        |
| `--ui-surface-soft`        | `color-mix(in srgb, var(--body-color) 4%, var(--window-bg-color))`    | `--settings-soft`        |
| `--ui-surface-active`      | `color-mix(in srgb, var(--button-color) 18%, var(--window-bg-color))` | `--settings-active`      |
| `--ui-surface-active-text` | `color-mix(in srgb, var(--button-color) 45%, var(--body-color))`      | `--settings-active-text` |

Legacy `--settings-*` variables remain wired to `--ui-*`, and core rules read `--settings-*`, so overriding either set applies.

## Layout and form primitives

| Class                 | Role                                   | Compatibility aliases                                               |
| --------------------- | -------------------------------------- | ------------------------------------------------------------------- |
| `.ui-section`         | Section wrapper with bottom margin     | `.setting-section`, `#connect .network-form > section`              |
| `.ui-section-title`   | Section heading                        | `.setting-section-title`, `#connect .network-form section > h2, h3` |
| `.ui-card`            | Bordered card with row dividers        | `.setting-section-body`                                             |
| `.ui-row`             | Flex row for a setting or form control | `.setting-row`, `#connect .network-form .connect-row`               |
| `.ui-row-text`        | Expanding label/description container  | `.setting-row-text`                                                 |
| `.ui-row-label`       | Primary row label                      | `.setting-row-label`, `.connect-row-label`                          |
| `.ui-row-description` | Secondary muted line under the label   | `.setting-row-description`                                          |
| `.ui-row-value`       | Right-aligned read-only value          | `.connect-row-value`                                                |
| `.ui-row-meta`        | Inline muted metadata beside a label   | `.connect-row-meta`                                                 |
| `.ui-row-actions`     | Wrapping action button group           | `.tracker-row-btns`                                                 |

## Buttons

| Class         | Role                                               |
| ------------- | -------------------------------------------------- |
| `.btn`        | Primary outline button using `--button-color`      |
| `.btn-small`  | Compact button padding for rows and actions        |
| `.btn-sm`     | Small 1px-bordered button variant                  |
| `.btn-go`     | Button that opens another screen (`\f054` chevron) |
| `.btn-danger` | Destructive action button using `--ui-danger`      |
