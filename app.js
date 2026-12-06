/* =========================================================
   RODEO STUDIOS — CLIENT PORTAL & ADMIN APP (clientes.rodeo.lat)
   Conecta con Google Apps Script independiente + GitHub Repo
   ========================================================= */

const PORTAL_API_URL = "https://script.google.com/macros/s/AKfycbwJnsSUY1LcxV0BtQa5gWzXnvZeudgOppqupgC007sCaXEOkFXwXfVP87KH1Op7NXTH4g/exec";

const STORAGE_ADMIN_PIN = "rodeo_portal_admin_pin_v2";
const STORAGE_CLIENT_SESSION = "rodeo_portal_client_session_v2";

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
  activeFolderPath: null
};

/* =========================================================
   UTILIDADES UI & RED
   ========================================================= */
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

function canDownloadFile(folder, file) {
  const mode = (folder.downloadMode || "TODO").toUpperCase();
  if (mode === "NINGUNO") return false;
  if (mode === "SOLO_IMAGENES") return Boolean(file.isImage);
  if (mode === "SOLO_VIDEOS") return Boolean(file.isVideo);
  return true;
}

async function callPortalApi(payload) {
  if (!PORTAL_API_URL || PORTAL_API_URL.includes("PEGA_AQUI")) {
    throw new Error("Falta configurar PORTAL_API_URL en app.js.");
  }
  const res = await fetch(PORTAL_API_URL, {
    method: "POST",
    headers: { "Content-Type": "text/plain;charset=utf-8" },
    body: JSON.stringify(payload)
  });
  const data = await res.json();
  if (!data.ok) {
    throw new Error(data.error || "No se pudo validar el acceso.");
  }
  return data;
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
        activeFolderPath: null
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
    document.getElementById("clientSubInfo").textContent = client.ciudad || "";

    const waNumber = data.whatsapp || "573011466458";
    const waText = encodeURIComponent("Hola Rodeo Studios, consulta sobre entrega (" + (client.id_cliente || client.name) + ").");
    document.getElementById("btnWhatsappHelp").href = "https://wa.me/" + waNumber + "?text=" + waText;

    foldersListGrid.innerHTML = "";
    (client.folders || []).forEach(folder => {
      const isActive = folder.status === "ACTIVO";
      const fileCount = (folder.files || []).length;
      const daysTxt = typeof folder.daysRemaining === "number"
        ? (folder.daysRemaining >= 0 ? `${folder.daysRemaining} días restantes` : "Plazo vencido")
        : "";

      const card = document.createElement("div");
      card.className = "folder-section";
      card.style.marginBottom = "0";
      card.innerHTML = `
        <div style="display:flex; justify-content:space-between; align-items:flex-start; gap:0.5rem; margin-bottom:0.65rem;">
          <span class="badge ${isActive ? "badge-active" : "badge-inactive"}">${escapeHtml(folder.status)}</span>
          <span style="font-size:0.75rem; color:var(--text-muted);">${escapeHtml(daysTxt)}</span>
        </div>
        <h3 style="font-size:1.1rem; font-weight:800; margin-bottom:0.25rem;">${escapeHtml(folder.projectName)}</h3>
        <p style="font-size:0.82rem; color:var(--text-secondary); margin-bottom:1rem;">
          ${isActive ? `${fileCount} archivo${fileCount === 1 ? "" : "s"}` : escapeHtml(folder.message || "Acceso no disponible")}
        </p>
        <button type="button" class="btn ${isActive ? "btn-primary" : "btn-secondary"} btn-sm js-open-folder" data-path="${escapeHtml(folder.folderPath)}" style="width:100%;">
          ${isActive ? "Abrir carpeta" : "Ver estado"}
        </button>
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
    document.getElementById("activeFolderTitle").textContent = folder.projectName;

    const daysTxt = typeof folder.daysRemaining === "number"
      ? (folder.daysRemaining >= 0 ? `Disponible por ${folder.daysRemaining} días (${folder.expiresAt})` : `Vencido (${folder.expiresAt})`)
      : "";
    document.getElementById("activeFolderMeta").textContent = daysTxt;

    const actionsBox = document.getElementById("activeFolderActions");
    actionsBox.innerHTML = "";
    if (folder.status === "ACTIVO" && folder.hasDrive && folder.driveRedirectUrl) {
      const driveBtn = document.createElement("a");
      driveBtn.href = folder.driveRedirectUrl;
      driveBtn.target = "_blank";
      driveBtn.rel = "noopener";
      driveBtn.className = "btn btn-primary btn-sm";
      driveBtn.textContent = "Abrir Google Drive";
      actionsBox.appendChild(driveBtn);
    }

    const contentBox = document.getElementById("activeFolderContent");
    const waNumber = data.whatsapp || "573011466458";

    if (folder.status !== "ACTIVO") {
      const msg = escapeHtml(folder.message || "Esta carpeta no está habilitada.");
      const waUnlock = encodeURIComponent(`Hola Rodeo Studios, consulta sobre "${folder.projectName}" (${clientSession.clientCode}).`);
      contentBox.innerHTML = `
        <div class="blocked-banner">
          <div>
            <strong style="color: #fca5a5; display: block; margin-bottom: 0.2rem;">Acceso restringido (${escapeHtml(folder.status)})</strong>
            <span style="font-size: 0.86rem; color: var(--text-secondary);">${msg}</span>
          </div>
          <a href="https://wa.me/${waNumber}?text=${waUnlock}" target="_blank" rel="noopener" class="btn btn-secondary btn-sm">
            Consultar por WhatsApp
          </a>
        </div>
      `;
    } else if (!folder.files || folder.files.length === 0) {
      contentBox.innerHTML = `<div class="folder-section"><p style="color: var(--text-secondary); font-size: 0.88rem;">Carpeta sin archivos publicados todavía.</p></div>`;
    } else {
      const cards = folder.files.map(file => {
        const allowThisFile = canDownloadFile(folder, file);
        let thumbHtml = `<div class="media-file-icon">ARCHIVO</div>`;
        if (file.isImage) {
          thumbHtml = `<img src="${escapeHtml(file.previewUrl)}" alt="${escapeHtml(file.name)}" loading="lazy" />`;
        } else if (file.isVideo) {
          thumbHtml = `<video src="${escapeHtml(file.previewUrl)}" muted preload="metadata"></video>`;
        }

        const dlBtn = allowThisFile && file.downloadUrl
          ? `<a href="${escapeHtml(file.downloadUrl)}" download="${escapeHtml(file.name)}" class="btn btn-primary btn-sm" style="width: 100%;">Descargar</a>`
          : `<span class="badge badge-neutral" style="justify-content: center;">Solo vista previa</span>`;

        return `
          <div class="media-item">
            <div class="media-thumb" data-preview="${escapeHtml(file.previewUrl)}" data-name="${escapeHtml(file.name)}" data-video="${file.isVideo ? "1" : "0"}" data-dl="${escapeHtml(allowThisFile ? file.downloadUrl : "")}">
              ${thumbHtml}
            </div>
            <div class="media-body">
              <div>
                <div class="media-name">${escapeHtml(file.name)}</div>
                <div class="media-meta">${formatBytes(file.size)}</div>
              </div>
              ${dlBtn}
            </div>
          </div>
        `;
      }).join("");

      contentBox.innerHTML = `<div class="media-grid">${cards}</div>`;
    }

    foldersView.style.display = "none";
    singleFolderView.style.display = "block";
  }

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

  // Lightbox
  const lightbox = document.getElementById("lightboxModal");
  const lightboxMedia = document.getElementById("lightboxMedia");
  const lightboxCaption = document.getElementById("lightboxCaption");
  const lightboxDl = document.getElementById("lightboxDownloadBtn");

  document.getElementById("activeFolderContent").addEventListener("click", e => {
    const thumb = e.target.closest(".media-thumb");
    if (!thumb) return;
    const url = thumb.dataset.preview;
    const name = thumb.dataset.name;
    const isVideo = thumb.dataset.video === "1";
    const dl = thumb.dataset.dl;

    lightboxMedia.innerHTML = isVideo
      ? `<video src="${escapeHtml(url)}" controls autoplay></video>`
      : `<img src="${escapeHtml(url)}" alt="${escapeHtml(name)}" />`;
    lightboxCaption.textContent = name;

    if (dl) {
      lightboxDl.href = dl;
      lightboxDl.setAttribute("download", name);
      lightboxDl.style.display = "inline-flex";
    } else {
      lightboxDl.style.display = "none";
    }
    lightbox.classList.add("open");
  });

  document.getElementById("closeLightboxBtn").addEventListener("click", () => {
    lightbox.classList.remove("open");
    lightboxMedia.innerHTML = "";
  });

  lightbox.addEventListener("click", e => {
    if (e.target === lightbox) {
      lightbox.classList.remove("open");
      lightboxMedia.innerHTML = "";
    }
  });

  // Restaurar sesión persistente del cliente si existe
  const savedRaw = localStorage.getItem(STORAGE_CLIENT_SESSION);
  if (savedRaw) {
    try {
      const saved = JSON.parse(savedRaw);
      if (saved && saved.clientCode && saved.password) {
        numInput.value = saved.clientCode.replace(/^CLI[-_\s]*/i, "");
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
    numInput.value = initialClient.replace(/^CLI[-_\s]*/i, "");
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
        const label = `${c.id_cliente} — ${c.displayName}${c.ciudad ? " (" + c.ciudad + ")" : ""}`;
        return `<option value="${escapeHtml(c.id_cliente)}" data-key="${escapeHtml(c.displayName)}">${escapeHtml(label)}</option>`;
      }).join("");
    });
  }

  function renderAdminDashboard() {
    const folders = adminState.folders;
    const activeCount = folders.filter(f => f.status === "ACTIVO").length;
    const inactiveCount = folders.length - activeCount;
    const totalViews = folders.reduce((acc, f) => acc + (Number(f.views) || 0), 0);

    document.getElementById("kpiActive").textContent = activeCount;
    document.getElementById("kpiInactive").textContent = inactiveCount;
    document.getElementById("kpiClients").textContent = adminState.mainClients.length;
    document.getElementById("kpiViews").textContent = totalViews;
    document.getElementById("repoInfoBadge").textContent =
      `Repo: ${adminState.config.repo || "cxmilz/clientes-rodeo"} · Plazo: ${adminState.config.daysLimit || 120} días`;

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
      const isActive = f.status === "ACTIVO";
      const badgeClass = f.status === "ACTIVO"
        ? "badge-active"
        : (f.status === "VENCIDO_120D" ? "badge-warning" : "badge-inactive");

      const daysLabel = typeof f.daysRemaining === "number"
        ? (f.daysRemaining >= 0 ? `${f.daysRemaining} días` : `Vencido (${Math.abs(f.daysRemaining)}d)`)
        : "-";

      return `
        <tr>
          <td>
            <label class="switch">
              <input type="checkbox" class="js-toggle-folder" data-path="${escapeHtml(f.folderPath)}" ${isActive ? "checked" : ""} />
              <span class="slider"></span>
            </label>
          </td>
          <td>
            <strong>${escapeHtml(f.clientKey)}</strong><br />
            <span style="font-size: 0.76rem; color: var(--text-secondary);">${escapeHtml(f.id_cliente || "")}</span>
          </td>
          <td>
            <code style="font-size: 0.84rem; color: var(--accent);">${escapeHtml(f.password || "")}</code>
          </td>
          <td>
            <strong>${escapeHtml(f.projectName)}</strong><br />
            <code style="font-size: 0.74rem; color: var(--text-secondary);">${escapeHtml(f.folderPath)}</code>
          </td>
          <td>
            <span class="badge badge-neutral">${escapeHtml(modeLabel(f.downloadMode))}</span>
          </td>
          <td>
            ${f.driveUrl
              ? '<span class="badge badge-active">Configurado</span>'
              : '<span class="badge badge-neutral">Sin enlace</span>'}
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
              <button type="button" class="btn btn-secondary btn-sm js-renew-folder" data-path="${escapeHtml(f.folderPath)}">+120d</button>
              <button type="button" class="btn btn-primary btn-sm js-copy-link" data-client="${escapeHtml(f.id_cliente || "")}" data-pass="${escapeHtml(f.password || "")}" data-name="${escapeHtml(f.clientKey)}">Copiar acceso</button>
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
      try {
        await callPortalApi({
          action: "renew120Days",
          pin: adminState.pin,
          folderPath: renewBtn.dataset.path
        });
        showToast("Plazo reiniciado a 120 días.");
        await authenticateAndLoad(adminState.pin, true);
      } catch (err) {
        showToast("Error: " + err.message);
      }
      return;
    }

    const copyBtn = e.target.closest(".js-copy-link");
    if (copyBtn) {
      const code = copyBtn.dataset.client;
      const pass = copyBtn.dataset.pass;
      const name = copyBtn.dataset.name;
      const numOnly = code.replace(/^CLI[-_\s]*/i, "");
      const base = (adminState.config.portalUrl || "https://clientes.rodeo.lat").replace(/\/+$/, "");
      const link = `${base}/?c=${encodeURIComponent(numOnly)}`;
      const msg = `Hola ${name}, aquí tienes tu acceso al portal:

Enlace: ${link}
Número de cliente: ${numOnly}
Clave: ${pass}`;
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

    document.getElementById("modalMainClient").value = existing ? (existing.id_cliente || "") : "";
    document.getElementById("modalClientId").value = existing ? (existing.id_cliente || "") : "";
    document.getElementById("modalClientPassword").value = existing ? (existing.password || "") : "";
    document.getElementById("modalClientKey").value = existing ? (existing.clientKey || "") : "";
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