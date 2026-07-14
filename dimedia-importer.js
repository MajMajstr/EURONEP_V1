const fs = require("fs");
const path = require("path");
const axios = require("axios");
const { XMLParser } = require("fast-xml-parser");
const pendingPath = path.join(__dirname, "data/dimedia-report.json");

// ===== 1. KONFIG – to izpolniš, ko dobiš prave podatke od Dimedia/partnerja =====

// Ko dobiš URL feeda, ga vpišeš sem:
const FEED_URL = "https://api.dimediacrm.com/v1/feed/B4D13/website/3"; // npr. "https://api.dimediacrm.com/export/xml?..."

// Če URL izgleda kot: https://dimedia-nekretnine.partner-domena.tld/...
//   IS_LEGACY = true
// Če izgleda kot: https://api.dimediacrm.com/...
//   IS_LEGACY = false
const IS_LEGACY = false;

// Samo za legacy feed, ko so slike relativne (photos/..., groundPlans/...)
// http://dimedia-nekretnine.{AGENCY_DOMAIN}/synchronization_data/{PORTAL_NAME}/files/{re_photos_name}
const AGENCY_DOMAIN = "partner-domena.tld"; // npr. "partner-nekretnine.hr"
const PORTAL_NAME = "portal";               // običajno "portal", drugače ti pove Dimedia

// Ko boš pripravljen na prenos slik, daj na true:
const DOWNLOAD_IMAGES = true;

// ===== 2. POTI – usklajeno s tvojim trenutnim projektom =====

const dbPath = path.join(__dirname, "public/data/nepremicnine.json");
const uploadsRoot = path.join(__dirname, "public/data/uploads/images");

if (!fs.existsSync(uploadsRoot)) {
  fs.mkdirSync(uploadsRoot, { recursive: true });
}

const opisDir = path.join(__dirname, "public/data/uploads/opisi");
if (!fs.existsSync(opisDir)) {
  fs.mkdirSync(opisDir, { recursive: true });
}


// ===== 3. Branje in pisanje JSON “baze” =====

function loadAds() {
  if (!fs.existsSync(dbPath)) return [];
  try {
    return JSON.parse(fs.readFileSync(dbPath, "utf8"));
  } catch (e) {
    console.error("Napaka pri branju nepremicnine.json:", e);
    return [];
  }
}

function saveAds(ads) {
  fs.writeFileSync(dbPath, JSON.stringify(ads, null, 2));
}

function saveDimediaReport(report) {
  fs.writeFileSync(pendingPath, JSON.stringify(report, null, 2), "utf8");
}

function formatPriceWithDotsEUR(value) {
  if (value == null) return "";

  const numStr = String(value).replace(/[^\d-]/g, "");
  const num = Number(numStr);

  if (!Number.isFinite(num) || num === 0) return "Cena po dogovoru";

  const formatted = new Intl.NumberFormat("sl-SI", { maximumFractionDigits: 0 }).format(num);
  return `${formatted}`;
}

function appendBuyerCommissionLine(opisHtml) {
  const line = "<br><br> Pogoj prodajalca za sklenitev pravnega posla je, da kupec prevzame stroške posredovanja v višini 3% od pogodbeno dogovorjene kupnine.";
  const s = String(opisHtml || "");

  // da se ne podvaja ob vsakem importu
  if (s.includes("Pogoj prodajalca za sklenitev pravnega posla je, da kupec prevzame stroške posredovanja v višini 3% od pogodbeno dogovorjene kupnine.")) return s;

  return s + line;
}

