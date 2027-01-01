<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="./assets/brand/identity/wordmark-dark.svg">
    <img src="./assets/brand/identity/wordmark.svg" alt="RapidCMI5" width="380">
  </picture>
</p>
<p align="center">
  <img src="https://img.shields.io/badge/status-active-brightgreen" alt="Status: Active">
  <img src="https://img.shields.io/badge/license-AGPL%203-blue" alt="License: AGPL 3">
  <img src="https://img.shields.io/badge/platform-linux%20%7C%20windows-lightgrey" alt="Platforms">
  <img src="https://img.shields.io/badge/spec-cmi5%20%7C%20xAPI-green" alt="cmi5 and xAPI">
  <img src="https://img.shields.io/badge/architecture-TLA-black" alt="TLA Aligned">
</p>

# Build a cmi5 course. Keep the source.

- RapidCMI5 is an open-source editor built for cmi5 from the start.
- Learners can work in a hands-on lab alongside the lesson.
- AI chat only suggests changes. You choose what to apply.
- Your course is a folder of plain files, so you can track changes with Git.

Use RapidCMI5 to write slides, add quizzes and preview lessons. Export the course as a ZIP file for your learning management system (LMS).

cmi5 is an open standard that defines how an LMS launches a lesson and how the lesson reports progress and scores using xAPI. It is part of the Total Learning Architecture (TLA) that DoD training programs build on.

