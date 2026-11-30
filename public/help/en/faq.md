# Questions

**Can we keep our own structure of classes?** Yes. Classes nest at any depth and get your fields; the spine "class → model → unit" stays, so reports and imports work.

**Where is the data kept?** On your own server: one SQLite file and a folder of photos. `bun scripts/backup.js` makes a consistent copy while the server runs.

**Does it work without internet?** The app installs on a phone. An audit keeps going without network and sends the marks when the network is back. Other work needs the network.

**Can a cashier report a broken terminal without seeing everything?** Yes: give the template "Store staff" limited to that store.

**Someone forgot the password and has no e-mail.** They write to support from the sign-in page; an administrator answers and hands over a reset link.

**Do we need special scanners?** No. A phone camera reads the labels; any USB or Bluetooth scanner that types codes works too.

**Can we get our data out?** At any time: Settings → Data (JSON of everything), and XLSX from lists and reports.

**Which languages?** Georgian, English and Russian, for the interface and for your data (names of classes, models, sites); amounts in GEL, USD, EUR with the rate of the National Bank of Georgia.
