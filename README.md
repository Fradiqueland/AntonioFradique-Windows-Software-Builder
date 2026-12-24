<p align="center">
  <img src="docs/images/windows-mac-builder.jpg" width="100%" alt="Windows &amp; Mac Software Builder v2">
</p>

<p align="center">
  <strong>Turn a course, a media library or a collection of web pages into a desktop app.</strong><br>
  Build it once, then export it for Windows and macOS. Your audience can open the app without installing the Builder.
</p>

<p align="center">
  <a href="https://github.com/Fradiqueland/AntonioFradique-Windows-Software-Builder/releases/download/downloads/Windows-x64.zip"><img src="docs/images/windows.svg" width="212" alt="Windows x64 ZIP containing the EXE installer"></a>
  <a href="https://github.com/Fradiqueland/AntonioFradique-Windows-Software-Builder/releases/download/downloads/Mac-Universal.zip"><img src="docs/images/macos.svg" width="212" alt="Universal Mac ZIP containing the PKG installer for Intel and Apple silicon"></a>
  <a href="https://github.com/Fradiqueland/AntonioFradique-Windows-Software-Builder/releases/download/downloads/Tutorial.zip"><img src="docs/images/manual.svg" width="212" alt="Tutorial ZIP containing the PDF in 10 languages"></a>
</p>

<p align="center">
  <a href="https://github.com/Fradiqueland/AntonioFradique-Windows-Software-Builder/releases/tag/downloads"><strong>Current version</strong></a> &nbsp; · &nbsp;
  <a href="https://github.com/Fradiqueland/AntonioFradique-Windows-Software-Builder/releases/download/downloads/SHA256SUMS.txt">ZIP checksums</a> &nbsp; · &nbsp;
  <a href="https://github.com/Fradiqueland/AntonioFradique-Windows-Software-Builder/releases">All releases</a> &nbsp; · &nbsp;
  <a href="#development">Development</a>
</p>

**Extract the ZIP first.** Run the EXE on Windows or open the PKG on Mac. The tutorial ZIP contains a PDF. These links follow the latest verified build, including pre-releases.

<details>
<summary><strong>Copy permanent download links</strong></summary>

Use these addresses for bookmarks and redirects. The filenames stay the same when a new version is published.

**Windows x64**

```text
https://github.com/Fradiqueland/AntonioFradique-Windows-Software-Builder/releases/download/downloads/Windows-x64.zip
```

**macOS · Apple silicon and Intel**

```text
https://github.com/Fradiqueland/AntonioFradique-Windows-Software-Builder/releases/download/downloads/Mac-Universal.zip
```

**PDF tutorial · 10 languages**

```text
https://github.com/Fradiqueland/AntonioFradique-Windows-Software-Builder/releases/download/downloads/Tutorial.zip
```

</details>

## Keep the Builder up to date

The desktop Builder checks for updates at launch and every six hours while open. Use **Check for updates** in the sidebar at any time. If newer components are waiting for a compatible release, the Builder checks again every hour. You can also check from the banner. Once the verified package is ready, save your work and choose **Update components** or **Update now**. You can cancel the download before the installer starts.

Windows reopens the Builder after installation. On macOS, follow the system installer prompts. Interactive setup also checks for newer components. The Builder downloads a verified package when compatible updates are available. Newer upstream components awaiting a tested release are listed separately.

## Build your first app

Imagine a photography course with a video lesson, a gallery, a printable checklist and a set of practice files. Each item becomes a button in your app’s menu.

![The English editor showing the Field Photography course, its five menu items and the welcome page open for editing](docs/images/course-editor.png)

1. **Create a project.** In **Projects**, enter a name and select **Create project**.
2. **Add your lessons.** In **Content / Menus**, select **+ Add New Module**, choose a type and give it a button title. Select **Save Module** and use the arrows to arrange the menu.
3. **Make it yours.** In **Appearance**, choose a title, colours, a logo and an icon. Use **Preview Product** to check the layout and open each lesson.
4. **Export the app.** In **Publish**, review the project summary, choose a platform and select **Export application**. Repeat for the second platform.

> [!TIP]
> Keep an editable backup with **Projects → Export project**. You can open the `.wsmb` file on another computer with **Import project**. Keep it private because it can contain passwords, links and original files.

## Choose a delivery format

Both Builder installers include the Windows and Mac export templates. Choose the installer above for **your computer**, then use this table to choose what to send **your audience**.

| Your audience | Build on | What to send |
| --- | --- | --- |
| Windows x64 | Windows | **Single EXE** · The first launch prepares the app. Later launches reuse the prepared files. |
| Windows x64 | Windows or Mac | **Portable ZIP** · Extract the entire folder and keep the EXE with its supporting files. |
| Mac with Apple silicon or Intel | Windows or Mac | **Universal ZIP** · Extract the archive and keep the `.app` and `.data` folder together. |

Test the exported app on its target system. To deliver a newer Viewer or revised content, export the project again and share the new build.

## What can you include?

| Project | Modules to try |
| --- | --- |
| Training course | Video, audio, PDF handouts, articles and downloadable exercises |
| Portfolio | Image galleries, HTML pages, embedded websites and social links |
| Reference library | Local HTML folders, notes, PDFs and downloadable ZIP or RAR archives |
| Media hub | YouTube videos, IPTV streams and links that open in the browser |
| Software toolkit | Portable programs with separate launch files for Windows and Mac |

Local content can work offline. Streaming, remote websites and online forms need a connection.

<details>
<summary><strong>Compatibility and privacy</strong></summary>

- Imported HTML pages can include scripts, stylesheets and other files from the same folder. Keep only the files you intend to distribute there. PHP pages require a compatible runtime.
- The Viewer keeps local navigation inside the app. External web links in imported pages open in the default browser when clicked. Each imported site starts a fresh session when reopened.
- A bundled program must run on the target operating system. Android APK import and execution are unavailable. The Builder does not export iOS apps.
- Recipients can extract bundled content, even from password-protected modules. Keep credentials and private material out of distributed apps.
- If you enable lead capture, check that your mailing provider actually receives the subscription.

</details>

## Help and languages

The [42-page PDF manual](Windows-Mac-Software-Builder/docs/Windows-Mac-Software-Builder-User-Manual-10-Languages.pdf) has a clickable language index. You can also open it offline from the sidebar in the Builder or the exported Viewer.

**English** · Português · Español · Français · हिन्दी · العربية · 中文 · বাংলা · Русский · Bahasa Indonesia

[Report an issue](https://github.com/Fradiqueland/AntonioFradique-Windows-Software-Builder/issues/new) with your operating system, Builder version, export format and steps to reproduce the problem. Remove private details from screenshots.

## Development

Use Git, Node.js 22 and Windows x64 or macOS. From the repository root, run the following commands to start the editor from source.

```bash
cd Windows-Mac-Software-Builder
npm ci
npm test
npm start
```

For native builds, see the [developer guide](Windows-Mac-Software-Builder/README.md), the [installer workflow](.github/workflows/build-v2-installers.yml) and the [download workflow](.github/workflows/downloads.yml).

---

<p align="center">Created by <strong>Antonio Fradique</strong> &nbsp; · &nbsp; <a href="https://AntonioFradique.net">More products</a></p>
