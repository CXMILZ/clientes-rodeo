/* =========================================================
   RODEO STUDIOS — PORTAL CLIENTE & ADMIN APP (clientes.rodeo.lat)
   ========================================================= */

const PORTAL_API_URL = "https://script.google.com/macros/s/AKfycbyu_ydxe_W0ZK-whOFUujI96h6FbIXBmHKv-2am2IC068zLj0mQPLf2dHMG9o6dvCERTA/exechttps://script.google.com/macros/s/AKfycbzjI7kSwyBRDIZy2P3eYZnZtpDvJtyeM_03LmllFGbt0dWaK5T1AIH3P1ZqmIDJOd8d/exec";

const STORAGE_ADMIN_PIN = "rodeo_portal_admin_pin_v4";
const STORAGE_CLIENT_SESSION = "rodeo_portal_client_session_v4";
const MAX_WEB_PHOTOS = 15;
const MAX_CHANGE_SELECTION = 3;

let adminState = {
  pin: "",
  config: {},
  mainClients: [],
  folders: []
};

let clientSession = {
  clientCode: "",
  password: "",
  brandName: "",
  data: null,
  activeFolderPath: null,
  activeCategory: null,
  currentCategoryItems: [],
  lightboxIndex: 0,
  changeMode: false,
  selectedChangeNames: []
};

function showToast(msg) {
  const el = document.getElementById("toast");
  if (!el) return;
  el.textContent = msg;
  el.classList.add("show");
  clearTimeout(window.__toastTimer);
  window.__toastTimer = setTimeout(() => el.classList.remove("show"), 3200);
}

