# Third-party components

| Component | Used for | License |
|---|---|---|
| [Bun](https://bun.sh) | runtime, HTTP server, SQLite, password hashing | MIT |
| [sharp](https://sharp.pixelplumbing.com) | resizing photos to WebP on the server | Apache-2.0 |
| libvips (bundled by sharp) | image processing inside sharp | LGPL-3.0-or-later |
| [jsQR](https://github.com/cozmo/jsQR) | reading QR codes from the camera where the browser has no BarcodeDetector | Apache-2.0 |
| [OpenStreetMap](https://www.openstreetmap.org/copyright) tiles | the map of sites | © OpenStreetMap contributors, ODbL |

Everything else (QR and Code 128 encoder, XLSX reader and writer, Markdown, SMTP and DKIM, the map) is written in
this repository.
