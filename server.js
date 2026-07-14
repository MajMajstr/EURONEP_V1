const express = require("express");
const cors = require("cors");
const fs = require("fs");
const multer = require("multer");
const path = require("path");
const auth = require("basic-auth");

// dimedia extension

const cron = require("node-cron");
const { runDimediaImport }  = require("./dimedia-importer");

// konec dimedia


const app = express();
const PORT = 3000;

const adminAuth = (req, res, next) => {
  const user = auth(req);
  if (!user || user.name !== "*****" || user.pass !== "*****") { "!!! Zamenjaj username in geslo !!!"
    res.set("WWW-Authenticate", 'Basic realm="Admin Area"');
    return res.status(401).send("❌ Dostop zavrnjen.");
  }
  next();
};



// 📂 Statične poti
app.get("/admin.html", adminAuth, (req, res) => {
  res.sendFile(path.join(__dirname, "public", "admin.html"));
});
app.use(cors());
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

app.use("/admin.html", (req, res) => {
	res.status(403).send("Forbidden");
	}
);
app.use(express.static("public"));
app.use('/data/uploads/images', express.static(path.join(__dirname, 'public/data/uploads/images')));
app.use('/data/uploads/opisi', express.static(path.join(__dirname, 'public/data/uploads/opisi')));

// 🔧 MULTER - začasna shramba
const tempStorage = multer.diskStorage({
  destination: (req, file, cb) => {
    const tempDir = path.join(__dirname, "temp_uploads");
    fs.mkdirSync(tempDir, { recursive: true });
    cb(null, tempDir);
  },
  filename: (req, file, cb) => {
    const uniqueSuffix = Date.now() + "-" + Math.round(Math.random() * 1e9);
    cb(null, uniqueSuffix + path.extname(file.originalname));
  },
});
const upload = multer({ storage: tempStorage });

// 🛣️ Pot do baze
const dbPath = path.join(__dirname, "public/data/nepremicnine.json");

// Zakasnjeno posodabljanje dimedia

// datoteka, kjer bo zapisano, ali je ročni import v čakalni vrsti
const pendingFilePath = path.join(__dirname, "data", "dimedia-pending.json");

// poskrbi, da mapa "data" obstaja
fs.mkdirSync(path.join(__dirname, "data"), { recursive: true });

function readPendingImport() {
  try {
    if (!fs.existsSync(pendingFilePath)) {
      return { pending: false };
    }
    return JSON.parse(fs.readFileSync(pendingFilePath, "utf8"));
  } catch (e) {
    console.error("Napaka pri branju dimedia-pending.json:", e);
    return { pending: false };
  }
}

function writePendingImport(obj) {
  fs.writeFileSync(pendingFilePath, JSON.stringify(obj, null, 2));
}

// ali smo v dovoljenem nočnem oknu (00–07)
function canImportNow() {
  const hour = new Date().getHours(); // 0–23
  return hour >= 0 && hour < 7;
}

// konec posodabljanja

// ✅ Pridobi vse oglase
app.get("/api/oglasi", (req, res) => {
  if (!fs.existsSync(dbPath)) return res.json([]);
  try {
    const data = fs.readFileSync(dbPath, "utf8");
    const oglasi = JSON.parse(data);
    res.json(oglasi);
  } catch (err) {
    res.status(500).json({ error: "Napaka pri branju baze." });
  }
});

// ✅ Dodaj ali posodobi oglas
app.post("/api/nepremicnine", upload.array("slike"), (req, res) => {
  const oglasId = req.body.id || req.headers["x-id"] || Date.now().toString();
  const baseSlikeDir = path.join(__dirname, "public/data/uploads/images", oglasId);
  const opisDir = path.join(__dirname, "public/data/uploads/opisi");
  const opisPath = path.join(opisDir, `${oglasId}.html`);

  // 🧩 Ustvari ciljno mapo za slike
  fs.mkdirSync(baseSlikeDir, { recursive: true });

  // 🖼️ Shrani slike kot 1.jpg, 2.jpg, ...
  const slike = req.files || [];
  let count = 1;
  for (const file of slike) {
    const ext = path.extname(file.originalname).toLowerCase();
    const destPath = path.join(baseSlikeDir, `${count}${ext}`);
    try {
      fs.renameSync(file.path, destPath);
      count++;
    } catch (err) {
      console.error("Napaka pri shranjevanju slike:", err);
    }
  }

  const oglas = {
    id: oglasId,
    naslov: req.body.naslov,
    cena: req.body.cena,
    objava: req.body.objava,
    tip: req.body.tip,
    regija: req.body.regija,
    opis: req.body.opis.replace(/\n/g, "<br>"),
    slikeBase: `data/uploads/images/${oglasId}`,
    steviloSlik: fs.readdirSync(baseSlikeDir).filter(f => f.endsWith('.jpg')).length,
    lastnosti: {
      velikost: req.body.velikost,
      spalnice: req.body.spalnice,
      kopalnice: req.body.kopalnice,
      parkirnaMesta: req.body.parkirnaMesta,
      balkon: req.body.balkon === "on",
      klima: req.body.klima === "on",
      dvigalo: req.body.dvigalo === "on",
      shramba: req.body.shramba === "on",
    }
  };

  // ✏️ Shranimo opis v HTML
  fs.mkdirSync(opisDir, { recursive: true });
  fs.writeFileSync(opisPath, oglas.opis || "");

  // 📦 Uredi JSON bazo
  let oglasi = [];
  if (fs.existsSync(dbPath)) {
    try {
      oglasi = JSON.parse(fs.readFileSync(dbPath, "utf8"));
    } catch (e) {
      return res.status(500).json({ error: "Napaka pri parsiranju JSON." });
    }
  }

  const index = oglasi.findIndex(o => o.id === oglas.id);
  if (index !== -1) {
    oglasi[index] = oglas;
  } else {
    oglasi.push(oglas);
  }

  fs.writeFileSync(dbPath, JSON.stringify(oglasi, null, 2));
  res.json({ message: "✅ Oglas shranjen." });
});

