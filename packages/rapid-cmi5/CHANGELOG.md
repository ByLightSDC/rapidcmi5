## 0.28.0 (2026-12-02)

This was a version bump only for rapid-cmi5-editor to align it with other projects, there were no code changes.

## 0.27.0 (2026-11-27)

### 🩹 Fixes

- chrome updates blocked creation of .git repo ([58b1c202](https://github.com/ByLightSDC/rapidcmi5/commit/58b1c202))
- **rapid-cmi5:** stop recents/open/clone hanging after Chrome 158; stop logging git tokens (CCUI-3323) ([#258](https://github.com/ByLightSDC/rapidcmi5/pull/258))

### ❤️ Thank You

- Aaron Crawford @aaiirr123
- mattkeele-bylight

## 0.26.0 (2026-11-18)

This was a version bump only for rapid-cmi5-editor to align it with other projects, there were no code changes.

## 0.25.1 (2026-11-05)

This was a version bump only for rapid-cmi5-editor to align it with other projects, there were no code changes.

## 0.25.0 (2026-11-04)

### 🚀 Features

- **rapid-cmi5:** add support for mermaid diagrams ([#252](https://github.com/ByLightSDC/rapidcmi5/pull/252))

### 🩹 Fixes

- chrome no longer blocks edits to the git config file ([10d594ba](https://github.com/ByLightSDC/rapidcmi5/commit/10d594ba))
- **rapid-cmi5-editor:** match quiz editor card styling to other activities ([fe53c45b](https://github.com/ByLightSDC/rapidcmi5/commit/fe53c45b))

### ❤️ Thank You

- Aaron Crawford @aaiirr123
- mattkeele-bylight
- Megan Bohland

## 0.24.0 (2026-10-26)

### 🩹 Fixes

- **rapid-cmi5-player:** cmi5 player slide titles that are too long should have tooltips and ellipses ([#251](https://github.com/ByLightSDC/rapidcmi5/pull/251))
- **rapid-cmi5-player:** slide progress adjustment to view only progress ([#250](https://github.com/ByLightSDC/rapidcmi5/pull/250))
- **rapidcmi5-editor:** scenario selection improvement ([#248](https://github.com/ByLightSDC/rapidcmi5/pull/248))

### ❤️ Thank You

- mattkeele-bylight

## 0.23.0 (2026-10-08)

### 🚀 Features

- **cmi5-builder:** quiz markers in mkdocs ([0bb4d449](https://github.com/ByLightSDC/rapidcmi5/commit/0bb4d449))

### 🩹 Fixes

- **cmi5-builder:** now excepts mkdocs.yml or mkdocs.yaml ([24cf687a](https://github.com/ByLightSDC/rapidcmi5/commit/24cf687a))
- **rapid-cmi5-editor:** Fix e2e tests that were broken by recent moodle update ([#246](https://github.com/ByLightSDC/rapidcmi5/pull/246))

### ❤️ Thank You

- Aaron Crawford
- mattkeele-bylight

## 0.22.1 (2026-10-01)

This was a version bump only for rapid-cmi5-editor to align it with other projects, there were no code changes.

## 0.22.0 (2026-09-28)

This was a version bump only for rapid-cmi5-editor to align it with other projects, there were no code changes.

## 0.21.0 (2026-09-17)

### 🩹 Fixes

- launch url for local testing was not using the correct url ([db91d537](https://github.com/ByLightSDC/rapidcmi5/commit/db91d537))

### ❤️ Thank You

- Aaron Crawford @aaiirr123

## 0.20.0 (2026-09-04)

This was a version bump only for rapid-cmi5-editor to align it with other projects, there were no code changes.

## 0.19.0 (2026-08-19)

### 🚀 Features

- initial commit to prevent create/rename duplicate lessons (CCUI-2775)
- NVDA added lang text selection support (CCUI-3036)
- Add generic text support to audio component (CCUI-3042)

### 🩹 Fixes

- announce transcript cue seeks to screen readers in audio player
- announce transcript cue seeks to screen readers in audio player
- keep audio edit toolbar clear of native player controls
- remove false-positive scrollbar in project selection doc modals
- select audio component when clicking its native control bar
- round decimal width/height entries instead of truncating them
- add delete icon to audio/video edit toolbars
- reject zero as well as negative video width/height
- align helper icons so centered / fix so no shifting up when validation errors are shown
- show validation error when video width/height goes negative
- stop video edit dialog from resizing and block negative dimensions

### ❤️ Thank You

- Matt Keele
- mattkeele-bylight
- Megan Bohland

## 0.18.1 (2026-07-01)

This was a version bump only for rapid-cmi5-editor to align it with other projects, there were no code changes.

## 0.18.0 (2026-06-26)

### 🚀 Features

- Caption support to audio component (CCUI-2817)
- Added in React Query and unified electron and web app clients
- Added in the ability to launch a real cmi5 link and scenario

### 🩹 Fixes

- anim text clarification (CCUI-2684)
- prevent stale plugin re-init from clobbering animation frontmatter CCUI-3004
- Fonts paths corrected and changed how default images operate #CCUI-2911

### ❤️ Thank You

- Aaron Crawford
- Matt Keele
- mattkeele-bylight

## 0.17.0 (2026-06-26)

### 🚀 Features

- Caption support to audio component (CCUI-2817)
- Added in React Query and unified electron and web app clients
- Added in the ability to launch a real cmi5 link and scenario

### 🩹 Fixes

- anim text clarification (CCUI-2684)
- prevent stale plugin re-init from clobbering animation frontmatter CCUI-3004
- Fonts paths corrected and changed how default images operate #CCUI-2911

### ❤️ Thank You

- Aaron Crawford
- Matt Keele
- mattkeele-bylight

## 0.16.0 (2026-05-28)

### 🚀 Features

- Added in the ability to launch a real cmi5 link and scenario ([#182](https://github.com/ByLightSDC/rapidcmi5/pull/182))

### 🩹 Fixes

- prevent stale plugin re-init from clobbering animation frontmatter CCUI-3004 ([edb4f128](https://github.com/ByLightSDC/rapidcmi5/commit/edb4f128))
- Fonts paths corrected and changed how default images operate #CCUI-2911 ([#178](https://github.com/ByLightSDC/rapidcmi5/pull/178))

### ❤️ Thank You

- Aaron Crawford @aaiirr123
- Matt Keele

## 0.15.0 (2026-05-19)

### 🩹 Fixes

- Correct eslint paths and fix absolute imports ([#177](https://github.com/ByLightSDC/rapidcmi5/pull/177))
- Delete base folder on failed clone ([#179](https://github.com/ByLightSDC/rapidcmi5/pull/179))

### ❤️ Thank You

- Aaron Crawford @aaiirr123

## 0.14.0 (2026-05-11)

### 🩹 Fixes

- Fix auto save for forms ([#166](https://github.com/ByLightSDC/rapidcmi5/pull/166))

### ❤️ Thank You

- Aaron Crawford @aaiirr123

## 0.13.7 (2026-05-10)

This was a version bump only for rapid-cmi5-editor to align it with other projects, there were no code changes.