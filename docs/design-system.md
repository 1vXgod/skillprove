# Design system

Web and mobile share one set of design tokens and one set of translations. Components are built separately for each platform, because React Native and the browser need different primitives.

## Where things live

| What | Where |
|---|---|
| Colours, type, spacing, radius, shadows, sizes, motion | `packages/shared/src/design/tokens.ts` |
| CSS variables and `.type-*` classes generated from the tokens | `packages/shared/src/design/css.ts`, injected by `apps/web/src/app/layout.tsx` |
| Tailwind names for the variables | `apps/web/src/app/globals.css` (names only, no values) |
| Albanian and English messages | `packages/shared/src/i18n/messages/` |
| Translator and Kosovo formatting | `packages/shared/src/i18n/index.ts` |
| Web components | `apps/web/src/components/ui/` |
| Web shell | `apps/web/src/components/shell/` |
| Mobile components | `apps/mobile/src/components/ui/` |
| Mobile shell and preferences | `apps/mobile/src/components/shell/`, `apps/mobile/src/theme/` |

## Rules

- **Never put a colour, size or font value in a component.** Use a token: a Tailwind class such as `bg-primary` or `type-h3` on web, or `useTheme().colors` and `textStyle()` on mobile. If no token fits, add one to `tokens.ts`.
- **Text pairs must pass WCAG AA.** `tokens.test.ts` checks every pair used for text in both themes. Add a pair there when you introduce one.
- **Every visible string comes from the messages.** Add the key to `en.ts` first, then `sq.ts`; the build fails if Albanian is missing a key. Do not translate "SkillProve", product names or user content.
- **Albanian is the default.** Dates use the Europe/Belgrade time zone, money is EUR, phone numbers are formatted as +383.
- **Motion is short and optional.** Both platforms skip it when the user prefers reduced motion.

## Theme and language

| | Web | Mobile |
|---|---|---|
| Options | Light, dark, system | Light, dark, system |
| Stored in | Cookies `sp-theme`, `sp-locale` | `expo-secure-store` |
| First render | Server reads the cookies, so there is no flash; "system" uses a CSS media query | Waits a few milliseconds for storage before the first screen |
| Change it | Header menus | Header language toggle, Preferences screen |

## Showcase

- **Web:** `/design-system`. On in development. In a production build it returns 404 unless the server runs with `SKILLPROVE_DESIGN_SYSTEM=enabled`, which only the browser tests set. It is also excluded from search engines.
- **Mobile:** the Profile tab → Settings (gear) → Design system, in development builds only. A production build redirects it home.

## Components

| Web | Mobile |
|---|---|
| Button, IconButton, Input, PasswordInput, Textarea, Select, Checkbox, Radio, RadioGroup, Switch, Label, Separator, Card, Badge, Avatar, Tooltip, DropdownMenu, Dialog, AlertDialog, Tabs, Skeleton, Spinner, Progress, Alert, EmptyState, Breadcrumb, Pagination | Button, IconButton, Input, PasswordInput, Textarea, Select, Checkbox, RadioGroup, Switch, Card, Badge, Avatar, Modal, Tabs, Skeleton, Spinner, Progress, Alert, EmptyState, Separator, AppText, LiquidGlass |

Web dialogs use the native `<dialog>` element, which traps focus, makes the page inert and closes on Escape. Menus and tabs follow the WAI-ARIA keyboard patterns. Mobile controls keep a 44-point touch target and report their role and state to screen readers.

Mobile has no tooltip, dropdown menu, breadcrumb or pagination, which have no good touch equivalent yet.

## Liquid Glass (iOS)

Since iOS 26, iOS draws its bars and controls in "Liquid Glass". The mobile app uses it only where iOS supports it; Android and older iPhones keep the solid look.

| Where | iOS 26 and later | Android and older iOS |
|---|---|---|
| Tab bar | iOS's own tab bar (`expo-router/native-tabs`): glass, system font, SF Symbols | The app's tab bar (`expo-router/js-tabs`), same tabs |
| Content: cards, forms, lists | Solid, never glass | Solid |

- **`LiquidGlass`** (`apps/mobile/src/components/ui/liquid-glass.tsx`) wraps `expo-glass-effect`, in the app's theme. It offers regular glass only: on the iPhone, clear glass mixed with the text behind it and tinted glass made text hard to read. Never fade it, or anything around it, with `opacity` below 1 (Apple's advice; at low opacity the glass stops rendering); animate `glassEffectStyle` instead. It is not `Card variant="glass"`, which is a translucent card drawn from tokens.
- **When it is glass:** `glassMode` (`apps/mobile/src/lib/glass.ts`, unit-tested for every combination) gives glass only on iOS with Liquid Glass and its API (`isLiquidGlassAvailable`, `isGlassEffectAPIAvailable`), with "Reduce Transparency" and "Increase Contrast" both off. With "Reduce Transparency" it is the solid card surface; with "Increase Contrast", that surface with a `mutedForeground` border. Both settings are followed while the app runs. iOS makes its own tab bar solid with "Reduce Transparency".
- **Theme:** the app's light, dark or system choice is passed to iOS with `Appearance.setColorScheme`, so the tab bar, glass, keyboard and alerts follow the app, not the phone. Android is left as it was.
- **Tabs:** at most five (iOS turns a sixth into "More"): Home, Jobs, Skills, Profile, and Company for members (Milestone 11a). Skills holds the Skill Passport and the assessments to take as two views; the old `/skill-passport` and `/take` addresses redirect there. Settings opens from Profile's gear. The list is decided once from `/me` at launch, because native tabs rebuild when a tab is shown or hidden; after that it changes only when the user joins or leaves a company.
- **Contrast:** glass has no fixed background, so `tokens.test.ts` cannot check text on it. The solid fallbacks use tested token pairs; text on glass is checked by eye on an iPhone.
- Checked by hand on an iPhone (iOS 27, Expo Go). Android not verified.

### Known limitation: the tab bar does not shrink on scroll

Standard iOS apps can shrink the tab bar while scrolling down. SkillProve's stays full size (`minimizeBehavior="never"`): we could not make it shrink in Expo Go.

- iOS shrinks the bar only when it knows which scroll view to watch. react-native-screens 4.30, the version in Expo SDK 58, tells it only through its experimental `ScrollViewMarker`, whose native part is included only in builds made with `RNS_GAMMA_ENABLED=1`. Expo Go does not include it: on the iPhone the marker showed "Unimplemented component".
- Without the marker, iOS has to find the scroll view itself, and in our tests on an iPhone (Expo Go, 2026-11-30) the bar never shrank: not for a tab whose whole content was a bare `ScrollView`, not for the app's own screens (also with the scroll view placed first), and not for an exact copy of an earlier demo in which the bar had been seen to shrink, whether opened on top of the app's tabs or in their place, with or without the tab bar's tint colour. Why that early demo shrank is not known.
- Tapping the tab you are on does not scroll back to the top either (checked the same day).
- **What would fix it:** a development build (EAS, or Xcode on a Mac) made with `RNS_GAMMA_ENABLED=1`, with each tab's scroll view wrapped in `ScrollViewMarker`. One report in react-native-screens issue #4145 says the marker takes effect only from a tab's second appearance, so it would need testing. Not planned while the app is tested in Expo Go.
