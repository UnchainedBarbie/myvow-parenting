# MyVow design system

This document is the visual standard for MyVow Parenting. New Settings work, and future application screens, should reuse these tokens and components instead of introducing one-off sizes, colors, or layouts.

Do not restyle unrelated pages unless a later task asks for that work. When a page is updated, bring it onto this standard.

## Fonts and colors

- Headings: Playfair Display (`font-heading`)
- Body: DM Sans (`font-body`)
- Text: `#2D3436`
- Supporting text: `#5C6568`
- Accent / actions: `#5B7A52` and `#7B9E87`
- Borders and dividers: `#E8E4DC`
- Page background: `#FAF8F5`
- Ready status: background `#EEF2E9`, text `#5B7A52`
- Warning status: background `#FDF2F2`, text `#A85C5C`
- Neutral status: background `#F0EDE8`, text `#5C6568`
- Error text: `#C3442D`

Keep contrast readable. Do not use 11px or 12px text for field labels or descriptions.

## Typography

| Element | Size | Weight |
| --- | --- | --- |
| Page title | 24px | Semibold |
| Section heading | 20px | Semibold |
| Subsection heading | 16px | Semibold |
| Field label | 14px | Medium |
| Field value | 14px | Regular |
| Supporting description | 13px | Regular |
| Action button | 13–14px | Medium |

Family member names use the 16px semibold subsection size so people remain easy to scan.

## Spacing and layout

- Settings content uses a maximum width of about 760px beside the desktop navigation.
- Align every section to the same left edge.
- Ordinary settings use aligned label/value rows: a 11.5rem label column on desktop, stacked on smaller screens.
- Keep consistent gaps between rows, subsections, and major sections.
- Separate major subsections with a subtle `#E8E4DC` divider and 24–32px of vertical space.
- Subsection headings stay 16px semibold and may include a subtle sage-green icon.
- Avoid oversized cards, extra borders, and large empty regions.
- Place Edit or Manage beside the setting it controls.

Family member lists and plan comparisons may use specialized layouts, but they must keep this typography, spacing, and color system.

## Buttons

Shared Settings actions use:

- Height 32px (`h-8`)
- Horizontal padding 12px
- Fully rounded corners
- 14px medium text

Variants:

- Outline: white background, `#E8E4DC` border
- Primary: `#7B9E87` background, white text
- Danger: `#C97B7B` border, `#A85C5C` text

## Settings rows

Use a label/value row for ordinary settings:

- Label on the left, 14px medium
- Value on the right, 14px regular
- Optional contextual action beside the value
- Optional 13px supporting description under the value
- Optional information icon immediately beside the label when extra context is needed

Communication Channels Connection is the reference implementation.

## Contextual Settings explanations

Use `SettingsInfo` for lengthy explanations, technical details, and secondary context. The control is a subtle circled information icon placed immediately beside the relevant field label or subsection heading.

The explanation opens on hover, click, tap, or keyboard focus, and closes with Escape or an outside click. Keep the icon keyboard-accessible and usable on mobile.

Keep a concise description visible when a person needs it to understand the setting. Keep safety warnings, errors, active statuses, consent requirements, and consequential action confirmations visible. Do not add an information icon to every field.

## Explicit Settings saving

Explicit saving is the universal standard for editable Settings. Changes stay local until the person chooses Save Changes. This applies to Account, Family, Communication, Sage, Parenting Schedule, Notifications, and Subscription.

- Use the shared `SettingsSaveBar` from `components/settings/settings-save.tsx`.
- Show Save Changes and Discard whenever unsaved changes exist.
- Place the bar at the top of the Settings content column on desktop and mobile, using the same typography and button styles as other Settings actions.
- Disable Save Changes when there are no changes or validation fails.
- Save related fields together in one validated request wherever possible.
- Keep unsaved changes when switching Settings tabs.
- Warn before leaving Settings with unsaved changes.
- Prevent overlapping save requests.
- Show a concise confirmation only after persistence is confirmed.
- Keep unsaved edits if saving fails, and allow the person to retry.
- Discard restores the last successfully saved values.

Actions that already require an explicit button or confirmation stay independent of the save bar. Examples include connecting or disconnecting Gmail, activating a communication channel, starting or ending a break, sending invitations, deleting records, changing a password, and managing a subscription. Editable forms inside those workflows still require explicit submission. Do not save Settings automatically.

Communication hours save the enabled status, start time, and end time together. Identify an overnight window before saving. Opening, editing, or closing a time picker updates local draft state only. Closing the picker does not save the setting or release deferred notifications. Discard restores the last saved window without releasing notifications. Failed saves leave deferred notifications unchanged.

## Reusable Settings components

Defined in `components/settings/settings-ui.tsx`:

- `SettingsSaveBar` — shared Save Changes and Discard bar for unsaved Settings edits
- `SettingsNav` — vertical desktop tabs and a compact mobile section selector
- `SettingsInfo` — subtle circled information icon for hover, click, tap, and keyboard explanations
- `SettingsSubsection` — subsection heading, optional sage-green icon, optional information icon, and optional action
- `SettingsSubsectionStack` — stacked subsections with a horizontal divider and 28px spacing
- `SettingsRow` — aligned label/value row, with an optional information icon beside the label
- `SettingsEditableRow` — label/value row with an Edit or Manage action
- `SettingsStatus` — status indicator
- `SettingsActionButton` — contextual action button
- `SettingsTabs` — primary horizontal Settings tabs, such as Communication Channels and Preferences
- `SettingsSegmentedControl` — subtle secondary selector, such as MyVow, Email, and Civil Communicator
- `FamilyMemberRow` — avatar, name, supporting description, and Manage
- `SettingsField`, `SettingsInput`, `SettingsSelect`, `SettingsCheckbox` — form fields
- `SettingsDivider` — section divider

Settings sections should use these components wherever they apply.

## Settings organization

Settings uses vertical tabs on desktop and a compact selector on smaller screens. Only the selected section is shown. The selected tab is stored in the URL so refresh and direct links reopen the same section.

Primary tabs appear in this order:

1. Account
2. Family
3. Communication
4. Sage
5. Parenting Schedule
6. Notifications
7. Subscription

Communication uses primary horizontal tabs for Channels and Preferences. Channels then uses a segmented control for MyVow, Email, and Civil Communicator, with about 24px of space above and below that selector. The selected channel tab identifies the channel, so the content starts with the connection description and status rather than a repeated channel heading. Preferences are organized into Receiving communications, Sending communications, and Taking a break. Sage holds private parenting relationship, personal goals, and personal coaching preferences. Parenting Schedule includes Parenting Time, School Calendars, and Holidays & Special Days as separate subsections. Existing school calendars appear before the import form, and add forms stay hidden until requested. Import from Court Order remains visible. Account includes personal information, security, and account management as separate subsections. Privacy, safety, and approval notes stay visible on Sage and Communication Preferences. Secondary Settings explanations use the information icon. Privacy explanations on My Vow and Reports stay as supporting text. Older Privacy & Security links open Account. Subscription is last. Plan comparisons stay hidden until requested. A Free plan shows the current plan and Upgrade Plan, without repeating Free as price and status.

Tabs with more than one distinct function, including Account, Family, Communication Preferences, Sage, and Notifications, use the same subsection headings, sage-green icons, dividers, and spacing.