[Get started](#getting-started) · [See RapidCMI5 in action](#a-look-at-rapidcmi5)

## Backstory

We believe the tools for open standards like cmi5 and xAPI should be open too. RapidCMI5 is free and open source so educators, developers and government teams can adapt the tools and share courses without depending on one vendor.

RapidCMI5 started as a cmi5 player for Markdown lessons from an MkDocs project. MkDocs handled the pages, but we needed to track learner progress and manage sessions. We added support for media, quizzes and labs that start automatically, then built an editor around the player.

## A look at RapidCMI5

Edit a slide with the course outline beside it.

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="./documents/readme/editor-dark.png">
    <img src="./documents/readme/editor-light.png" alt="The Network foundations course outline beside a slide with a diagram and tabs for a laptop, router and web server." width="820">
  </picture>
</p>

The desktop app’s AI chat uses your own Claude or Codex. Ask for a course, review the plan, then apply the lessons you like. This clip skips the wait.

<p align="center">
  <img src="./documents/readme/draft-course.webp" alt="The author asks Codex for two lessons, reviews the plan and chooses Write it. The lessons appear as suggestions until the author chooses Apply 2 lessons." width="820">
</p>

Add a **Tip** block and type into it.

<p align="center">
  <img src="./documents/readme/add-block.webp" alt="The author opens the block menu, searches for Tip and adds a note that two packets can take different routes." width="820">
</p>

Select a problem in **Export** to open the slide that needs work.

<p align="center">
  <img src="./documents/readme/export-check.webp" alt="The author opens View checks and follows a warning about a missing correct answer to the slide Choosing the next hop." width="820">
</p>

Compare versions side by side in **Changes**, then choose **Commit**.

<p align="center">
  <img src="./documents/readme/changes.webp" alt="The author compares the old and new explanations of a router’s next hop, commits the edit and sees no changes left." width="820">
</p>

In the player, learners follow a DNS lookup step by step.

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="./documents/readme/player-dark.png">
    <img src="./documents/readme/player-light.png" alt="The player shows lesson progress and the first step of a DNS lookup, checking the cache." width="820">
  </picture>
</p>

A lab opens beside the lesson, so learners read and try things out on one screen.

<p align="center">
  <img src="./documents/readme/lab.png" alt="A slide asks which gateway a packet will use. A router console beside it shows the routing table and the matching route." width="820">
</p>

Learners submit an answer and see their score.

<p align="center">
  <img src="./documents/readme/answer-question.webp" alt="A learner selects the destination IP address, chooses Submit and scores 100% on the routing question." width="820">
</p>

## Getting Started

Installers are available for Windows and Linux. The Mac app will follow.

If you used version 0.28.0 or earlier, read [Upgrading to v1](docs/upgrade-guide-v1.md) first.

1. Download RapidCMI5

   Choose a file from the [latest release](https://github.com/ByLightSDC/rapidcmi5/releases/latest). Replace `x.y.z` below with the version you downloaded.

   - Windows Installer (.exe) for Windows 10 and 11.
   - Linux installer for Ubuntu 22.04 or later and Debian 12 or later. Download `RapidCMI5-x.y.z-amd64.deb` for Intel or AMD computers, or `RapidCMI5-x.y.z-arm64.deb` for ARM64.
   - Linux AppImage for other distributions. Download `RapidCMI5-x.y.z.AppImage` for Intel or AMD computers, or `RapidCMI5-x.y.z-arm64.AppImage` for ARM64.

2. Install RapidCMI5

   - Windows: Run the downloaded .exe file and follow the installation prompts.
   - Linux: On Ubuntu or Debian, open a terminal in the download folder and run `sudo apt install ./RapidCMI5-x.y.z-amd64.deb`. On ARM64, use `sudo apt install ./RapidCMI5-x.y.z-arm64.deb`.

     To update, download the new installer from the releases page, close RapidCMI5, then install it over this version.

     If you switch from the AppImage, you keep your settings and projects and can delete the AppImage.

     To remove RapidCMI5, run `sudo apt remove rapidcmi5`.

   - Other Linux distributions: The AppImage needs FUSE 2 and permission to create user namespaces for its sandbox. Run `chmod +x RapidCMI5-x.y.z.AppImage`, then `./RapidCMI5-x.y.z.AppImage`. On ARM64, use the filename ending in `-arm64.AppImage` in both commands.

     If RapidCMI5 asks whether to open without its sandbox, choose **Quit** unless you trust the courses you work on.

     <details>
     <summary>Using the AppImage on Ubuntu instead of the installer</summary>

     Install FUSE 2 with `sudo apt install libfuse2` on 22.04 or `sudo apt install libfuse2t64` on 24.04.

     On Ubuntu 24.04, rename the file to `RapidCMI5.AppImage`. Save this [AppArmor profile](https://documentation.ubuntu.com/release-notes/24.04/#unprivileged-user-namespace-restrictions) as `/etc/apparmor.d/rapidcmi5`, using your file’s full path:

     ```
     abi <abi/4.0>,
     include <tunables/global>

     "/home/you/Applications/RapidCMI5.AppImage" flags=(unconfined) {
       userns,
     }
     ```

     Run `sudo service apparmor reload`, then `./RapidCMI5.AppImage`.

     </details>

3. Launch RapidCMI5 from the Start menu on Windows or the applications menu on Ubuntu and Debian. For the AppImage, use the terminal command above.

4. The app starts on Recent projects. Choose **New project** to create your first cmi5 course, or **Open folder** or **Clone** to work on an existing one.

## Feedback and Issues

If you encounter an issue or have a suggestion that could improve RapidCMI5, please open an issue on GitHub with details about the problem or the feature you would like to see. Whether it is a small usability improvement or a larger capability you feel would benefit the community, we want to hear from you. Your input helps guide development, strengthen the ecosystem, and ensure RapidCMI5 continues to serve everyone effectively.

## How to Assist With Development

RapidCMI5 is organized as an Nx monorepo that contains all components of the cmi5 authoring ecosystem. If you would like to contribute, improve features, or debug issues, this section explains how the repository is structured and how to build the desktop app locally.

### Monorepo Overview

This repository includes the following primary projects:

- RapidCMI5: the cmi5 authoring tool.
- cmi5 player: the web application that shows learners the courses made with RapidCMI5.
- cmi5 builder: builds a course in a container, for example in a pipeline.

Each project is maintained within the same monorepo to ensure consistency, shared libraries, and streamlined development workflows.

<hr/>

### Serving the RapidCMI5 Application Locally

For Preview and Export in the browser, run `npm run build:player-for-editor` before starting the frontend.

Run the first command in one terminal. When the frontend is ready, run the second in another terminal.

```bash
npx nx run rapid-cmi5-electron-frontend:serve
npx nx run rapid-cmi5-electron:serve
```

<hr/>

### Building the RapidCMI5 Desktop Application

If you want to contribute code or test local changes, you can build the Electron-based desktop version of RapidCMI5.

1. Install Node and NPM

   We strongly recommend using NVM to manage Node versions:

   - NVM for Windows: https://github.com/nvm-windows/nvm
   - NVM for Linux: https://github.com/nvm-sh/nvm

   Install Node.js 22.12 or later and npm 10.5.2 or later. For local Mac builds, use macOS 13 or later.

2. Install Dependencies

   - From the repository root, run: `npm ci`

3. Build the Electron Application

Run the following commands in order:

- `npx nx reset`
- `npx nx run rapid-cmi5-electron-frontend:build`
- `npx nx run cc-cmi5-player:build`
- `mkdir -p apps/rapid-cmi5-electron/src/assets/cc-cmi5-player-dist`
- `cp -R dist/apps/cc-cmi5-player/. apps/rapid-cmi5-electron/src/assets/cc-cmi5-player-dist/`
- `npx nx run rapid-cmi5-electron:build`
- `npx nx run rapid-cmi5-electron:make`

After the build completes, the packaged installers will appear under: `./dist/executables/`.

## Automated tests

### Unit testing

`npx nx run-many --target=test --all`

This will run all unit tests in RapidCMI5

### E2E testing

`npx nx run rapid-cmi5-electron:e2e` starts the frontend if it is not already running.

For interactive tests run
`npx nx run rapid-cmi5-electron:e2e --ui`

### Publishing to npm

To try a package locally, build it with Nx and run `npm pack` in its output directory under `dist/packages/` (`common`, `ui` or `rapid-cmi5`). In the project where you want to try it, run `npm install` with the path to the resulting `.tgz` file.

You can also use the build and pack scripts in `scripts/`. Set the output path in the script to your local project first.
