# Windows & Mac Software Builder

[Download the Builder](../README.md) · [User manual](docs/Windows-Mac-Software-Builder-User-Manual-10-Languages.pdf) · [Current ZIP downloads](https://github.com/Fradiqueland/AntonioFradique-Windows-Software-Builder/releases/tag/downloads)

The **Builder** is the Electron editor. The **Viewer** is the application your audience runs. Each Builder installer includes both Viewer templates, so you can target either platform from the same project.

## Run the editor locally

Use Node.js 22, Git and Windows x64 or macOS. Run these commands in the directory that contains this file.

```bash
npm ci
npm test
npm start
```

The repository root contains a separate workspace. Use the package and lockfile in `Windows-Mac-Software-Builder` for the desktop application. Starting the editor from source does not build the native runtimes or export templates.

## Find your way around

| Path | Purpose |
| --- | --- |
| [main.js](main.js) | Electron main process, project storage and application windows |
| [src/builder](src/builder/) | Project editor, module forms, branding and publishing |
| [src/viewer](src/viewer/) | Navigation and content playback in the exported app |
| [locales](locales/) | Interface translations for the ten supported languages |
| [docs](docs/) | PDF manual and its source files |
| [tests](tests/) | Automated tests |
| [scripts](scripts/) and [build-configs](build-configs/) | Packaging, native checks and release verification |

## Build and verify installers

The [native build workflow](../.github/workflows/build-v2-installers.yml) builds Viewer templates on Windows and macOS. Use templates from the same source revision when assembling each Builder installer. The workflow tests startup, exports and IPTV playback before publication. Review the [build guide in Portuguese](BUILD-V2.md) for local prerequisites.

| Output | Behaviour |
| --- | --- |
| Windows single EXE | Available when building on Windows. The native launcher prepares the Viewer on first use and reuses it on subsequent starts. |
| Windows portable ZIP | Available on either host. The main executable uses the project name and selected icon. Extract all files before launching it. |
| Mac universal ZIP | Available on either host. Keep the application and its sibling `.data` folder together. The selected icon appears in the Dock while the app runs. The Finder icon stays unchanged. |

For a release check, install the Builder, import a test project, open **Preview Product**, export each supported format and open the results on the target systems. Keep a private `.wsmb` backup. Existing exports need to be rebuilt to receive Viewer changes.

## Content and runtime behaviour

- **HTML and PHP** · Importing a page can copy its entire directory. Review the contents before distribution. Reselect the entry page to refresh the imported copy. Local navigation stays in the module, and external HTTP or HTTPS links open in the system browser after user interaction. Imported pages start a fresh session each time.
- **Video** · IPTV playback can fall back to FFmpeg when direct playback fails. The conversion uses the CPU and caps output at 720p and 30 frames per second. Ordinary media files are copied without recompression.
- **Portable software** · Provide compatible launch files for each target. A Windows executable still needs a compatible environment on Mac. Android APK execution and iOS export are unavailable.
- **Privacy** · Module passwords and IPTV obfuscation cannot prevent file extraction. Confirm lead form submissions with the provider before distributing an app.

## Technical references

The following project notes are in Portuguese.

- [Build, installation and export](BUILD-V2.md) · [Packaging](PACKAGING-V2.5.md) · [Architecture](NOTAS.md)
- [HTML and PHP imports](IMPORTAR-HTML-PHP.md) · [Optional PHP runtime](vendor/php/README.md) · [IPTV](IPTV.md)
- [Portable programs](PORTABLE.md) · [Android limitations](ANDROID-APK.md)
- [Project backups](V2.6.md) · [Windows startup](V2.6.8.md) · [Icons and recovery](V2.6.9.md) · [Manual and Mac installer](V2.6.10.md)
- [Earlier fixes](AUDITORIA-V2.1.md) · [Product audit](AUDITORIA-2026-10-04.md) · [v2.5 notes](V2.5.md)
