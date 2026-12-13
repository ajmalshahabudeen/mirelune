# `packages/ui` (`@workspace/ui`) Documentation

Shared React Aria + Tailwind CSS v4 + shadcn-based UI component library consumed across Mirelune apps (`admin`, `web`, `mirelune-desktop`).

## Package Structure & Exports (`package.json`)

- `@workspace/ui/globals.css` -> `src/styles/globals.css`: Tailwind CSS v4 entrypoint importing `tw-animate-css` and `shadcn/tailwind.css`, configuring OKLCH `:root` / `.dark` semantic design tokens and scanning `../../../apps/**/*.{ts,tsx}` for utility classes.
- `@workspace/ui/components/*` -> `src/components/*.tsx`: UI primitives built on `react-aria-components` (`^1.23.0`), `@phosphor-icons/react`, and Tailwind v4 variants (`data-selected`, `data-disabled`, `data-focus-visible`, `data-orientation`).
- `@workspace/ui/hooks/*` -> `src/hooks/*.ts`: `use-mobile.ts` (responsive viewport breakpoint helper) and `use-highlighted-code.ts` (Shiki syntax highlighting hook used by `code-block.tsx`).
- `@workspace/ui/lib/*` -> `src/lib/*.ts`: `utils.ts` (`cn` helper combining `clsx` + `tailwind-merge`) and `highlighter.tsx`.

## Components (`src/components/`)

- Layout & Navigation: `accordion.tsx`, `breadcrumb.tsx`, `card.tsx` (grid-based `CardHeader` with `CardTitle`, `CardDescription`, and `CardAction` aligned to `col-start-2`), `collapsible.tsx`, `resizable.tsx`, `scroll-area.tsx`, `separator.tsx`, `sidebar.tsx`, `tabs.tsx`.
- Inputs, Forms & Controls: `button.tsx` (`Button`, `LinkButton`, `buttonVariants`), `button-group.tsx`, `calendar.tsx`, `checkbox.tsx`, `combobox.tsx`, `field.tsx` (`FieldSet`, `FieldGroup`, `Field`, `FieldLabel`, `FieldContent`, `FieldTitle`, `FieldDescription`, `FieldError`, `FieldSeparator`), `input.tsx`, `input-group.tsx`, `input-otp.tsx`, `label.tsx`, `native-select.tsx`, `radio-group.tsx`, `select.tsx`, `slider.tsx`, `switch.tsx`, `textarea.tsx`, `toggle.tsx`, `toggle-group.tsx`.
- Overlays & Menus: `alert-dialog.tsx`, `context-menu.tsx`, `dialog.tsx`, `drawer.tsx`, `dropdown-menu.tsx`, `hover-card.tsx`, `popover.tsx`, `sheet.tsx`, `tooltip.tsx`.
- Feedback, Data & Chat/Rich Surfaces: `alert.tsx`, `aspect-ratio.tsx`, `attachment.tsx`, `avatar.tsx`, `badge.tsx`, `bubble.tsx`, `carousel.tsx`, `chart.tsx`, `code-block.tsx`, `command.tsx`, `empty.tsx`, `item.tsx`, `kbd.tsx`, `marker.tsx`, `message.tsx`, `message-scroller.tsx`, `pagination.tsx`, `progress.tsx`, `questionnaire.tsx`, `skeleton.tsx`, `sonner.tsx`, `spinner.tsx`, `table.tsx`, `trace.tsx`.

## Recent Updates & Component Conventions

- `src/components/tabs.tsx`: Updated `TabsList` with `max-w-full overflow-x-auto no-scrollbar` to prevent horizontal overflow on narrow screens, and updated `TabsTrigger` to remove `!important` from `border-transparent`, add `cursor-pointer` + `data-selected:shadow-xs`, and improve active-tab dark contrast (`dark:data-selected:border-border dark:data-selected:bg-background`).
- `src/components/switch.tsx` + `src/components/field.tsx`: `Switch` renders a fixed `44x20px` pill (`data-[size=default]:h-5 data-[size=default]:w-11`); consumers should always pass descriptive text via adjacent `Field` / `FieldLabel` / `FieldTitle` / `FieldDescription` rows rather than nesting label children inside `<Switch>`.
