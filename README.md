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

RapidCMI5 is an open source authoring tool built to accelerate the creation of modern courseware within the Total Learning Architecture (TLA). It provides a simple and intuitive interface for building cmi5 compliant content while automatically handling the xAPI, session, and packaging requirements defined by the standard. By combining a visual editor with a code centric workflow that supports change tracking and version control, RapidCMI5 enables teams to produce interoperable learning experiences that integrate cleanly with any TLA aligned LMS or LRS. As TLA adoption expands across DoD training programs, RapidCMI5 offers a fast and reliable path to standards compliant content from day one.

cmi5 is the modern specification for launching and tracking learning activities using xAPI. It defines how learning content communicates with an LMS, including enrollment, authentication, session management, and the standardized xAPI statements that represent a learner experience. Designed as the successor to SCORM, cmi5 removes the browser bound limitations of older standards and allows content to run anywhere while maintaining authoritative and interoperable learning records. Within the TLA, cmi5 acts as the core container format that ensures training content is portable, traceable, and compatible across systems.

## Backstory

We built RapidCMI5 as open source because learning tools should never come with vendor lock in or proprietary barriers. cmi5 and xAPI are open standards, and we believe the tools that support them should be open as well. By making RapidCMI5 free for everyone, forever, we ensure that organizations can build, modify, and deploy modern training content without relying on closed ecosystems or restrictive licensing. Open source empowers educators, developers, and government programs to collaborate, innovate, and maintain full control over their content.

RapidCMI5 began as a simple cmi5 player designed to render markdown content sourced from an MkDocs project. While MkDocs is an excellent tool for documentation and static sites, it does not provide the learner tracking, session management, or interoperability required by xAPI and cmi5. As the player evolved, it grew to support richer training scenarios, including automated cyber range deployments, embedded assessments, and extensive media support. This foundation eventually expanded into a full authoring ecosystem, which became RapidCMI5.

## A Look at RapidCMI5

The editor shows the lessons and slides of a course beside the slide that you are writing.

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="./documents/readme/editor-dark.png">
    <img src="./documents/readme/editor-light.png" alt="The RapidCMI5 editor with the course outline on the left and a slide about the journey of a packet open for editing" width="820">
  </picture>
</p>

Choose **Insert**, or type `/` on an empty line, to add a block such as guided steps. You type its text on the slide.

<p align="center">
  <img src="./documents/readme/add-block.webp" alt="A clip of the editor: the author opens the block menu below the last paragraph, searches for guided, chooses Guided steps, and types the title and the text of the first step" width="820">
</p>

A quiz is also edited on its slide. **Preview** shows the slide as a learner will see it.

<p align="center">
  <img src="./documents/readme/edit-quiz.webp" alt="A clip of the editor: the author adds an answer option to a quiz, types its text and chooses Preview, where the quiz shows all four options" width="820">
</p>

The learner takes the lesson in the cmi5 player, which your learning management system starts.

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="./documents/readme/player-dark.png">
    <img src="./documents/readme/player-light.png" alt="A lesson in the cmi5 player with the slide list and progress on the left, open on a slide with a guided step" width="820">
  </picture>
</p>

The learner answers a quiz in the lesson, and the player reports the result to that system.

<p align="center">
  <img src="./documents/readme/answer-question.webp" alt="A clip of the player: the learner picks an answer to a question, chooses Submit and sees a score of 100%" width="820">
</p>

## Getting Started

RapidCMI5 provides prebuilt installers for Windows and Linux so you can start authoring cmi5 content immediately.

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

To serve the RapidCMI5 application locally, you can use the following command:

```bash
npx nx run rapid-cmi5-electron-frontend:serve
# Wait for frontend to finish starting
npx nx run rapid-cmi5-electron:serve
```

This will start a development server and make the application available locally.

<hr/>

### Building the RapidCMI5 Desktop Application

If you want to contribute code or test local changes, you can build the Electron-based desktop version of RapidCMI5.

1. Install Node and NPM

   We strongly recommend using NVM to manage Node versions:

   - NVM for Windows: https://github.com/coreybutler/nvm-windows
   - NVM for Linux: https://github.com/nvm-sh/nvm

   Install Node 22.12 or later with its NPM. For local Mac builds, use macOS 13 or later.

2. Install Dependencies

   - From the repository root, run: `npm ci`

3. Build the Electron Application

Run the following commands in order:

- `npx nx reset`
- `npx nx run rapid-cmi5-electron-frontend:build`
- `npx nx run cc-cmi5-player:build`
- `cp -r dist/apps/cc-cmi5-player apps/rapid-cmi5-electron/src/assets/cc-cmi5-player-dist`
- `npx nx run rapid-cmi5-electron:build`
- `npx nx run rapid-cmi5-electron:make`

After the build completes, the packaged installers will appear under: `./dist/executables/`.

## Automated tests

### Unit testing

`npx nx run-many --target=test --all`

This will run all unit tests in RapidCMI5

### E2E testing

`npx nx serve rapid-cmi5-electron-frontend`
`npx nx run rapid-cmi5-electron:e2e`

For interactive tests run
`npx nx run rapid-cmi5-electron:e2e --ui`

### Publishing to npm

to test a npm package you have built locally, first build with the nx.
then go to the output at ./dist/your-lib
run npm pack
then copy to the place you would wish to test the install with npm i <lib.version>.tgz

You can use the build and pack scripts within the scripts folder, please change the path in the script to your repo for copying the npm modules.
