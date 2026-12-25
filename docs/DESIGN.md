# Design system

This guide describes the existing visual conventions in `frontend/src/styles.css` and the current EV
components. It is a reference for adding UI that looks like the rest of the application.

## Landing page

The landing page uses the warm paper background, dark ink, and deep-green accents. Keep the hero
compact, put real product screenshots in simple bordered frames, and use restrained typography and
spacing instead of decorative gradients or repeated icon cards. Feature sections should explain
actual map and planner behavior, with responsive image/text alternation and visible focus rings.

## Palette and type

The design tokens are defined in OKLCH in `frontend/src/styles.css` and exposed as Tailwind color utilities.
The main light palette is warm off-white paper, white cards, dark green text, and a deep green
primary.

| Token                  | Light value                  | Use                                        |
| ---------------------- | ---------------------------- | ------------------------------------------ |
| `background` / `paper` | `oklch(0.9728 0.0054 95.1)`  | Warm page background.                      |
| `foreground`           | `oklch(0.2264 0.0073 145.3)` | Main dark text.                            |
| `card` / `popover`     | `oklch(1 0 0)`               | Opaque surfaces for cards and floating UI. |
| `primary`              | `oklch(0.3815 0.0598 170.3)` | Deep green primary actions and accents.    |
| `secondary` / `muted`  | `oklch(0.9437 0.0086 84.6)`  | Warm, subtle surface fills.                |
| `muted-foreground`     | `oklch(0.4913 0.0140 145.4)` | Supporting text.                           |
| `accent`               | `oklch(0.6480 0.1580 48)`    | Warm orange accent.                        |
| `destructive`          | `oklch(0.5003 0.1821 29.5)`  | Destructive/error actions.                 |

The stylesheet also defines corresponding `.dark` values, but the root route does not apply the
`.dark` class or provide a theme toggle; normal pages use the light values. Keep using the semantic
tokens rather than hard-coding colors.

The status tokens are:

| Status          | Light token                  | Dark token             | Usage                                             |
| --------------- | ---------------------------- | ---------------------- | ------------------------------------------------- |
| Available       | `oklch(0.5285 0.1061 154.6)` | `oklch(0.75 0.18 145)` | Green marker ring, legend dot, and safe state.    |
| Charging        | `oklch(0.555 0.1144 82)`     | `oklch(0.78 0.17 65)`  | Amber marker ring, legend dot, and caution state. |
| Fault / Offline | `oklch(0.5489 0.1743 30.2)`  | `oklch(0.68 0.22 27)`  | Red marker ring, legend dot, and high-risk state. |

Approximate WCAG contrast ratios for the full-strength status tokens against the solid card token
are 5.05:1 (Available), 4.81:1 (Charging), and 5.31:1 (Fault/Offline) in light mode; in the
defined dark palette they are 8.56:1, 8.56:1, and 5.44:1. These are token-to-card comparisons,
not a full audit of every translucent tint or map background. The interface also labels statuses
in text and uses icons for planner safety states, so color is not the only signal.

The fonts are loaded in the root route:

- **Space Grotesk** (`font-display`) for the display face and default body font.
- **Inter** (`font-sans`) for most controls, labels, and supporting copy.
- **JetBrains Mono** (`font-mono`) for coordinates, marker initials, and map labels.

## Spacing and shape

Spacing uses Tailwind's standard utility scale, whose base step is 0.25 rem (4 px). Components
commonly use `gap-2` to `gap-4`, `p-3` to `p-6`, and `space-y-4` for forms. Prefer these utilities
over one-off spacing values.

The base radius is `0.75rem`. The CSS maps it to Tailwind radius steps: `sm` is base minus 4 px,
`md` base minus 2 px, `lg` the base, and `xl` through `4xl` add 4 px per step. Existing components
also use `rounded-xl` and `rounded-2xl`; pills use `rounded-full`. The `glass` and `glass-sm`
utilities use 0.9 rem and 0.6 rem radii respectively. The older `brutal` utilities intentionally
use a square corner and hard offset shadow; they remain in use on legacy planner UI.

## Component patterns

- **Cards:** the shared `Card` has a border, card surface, `rounded-xl`, and a shadow. Feature and
  planner cards use similar surface/border/shadow combinations with responsive padding.
- **Buttons:** the shared button component provides default, destructive, outline, secondary,
  ghost, and link variants plus default, small, large, and icon sizes. Use it when its variant fits;
  otherwise match the local route's existing button pattern.
- **Badges:** shared badges use a compact bordered label with default, secondary, destructive, and
  outline variants. Station amenity tags use small bordered chips and prefix the value with
  `Onsite`, `Nearby`, or `Inferred`.
- **Dialogs:** station details use the Radix dialog pattern with an overlay, centered content,
  heading and description, a compact data list, and a vertically stacked action area. Keep
  important details readable and allow long addresses to wrap.
- **Floating surfaces:** `.glass` and `.glass-sm` provide solid, bordered surfaces with subtle
  shadows. The filter bar, station search, detail modal, and popovers use these surfaces rather
  than translucent text over map tiles.
- **Forms:** labels use uppercase, small, semibold Inter; controls use rounded borders and visible
  focus rings. Forms use consistent vertical gaps and full-width primary submit buttons.
- **Status messaging:** pair status colors with text; planner safety messages also use check,
  warning, or shield icons. The map legend names each color.

## Mobile behavior

The app's `useIsMobile` hook treats widths below 768 px as mobile. Tailwind responsive styles use
the default `sm`, `md`, and `lg` breakpoints:

- Below `md`, the trip planner stacks its form, results, and map vertically. After planning, the
  form collapses to a route summary with an **Edit** button, and the audit sections use native
  collapsed `<details>` elements.
- At `md`, the planner changes to a side-by-side form/results and map layout and constrains the
  left column's width and overflow.
- The header and landing hero compact their padding and text at small widths. Feature cards use
  two columns by default, three at `sm`, and five at `lg`.
- The base stylesheet hides horizontal overflow on the document and body; individual layouts
  should still fit their viewport rather than relying on clipping.

## Do and don't

**Do**

- Reuse semantic color, font, radius, and spacing tokens.
- Use a solid card/popover surface for controls that sit above a map.
- Include visible labels and focus treatment for interactive controls.
- Pair each status color with a status word, and use the existing status vocabulary.
- Check both the sub-768 px mobile layout and the `md` desktop layout when changing a page.

**Don't**

- Add a new raw color, font, shadow, or radius when an existing token or utility fits.
- Communicate availability, risk, or errors using color alone.
- Put small text directly over map tiles without an opaque readable surface.
- Add horizontal overflow to make a desktop layout fit a phone.
- Remove the square-corner `brutal` treatment from an existing legacy planner element without
  updating that section consistently.
