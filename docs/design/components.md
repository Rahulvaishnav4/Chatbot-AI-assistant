# Design system — VICTUS

Tokens: `tokens.json` · `src/tokens.css` (semantic CSS variables, dark theme only by design).
Craft direction (craft-frontend skill): dense engineering, calm; monospace telemetry joined by hairlines;
one accent (signal cyan) marking the live core state and primary action only; 150–250ms ease-out motion;
`prefers-reduced-motion` honoured; desktop 1440px and mobile 390px both first-class.

## Button
- variants: primary (accent), secondary (glass), ghost, danger, icon
- sizes: sm 32px, md 40px, lg 48px, icon 40px
- states: default, hover (hover-capable pointers only), focus-visible ring 2px `color.focus`, pressed, disabled, loading, error
- tokens: bg=color.accent / color.surface-raised, fg=color.text, radius=radius.md
- a11y: real `<button>`, aria-label on icon-only, focus trap in dialogs, Esc closes

## Input / Select / Textarea
- states: default, hover, focus, disabled, loading, error (aria-describedby error text)
- a11y: `<label>` always present, 3:1 border contrast, visible focus ring

## Glass panel
- surface: `color.surface` at 72% + backdrop blur, border `color.border`, radius lg/xl
- nested radius rule (better-ui): outer radius = inner + padding where surfaces nest evenly

## Badge / status dot
- recording = rose dot + pulse; thinking/responding = accent; error = danger; idle = muted

## Dialog (confirm delete)
- role=alertdialog, focus moves to Cancel, Esc cancels, overscroll contained

All components use semantic tokens only — no raw palette values at call sites.