// ✅ Izbriši oglas
app.delete("/api/oglasi/:id", (req, res) => {
  const id = req.params.id;
  if (!fs.existsSync(dbPath)) return res.status(404).json({ error: "Baza ne obstaja." });

  let oglasi;
  try {
    oglasi = JSON.parse(fs.readFileSync(dbPath, "utf8"));
  } catch (e) {
    return res.status(500).json({ error: "Napaka pri branju JSON." });
  }

  const novi = oglasi.filter(o => o.id !== id);
  if (novi.length === oglasi.length) {
    return res.status(404).json({ error: "Oglas ni bil najden." });
  }

  const imgDir = path.join(__dirname, "public/data/uploads/images", id);
  const opisFile = path.join(__dirname, "public/data/uploads/opisi", `${id}.html`);
  if (fs.existsSync(imgDir)) fs.rmSync(imgDir, { recursive: true, force: true });
  if (fs.existsSync(opisFile)) fs.unlinkSync(opisFile);

  fs.writeFileSync(dbPath, JSON.stringify(novi, null, 2));
  res.json({ message: "🗑️ Oglas izbrisan." });
});

// ✅ Izbriši posamezno sliko
app.delete("/api/oglas/:id/slika/:stevilka", (req, res) => {
  const { id, stevilka } = req.params;
  const slikaPath = path.join(__dirname, `public/data/uploads/images/${id}/${stevilka}.jpg`);

  if (fs.existsSync(slikaPath)) {
    fs.unlinkSync(slikaPath);
    res.json({ message: `✅ Slika ${stevilka} izbrisana.` });
  } else {
    res.status(404).json({ error: "Slika ne obstaja." });
  }
});

// ✅ Zamenjaj dve sliki (gor/dol)
app.post("/api/oglas/:id/slika/:stevilka/move", (req, res) => {
  const { id, stevilka } = req.params;
  const { direction } = req.body; // "up" ali "down"

  const current = parseInt(stevilka);
  const target = direction === "up" ? current - 1 : current + 1;

  const currentPath = path.join(__dirname, `public/data/uploads/images/${id}/${current}.jpg`);
  const targetPath = path.join(__dirname, `public/data/uploads/images/${id}/${target}.jpg`);

  if (!fs.existsSync(currentPath) || !fs.existsSync(targetPath)) {
    return res.status(400).json({ error: "Slike ni mogoče zamenjati." });
  }

  const tempPath = path.join(__dirname, `public/data/uploads/images/${id}/temp.jpg`);
  fs.renameSync(currentPath, tempPath);
  fs.renameSync(targetPath, currentPath);
  fs.renameSync(tempPath, targetPath);

  res.json({ message: `✅ Sliki ${current} in ${target} sta zamenjani.` });
});

// Objavi dimedia oglase

app.post("/api/dimedia/import", async (req, res) => {
  try {
    if (canImportNow()) {
      // v dovoljenem času (00–07) → izvedi TAKOJ
      await runDimediaImport();
      return res.json({
        message: "Dimedia import je bil izveden takoj (čas je med 00:00 in 07:00)."
      });
    } else {
      // izven dovoljenega časa → označi kot pending, da ga cron naredi ponoči
      const current = readPendingImport();
      current.pending = true;
      current.requestedAt = new Date().toISOString();
      writePendingImport(current);

      return res.json({
        message: "Dimedia import bo izveden ob prvem naslednjem dovoljenem terminu (ponoči med 00:00 in 07:00)."
      });
    }
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "Napaka pri sprožitvi Dimedia importa." });
  }
});

// konec posodobitve

// posodobitev dimedia ponoi z cron

// vsako noč ob 00:10 preveri, ali je čakajoč ročni Dimedia import
cron.schedule("10 0 * * *", () => {
  console.log("[CRON] Preverjam čakajoč ročni Dimedia import ...");
  const pending = readPendingImport();
  if (pending.pending) {
    console.log("[CRON] Najden pending import, zaganjam runDimediaImport() ...");
    runDimediaImport()
      .then(() => {
        console.log("[CRON] Ročni Dimedia import (iz vrste) končan.");
        writePendingImport({ pending: false, lastRun: new Date().toISOString() });
      })
      .catch(err => {
        console.error("[CRON] Napaka pri ročnem Dimedia importu:", err);
        // po želji lahko pustiš pending:true, da poskusi naslednjo noč
      });
  } else {
    console.log("[CRON] Ni pending Dimedia uvoza.");
  }
});
// mesečna posodobitev
cron.schedule("0 3 * * *", () => {
  console.log("[CRON] Dnevni Dimedia import ...");
  runDimediaImport()
    .then(() => console.log("[CRON] Dnevni Dimedia import končan."))
    .catch(err => console.error("[CRON] Napaka pri dnevnem Dimedia importu:", err));
});


// konec cron


// 🚀 Zaženi strežnik
app.listen(PORT, () => {
  console.log(`✅ Strežnik posluša na http://localhost:${PORT}`);
});