function toNumber(v) {
  if (v == null || v === "") return null;
  const s = String(v).replace(",", ".").replace(/[^\d.-]/g, "");
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

function toInt(v) {
  const n = toNumber(v);
  return n == null ? null : Math.round(n);
}

function splitCsv(value) {
  const s = String(value || "").trim();
  if (!s) return [];
  return s.split(",").map(x => x.trim()).filter(Boolean);
}

// ===== 4. Legacy URL za slike =====

function buildLegacyPhotoUrl(relativePath) {
  const base = `http://dimedia-nekretnine.${AGENCY_DOMAIN}/synchronization_data/${PORTAL_NAME}/files/`;
  return new URL(relativePath, base).toString();
}

// ===== 5. Download datoteke (slike) =====

async function downloadFile(url, destPath) {
  if (!DOWNLOAD_IMAGES) return;       // dokler ne nastaviš na true, se slike ne prenašajo
  if (fs.existsSync(destPath)) return;

  const res = await axios.get(url, { responseType: "arraybuffer", timeout: 30000 });
  const dir = path.dirname(destPath);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(destPath, res.data);
}

// ===== 6. Pretvorba enega <realEstate> vozlišča v tvoj oglas objekt =====

function transformRealEstate(re) {
  const extract = (v) => {
    if (v == null) return "";

    if (typeof v === "string" || typeof v === "number" || typeof v === "boolean") {
      return String(v).trim();
    }

    if (Array.isArray(v)) {
      return extract(v[0]);
    }

    if (typeof v === "object") {
      if (typeof v.value === "string" || typeof v.value === "number") return String(v.value).trim();
      if (typeof v["#text"] === "string" || typeof v["#text"] === "number") return String(v["#text"]).trim();
      if (typeof v.text === "string" || typeof v.text === "number") return String(v.text).trim();

      for (const k of Object.keys(v)) {
        const out = extract(v[k]);
        if (out) return out;
      }
    }

    return "";
  };

  const get = (tag) => extract(re[tag]);

  const externalId = get("re_realEstates_id");
  if (!externalId) return null;

  const id = "dm-" + externalId;

  // ===== NASLOV / OPIS ZA TVOJ OBSTOJEČI FRONTEND =====
  const naslov =
    get("re_realEstates_portalName_si") ||
    get("re_realEstates_portalName_sl") ||
    get("re_realEstates_portalName_en") ||
    get("re_realEstates_portalName_hr") ||
    `Nepremičnina ${externalId}`;

  const opisRaw =
    get("re_realEstates_description_si") ||
    get("re_realEstates_description_sl") ||
    get("re_realEstates_description_en") ||
    get("re_realEstates_description_hr") ||
    get("re_descriptions_sl") ||
    get("re_descriptions_hr") ||
    get("re_descriptions_en") ||
    "";

  let opis = (opisRaw || "").replace(/\n/g, "<br>");
  opis = appendBuyerCommissionLine(opis);

  try {
    const opisPath = path.join(opisDir, `${id}.html`);
    fs.writeFileSync(opisPath, opis || "");
  } catch (e) {
    console.error("Napaka pri shranjevanju opisa HTML:", e.message);
  }

  // ===== CENA ZA FRONTEND =====
  const priceStr = get("re_realEstates_price");
  let cena = formatPriceWithDotsEUR(priceStr);
  if (!priceStr || priceStr === "0") {
    cena = "Cena po dogovoru";
  }

  // ===== AKCIJA =====
  const actionEn = get("re_action_name_en").toLowerCase();
  let objava = "prodamo";
  if (actionEn === "rent") objava = "oddamo";

  // ===== TIP ZA FRONTEND =====
  const typeEn = get("re_types_name_en").toLowerCase();
  let tip = "drugo";
  if (typeEn.includes("flat") || typeEn.includes("apartment")) tip = "Stanovanje";
  if (typeEn.includes("house")) tip = "Hiša";

  // ===== REGIJA =====
  const city = get("loc_cities_name");
  const county = get("loc_counties_name");
  const country = get("loc_countries_name");
  const regija = city || county || country || "Neznano";

  // ===== SLIKE =====
  let photos = re.re_photo || [];
  if (!Array.isArray(photos)) photos = [photos];

  const slikeBase = `data/uploads/images/${id}`;
  let steviloSlik = 0;

  const photosDetailed = photos
    .filter(Boolean)
    .map((p, index) => {
      const pGet = (tag) => {
        const val = p[tag];
        if (val && typeof val === "object" && "value" in val) {
          return (val.value || "").toString().trim();
        }
        return (val || "").toString().trim();
      };

      let name = pGet("re_photos_name");
      if (!name) return null;

      let url;
      if (name.startsWith("http://") || name.startsWith("https://")) {
        url = name;
      } else if (IS_LEGACY) {
        url = buildLegacyPhotoUrl(name);
      } else {
        url = name;
      }

      const localPath = path.join(uploadsRoot, id, `${index + 1}.jpg`);

      downloadFile(url, localPath).catch((e) => {
        console.error("Napaka pri prenosu slike:", url, e.message);
      });

      steviloSlik = index + 1;

      return {
        url,
        priority: toInt(pGet("re_photos_priority")),
        timestamp: toInt(pGet("re_photos_timestamp")),
        title_sl: pGet("re_photos_title_si") || pGet("re_photos_title_sl") || "",
        title_en: pGet("re_photos_title_en") || ""
      };
    })
    .filter(Boolean)
    .sort((a, b) => (a.priority || 9999) - (b.priority || 9999));

  // ===== TLORISI =====
  let groundPlans = re.re_groundPlan || [];
  if (!Array.isArray(groundPlans)) groundPlans = [groundPlans];

  const groundPlansDetailed = groundPlans
    .filter(Boolean)
    .map((g) => {
      const gGet = (tag) => {
        const val = g[tag];
        if (val && typeof val === "object" && "value" in val) {
          return (val.value || "").toString().trim();
        }
        return (val || "").toString().trim();
      };

      const name = gGet("re_groundPlans_name");
      if (!name) return null;

      let url;
      if (name.startsWith("http://") || name.startsWith("https://")) {
        url = name;
      } else if (IS_LEGACY) {
        url = buildLegacyPhotoUrl(name);
      } else {
        url = name;
      }

      return {
        url,
        priority: toInt(gGet("re_groundPlans_priority")),
        timestamp: toInt(gGet("re_groundPlans_timestamp"))
      };
    })
    .filter(Boolean)
    .sort((a, b) => (a.priority || 9999) - (b.priority || 9999));

  // ===== TVOJ STARI lastnosti objekt + nekaj novih vrednosti =====
  const lastnosti = {
    velikost: toNumber(get("re_realEstates_area")),
    spalnice: toInt(get("re_realEstates_bedroomNO")),
    kopalnice: toInt(get("re_realEstates_bathroomNO")),
  };

  // ===== VRNI STAR OBJEKT + NOVA POLJA =====
  return {
    // obstoječa polja za spletno stran
    id,
    naslov,
    cena,
    objava,
    tip,
    regija,
    opis,
    slikeBase,
    steviloSlik,
    lastnosti,

    // nova polja, ki si jih želel
    source_id: externalId,
    action: get("re_action_name_sl") || get("re_action_name_en") || "",
    currency: get("re_currency") || "",
    price: toNumber(get("re_realEstates_price")),
    area_m2: toNumber(get("re_realEstates_area")),
    land_m2: toNumber(get("re_realEstates_fieldArea")),
    sea_distance_m: toInt(get("di_realEstates_seaDistance")),
    rooms: toInt(get("re_realEstates_roomsNO")),
    bedrooms: toInt(get("re_realEstates_bedroomNO")),
    bathrooms: toInt(get("re_realEstates_bathroomNO")),
    toilets: toInt(get("re_realEstates_toiletteNO")),
    year_built: toInt(get("re_realEstates_actualAge")),
    country: get("loc_countries_name") || "",
    county: get("loc_counties_name") || "",
    city: get("loc_cities_name") || "",
    district: get("loc_cityAreas_name") || "",
    energy_class: get("re_energyEfficiency_name") || "",
    property_type: get("re_types_name_en").toLowerCase() || "",
    property_type_sl: get("re_types_name_sl") || "",
    property_subtype: get("re_subTypes_name_en").toLowerCase() || "",
    property_subtype_sl: get("re_subTypes_name_sl") || "",
    property_condition: splitCsv(
      get("re_propertyCondition_name_sl") ||
      get("re_propertyCondition_name_hr") ||
      get("re_propertyCondition_name_en")
    ),
    equipment: splitCsv(
      get("re_equipment_sl") ||
      get("re_equipment_hr") ||
      get("re_equipment_en")
    ),
    highlights: splitCsv(
      get("re_descriptions_sl") ||
      get("re_descriptions_hr") ||
      get("re_descriptions_en")
    ),
    spaces: splitCsv(
      get("re_spaces_sl") ||
      get("re_spaces_hr") ||
      get("re_spaces_en")
    ),
    floor_type:
      get("property_floor_sl") ||
      get("property_floor_hr") ||
      get("property_floor_en") ||
      "",
    title_sl:
      get("re_realEstates_portalName_sl") ||
      get("re_realEstates_portalName_si") ||
      "",
    description_sl:
      get("re_realEstates_description_sl") ||
      get("re_realEstates_description_si") ||
      "",
    title_en: get("re_realEstates_portalName_en") || "",
    description_en: get("re_realEstates_description_en") || ""
  };
}

// ===== 7. Glavna funkcija: import + avtomatsko brisanje manjkajočih dm- oglasov =====

async function runDimediaImport() {
  if (!FEED_URL) {
    console.log("⚠️ FEED_URL še ni nastavljen v dimedia-importer.js");
    return;
  }

  console.log("📥 Nalagam Dimedia XML feed ...");
  const res = await axios.get(FEED_URL, { timeout: 60000 });
  const xmlString = res.data;

  const parser = new XMLParser({
    ignoreAttributes: false,
    attributeNamePrefix: "@_",
    trimValues: true,
    parseTagValue: false,
    parseAttributeValue: false,
  });

  const parsed = parser.parse(xmlString);
  let estates = parsed.realEstates?.realEstate || [];
  if (!Array.isArray(estates)) estates = [estates];

  console.log(`Najdenih ${estates.length} nepremičnin v feedu.`);
  
  if (estates.length === 0) {
    console.error("0 nepreminin v feedu - prekinjam da ne pobriem vseh oglasov")
    return;
  }

  // 1) Preberi obstoječe oglase
  const allAds = loadAds();

  // samo za primerjavo si zapomnimo stare dm- oglase

  const oldDimediaAds = allAds.filter(a => typeof a.id === "string" && a.id.startsWith("dm-"));
  const oldDimediaIds = new Set(oldDimediaAds.map(a => a.id));


  // 2) Set ID-jev, ki so trenutno v feedu (dm-xxx)
  const currentDimediaIds = new Set();

  let addedCount = 0;
  let updatedCount = 0;

  // 3) Dodaj / posodobi oglase iz feeda
  estates.forEach((re) => {
    const oglas = transformRealEstate(re);
    if (!oglas) return;

    currentDimediaIds.add(oglas.id); // npr. "dm-12345"

    const idx = allAds.findIndex((a) => a.id === oglas.id);
    if (idx !== -1) {
      allAds[idx] = oglas;   // posodobi obstoječega
      updatedCount++;
    } else {
      allAds.push(oglas);    // dodaj novega
      addedCount++;
    }
  });

  const deletedIds = [...oldDimediaIds].filter(id => !currentDimediaIds.has(id));
  const deletedCount = deletedIds.length;

  // 4) Po importu očisti: odstrani vse dm- oglase, ki jih v feedu ni več
  const cleanedAds = allAds.filter((a) => {
    if (typeof a.id === "string" && a.id.startsWith("dm-")) {
      // pusti samo tiste dm-xxx, ki so še v feedu
      return currentDimediaIds.has(a.id);
    }
    // tvoji ročni oglasi vedno ostanejo
    return true;
  });

  // 5) Zapiši nazaj
  saveAds(cleanedAds);
  console.log("✅ Dimedia import končan. Oglasi so usklajeni z aktualnim feedom.");

  // 6) Report
  const report = {
    status: "success",
    timestamp: new Date().toISOString(),
    feedCount: estates.length,
    addedCount,
    updatedCount,
    deletedCount,
    deletedIds,
    totalAdsAfterImport: cleanedAds.length,
    totalDimediaAdsAfterImport: cleanedAds.filter(a => typeof a.id === "string" && a.id.startsWith("dm-")).length
  };

  saveDimediaReport(report);

  console.log(`Dodanih: ${addedCount}`);
  console.log(`Posodobljenih: ${updatedCount}`);
  console.log(`Izbrisanih: ${deletedCount}`);
}

// Če zaženeš datoteko direktno: node dimedia-importer.js
if (require.main === module) {
  runDimediaImport().catch((err) => {
    console.error("Napaka pri Dimedia importu:", err);
    process.exit(1);
  });
}

module.exports = { runDimediaImport };
