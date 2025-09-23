// ---------- Helpers ----------
function tsNow() {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, "0");
  return (
    d.getFullYear().toString() +
    pad(d.getMonth() + 1) +
    pad(d.getDate()) +
    "_" +
    pad(d.getHours()) +
    pad(d.getMinutes()) +
    pad(d.getSeconds())
  );
}

function sanitizeFilename(s) {
  return (s || "audio")
    .toString()
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/gi, "-")
    .replace(/^-+|-+$/g, "");
}

// ==== DICTIONARY HELPERS (IPA + AUDIO) ====

const dictCache = new Map();

function sanitizeWordForLookup(word) {
  const m = (word || "")
    .toString()
    .trim()
    .match(/[A-Za-z][A-Za-z'’-]*/);
  return m ? m[0] : "";
}

async function fetchDictionaryInfo(wordRaw) {
  const key = sanitizeWordForLookup(wordRaw).toLowerCase();
  if (!key) return { ipa: "", audioUrl: "" };
  if (dictCache.has(key)) return dictCache.get(key);

  try {
    const res = await fetch(
      `https://api.dictionaryapi.dev/api/v2/entries/en/${encodeURIComponent(
        key
      )}`
    );
    if (!res.ok) throw new Error(String(res.status));
    const data = await res.json();

    const entry = Array.isArray(data) && data[0] ? data[0] : null;
    let ipa = "";
    let audioUrl = "";

    if (entry) {
      // IPA ưu tiên: entry.phonetic -> phonetics[*].text
      ipa =
        entry.phonetic ||
        "" ||
        (entry.phonetics || []).find((p) => p.text)?.text ||
        "";
      // Audio ưu tiên: phonetics có audio != '' (lấy cái đầu tiên)
      const withAudio = (entry.phonetics || []).find(
        (p) => p.audio && p.audio.trim()
      );
      audioUrl = withAudio ? withAudio.audio.trim() : "";
    }
    ipa = (ipa || "").toString().trim();

    const out = { ipa, audioUrl };
    dictCache.set(key, out);
    return out;
  } catch {
    const out = { ipa: "", audioUrl: "" };
    dictCache.set(key, out);
    return out;
  }
}

async function enrichPairsWithDictionary(pairs) {
  const tasks = pairs.map(async (p) => {
    const info = await fetchDictionaryInfo(p.word);
    p.phonetic = info.ipa || "";
    p.audioUrl = info.audioUrl || "";
    return p;
  });
  return Promise.all(tasks);
}

const W = 1080,
  H = 1920;

function loadImageFromFile(file) {
  return new Promise((resolve, reject) => {
    const img = new Image();

    img.onload = () => resolve(img);

    img.onerror = reject;

    img.src = URL.createObjectURL(file);
  });
}

function drawImageCover(
  ctx,
  img,
  dstW,
  dstH,
  srcX = 0,
  srcY = 0,
  srcW = img.width,
  srcH = img.height
) {
  // Draw part of image (src rect) to fill the canvas (cover)

  const srcRatio = srcW / srcH;

  const dstRatio = dstW / dstH;

  let drawW, drawH, dx, dy;

  if (srcRatio > dstRatio) {
    // source wider -> match height

    drawH = dstH;
    drawW = dstH * srcRatio;

    dx = (dstW - drawW) / 2;
    dy = 0;
  } else {
    // source taller -> match width

    drawW = dstW;
    drawH = dstW / srcRatio;

    dx = 0;
    dy = (dstH - drawH) / 2;
  }

  // Create temp canvas to crop src rect cleanly

  const tmp = document.createElement("canvas");

  tmp.width = srcW;
  tmp.height = srcH;

  const tctx = tmp.getContext("2d");

  tctx.drawImage(img, -srcX, -srcY);

  ctx.drawImage(tmp, 0, 0, srcW, srcH, dx, dy, drawW, drawH);
}

function roundedRect(ctx, x, y, w, h, r) {
  const rr = Math.min(r, w / 2, h / 2);

  ctx.beginPath();

  ctx.moveTo(x + rr, y);

  ctx.arcTo(x + w, y, x + w, y + h, rr);

  ctx.arcTo(x + w, y + h, x, y + h, rr);

  ctx.arcTo(x, y + h, x, y, rr);

  ctx.arcTo(x, y, x + w, y, rr);

  ctx.closePath();
}
function applyReadableOverlay(ctx, x, y, w, h, blur = 0) {
  // dark translucent box to improve readability

  ctx.save();

  if (blur > 0) {
    ctx.filter = `blur(${blur}px)`;

    ctx.globalAlpha = 0.6;

    ctx.fillStyle = "#000";

    ctx.fillRect(x - 10, y - 10, w + 20, h + 20);

    ctx.filter = "none";

    ctx.globalAlpha = 1;
  }

  ctx.globalAlpha = 0.45;

  roundedRect(ctx, x, y, w, h, 28);

  ctx.fillStyle = "#0b0f18";

  ctx.fill();

  ctx.restore();
}

function wrapText(ctx, text, maxWidth, lineHeight) {
  const words = text.split(/\s+/);

  const lines = [];

  let line = "";

  for (let i = 0; i < words.length; i++) {
    const test = line ? line + " " + words[i] : words[i];

    const m = ctx.measureText(test).width;

    if (m <= maxWidth) line = test;
    else {
      if (line) lines.push(line);

      line = words[i];
    }
  }

  if (line) lines.push(line);

  // Split by manual newlines as well

  return lines.flatMap((l) => ("" + l).split(/\n/));
}

function autoFontBlock(
  ctx,
  text,
  family,
  weight,
  min,
  max,
  boxW,
  boxH,
  lineGapScale = 1.22
) {
  // Find largest font size that fits into box

  let lo = min,
    hi = max,
    best = min;

  while (lo <= hi) {
    const mid = Math.floor((lo + hi) / 2);

    ctx.font = `${weight} ${mid}px ${family}`;

    const lines = wrapText(ctx, text, boxW, Math.round(mid * lineGapScale));

    const totalH = lines.length * Math.round(mid * lineGapScale);

    const maxLineW = Math.max(1, ...lines.map((l) => ctx.measureText(l).width));

    if (totalH <= boxH && maxLineW <= boxW) {
      best = mid;
      lo = mid + 1;
    } else hi = mid - 1;
  }

  ctx.font = `${weight} ${best}px ${family}`;

  const lh = Math.round(best * lineGapScale);

  return { size: best, lineHeight: lh };
}

function drawParagraph(ctx, text, x, y, w, h, opts = {}) {
  const {
    weight = "600",
    family = 'system-ui, -apple-system, Segoe UI, Roboto, Arial, "Noto Sans JP", sans-serif',

    min = 24,
    max = 72,
    align = "left",
    valign = "middle",
    color = "#eaf0ff",
    shadow = true,
  } = opts;

  ctx.textAlign = align;

  ctx.textBaseline = "top";

  const fit = autoFontBlock(ctx, text, family, weight, min, max, w, h);

  const lines = wrapText(ctx, text, w, fit.lineHeight);

  let startY;

  if (valign === "top") startY = y;
  else if (valign === "middle")
    startY = y + (h - lines.length * fit.lineHeight) / 2;
  else startY = y + h - lines.length * fit.lineHeight;

  ctx.fillStyle = color;

  if (shadow) {
    ctx.shadowColor = "rgba(0,0,0,.7)";

    ctx.shadowBlur = 6;

    ctx.shadowOffsetY = 2;
  } else {
    ctx.shadowColor = "transparent";
  }

  const ax = align === "center" ? x + w / 2 : align === "right" ? x + w : x;

  lines.forEach((line, i) => {
    ctx.fillText(line, ax, startY + i * fit.lineHeight);
  });

  ctx.shadowColor = "transparent";
}
function drawVocabList(ctx, pairs, x, y, w, h) {
  // pairs: [{word, meaning, phonetic?, audioUrl?}]
  const twoCols = pairs.length >= 7;
  const colGap = 28;
  const colW = twoCols ? (w - colGap) / 2 : w;
  const colCount = twoCols ? 2 : 1;
  const rows = Math.ceil(pairs.length / colCount);
  const itemH = (h - (rows - 1) * 16) / rows;

  let idx = 0;
  for (let c = 0; c < colCount; c++) {
    for (let r = 0; r < rows; r++) {
      if (idx >= pairs.length) break;
      const bx = x + c * (colW + (twoCols ? colGap : 0));
      const by = y + r * (itemH + 16);

      applyReadableOverlay(ctx, bx, by, colW, itemH, 0);

      const { word, phonetic = "", meaning } = pairs[idx];

      const hWord = itemH * 0.42;
      const hIpa = itemH * 0.16;
      const hMean = itemH * 0.42;

      drawParagraph(ctx, word || "-", bx + 20, by + 12, colW - 40, hWord - 12, {
        weight: "800",
        max: 54,
        min: 24,
        color: "#f7fbff",
        align: "center",
        valign: "middle",
      });

      drawParagraph(
        ctx,
        phonetic || "\u200B",
        bx + 20,
        by + 12 + hWord,
        colW - 40,
        hIpa,
        {
          weight: "600",
          max: 28,
          min: 16,
          color: "#b6d3ff",
          align: "center",
          valign: "middle",
        }
      );

      drawParagraph(
        ctx,
        meaning || "-",
        bx + 20,
        by + 12 + hWord + hIpa,
        colW - 40,
        hMean - 12,
        {
          weight: "600",
          max: 38,
          min: 20,
          color: "#cfe3ff",
          align: "center",
          valign: "middle",
        }
      );

      idx++;
    }
  }
}

function setDownloadLink(aEl, canvas, filename) {
  aEl.href = canvas.toDataURL("image/png");

  aEl.download = filename;
}

function parseVocabTextarea(raw) {
  // Each line: word — meaning  (em dash or hyphen variants)

  if (!raw.trim()) return [];

  const lines = raw
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter(Boolean);

  const pairs = [];

  for (const line of lines) {
    const m = line.split(/\s*[–—-]+\s*/); // split by any dash

    if (m.length >= 2) {
      const left = m[0].trim();

      const right = m.slice(1).join(" - ").trim();

      pairs.push({ word: left, meaning: right });
    }
  }

  return pairs.slice(0, 10);
}

function drawHeaderChip(ctx, text) {
  const padX = 22,
    padY = 10;

  ctx.font =
    '700 36px system-ui, -apple-system, Segoe UI, Roboto, Arial, "Noto Sans JP", sans-serif';

  const w = ctx.measureText(text).width + padX * 2;

  const h = 56;

  const x = (W - w) / 2,
    y = 36;

  applyReadableOverlay(ctx, x, y, w, h, 0);

  ctx.fillStyle = "#eaf0ff";

  ctx.textAlign = "center";

  ctx.textBaseline = "middle";

  ctx.shadowColor = "rgba(0,0,0,.6)";
  ctx.shadowBlur = 4;
  ctx.shadowOffsetY = 2;

  ctx.fillText(text, W / 2, y + h / 2 + 1);

  ctx.shadowColor = "transparent";
}

// ---------- Tab switching ----------

const tabBtns = document.querySelectorAll(".tab-btn");

tabBtns.forEach((btn) => {
  btn.addEventListener("click", () => {
    tabBtns.forEach((b) => b.classList.remove("active"));

    btn.classList.add("active");

    const t = btn.dataset.tab;

    document
      .querySelectorAll(".tab")
      .forEach((s) => (s.style.display = "none"));

    document.getElementById(t).style.display = "";
  });
});

// ---------- TAB 1 logic ----------

const bg1 = document.getElementById("bg1");

const englishText = document.getElementById("englishText");

const vietnameseMeaning = document.getElementById("vietnameseMeaning");

const vocabList = document.getElementById("vocabList");

const cvLeft = document.getElementById("cvLeft");

const cvMid = document.getElementById("cvMid");

const cvRight = document.getElementById("cvRight");

const dlLeft = document.getElementById("dlLeft");

const dlMid = document.getElementById("dlMid");

const dlRight = document.getElementById("dlRight");

document.getElementById("clearTriptych").addEventListener("click", () => {
  englishText.value = "";

  vietnameseMeaning.value = "";

  vocabList.value = "";

  bg1.value = "";

  [cvLeft, cvMid, cvRight].forEach((cv) =>
    cv.getContext("2d").clearRect(0, 0, W, H)
  );

  [dlLeft, dlMid, dlRight].forEach((a) => {
    a.removeAttribute("href");
  });
});

document
  .getElementById("renderTriptych")
  .addEventListener("click", async () => {
    const f = bg1.files && bg1.files[0];
    if (!f) {
      alert("Vui lòng chọn ảnh nền.");
      return;
    }
    const img = await loadImageFromFile(f);

    const thirdW = Math.floor(img.width / 3);
    const slices = [
      {
        sx: 0,
        sy: 0,
        sw: thirdW,
        sh: img.height,
        canvas: cvLeft,
        mode: "left",
      },
      {
        sx: thirdW,
        sy: 0,
        sw: thirdW,
        sh: img.height,
        canvas: cvMid,
        mode: "mid",
      },
      {
        sx: thirdW * 2,
        sy: 0,
        sw: img.width - thirdW * 2,
        sh: img.height,
        canvas: cvRight,
        mode: "right",
      },
    ];

    let pairs = parseVocabTextarea(vocabList.value);
    if (pairs.length && (pairs.length < 4 || pairs.length > 10)) {
      alert("Danh sách từ vựng nên từ 4 đến 10 mục. Phần vượt quá sẽ bị cắt.");
    }
    // LẤY IPA + AUDIO
    pairs = await enrichPairsWithDictionary(pairs);

    for (const s of slices) {
      const ctx = s.canvas.getContext("2d");
      ctx.clearRect(0, 0, W, H);
      drawImageCover(ctx, img, W, H, s.sx, s.sy, s.sw, s.sh);

      const grad = ctx.createLinearGradient(0, 0, 0, H);
      grad.addColorStop(0, "rgba(0,0,0,0.25)");
      grad.addColorStop(0.5, "rgba(0,0,0,0)");
      grad.addColorStop(1, "rgba(0,0,0,0.35)");
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, W, H);

      if (s.mode === "left") {
        drawHeaderChip(ctx, "ENGLISH");
        const bx = 60,
          by = 220,
          bw = W - 120,
          bh = H - 320;
        applyReadableOverlay(ctx, bx, by, bw, bh, 0);
        drawParagraph(
          ctx,
          englishText.value || "Your English passage goes here...",
          bx + 24,
          by + 24,
          bw - 48,
          bh - 48,
          {
            weight: "700",
            max: 64,
            min: 26,
            align: "center",
            valign: "middle",
            color: "#f3f7ff",
          }
        );
      } else if (s.mode === "mid") {
        drawHeaderChip(ctx, "VOCABULARY");
        const bx = 60,
          by = 220,
          bw = W - 120,
          bh = H - 320;
        drawVocabList(
          ctx,
          pairs.length
            ? pairs
            : [
                { word: "cozy", phonetic: "/ˈkəʊzi/", meaning: "ấm cúng" },
                { word: "lantern", phonetic: "/ˈlæntən/", meaning: "đèn lồng" },
                {
                  word: "melancholy",
                  phonetic: "/ˈmel.əŋ.kɒl.i/",
                  meaning: "u hoài",
                },
                { word: "dawn", phonetic: "/dɔːn/", meaning: "bình minh" },
              ],
          bx,
          by,
          bw,
          bh
        );
      } else {
        drawHeaderChip(ctx, "VIETNAMESE");
        const bx = 60,
          by = 220,
          bw = W - 120,
          bh = H - 320;
        applyReadableOverlay(ctx, bx, by, bw, bh, 0);
        drawParagraph(
          ctx,
          vietnameseMeaning.value || "Nghĩa tiếng Việt của đoạn...",
          bx + 24,
          by + 24,
          bw - 48,
          bh - 48,
          {
            weight: "700",
            max: 64,
            min: 26,
            align: "center",
            valign: "middle",
            color: "#f3f7ff",
          }
        );
      }
    }

    setDownloadLink(dlLeft, cvLeft, "slide-left.png");
    setDownloadLink(dlMid, cvMid, "slide-middle.png");
    setDownloadLink(dlRight, cvRight, "slide-right.png");

    renderAudioUI(pairs);
  });

// ---------- TAB 2 logic (Excel -> one image) ----------

const vocabList2 = document.getElementById("vocabList2"); // NEW
const bg2 = document.getElementById("bg2");
const cvExcel = document.getElementById("cvExcel");
const dlExcel = document.getElementById("dlExcel");

document.getElementById("clearExcel").addEventListener("click", () => {
  vocabList2.value = "";
  bg2.value = "";
  const ctx = cvExcel.getContext("2d");
  ctx.clearRect(0, 0, W, H);
  dlExcel.removeAttribute("href");

  // Ẩn danh sách audio (nếu đang hiện)
  if (typeof audioPanel !== "undefined") {
    audioList.innerHTML = "";
    audioPanel.style.display = "none";
  }
});

function readExcel(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();

    reader.onload = (e) => {
      const data = new Uint8Array(e.target.result);

      const wb = XLSX.read(data, { type: "array" });

      const first = wb.Sheets[wb.SheetNames[0]];

      const rows = XLSX.utils.sheet_to_json(first, {
        header: 1,
        defval: "",
      });

      resolve(rows);
    };

    reader.onerror = reject;

    reader.readAsArrayBuffer(file);
  });
}

