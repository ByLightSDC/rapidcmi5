# RapidCMI5 · Brand usage

The [master SVGs](../../assets/brand/identity/) are the editable artwork. The full wordmark already contains the book. Use one combined wordmark in a header or one symbol in a collapsed rail.

| Surface             | Symbol                                               | Complete wordmark                                                    |
| ------------------- | ---------------------------------------------------- | -------------------------------------------------------------------- |
| Light               | [Eggplant](../../assets/brand/identity/mark.svg)     | [Eggplant and Dark Purple](../../assets/brand/identity/wordmark.svg) |
| Dark                | [Icy Blue](../../assets/brand/identity/mark-ice.svg) | [Icy Blue and white](../../assets/brand/identity/wordmark-dark.svg)  |
| Single ink on light | [Black](../../assets/brand/identity/mark-black.svg)  | [Black](../../assets/brand/identity/wordmark-black.svg)              |
| Single ink on dark  | [White](../../assets/brand/identity/mark-white.svg)  | [White](../../assets/brand/identity/wordmark-white.svg)              |

Choose the variant for its immediate background. Match the book symbol to the primary action. In an embedded tool tab use [the inline mark](../../assets/brand/identity/mark-current.svg) with the active tab’s color. Keep the original product name visible or accessible.

RapidCMI5 is an open-source course authoring product for course creators and technical training teams. The visual system should make course creation approachable while keeping source files and developer tools easy to reach.

## Name and voice

Write the product name as **RapidCMI5**. Write the standard as **cmi5** in product copy. Keep established code identifiers, filenames and command names unchanged.

The website headline is **Build a cmi5 course. Keep the source.** Use the descriptor **Open-source cmi5 course creation.** Keep it out of compact navigation. Use direct action labels such as New project, Open project, Preview and Export cmi5.

Describe the actual outcome. Saved locally, committed and pushed are distinct states. Use Export for generating a package file. Use Publish when sending content to an explicitly named destination.

## The master mark

The approved symbol is **H**, the RapidCMI5 book mark. It has an open lightning bolt, two page bands, and a slightly deeper angular left-spine indentation. Use the provided filled paths. Preserve the curves, gaps, proportions and orientation at every size.

Use Eggplant on light surfaces and Icy Blue on dark surfaces. The black and white vectors support monochrome reproduction. The currentColor mark supports inline SVG integration. All versions use one geometry.

The wordmark uses outlined Manrope 600. Use the supplied outline to preserve letter spacing. Native Manrope text remains appropriate for headings and product mentions. Retain the letter paths' nonzero fill rule when converting to PDF. Retain the symbol's even-odd fill rule. Applying even-odd filling to the lettering creates holes at overlapping strokes.

## Size and clear space

These are the defaults.

| Placement                       | Default                                                                 |
| ------------------------------- | ----------------------------------------------------------------------- |
| Collapsed navigation mark       | 32 × 32 px artboard                                                     |
| Application header wordmark     | 36 px high, approximately 143 px wide                                   |
| Standard standalone UI mark     | 24 px or larger                                                         |
| Browser favicon                 | Supplied 16, 32, 48 and 64 px exports using the same master             |
| Exterior clear space            | At least one quarter of the displayed mark artboard height on each side |
| Standalone wordmark clear space | At least one quarter of its displayed artboard height on each side      |

Keep aspect ratios intact. The SVG viewBox already includes the master artwork placement. Use the same box and size for light and dark versions. At very small sizes, check actual rendering on a light and dark browser bar.

Use the wordmark at its supplied ratio. Avoid retyping it with guessed spacing, moving the bolt, joining the page bands, adding a C, tilting the mark or scaling one axis independently.

## Interface

Use Manrope 600 headings and Inter 400, 500 and 600 for the interface. Load the [local stylesheet](../../assets/brand/fonts/fonts.css) once per renderer, package the four WOFF2 files and retain [the licenses](../../assets/brand/fonts/README.md). Use 8 px control corners and 12 px panel corners. Start with 20 px panel padding and 24 px page padding. Respect reduced motion. Prefer subtle shadows and short functional transitions.