function escapeHtml(str) {
  return String(str || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function formatBytes(bytes) {
  const n = Number(bytes) || 0;
  if (n <= 0) return "";
  if (n < 1024) return n + " B";
  if (n < 1024 * 1024) return (n / 1024).toFixed(1) + " KB";
  return (n / (1024 * 1024)).toFixed(2) + " MB";
}

function normalizeClientCode(rawNumber) {
  let clean = String(rawNumber || "").trim().toUpperCase();
  clean = clean.replace(/^CLI[-_\s]*/i, "");
  return clean ? "CLI-" + clean : "";
}

function stripCliPrefix(code) {
  return String(code || "").trim().toUpperCase().replace(/^CLI[-_\s]*/i, "");
}

function isExpiredFolder(status) {
  const s = String(status || "").toUpperCase();
  return s === "VENCIDO" || s === "VENCIDO_21D" || s === "VENCIDO_120D";
}

function isFolderViewable(status) {
  const s = String(status || "").toUpperCase();
  return s === "ACTIVO" || s === "POR_APROBAR";
}

function canDownloadFile(folder, file) {
  const status = String(folder.status || "").toUpperCase();
  if (status === "POR_APROBAR") return false;
  if (file.isYoutube) return false;
  const mode = (folder.downloadMode || "TODO").toUpperCase();
  if (mode === "NINGUNO") return false;
  if (mode === "SOLO_IMAGENES") return Boolean(file.isImage);
  if (mode === "SOLO_VIDEOS") return Boolean(file.isVideo);
  return true;
}

function getFileCategoryKey(file) {
  if (file.isImage) return "fotos";
  if (file.isVideo || file.isYoutube) return "videos";
  if (file.isPdf) return "pdfs";
  return "archivos";
}

function getCategoryLabel(catKey) {
  if (catKey === "fotos") return "Fotografías";
  if (catKey === "videos") return "Videos";
  if (catKey === "pdfs") return "PDFs";
  return "Archivos";
}

function buildPdfViewerUrl(rawUrl) {
  return "https://docs.google.com/viewer?url=" + encodeURIComponent(rawUrl) + "&embedded=true";
}

function sleepMs(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

async function callPortalApi(payload) {
  if (!PORTAL_API_URL || PORTAL_API_URL.includes("PEGA_AQUI")) {
    throw new Error("Falta configurar PORTAL_API_URL en app.js.");
  }

  let lastErr = null;
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const res = await fetch(PORTAL_API_URL, {
        method: "POST",
        headers: { "Content-Type": "text/plain;charset=utf-8" },
        body: JSON.stringify(payload)
      });
      const data = await res.json();
      if (!data.ok) {
        const msg = data.error || "No se pudo validar el acceso.";
        if (attempt < 3 && msg.toLowerCase().includes("error leyendo github")) {
          lastErr = new Error(msg);
          await sleepMs(350 * attempt);
          continue;
        }
        throw new Error(msg);
      }
      return data;
    } catch (err) {
      lastErr = err;
      if (attempt < 3) {
        await sleepMs(350 * attempt);
      }
    }
  }

  throw lastErr || new Error("No se pudo conectar con el portal.");
}

/* =========================================================
1. LÓGICA DE VISTA CLIENTE (index.html)
   ========================================================= */
function initClientPortal() {
  const form = document.getElementById("clientSearchForm");
  if (!form) return;

  const numInput = document.getElementById("clientNumberInput");
  const passInput = document.getElementById("clientPasswordInput");
  const brandInput = document.getElementById("clientBrandInput");
  const errorEl = document.getElementById("clientErrorMsg");

  const accessSection = document.getElementById("accessSection");
  const foldersView = document.getElementById("portalFoldersView");
  const singleFolderView = document.getElementById("portalSingleFolderView");
  const foldersListGrid = document.getElementById("foldersListGrid");

  numInput.addEventListener("input", () => {
    numInput.value = numInput.value.replace(/^CLI[-_\s]*/i, "");
  });

  async function authenticateClient(clientCode, password, brandName, silent = false) {
    if (!clientCode || !password) {
      if (!silent) {
        errorEl.textContent = "Ingresa tu número de cliente y contraseña.";
        errorEl.style.display = "block";
      }
      return;
    }

    if (!silent) errorEl.style.display = "none";
    const btn = document.getElementById("btnSearchClient");
    if (btn && !silent) {
      btn.disabled = true;
      btn.textContent = "Verificando...";
    }

    try {
      const data = await callPortalApi({
        action: "getClientPortal",
        clientCode: clientCode,
        password: password,
        brandName: brandName || ""
      });

      clientSession = {
        clientCode: clientCode,
        password: password,
        brandName: brandName || "",
        data: data,
        activeFolderPath: null,
        activeCategory: null,
        currentCategoryItems: [],
        lightboxIndex: 0,
        changeMode: false,
        selectedChangeNames: []
      };
      localStorage.setItem(STORAGE_CLIENT_SESSION, JSON.stringify({
        clientCode: clientCode,
        password: password,
        brandName: brandName || ""
      }));

      showFoldersLevel();
    } catch (err) {
      localStorage.removeItem(STORAGE_CLIENT_SESSION);
      if (!silent) {
        errorEl.textContent = err.message;
        errorEl.style.display = "block";
      }
      accessSection.style.display = "block";
      foldersView.style.display = "none";
      singleFolderView.style.display = "none";
    } finally {
      if (btn) {
        btn.disabled = false;
        btn.textContent = "Ver entregas";
      }
    }
  }

  function showFoldersLevel() {
    const data = clientSession.data;
    if (!data) return;
    const client = data.client;

    document.getElementById("clientIdBadge").textContent = client.id_cliente || "ACCESO";
    document.getElementById("clientDisplayName").textContent = client.name;

    const waNumber = data.whatsapp || "573011466458";
    const waText = encodeURIComponent("Hola Rodeo Studios, consulta sobre entrega (" + (client.id_cliente || client.name) + ").");
    document.getElementById("btnWhatsappHelp").href = "https://wa.me/" + waNumber + "?text=" + waText;

    foldersListGrid.innerHTML = "";
    (client.folders || []).forEach(folder => {
      const status = String(folder.status || "").toUpperCase();
      const expired = isExpiredFolder(status);
      const viewable = isFolderViewable(status);
      const isApproval = status === "POR_APROBAR";

      const badgeClass = status === "ACTIVO"
        ? "badge-active"
        : ((isApproval || expired) ? "badge-warning" : "badge-inactive");

      const badgeText = expired ? "VENCIDO" : status.replace("_", " ");
      const fileCount = (folder.files || []).length;

      let daysTxt = "";
      if (expired) {
        daysTxt = folder.expiresAt ? `Vencido (${folder.expiresAt})` : "Vencido";
      } else if (typeof folder.daysRemaining === "number") {
        daysTxt = folder.daysRemaining >= 0 ? `${folder.daysRemaining} días restantes` : "Plazo vencido";
      }

      const card = document.createElement("div");
      card.className = "folder-section" + (expired ? " folder-expired-card" : "");
      card.style.marginBottom = "0";

      const expiredDesc = folder.message || "Proyecto vencido. Encuentra tus archivos en Google Drive.";
      const activeDesc = viewable
        ? `${fileCount} elemento${fileCount === 1 ? "" : "s"}`
        : escapeHtml(folder.message || "Acceso no disponible");

      let actionButtonHtml = "";
      if (expired) {
        if (folder.driveUrl) {
          actionButtonHtml = `
            <a href="${escapeHtml(folder.driveUrl)}" target="_blank" rel="noopener noreferrer" class="btn btn-expired-drive btn-sm" style="width:100%;">
              Ir a Drive
            </a>
          `;
        } else {
          actionButtonHtml = `
            <button type="button" class="btn btn-expired-drive btn-sm js-expired-no-drive" style="width:100%;">
              Ir a Drive
            </button>
          `;
        }
      } else {
        actionButtonHtml = `
          <button type="button" class="btn ${viewable ? "btn-primary" : "btn-secondary"} btn-sm js-open-folder" data-path="${escapeHtml(folder.folderPath)}" style="width:100%;">
            ${isApproval ? "Revisar para aprobar" : (viewable ? "Abrir carpeta" : "Ver estado")}
          </button>
        `;
      }

      card.innerHTML = `
        <div style="display:flex; justify-content:space-between; align-items:flex-start; gap:0.5rem; margin-bottom:0.65rem; flex-wrap:wrap;">
          <span class="badge ${badgeClass}">${escapeHtml(badgeText)}</span>
          <span style="font-size:0.75rem; color:${expired ? "#fcd34d" : "var(--text-muted)"};">${escapeHtml(daysTxt)}</span>
        </div>
        <h3 style="font-size:1.05rem; font-weight:800; margin-bottom:0.25rem;">${escapeHtml(folder.projectName)}</h3>
        <p style="font-size:0.82rem; color:${expired ? "#fde68a" : "var(--text-secondary)"}; margin-bottom:1rem;">
          ${expired ? escapeHtml(expiredDesc) : activeDesc}
        </p>
        ${actionButtonHtml}
      `;
      foldersListGrid.appendChild(card);
    });

    accessSection.style.display = "none";
    singleFolderView.style.display = "none";
    foldersView.style.display = "block";
  }

  function showSingleFolderLevel(folderPath) {
    const data = clientSession.data;
    if (!data) return;
    const folder = (data.client.folders || []).find(f => f.folderPath === folderPath);
    if (!folder) return;

    clientSession.activeFolderPath = folderPath;
    clientSession.changeMode = false;
    clientSession.selectedChangeNames = [];

    const status = String(folder.status || "").toUpperCase();
    const expired = isExpiredFolder(status);
    const viewable = isFolderViewable(status);
    const isApproval = status === "POR_APROBAR";

    document.getElementById("activeFolderTitle").textContent = folder.projectName;

    const daysTxt = expired
      ? (folder.expiresAt ? `Vencido (${folder.expiresAt})` : "Vencido")
      : (typeof folder.daysRemaining === "number"
        ? (folder.daysRemaining >= 0 ? `Disponible por ${folder.daysRemaining} días (${folder.expiresAt})` : `Vencido (${folder.expiresAt})`)
        : "");
    document.getElementById("activeFolderMeta").textContent = daysTxt;

    const actionsBox = document.getElementById("activeFolderActions");
    actionsBox.innerHTML = "";
    if ((status === "ACTIVO" || expired) && folder.driveUrl) {
      const driveBtn = document.createElement("a");
      driveBtn.href = folder.driveUrl;
      driveBtn.target = "_blank";
      driveBtn.rel = "noopener noreferrer";
      driveBtn.className = expired ? "btn btn-expired-drive btn-sm" : "btn btn-primary btn-sm";
      driveBtn.textContent = expired ? "Ir a Drive" : "Abrir en Google Drive";
      actionsBox.appendChild(driveBtn);
    }

    const bannerBox = document.getElementById("activeFolderBanner");
    const tabsBox = document.getElementById("activeFolderTabs");
    const contentBox = document.getElementById("activeFolderContent");
    const waNumber = data.whatsapp || "573011466458";

    bannerBox.innerHTML = "";
    tabsBox.style.display = "none";
    tabsBox.innerHTML = "";

    if (!viewable) {
      const msg = escapeHtml(folder.message || "Proyecto vencido. Encuentra tus archivos en Google Drive.");
      const waUnlock = encodeURIComponent(`Hola Rodeo Studios, consulta sobre "${folder.projectName}" (${clientSession.clientCode}).`);
      const driveAction = folder.driveUrl
        ? `<a href="${escapeHtml(folder.driveUrl)}" target="_blank" rel="noopener noreferrer" class="btn btn-expired-drive btn-sm">Ir a Drive</a>`
        : `<a href="https://wa.me/${waNumber}?text=${waUnlock}" target="_blank" rel="noopener" class="btn btn-secondary btn-sm">Consultar por WhatsApp</a>`;

      contentBox.innerHTML = `
        <div class="${expired ? "expired-banner" : "blocked-banner"}">
          <div>
            <strong style="color: ${expired ? "#fcd34d" : "#fca5a5"}; display: block; margin-bottom: 0.2rem;">${expired ? "Proyecto vencido" : "Acceso restringido (" + escapeHtml(status) + ")"}</strong>
            <span style="font-size: 0.86rem; color: var(--text-secondary);">${msg}</span>
          </div>
          ${driveAction}
        </div>
      `;
    } else if (!folder.files || folder.files.length === 0) {
      contentBox.innerHTML = `<div class="folder-section"><p style="color: var(--text-secondary); font-size: 0.88rem;">Carpeta sin archivos publicados todavía.</p></div>`;
    } else {
      if (isApproval) {
        renderApprovalBanner(folder, waNumber);
      }

      const categoryOrder = ["fotos", "videos", "pdfs", "archivos"];
      const availableCategories = categoryOrder.filter(cat =>
        folder.files.some(f => getFileCategoryKey(f) === cat)
      );

      clientSession.activeCategory = availableCategories[0] || "fotos";

      if (availableCategories.length >= 2) {
        tabsBox.style.display = "flex";
        tabsBox.innerHTML = availableCategories.map(cat => {
          const count = folder.files.filter(f => getFileCategoryKey(f) === cat).length;
          const activeClass = cat === clientSession.activeCategory ? "active" : "";
          return `
            <button type="button" class="category-tab ${activeClass}" data-cat="${cat}">
              <span>${getCategoryLabel(cat)}</span>
              <span class="category-count">${count}</span>
            </button>
          `;
        }).join("");
      }

      renderActiveCategoryGrid(folder);
    }

    foldersView.style.display = "none";
    singleFolderView.style.display = "block";
  }

  function renderApprovalBanner(folder, waNumber) {
    const bannerBox = document.getElementById("activeFolderBanner");
    const clientLabel = `${clientSession.data?.client?.name || ""} (${clientSession.clientCode})`.trim();
    const approveMsg = encodeURIComponent(
      `Hola Rodeo Studios, soy ${clientLabel}. Apruebo el proyecto "${folder.projectName}" y los resultados entregados.`
    );
    const approveUrl = `https://wa.me/${waNumber}?text=${approveMsg}`;

    const selected = clientSession.selectedChangeNames || [];
    const boldList = selected.map(name => `*${name}*`).join(", ");
    const changeMsg = encodeURIComponent(
      selected.length > 0
        ? `Hola Rodeo Studios, soy ${clientLabel}. Me gustaría hacer cambios a ${boldList} del proyecto "${folder.projectName}".`
        : `Hola Rodeo Studios, soy ${clientLabel}. Me gustaría pedir cambios en el proyecto "${folder.projectName}".`
    );
    const changeUrl = `https://wa.me/${waNumber}?text=${changeMsg}`;

    bannerBox.innerHTML = `
      <div class="approval-banner">
        <div>
          <strong style="color: #fcd34d; display: block; font-size: 0.88rem;">Vista previa para aprobación</strong>
          <span style="font-size: 0.8rem; color: var(--text-secondary);">Revisa tu material y confírmanos por WhatsApp para liberar la entrega final.</span>
        </div>
        <div style="display:flex; gap:0.5rem; flex-wrap:wrap;">
          <a href="${approveUrl}" target="_blank" rel="noopener noreferrer" class="btn btn-primary btn-sm">Aprobar</a>
          <button type="button" id="btnToggleChangeMode" class="btn ${clientSession.changeMode ? "btn-primary" : "btn-secondary"} btn-sm">
            ${clientSession.changeMode ? "Cancelar selección" : "Pedir cambios"}
          </button>
        </div>
      </div>
      ${clientSession.changeMode ? `
        <div class="change-picker-bar">
          <div style="font-size:0.82rem; color:var(--text-secondary);">
            Selecciona hasta <strong>${MAX_CHANGE_SELECTION}</strong> archivos para pedir cambios:
            <strong style="color:#fcd34d;">${selected.length}/${MAX_CHANGE_SELECTION}</strong>
            ${selected.length > 0 ? `<div style="margin-top:0.25rem; font-size:0.78rem; color:var(--text-primary);">${selected.map(n => `<strong>${escapeHtml(n)}</strong>`).join(", ")}</div>` : ""}
          </div>
          <a href="${changeUrl}" target="_blank" rel="noopener noreferrer" class="btn btn-primary btn-sm">
            Enviar solicitud (${selected.length})
          </a>
        </div>
      ` : ""}
    `;

    const toggleBtn = document.getElementById("btnToggleChangeMode");
    if (toggleBtn) {
      toggleBtn.addEventListener("click", () => {
        clientSession.changeMode = !clientSession.changeMode;
        if (!clientSession.changeMode) {
          clientSession.selectedChangeNames = [];
        }
        renderApprovalBanner(folder, waNumber);
        renderActiveCategoryGrid(folder);
      });
    }
  }

  function renderActiveCategoryGrid(folder) {
    const contentBox = document.getElementById("activeFolderContent");
    const isApproval = String(folder.status || "").toUpperCase() === "POR_APROBAR";
    const allCatItems = (folder.files || []).filter(f => getFileCategoryKey(f) === clientSession.activeCategory);

    let items = allCatItems;
    let isLimitedPhotos = false;
    if (clientSession.activeCategory === "fotos" && allCatItems.length > MAX_WEB_PHOTOS) {
      items = allCatItems.slice(0, MAX_WEB_PHOTOS);
      isLimitedPhotos = true;
    }

    clientSession.currentCategoryItems = items;

    if (items.length === 0) {
      contentBox.innerHTML = `<div class="folder-section"><p style="color: var(--text-secondary); font-size: 0.88rem;">No hay elementos en esta categoría.</p></div>`;
      return;
    }

    const watermarkHtml = isApproval ? `<div class="watermark-overlay"></div>` : "";
    const protectedClass = isApproval ? "protected" : "";

    const driveNoticeHtml = isLimitedPhotos ? `
      <div class="drive-limit-notice">
        <span>Se están mostrando ${MAX_WEB_PHOTOS} fotos destacadas en la web. Para mirar la galería completa, ingresa a Google Drive.</span>
        ${folder.driveUrl ? `<a href="${escapeHtml(folder.driveUrl)}" target="_blank" rel="noopener noreferrer" class="btn btn-secondary btn-sm">Ir a Drive</a>` : ""}
      </div>
    ` : "";

    const cards = items.map((file, idx) => {
      const allowThisFile = canDownloadFile(folder, file);
      const pdfViewerUrl = file.isPdf ? buildPdfViewerUrl(file.previewUrl) : "";
      const isSelected = isApproval && clientSession.changeMode && clientSession.selectedChangeNames.includes(file.name);

      let thumbHtml = `<div class="media-file-icon">ARCHIVO</div>`;
      if (file.isPdf) {
        thumbHtml = `
          <div class="media-file-icon">
            <span class="pdf-pill">PDF</span>
            <span style="font-size:0.74rem; color:var(--text-secondary);">Tocar para abrir</span>
          </div>
        `;
      } else if (file.isImage) {
        thumbHtml = `<img src="${escapeHtml(file.previewUrl)}" alt="${escapeHtml(file.name)}" loading="lazy" draggable="false" />`;
      } else if (file.isYoutube) {
        thumbHtml = `
          <img src="${escapeHtml(file.previewUrl)}" alt="${escapeHtml(file.name)}" loading="lazy" draggable="false" />
          <div class="media-play-badge"><div class="media-play-circle">▶</div></div>
        `;
      } else if (file.isVideo) {
        thumbHtml = `
          <video src="${escapeHtml(file.previewUrl)}" muted preload="metadata"></video>
          <div class="media-play-badge"><div class="media-play-circle">▶</div></div>
        `;
      }

      let actionHtml = `<span class="badge badge-neutral" style="justify-content: center;">${isApproval ? "Por aprobar" : "Vista previa"}</span>`;
      if (isApproval && clientSession.changeMode) {
        actionHtml = `
          <button type="button" class="btn ${isSelected ? "btn-primary" : "btn-secondary"} btn-sm js-select-change" data-name="${escapeHtml(file.name)}" style="width:100%;">
            ${isSelected ? "Seleccionada ✓" : "Seleccionar"}
          </button>
        `;
      } else if (file.isPdf) {
        actionHtml = `
          <div style="display:flex; flex-direction:column; gap:0.35rem;">
            <a href="${escapeHtml(pdfViewerUrl)}" target="_blank" rel="noopener noreferrer" class="btn btn-secondary btn-sm" style="width: 100%;">Ver PDF</a>
            ${allowThisFile && file.downloadUrl ? `<a href="${escapeHtml(file.downloadUrl)}" download="${escapeHtml(file.name)}" class="btn btn-primary btn-sm" style="width: 100%;">Descargar</a>` : ""}
          </div>
        `;
      } else if (allowThisFile && file.downloadUrl) {
        actionHtml = `<a href="${escapeHtml(file.downloadUrl)}" download="${escapeHtml(file.name)}" class="btn btn-primary btn-sm" style="width: 100%;">Descargar</a>`;
      }

      return `
        <div class="media-item ${isSelected ? "selected-for-change" : ""}">
          <div class="media-thumb ${protectedClass}" data-idx="${idx}" data-pdf-url="${escapeHtml(pdfViewerUrl)}">
            ${thumbHtml}
            ${watermarkHtml}
          </div>
          <div class="media-body">
            <div>
              <div class="media-name">${escapeHtml(file.name)}</div>
              ${file.size ? `<div class="media-meta">${formatBytes(file.size)}</div>` : ""}
            </div>
            ${actionHtml}
          </div>
        </div>
      `;
    }).join("");

    contentBox.innerHTML = `${driveNoticeHtml}<div class="media-grid">${cards}</div>${driveNoticeHtml}`;
  }

  document.getElementById("activeFolderTabs").addEventListener("click", e => {
    const tab = e.target.closest(".category-tab");
    if (!tab) return;
    const cat = tab.dataset.cat;
    if (!cat || cat === clientSession.activeCategory) return;

    clientSession.activeCategory = cat;
    document.querySelectorAll("#activeFolderTabs .category-tab").forEach(btn => {
      btn.classList.toggle("active", btn.dataset.cat === cat);
    });

    const folder = (clientSession.data?.client?.folders || []).find(f => f.folderPath === clientSession.activeFolderPath);
    if (folder) renderActiveCategoryGrid(folder);
  });

  form.addEventListener("submit", e => {
    e.preventDefault();
    authenticateClient(
      normalizeClientCode(numInput.value),
      String(passInput.value || "").trim(),
      String(brandInput.value || "").trim(),
      false
    );
  });

  foldersListGrid.addEventListener("click", e => {
    const noDriveBtn = e.target.closest(".js-expired-no-drive");
    if (noDriveBtn) {
      showToast("Proyecto vencido. Encuentra tus archivos en Google Drive.");
      return;
    }
    const btn = e.target.closest(".js-open-folder");
    if (!btn) return;
    showSingleFolderLevel(btn.dataset.path);
  });

  document.getElementById("btnBackToFolders").addEventListener("click", () => {
    showFoldersLevel();
  });

  document.getElementById("btnChangeClient").addEventListener("click", () => {
    localStorage.removeItem(STORAGE_CLIENT_SESSION);
    clientSession.data = null;
    passInput.value = "";
    foldersView.style.display = "none";
    singleFolderView.style.display = "none";
    accessSection.style.display = "block";
    numInput.focus();
  });

  document.addEventListener("contextmenu", e => {
    if (e.target.closest(".protected")) {
      e.preventDefault();
    }
  });

  const lightbox = document.getElementById("lightboxModal");
  const lightboxContent = document.getElementById("lightboxContent");
  const lightboxMediaBox = document.getElementById("lightboxMediaBox");
  const lightboxCaption = document.getElementById("lightboxCaption");
  const lightboxCounter = document.getElementById("lightboxCounter");
  const lightboxHintText = document.getElementById("lightboxHintText");
  const lightboxDl = document.getElementById("lightboxDownloadBtn");
  const prevBtn = document.getElementById("lightboxPrevBtn");
  const nextBtn = document.getElementById("lightboxNextBtn");

  function openLightboxAt(index) {
    const items = clientSession.currentCategoryItems || [];
    if (items.length === 0) return;
    const total = items.length;
    const safeIdx = ((index % total) + total) % total;
    clientSession.lightboxIndex = safeIdx;

    const file = items[safeIdx];
    const folder = (clientSession.data?.client?.folders || []).find(f => f.folderPath === clientSession.activeFolderPath);
    const isApproval = folder && String(folder.status || "").toUpperCase() === "POR_APROBAR";
    const allowThisFile = folder ? canDownloadFile(folder, file) : false;

    lightboxMediaBox.classList.toggle("protected", Boolean(isApproval));
    const watermarkHtml = isApproval ? `<div class="watermark-overlay"></div>` : "";

    if (file.isYoutube && file.embedUrl) {
      lightboxMediaBox.innerHTML = `
        <div class="lightbox-youtube-wrap">
          <iframe
            src="${escapeHtml(file.embedUrl)}"
            title="${escapeHtml(file.name)}"
            allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
            allowfullscreen
          ></iframe>
          ${watermarkHtml}
        </div>
      `;
    } else if (file.isVideo) {
      lightboxMediaBox.innerHTML = `
        <video src="${escapeHtml(file.previewUrl)}" controls autoplay></video>
        ${watermarkHtml}
      `;
    } else {
      lightboxMediaBox.innerHTML = `
        <img src="${escapeHtml(file.previewUrl)}" alt="${escapeHtml(file.name)}" draggable="false" />
        ${watermarkHtml}
      `;
    }

    lightboxCaption.textContent = file.name;
    lightboxCounter.textContent = total > 1 ? `${safeIdx + 1} / ${total}` : "";
    lightboxHintText.textContent = total > 1 ? "Desliza para ver la siguiente" : "Vista previa";
    prevBtn.style.display = total > 1 ? "grid" : "none";
    nextBtn.style.display = total > 1 ? "grid" : "none";

    if (allowThisFile && file.downloadUrl) {
      lightboxDl.href = file.downloadUrl;
      lightboxDl.setAttribute("download", file.name);
      lightboxDl.style.display = "inline-flex";
    } else {
      lightboxDl.style.display = "none";
    }

    lightbox.classList.add("open");
  }

  function closeLightbox() {
    lightbox.classList.remove("open");
    lightboxMediaBox.innerHTML = "";
  }

  document.getElementById("activeFolderContent").addEventListener("click", e => {
    const selBtn = e.target.closest(".js-select-change");
    if (selBtn) {
      const fileName = selBtn.dataset.name;
      if (!fileName) return;
      const idx = clientSession.selectedChangeNames.indexOf(fileName);
      if (idx >= 0) {
        clientSession.selectedChangeNames.splice(idx, 1);
      } else {
        if (clientSession.selectedChangeNames.length >= MAX_CHANGE_SELECTION) {
          showToast(`Solo puedes seleccionar hasta ${MAX_CHANGE_SELECTION} archivos.`);
          return;
        }
        clientSession.selectedChangeNames.push(fileName);
      }
      const folder = (clientSession.data?.client?.folders || []).find(f => f.folderPath === clientSession.activeFolderPath);
      const waNumber = clientSession.data?.whatsapp || "573011466458";
      if (folder) {
        renderApprovalBanner(folder, waNumber);
        renderActiveCategoryGrid(folder);
      }
      return;
    }

    const thumb = e.target.closest(".media-thumb");
    if (!thumb) return;
    const pdfUrl = thumb.dataset.pdfUrl;
    if (pdfUrl) {
      window.open(pdfUrl, "_blank", "noopener,noreferrer");
      return;
    }
    const itemIdx = Number(thumb.dataset.idx);
    if (!isNaN(itemIdx)) {
      if (clientSession.changeMode) {
        const fileObj = clientSession.currentCategoryItems[itemIdx];
        if (fileObj && fileObj.name) {
          const existingIdx = clientSession.selectedChangeNames.indexOf(fileObj.name);
          if (existingIdx >= 0) {
            clientSession.selectedChangeNames.splice(existingIdx, 1);
          } else {
            if (clientSession.selectedChangeNames.length >= MAX_CHANGE_SELECTION) {
              showToast(`Solo puedes seleccionar hasta ${MAX_CHANGE_SELECTION} archivos.`);
              return;
            }
            clientSession.selectedChangeNames.push(fileObj.name);
          }
          const folder = (clientSession.data?.client?.folders || []).find(f => f.folderPath === clientSession.activeFolderPath);
          const waNumber = clientSession.data?.whatsapp || "573011466458";
          if (folder) {
            renderApprovalBanner(folder, waNumber);
            renderActiveCategoryGrid(folder);
          }
        }
        return;
      }
      openLightboxAt(itemIdx);
    }
  });

  prevBtn.addEventListener("click", () => openLightboxAt(clientSession.lightboxIndex - 1));
  nextBtn.addEventListener("click", () => openLightboxAt(clientSession.lightboxIndex + 1));
  document.getElementById("closeLightboxBtn").addEventListener("click", closeLightbox);

  lightbox.addEventListener("click", e => {
    if (e.target === lightbox) closeLightbox();
  });

  document.addEventListener("keydown", e => {
    if (!lightbox.classList.contains("open")) return;
    if (e.key === "Escape") closeLightbox();
    if (e.key === "ArrowLeft") openLightboxAt(clientSession.lightboxIndex - 1);
    if (e.key === "ArrowRight") openLightboxAt(clientSession.lightboxIndex + 1);
  });

  let touchStartX = 0;
  let touchStartY = 0;
  lightboxContent.addEventListener("touchstart", e => {
    if (!e.touches || e.touches.length === 0) return;
    touchStartX = e.touches[0].clientX;
    touchStartY = e.touches[0].clientY;
  }, { passive: true });

  lightboxContent.addEventListener("touchend", e => {
    if (!e.changedTouches || e.changedTouches.length === 0) return;
    const dx = e.changedTouches[0].clientX - touchStartX;
    const dy = e.changedTouches[0].clientY - touchStartY;
    if (Math.abs(dx) > 45 && Math.abs(dx) > Math.abs(dy)) {
      if (dx < 0) {
        openLightboxAt(clientSession.lightboxIndex + 1);
      } else {
        openLightboxAt(clientSession.lightboxIndex - 1);
      }
    }
  }, { passive: true });

  const savedRaw = localStorage.getItem(STORAGE_CLIENT_SESSION);
  if (savedRaw) {
    try {
      const saved = JSON.parse(savedRaw);
      if (saved && saved.clientCode && saved.password) {
        numInput.value = stripCliPrefix(saved.clientCode);
        passInput.value = saved.password;
        brandInput.value = saved.brandName || "";
        authenticateClient(saved.clientCode, saved.password, saved.brandName || "", true);
        return;
      }
    } catch (_) {}
  }

  const urlParams = new URLSearchParams(window.location.search);
  const initialClient = urlParams.get("c");
  if (initialClient) {
    numInput.value = stripCliPrefix(initialClient);
    passInput.focus();
  }
}

/* =========================================================
2. LÓGICA DE PANEL ADMIN (admin.html)
   ========================================================= */
function initAdminPanel() {
  const loginForm = document.getElementById("adminLoginForm");
  if (!loginForm) return;

  const loginSection = document.getElementById("adminLoginSection");
  const dashboard = document.getElementById("adminDashboard");
  const loginError = document.getElementById("adminLoginError");
  const logoutBtn = document.getElementById("btnAdminLogout");

  async function authenticateAndLoad(pin, silent = false) {
    if (!silent) loginError.style.display = "none";
    const btn = document.getElementById("btnAdminLogin");
    if (btn && !silent) {
      btn.disabled = true;
      btn.textContent = "Verificando...";
    }

    try {
      const data = await callPortalApi({ action: "getAdminData", pin: pin });
      adminState.pin = pin;
      adminState.config = data.config || {};
      adminState.mainClients = data.mainClients || [];
      adminState.folders = data.folders || [];

      localStorage.setItem(STORAGE_ADMIN_PIN, pin);
      loginSection.style.display = "none";
      dashboard.style.display = "block";
      logoutBtn.style.display = "inline-flex";

      populateClientSelectors();
      renderAdminDashboard();
    } catch (err) {
      localStorage.removeItem(STORAGE_ADMIN_PIN);
      if (!silent) {
        loginError.textContent = err.message;
        loginError.style.display = "block";
      }
    } finally {
      if (btn) {
        btn.disabled = false;
        btn.textContent = "Entrar";
      }
    }
  }

  function populateClientSelectors() {
    const selectors = [
      document.getElementById("mainClientSelect"),
      document.getElementById("modalMainClient")
    ];

    selectors.forEach(sel => {
      if (!sel) return;
      const firstOpt = sel.options[0].outerHTML;
      sel.innerHTML = firstOpt + adminState.mainClients.map(c => {
        const cleanCode = stripCliPrefix(c.id_cliente);
        const label = `${cleanCode} — ${c.displayName}`;
        return `<option value="${escapeHtml(c.id_cliente)}" data-key="${escapeHtml(c.displayName)}">${escapeHtml(label)}</option>`;
      }).join("");
    });
  }

  function getClientMasterPassword(idCliente, clientKey, fallback = "") {
    const normId = normalizeClientCode(idCliente);
    const normKey = String(clientKey || "").trim().toLowerCase();
    const match = adminState.folders.find(f =>
      (normId && f.id_cliente === normId && f.password) ||
      (!normId && normKey && String(f.clientKey || "").trim().toLowerCase() === normKey && f.password)
    );
    return match ? match.password : fallback;
  }

  function renderAdminDashboard() {
    const folders = adminState.folders;
    const activeCount = folders.filter(f => f.status === "ACTIVO" || f.status === "POR_APROBAR").length;
    const inactiveCount = folders.length - activeCount;
    const totalViews = folders.reduce((acc, f) => acc + (Number(f.views) || 0), 0);
    const daysLimit = adminState.config.daysLimit || 21;

    document.getElementById("kpiActive").textContent = activeCount;
    document.getElementById("kpiInactive").textContent = inactiveCount;
    document.getElementById("kpiClients").textContent = adminState.mainClients.length;
    document.getElementById("kpiViews").textContent = totalViews;
    document.getElementById("repoInfoBadge").textContent =
      `Repo: ${adminState.config.repo || "cxmilz/clientes-rodeo"} · Plazo: ${daysLimit} días`;

    renderFoldersTable();
  }

  function modeLabel(mode) {
    const m = (mode || "TODO").toUpperCase();
    if (m === "NINGUNO") return "Sin descarga";
    if (m === "SOLO_IMAGENES") return "Solo imágenes";
    if (m === "SOLO_VIDEOS") return "Solo videos";
    return "Todo";
  }

  function renderFoldersTable() {
    const tbody = document.getElementById("adminFoldersBody");
    const search = document.getElementById("adminSearchInput").value.trim().toLowerCase();
    const statusFilter = document.getElementById("adminStatusFilter").value;
    const daysLimit = adminState.config.daysLimit || 21;

    const filtered = adminState.folders.filter(f => {
      const matchStatus = statusFilter === "ALL" || f.status === statusFilter;
      const haystack = `${f.clientKey} ${f.id_cliente} ${f.projectName} ${f.folderPath} ${f.reason}`.toLowerCase();
      const matchQuery = !search || haystack.includes(search);
      return matchStatus && matchQuery;
    });

    if (filtered.length === 0) {
      tbody.innerHTML = `<tr><td colspan="10" style="text-align:center; color: var(--text-secondary);">No hay carpetas registradas aún.</td></tr>`;
      return;
    }

    tbody.innerHTML = filtered.map(f => {
      const isEnabled = f.status === "ACTIVO" || f.status === "POR_APROBAR";
      const badgeClass = f.status === "ACTIVO"
        ? "badge-active"
        : ((isExpiredFolder(f.status) || f.status === "POR_APROBAR") ? "badge-warning" : "badge-inactive");

      const daysLabel = typeof f.daysRemaining === "number"
        ? (f.daysRemaining >= 0 ? `${f.daysRemaining} días` : `Vencido (${Math.abs(f.daysRemaining)}d)`)
        : "-";

      const effectivePass = getClientMasterPassword(f.id_cliente, f.clientKey, f.password || "");

      return `
        <tr>
          <td>
            <label class="switch">
              <input type="checkbox" class="js-toggle-folder" data-path="${escapeHtml(f.folderPath)}" ${isEnabled ? "checked" : ""} />
              <span class="slider"></span>
            </label>
          </td>
          <td>
            <strong>${escapeHtml(f.clientKey)}</strong><br />
            <span style="font-size: 0.76rem; color: var(--text-secondary);">${escapeHtml(stripCliPrefix(f.id_cliente))}</span>
          </td>
          <td>
            <code style="font-size: 0.84rem; color: var(--accent);">${escapeHtml(effectivePass)}</code>
          </td>
          <td>
            <strong>${escapeHtml(f.projectName)}</strong><br />
            <code style="font-size: 0.74rem; color: var(--text-secondary);">${escapeHtml(f.folderPath)}</code>
          </td>
          <td>
            <span class="badge badge-neutral">${escapeHtml(f.status === "POR_APROBAR" ? "Marca de agua" : modeLabel(f.downloadMode))}</span>
          </td>
          <td>
            ${f.driveUrl
              ? '<span class="badge badge-active">Activo</span>'
              : '<span class="badge badge-neutral">No</span>'}
          </td>
          <td>
            <span style="font-weight: 600;">${escapeHtml(daysLabel)}</span><br />
            <span style="font-size: 0.74rem; color: var(--text-muted);">${escapeHtml(f.expiresAt || "-")}</span>
          </td>
          <td>
            <span class="badge ${badgeClass}">${escapeHtml(f.status)}</span>
          </td>
          <td><strong>${Number(f.views) || 0}</strong></td>
          <td>
            <div style="display: flex; gap: 0.35rem; flex-wrap: wrap;">
              <button type="button" class="btn btn-secondary btn-sm js-edit-folder" data-path="${escapeHtml(f.folderPath)}">Editar</button>
              <button type="button" class="btn btn-secondary btn-sm js-renew-folder" data-path="${escapeHtml(f.folderPath)}">+${daysLimit}d</button>
              <button type="button" class="btn btn-primary btn-sm js-copy-link" data-client="${escapeHtml(f.id_cliente || "")}" data-pass="${escapeHtml(effectivePass)}" data-name="${escapeHtml(f.clientKey)}">Copiar acceso</button>
            </div>
          </td>
        </tr>
      `;
    }).join("");
  }

  loginForm.addEventListener("submit", e => {
    e.preventDefault();
    authenticateAndLoad(document.getElementById("adminPinInput").value.trim(), false);
  });

  logoutBtn.addEventListener("click", () => {
    localStorage.removeItem(STORAGE_ADMIN_PIN);
    adminState.pin = "";
    dashboard.style.display = "none";
    logoutBtn.style.display = "none";
    loginSection.style.display = "block";
  });

  document.getElementById("mainClientSelect").addEventListener("change", e => {
    const opt = e.target.selectedOptions[0];
    if (opt && opt.dataset.key) {
      document.getElementById("syncFolderNameInput").value = opt.dataset.key;
    }
  });

  document.getElementById("btnSyncGithub").addEventListener("click", async () => {
    const sel = document.getElementById("mainClientSelect");
    const idCliente = sel ? sel.value : "";
    const clientName = document.getElementById("syncFolderNameInput").value.trim();
    if (!clientName) {
      showToast("Escribe el nombre exacto de la carpeta del cliente en Clientes/.");
      return;
    }
    const btn = document.getElementById("btnSyncGithub");
    btn.disabled = true;
    btn.textContent = "Detectando...";
    try {
      const res = await callPortalApi({
        action: "syncRepoFolders",
        pin: adminState.pin,
        clientName: clientName,
        id_cliente: idCliente
      });
      showToast(`Subcarpetas encontradas: ${res.foundSubfolders} (${res.addedCount} nuevas).`);
      await authenticateAndLoad(adminState.pin, true);
    } catch (err) {
      showToast("Error: " + err.message);
    } finally {
      btn.disabled = false;
      btn.textContent = "Detectar subcarpetas en Repo";
    }
  });

  document.getElementById("btnRefreshAdmin").addEventListener("click", () => {
    authenticateAndLoad(adminState.pin, true);
  });

  document.getElementById("adminSearchInput").addEventListener("input", renderFoldersTable);
  document.getElementById("adminStatusFilter").addEventListener("change", renderFoldersTable);

  const tbody = document.getElementById("adminFoldersBody");

  tbody.addEventListener("change", async e => {
    const toggle = e.target.closest(".js-toggle-folder");
    if (!toggle) return;
    const folderPath = toggle.dataset.path;
    const nextStatus = toggle.checked ? "ACTIVO" : "DESACTIVADO";

    try {
      await callPortalApi({
        action: "toggleFolderStatus",
        pin: adminState.pin,
        folderPath: folderPath,
        status: nextStatus
      });
      const item = adminState.folders.find(x => x.folderPath === folderPath);
      if (item) item.status = nextStatus;
      renderAdminDashboard();
      showToast(`Estado actualizado a ${nextStatus}.`);
    } catch (err) {
      toggle.checked = !toggle.checked;
      showToast("Error: " + err.message);
    }
  });

  tbody.addEventListener("click", async e => {
    const editBtn = e.target.closest(".js-edit-folder");
    if (editBtn) {
      const item = adminState.folders.find(x => x.folderPath === editBtn.dataset.path);
      if (item) openRuleModal(item);
      return;
    }

    const renewBtn = e.target.closest(".js-renew-folder");
    if (renewBtn) {
      const daysLimit = adminState.config.daysLimit || 21;
      try {
        await callPortalApi({
          action: "renew21Days",
          pin: adminState.pin,
          folderPath: renewBtn.dataset.path,
          days: daysLimit
        });
        showToast(`Plazo reiniciado a ${daysLimit} días.`);
        await authenticateAndLoad(adminState.pin, true);
      } catch (err) {
        showToast("Error: " + err.message);
      }
      return;
    }

    const copyBtn = e.target.closest(".js-copy-link");
    if (copyBtn) {
      const code = copyBtn.dataset.client;
      const pass = getClientMasterPassword(code, copyBtn.dataset.name, copyBtn.dataset.pass);
      const name = copyBtn.dataset.name;
      const numOnly = stripCliPrefix(code);
      const base = (adminState.config.portalUrl || "https://clientes.rodeo.lat").replace(/\/+$/, "");
      const link = `${base}/?c=${encodeURIComponent(numOnly)}`;
      const msg = `Hola ${name}, aquí tienes tu acceso al portal:\n\nEnlace: ${link}\nNúmero de cliente: ${numOnly}\nClave: ${pass}`;
      await navigator.clipboard.writeText(msg);
      showToast("Acceso copiado.");
    }
  });

  const ruleModal = document.getElementById("ruleModal");
  const ruleForm = document.getElementById("ruleForm");

  function openRuleModal(existing = null) {
    document.getElementById("ruleModalTitle").textContent = existing
      ? "Editar Carpeta"
      : "Registrar Carpeta";

    const idVal = existing ? (existing.id_cliente || "") : "";
    const keyVal = existing ? (existing.clientKey || "") : "";
    const masterPass = getClientMasterPassword(idVal, keyVal, existing ? (existing.password || "") : "");

    document.getElementById("modalMainClient").value = idVal;
    document.getElementById("modalClientId").value = idVal;
    document.getElementById("modalClientPassword").value = masterPass;
    document.getElementById("modalClientKey").value = keyVal;
    document.getElementById("modalProjectName").value = existing ? (existing.projectName || "") : "";
    document.getElementById("modalFolderPath").value = existing ? (existing.folderPath || "") : "";
    document.getElementById("modalStatus").value = existing ? (existing.status || "ACTIVO") : "ACTIVO";
    document.getElementById("modalDownloadMode").value = existing ? (existing.downloadMode || "TODO") : "TODO";
    document.getElementById("modalExpiresAt").value = existing ? (existing.expiresAt || "") : "";
    document.getElementById("modalDriveUrl").value = existing ? (existing.driveUrl || "") : "";
    document.getElementById("modalReason").value = existing ? (existing.reason || "") : "";

    ruleModal.classList.add("open");
  }

  document.getElementById("btnOpenNewRuleModal").addEventListener("click", () => openRuleModal(null));
  document.getElementById("closeRuleModalBtn").addEventListener("click", () => ruleModal.classList.remove("open"));
  document.getElementById("cancelRuleModalBtn").addEventListener("click", () => ruleModal.classList.remove("open"));

  document.getElementById("modalMainClient").addEventListener("change", e => {
    const opt = e.target.selectedOptions[0];
    if (!opt || !opt.value) return;
    document.getElementById("modalClientId").value = opt.value;
    document.getElementById("modalClientKey").value = opt.dataset.key || "";
    const existingPass = getClientMasterPassword(opt.value, opt.dataset.key || "", "");
    if (existingPass) {
      document.getElementById("modalClientPassword").value = existingPass;
    }
    updateModalPathPreview();
  });

  document.getElementById("modalClientKey").addEventListener("input", updateModalPathPreview);
  document.getElementById("modalProjectName").addEventListener("input", updateModalPathPreview);

  function updateModalPathPreview() {
    const c = document.getElementById("modalClientKey").value.trim();
    const p = document.getElementById("modalProjectName").value.trim();
    if (c && p) {
      document.getElementById("modalFolderPath").value = `Clientes/${c}/${p}`;
    }
  }

  ruleForm.addEventListener("submit", async e => {
    e.preventDefault();
    const btn = document.getElementById("saveRuleBtn");
    btn.disabled = true;
    btn.textContent = "Guardando...";

    try {
      await callPortalApi({
        action: "saveFolderRule",
        pin: adminState.pin,
        id_cliente: normalizeClientCode(document.getElementById("modalClientId").value),
        password: document.getElementById("modalClientPassword").value.trim(),
        clientKey: document.getElementById("modalClientKey").value.trim(),
        projectName: document.getElementById("modalProjectName").value.trim(),
        folderPath: document.getElementById("modalFolderPath").value.trim(),
        status: document.getElementById("modalStatus").value,
        downloadMode: document.getElementById("modalDownloadMode").value,
        expiresAt: document.getElementById("modalExpiresAt").value,
        driveUrl: document.getElementById("modalDriveUrl").value.trim(),
        reason: document.getElementById("modalReason").value.trim()
      });

      ruleModal.classList.remove("open");
      showToast("Configuración guardada.");
      await authenticateAndLoad(adminState.pin, true);
    } catch (err) {
      showToast("Error: " + err.message);
    } finally {
      btn.disabled = false;
      btn.textContent = "Guardar";
    }
  });

  const savedPin = localStorage.getItem(STORAGE_ADMIN_PIN);
  if (savedPin) {
    authenticateAndLoad(savedPin, true);
  }
}

document.addEventListener("DOMContentLoaded", () => {
  initClientPortal();
  initAdminPanel();
});