function normalizeExcelRows(rows) {
  // Expect 2 columns: Nghĩa | Từ vựng (order flexible)

  // We accept either order; we'll map to {word, meaning}

  const out = [];

  for (const r of rows) {
    if (!r || r.length === 0) continue;

    let a = (r[0] || "").toString().trim();

    let b = (r[1] || "").toString().trim();

    if (!a && !b) continue;

    // Heuristic: if second looks English-like (letters, hyphen), treat as word

    // Otherwise swap to keep word in b

    const looksEnglish = (s) =>
      /^[A-Za-z0-9 .,'’\-()\/]+$/.test(s) && /[A-Za-z]/.test(s);

    let word, meaning;

    if (looksEnglish(b) && !looksEnglish(a)) {
      meaning = a;
      word = b;
    } else if (looksEnglish(a) && !looksEnglish(b)) {
      meaning = b;
      word = a;
    } else {
      // fallback: assume col2 = word

      meaning = a;
      word = b;
    }

    if (word || meaning) out.push({ word: word || "", meaning: meaning || "" });
  }

  return out;
}

document.getElementById("renderExcel").addEventListener("click", async () => {
  const fb = bg2.files && bg2.files[0];
  if (!fb) {
    alert("Vui lòng chọn ảnh nền.");
    return;
  }

  // Lấy dữ liệu từ textarea (tối đa 20 mục cho đẹp)
  let data = parseVocabTextarea(vocabList2.value).slice(0, 20);
  if (data.length === 0) {
    alert('Hãy nhập ít nhất 1 dòng theo định dạng: "từ — nghĩa".');
    return;
  }

  // Lấy IPA + audio từ dictionaryapi.dev (dựa trên helper bạn đã thêm)
  // Nếu bạn dùng bản helper mới: enrichPairsWithDictionary
  if (typeof enrichPairsWithDictionary === "function") {
    data = await enrichPairsWithDictionary(data);
  }

  const img = await loadImageFromFile(fb);

  const ctx = cvExcel.getContext("2d");
  ctx.clearRect(0, 0, W, H);
  drawImageCover(ctx, img, W, H);

  const overlay = ctx.createLinearGradient(0, 0, 0, H);
  overlay.addColorStop(0, "rgba(0,0,0,0.35)");
  overlay.addColorStop(0.5, "rgba(0,0,0,0.15)");
  overlay.addColorStop(1, "rgba(0,0,0,0.45)");
  ctx.fillStyle = overlay;
  ctx.fillRect(0, 0, W, H);

  drawHeaderChip(ctx, "VOCAB BOARD");

  // Board layout
  const bx = 60,
    by = 180,
    bw = W - 120,
    bh = H - 260;
  const cols = data.length >= 13 ? 3 : 2;
  const gapX = 24,
    gapY = 18;
  const cellW = (bw - gapX * (cols - 1)) / cols;
  const rowsCount = Math.ceil(data.length / cols);
  const cellH = (bh - gapY * (rowsCount - 1)) / rowsCount;

  let idx = 0;
  for (let r = 0; r < rowsCount; r++) {
    for (let c = 0; c < cols; c++) {
      if (idx >= data.length) break;
      const cx = bx + c * (cellW + gapX);
      const cy = by + r * (cellH + gapY);
      applyReadableOverlay(ctx, cx, cy, cellW, cellH, 0);

      const item = data[idx];
      const hWord = cellH * 0.42,
        hIpa = cellH * 0.16,
        hMean = cellH * 0.42;

      // Căn giữa từ / IPA / nghĩa
      drawParagraph(
        ctx,
        item.word || "-",
        cx + 18,
        cy + 12,
        cellW - 36,
        hWord - 12,
        {
          weight: "800",
          max: 42,
          min: 20,
          color: "#f7fbff",
          align: "center",
          valign: "middle",
        }
      );
      drawParagraph(
        ctx,
        item.phonetic || "\u200B",
        cx + 18,
        cy + 12 + hWord,
        cellW - 36,
        hIpa,
        {
          weight: "600",
          max: 26,
          min: 14,
          color: "#b6d3ff",
          align: "center",
          valign: "middle",
        }
      );
      drawParagraph(
        ctx,
        item.meaning || "-",
        cx + 18,
        cy + 12 + hWord + hIpa,
        cellW - 36,
        hMean - 12,
        {
          weight: "600",
          max: 30,
          min: 18,
          color: "#dbe9ff",
          align: "center",
          valign: "middle",
        }
      );

      idx++;
    }
  }

  setDownloadLink(dlExcel, cvExcel, "vocab-board.png");

  // Hiển thị danh sách audio (nếu bạn đã thêm audioPanel ở trước đó)
  if (typeof renderAudioUI === "function") {
    renderAudioUI(data);
  }
});

// Prebind download links initially (blank)

[cvLeft, cvMid, cvRight, cvExcel].forEach((cv, i) => {
  const a = [dlLeft, dlMid, dlRight, dlExcel][i];

  a.addEventListener("click", (e) => {
    if (!a.href) {
      e.preventDefault();
      alert("Hãy tạo ảnh trước khi tải.");
    }
  });
});

// ====== AUDIO UI (dùng chung) ======
const audioPanel = document.getElementById("audioPanel");
const audioList = document.getElementById("audioList");
const zipAllBtn = document.getElementById("zipAllBtn");
const clearAudioBtn = document.getElementById("clearAudioBtn");

let lastAudioPairs = []; // lưu cặp [{word, phonetic, meaning, audioUrl}...]

function sanitizeFilename(s) {
  return (s || "audio")
    .toString()
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function renderAudioUI(pairs) {
  // Chỉ lấy những từ có audioUrl (nếu không có vẫn liệt kê xám)
  audioList.innerHTML = "";
  lastAudioPairs = pairs.slice();

  pairs.forEach((p) => {
    const row = document.createElement("div");
    row.style.display = "grid";
    row.style.gridTemplateColumns = "1fr auto auto";
    row.style.alignItems = "center";
    row.style.gap = "10px";
    row.style.border = "1px solid #334155";
    row.style.borderRadius = "10px";
    row.style.padding = "10px 12px";
    row.style.background = "#0d1626";

    const text = document.createElement("div");
    text.innerHTML = `<div style="font-weight:700">${p.word || "-"}</div>
                      <div style="color:#9fb7d9; font-size:12px">${
                        p.phonetic || ""
                      }</div>`;
    const playBtn = document.createElement("button");
    playBtn.className = "btn secondary";
    playBtn.textContent = "▶ Phát";
    playBtn.disabled = !p.audioUrl;
    playBtn.addEventListener("click", () => {
      if (!p.audioUrl) {
        alert("Không có audio cho từ này.");
        return;
      }
      const audio = new Audio(p.audioUrl);
      audio.play().catch(() => alert("Không phát được audio."));
    });

    // Nút tải: fetch blob + saveAs (không mở trang)
    const dlBtn = document.createElement("button");
    dlBtn.className = "btn";
    dlBtn.textContent = "⬇ Tải";
    dlBtn.disabled = !p.audioUrl;
    dlBtn.addEventListener("click", async () => {
      if (!p.audioUrl) {
        alert("Không có audio cho từ này.");
        return;
      }
      try {
        dlBtn.disabled = true;
        dlBtn.textContent = "Đang tải...";
        const resp = await fetch(p.audioUrl, { mode: "cors" });
        if (!resp.ok) throw new Error("Fetch audio lỗi: " + resp.status);
        const blob = await resp.blob();
        const fname = `${tsNow()}_${sanitizeFilename(p.word)}.mp3`;
        // Dùng FileSaver (đã import)
        saveAs(blob, fname);
      } catch (e) {
        console.error(e);
        alert("Không tải được audio.");
      } finally {
        dlBtn.disabled = false;
        dlBtn.textContent = "⬇ Tải";
      }
    });

    row.appendChild(text);
    row.appendChild(playBtn);
    row.appendChild(dlBtn);
    audioList.appendChild(row);
  });

  audioPanel.style.display = pairs.length ? "" : "none";
}

clearAudioBtn.addEventListener("click", () => {
  lastAudioPairs = [];
  audioList.innerHTML = "";
  audioPanel.style.display = "none";
});

// ZIP tất cả audio
zipAllBtn.addEventListener("click", async () => {
  const items = lastAudioPairs.filter((p) => p.audioUrl);
  if (!items.length) {
    alert("Không có audio để tải.");
    return;
  }

  zipAllBtn.disabled = true;
  zipAllBtn.textContent = "Đang gom ZIP...";
  try {
    const zip = new JSZip();
    // fetch tuần tự để tránh nghẽn (hoặc Promise.all nếu bạn muốn nhanh)
    for (const p of items) {
      const resp = await fetch(p.audioUrl);
      if (!resp.ok) continue;
      const blob = await resp.blob();
      const arrBuf = await blob.arrayBuffer();
      const name = sanitizeFilename(`${p.word}.mp3`);
      zip.file(name, arrBuf);
    }
    const zipBlob = await zip.generateAsync({ type: "blob" });
    saveAs(zipBlob, "vocab-audio.zip");
  } catch (e) {
    console.error(e);
    alert("Không thể tạo zip audio.");
  } finally {
    zipAllBtn.disabled = false;
    zipAllBtn.textContent = "⬇ Tải tất cả (.zip)";
  }
});