## Plum & Ice

Use tokens by role. The standalone theme follows the device until the author chooses light or dark. Preserve the saved setting between visits.

| Role                     | Light   | Dark    |
| ------------------------ | ------- | ------- |
| Symbol and main action   | #240E29 | #BDE6EB |
| Action text              | #FFFFFF | #120715 |
| Wordmark letters         | #120715 | #FFFFFF |
| Writing canvas           | #FFFFFF | #110B12 |
| Header, rail and toolbar | #FFFFFF | #161118 |
| Course outline           | #F8F6F3 | #161118 |
| Inset field              | #FFFFFF | #130E15 |
| Heading                  | #240E29 | #F6F5F7 |
| Body text                | #413647 | #DFDEE1 |
| Supporting text          | #685D6B | #BCBAC1 |
| Link and focus           | #165F6C | #BDE6EB |
| Selection fill           | #CEEBEE | #31333A |
| Divider                  | #E4DFE3 | #2D292F |

The dark canvas and navigation use a 50% sRGB mix of the brand’s Dark Purple (#120715) with #0F0F0F and #1A1A1A respectively. Use the resolved values above for consistent rendering. Icy Blue is RGB 189, 230, 235, which is #BDE6EB. This is the canonical digital value for RapidCMI5.

Use the host’s appearance only inside an explicitly embedded editor. Restore the standalone theme on detach. Keep student content, organization branding, code themes, media, published packages and instructor documents independent of the editor theme.

## Controls and status

Use green for a confirmed success, amber for recoverable input or work that needs attention, red for failures or destructive actions and neutral gray for idle states. Explain the state in text and give the next action. Color alone cannot carry a result.

Use Lucide outlines at 20 px with a 40 px target, 44 px for touch. Give icon controls names and keyboard focus. Use the supplied [sparkle](../../assets/brand/ui/sparkles.svg) for the AI chat. Keep code brackets for source inside Project Files.

## Integrating the assets

- **Header and rail.** Preserve the public exports in `packages/ui/src/lib/apps/RapidCmi5Icon.tsx` and `RapidCmi5Title.tsx`. Inspect `AppHeader.tsx`, `UserInfoBox.tsx` and the player's `BuildInfoButton.tsx`. Choose the correct artwork for the visible background. Keep a separate icon and text pair only where an existing API needs it.
- **Shared resources.** Wire the SVGs and [fonts](../../assets/brand/fonts/) into the consuming builds. A root assets folder is not served automatically. Keep fonts used by existing courses. Check offline desktop loads and nested course URLs. The project README can reference `assets/brand/identity/wordmark.svg` with a matching `wordmark-dark.svg` dark-mode source.
- **Browser tabs.** Keep `apps/rapid-cmi5-electron-frontend/src/favicon.ico` and `apps/cc-cmi5-player/src/favicon.ico` at their current paths. The export builder (`packages/common/src/lib/courseBuilders/generateAuConfigs.ts`) includes the player icon in course output. Verify a deployed override and a default launch. Retain the player's existing icon link so its runtime can override it.
- **Website.** Use the flat [adaptive favicon](../../assets/brand/web/favicon.svg), website PNGs and the authoring ICO as fallback. Review public paths and any existing manifest before integrating [the web files](../../assets/brand/web/).
- **Desktop.** Keep `icon.ico`, `icon.icns` and `icon.png` under `apps/rapid-cmi5-electron/src/assets/`. Use [square plum](../../assets/brand/identity/plum-square.svg) when a platform masks the artwork, [rounded plum](../../assets/brand/identity/plum-tile.svg) for a finished tile. Check packaged targets on supported systems.

When replacing the artwork, update the masters and regenerate the affected platform copies in the same pull request. Retain file names and compare actual sizes on both themes. Keep screenshots and design iterations in the team’s design archive.
