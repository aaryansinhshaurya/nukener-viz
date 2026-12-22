/* ═══════════════════════════════════════════════════════════
   NFKD NER Review — app.js
   Talks to the FastAPI backend for accounts, reviews, locks,
   metrics, and saved versions.
   ═══════════════════════════════════════════════════════════ */

let S = {
  accessToken: null, refreshToken: null,
  meId: null, meName: "", meEmail: "",
  pid: null, pname: "", myRole: null, ownerId: null,
  projects: [],
  documents: [],            // [{id, doc_id_external, chunk_count}]
  currentDoc: null,         // doc_id_external
  docDetail: null,          // {id, doc_id_external, chunks:[...]}
  entityIndex: new Map(),   // entity id -> entity
  entityCounts: {}, labels: new Set(), activeLabels: new Set(),
  openEntityId: null, saving: new Set(),
  units: new Map(),         // normalized-entity key -> {label, ents:[...mentions]}
  locks: {},                // doc_id_external -> {locked_by, locked_by_name}
  ws: null, wsRetry: null,
  tab: "annotate",
  pendingInvite: null, invitePreview: null, invitePreviewError: "", shareLinks: {}, confirmRevokeId: null, resetToken: null,
};

const ONTOLOGY = {
  "Organization": "organization",
  "Private Fusion Company": "organization",
  "National Laboratory / Research Lab": "organization",
  "Academic Institution": "organization",
  "Investor / Venture Capital": "organization",
  "Big Tech / Industry Partner": "organization",
  "Government / Policy / Funding / Regulatory Agency": "organization",
  "International Organization / Consortium": "organization",
  "Other / Unspecified Organization": "organization",
  "Fusion Device": "device",
  "Fusion Technique": "technique",
  "Fusion Metric": "metric",
  "Fusion Materials, Fuels, and Isotopes": "material",
  "Investment and Funding": "funding",
  "Funding": "funding",
};
const normalizeLabel = label => label.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
const ontologyColors = new Map(Object.entries(ONTOLOGY).map(([label, color]) => [normalizeLabel(label), color]));

const esc  = s => String(s).replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;");
const escA = s => esc(s).replace(/"/g,"&quot;");
const escJ = s => String(s).replace(/\\/g, "\\\\").replace(/'/g, "\\'")
  .replace(/\r/g, "\\r").replace(/\n/g, "\\n")
  .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const pct  = v => (v != null ? (v*100).toFixed(1)+"%" : "—");
const wsUrl = () => API_BASE_URL.replace(/^http/, "ws");
function _qs(id) { return document.getElementById(id); }

/* Whole sidebar slides in/out. Hidden by default; the choice is remembered. */
function setSidebar(open) {
  _qs("bodyRow").classList.toggle("sidebar-collapsed", !open);
  _qs("sidebarToggle").setAttribute("aria-expanded", String(open));
  localStorage.setItem("nfkd-viz-sidebar", open ? "open" : "closed");
}
function toggleSidebar() { setSidebar(_qs("bodyRow").classList.contains("sidebar-collapsed")); }

/* Sidebar panels start expanded; the .open class expands them. */
function togglePanel(id) {
  const panel = _qs(id);
  const open = panel.classList.toggle("open");
  panel.querySelector("[aria-expanded]").setAttribute("aria-expanded", String(open));
}
function panelKey(ev, id) {
  if (ev.target !== ev.currentTarget || (ev.key !== "Enter" && ev.key !== " ")) return;
  ev.preventDefault(); togglePanel(id);
}

/* Annotation unit = class + normalized text. Mentions sharing it are reviewed together. */
const normText = e => e.normalized_text || e.text;
const unitKey = e => `${e.label}\u0001${normText(e).trim().toLowerCase()}`;

function togglePasswordVisibility(inputId, button) {
  const input = _qs(inputId);
  const visible = input.type === "password";
  input.type = visible ? "text" : "password";
  button.setAttribute("aria-label", visible ? "Hide password" : "Show password");
  button.setAttribute("aria-pressed", String(visible));
  input.focus({preventScroll:true});
}

/* ══════════════════════════════════════════════════════════
   API layer — fetch wrapper with JWT + one-shot refresh retry
   ══════════════════════════════════════════════════════════ */
async function api(path, { method = "GET", body, isForm = false, auth = true } = {}) {
  const headers = {};
  if (!isForm) headers["Content-Type"] = "application/json";
  if (auth && S.accessToken) headers["Authorization"] = `Bearer ${S.accessToken}`;

  const res = await fetch(`${API_BASE_URL}${path}`, {
    method,
    headers,
    body: isForm ? body : (body !== undefined ? JSON.stringify(body) : undefined),
  });

  if (res.status === 401 && auth && S.refreshToken) {
    const refreshed = await tryRefreshToken();
    if (refreshed) {
      headers["Authorization"] = `Bearer ${S.accessToken}`;
      const retry = await fetch(`${API_BASE_URL}${path}`, {
        method, headers,
        body: isForm ? body : (body !== undefined ? JSON.stringify(body) : undefined),
      });
      return finishResponse(retry);
    }
    logout();
    throw new Error("Session expired — please log in again");
  }
  return finishResponse(res);
}

async function finishResponse(res) {
  if (res.status === 204) return null;
  let data = null;
  const text = await res.text();
  if (text) { try { data = JSON.parse(text); } catch (_) { data = text; } }
  if (!res.ok) {
    const detail = (data && (data.detail?.errors?.join("; ") || data.detail)) || res.statusText;
    throw new Error(typeof detail === "string" ? detail : JSON.stringify(detail));
  }
  return data;
}

async function tryRefreshToken() {
  try {
    const res = await fetch(`${API_BASE_URL}/auth/refresh`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ refresh_token: S.refreshToken }),
    });
    if (!res.ok) return false;
    const data = await res.json();
    S.accessToken = data.access_token;
    S.refreshToken = data.refresh_token;
    localStorage.setItem("ner_refresh_token", S.refreshToken);
    return true;
  } catch (_) { return false; }
}

/* ══════════════════════════════════════════════════════════
   Boot
   ══════════════════════════════════════════════════════════ */
window.addEventListener("DOMContentLoaded", async () => {
  updateThemeButtons();
  setSidebar(localStorage.getItem("nfkd-viz-sidebar") === "open");   // default: hidden
  checkApiStatus();
  const params = new URLSearchParams(location.search);
  S.pendingInvite = params.get("invite");
  S.resetToken = params.get("reset");
  if (S.resetToken) {
    openAuth('reset');
  } else if (S.pendingInvite) {
    openAuth('signup');
    await loadInvitationPreview();
  }
  const savedRefresh = localStorage.getItem("ner_refresh_token");
  if (savedRefresh && !S.resetToken) {
    S.refreshToken = savedRefresh;
    const ok = await tryRefreshToken();
    if (ok) { await afterLogin(); }
    else { localStorage.removeItem("ner_refresh_token"); }
  }

  document.getElementById("uploadFileInput").addEventListener("change", e => {
    if (e.target.files[0]) handleUpload(e.target.files[0]);
    e.target.value = "";
  });
  _qs("dashboardContent").addEventListener("click", e => {
    const button = e.target.closest("button[data-project-action]");
    if (!button) return;
    const project = S.projects.find(p => p.id === button.dataset.projectId);
    if (!project) return;
    const action = button.dataset.projectAction;
    if (action === "open") openProject(project.id, project.name);
    if (action === "star") saveProjectPreference(project, button, "star", {starred: !project.starred});
    if (project.role !== "owner") return;
    if (action === "upload") startDashboardUpload(project.id);
    if (action === "delete") deleteProject(project.id, project.name);
    if (action === "archive") archiveProject(project, button);
  });
  _qs("dashboardUploadInput").addEventListener("change", e => {
    const file = e.target.files[0];
    const project = S.projects.find(p => p.id === e.target.dataset.projectId && p.role === "owner");
    e.target.value = "";
    if (file && project) {
      handleUpload(file, project.id, project.name, _qs(`dashboard-upload-status-${project.id}`));
    }
  });
  _qs("chunkPane").addEventListener("click", e => {
    const highlight = e.target.closest(".entity:not(.entity-hidden)");
    if (highlight) openEntityReview(highlight);
  });
  _qs("chunkPane").addEventListener("keydown", e => {
    if (e.key !== "Enter" && e.key !== " ") return;
    if (!e.target.matches(".entity:not(.entity-hidden)")) return;
    e.preventDefault();
    openEntityReview(e.target);
  });
  document.addEventListener("click", e => {
    if (!e.target.closest(".entity, #entityReview")) closeEntityReview();
  });
  document.addEventListener("keydown", e => {
    if (e.key === "Escape") {
      closeEntityReview(true);
      if (!_qs("saveVersionOverlay").classList.contains("hidden")) hideSaveVersionModal();
    }
  });
  setInterval(() => {
    if (S.pid && S.currentDoc && S.locks[S.currentDoc]?.locked_by === S.meId) lockCurrentDoc();
  }, 60000);
});

async function checkApiStatus() {
  const el = _qs("apiStatus");
  el.textContent = ""; el.style.color = "";
  try {
    const res = await fetch(`${API_BASE_URL}/health`);
    if (!res.ok) throw new Error("unreachable");
    el.textContent = "";
  } catch (e) {
    el.textContent = "The service is unavailable right now. Please try again shortly.";
    el.style.color = "var(--bad)";
  }
}

/* ══════════════════════════════════════════════════════════
   Home, theme, and account access
   ══════════════════════════════════════════════════════════ */
function toggleTheme() {
  const next = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
  document.documentElement.dataset.theme = next;
  localStorage.setItem("nfkd-viz-theme", next);
  updateThemeButtons();
}

function updateThemeButtons() {
  const dark = document.documentElement.dataset.theme === "dark";
  document.querySelectorAll(".theme-toggle").forEach(button => {
    button.textContent = dark ? "☀ Light mode" : "☾ Dark mode";
    button.setAttribute("aria-pressed", String(dark));
  });
}

function openAuth(tab) {
  switchAuthTab(tab);
  if (window.matchMedia("(max-width: 980px)").matches) {
    _qs("authPanel").scrollIntoView({ behavior: "smooth", block: "center" });
  }
  const firstField = {login:"loginEmail", signup:"signupName", forgot:"forgotEmail", reset:"resetPassword"}[tab];
  if (firstField) _qs(firstField).focus({preventScroll:true});
}

async function loadInvitationPreview() {
  if (!S.pendingInvite) return;
  try {
    S.invitePreview = await api(`/projects/invitations/preview?token=${encodeURIComponent(S.pendingInvite)}`, {auth:false});
    S.invitePreviewError = "";
    _qs("signupEmail").value = S.invitePreview.email;
    _qs("loginEmail").value = S.invitePreview.email;
  } catch (e) {
    S.invitePreview = null;
    S.invitePreviewError = e.message;
  }
  renderInvitationIntro();
  renderPendingInvite();
}

function renderInvitationIntro() {
  const box = _qs("inviteIntro");
  if (!S.pendingInvite) { box.classList.add("hidden"); return; }
  box.classList.remove("hidden");
  box.classList.toggle("warn", !S.invitePreview);
  if (!S.invitePreview) {
    box.textContent = S.invitePreviewError || "Loading invitation...";
    return;
  }
  const invitation = S.invitePreview;
  box.innerHTML = `<strong>Invitation to ${esc(invitation.project_name)}</strong><p>${esc(invitation.role)} access for ${esc(invitation.email)}. Sign in or create an account with that email to review the invitation.</p>`;
}

function renderPendingInvite() {
  const box = _qs("pendingInviteBanner");
  if (!S.pendingInvite || !S.meId) { box.classList.add("hidden"); return; }
  box.classList.remove("hidden");
  box.classList.toggle("warn", !S.invitePreview || S.meEmail.toLowerCase() !== S.invitePreview.email.toLowerCase());
  if (!S.invitePreview) {
    box.textContent = S.invitePreviewError || "Loading invitation...";
    return;
  }
  const invitation = S.invitePreview;
  if (S.meEmail.toLowerCase() !== invitation.email.toLowerCase()) {
    box.innerHTML = `<strong>Invitation to ${esc(invitation.project_name)}</strong><p>This ${esc(invitation.role)} invitation is for ${esc(invitation.email)}. You are signed in as ${esc(S.meEmail)}.</p><button class="btn btn-ghost" type="button" onclick="logout()">Switch account</button>`;
    return;
  }
  box.innerHTML = `<strong>Join ${esc(invitation.project_name)}?</strong><p>You were invited as a ${esc(invitation.role)}. The link expires ${new Date(invitation.expires_at).toLocaleDateString()}.</p><button class="btn btn-primary" id="acceptInviteButton" type="button" onclick="acceptPendingInvitation()">Accept invitation</button><div class="status-line" id="acceptInviteStatus" role="status"></div>`;
}

async function acceptPendingInvitation() {
  if (!S.pendingInvite || !S.invitePreview) return;
  const button = _qs("acceptInviteButton");
  const status = _qs("acceptInviteStatus");
  button.disabled = true;
  status.textContent = "Joining project...";
  try {
    const projectName = S.invitePreview.project_name;
    await api("/projects/invitations/accept", {method:"POST", body:{token:S.pendingInvite}});
    S.pendingInvite = null;
    S.invitePreview = null;
    S.invitePreviewError = "";
    history.replaceState({}, "", location.pathname);
    renderInvitationIntro();
    await loadProjectList();
    const box = _qs("pendingInviteBanner");
    box.classList.remove("hidden", "warn");
    box.innerHTML = `<strong>Invitation accepted</strong><p>${esc(projectName)} is now in your projects.</p>`;
  } catch (e) {
    status.textContent = e.message;
    button.disabled = false;
  }
}

function switchAuthTab(tab) {
  document.querySelectorAll("[data-authtab]").forEach(b => b.classList.toggle("active", b.dataset.authtab === tab));
  _qs("authTabs").style.display = tab === "login" || tab === "signup" ? "flex" : "none";
  const copy = {
    login: ["Welcome back", "Sign in to continue your review."],
    signup: ["Create your account", "Start a workspace or join a project invitation."],
    forgot: ["Reset your password", "We’ll email you a link to choose a new one."],
    reset: ["Choose a new password", "Enter a new password for your account."],
  }[tab];
  _qs("authTitle").textContent = copy[0];
  _qs("authDescription").textContent = copy[1];
  _qs("authFormLogin").style.display  = tab === "login"  ? "" : "none";
  _qs("authFormSignup").style.display = tab === "signup" ? "" : "none";
  _qs("authFormForgot").style.display = tab === "forgot" ? "" : "none";
  _qs("authFormReset").style.display = tab === "reset" ? "" : "none";
}

async function requestPasswordReset() {
  const el = _qs("forgotStatus");
  const button = _qs("forgotSubmit");
  const email = _qs("forgotEmail");
  button.disabled = true;
  email.disabled = true;
  button.textContent = "Sending...";
  el.textContent = "";
  try {
    const result = await api("/auth/forgot-password", {method:"POST", body:{email:email.value.trim()}, auth:false});
    el.textContent = result.message;
    button.textContent = "Password Reset Link Sent";
  } catch (e) {
    el.textContent = e.message;
    button.textContent = "Send reset link";
    button.disabled = false;
  } finally { email.disabled = false; }
}

function resetPasswordRequestState() {
  const button = _qs("forgotSubmit");
  button.textContent = "Send reset link";
  button.disabled = false;
  _qs("forgotStatus").textContent = "";
}

async function submitPasswordReset() {
  const el = _qs("resetStatus");
  try {
    const result = await api("/auth/reset-password", {method:"POST", body:{token:S.resetToken, password:_qs("resetPassword").value}, auth:false});
    el.textContent = result.message;
    S.resetToken = null;
    history.replaceState({}, "", location.pathname);
    setTimeout(() => switchAuthTab("login"), 1600);
  } catch (e) { el.textContent = e.message; }
}

async function doLogin() {
  const email = _qs("loginEmail").value.trim();
  const password = _qs("loginPassword").value;
  const errEl = _qs("loginError"); errEl.textContent = "";
  if (!email || !password) { errEl.textContent = "Enter your email and password."; return; }
  try {
    const data = await api("/auth/login", { method: "POST", body: { email, password }, auth: false });
    S.accessToken = data.access_token; S.refreshToken = data.refresh_token;
    localStorage.setItem("ner_refresh_token", S.refreshToken);
    await afterLogin();
  } catch (e) { errEl.textContent = e.message; }
}

async function doSignup() {
  const name = _qs("signupName").value.trim();
  const email = _qs("signupEmail").value.trim();
  const password = _qs("signupPassword").value;
  const errEl = _qs("signupError"); errEl.textContent = "";
  if (!name || !email || !password) { errEl.textContent = "Fill in all fields."; return; }
  try {
    await api("/auth/signup", { method: "POST", body: { name, email, password }, auth: false });
    const data = await api("/auth/login", { method: "POST", body: { email, password }, auth: false });
    S.accessToken = data.access_token; S.refreshToken = data.refresh_token;
    localStorage.setItem("ner_refresh_token", S.refreshToken);
    await afterLogin();
  } catch (e) { errEl.textContent = e.message; }
}

async function afterLogin() {
  const me = await api("/auth/me");
  S.meId = me.id; S.meName = me.name; S.meEmail = me.email;
  _qs("landingPage").classList.add("hidden");
  _qs("userPill").style.display = "flex";
  _qs("userPillName").textContent = S.meName;
  _qs("userAvatar").textContent = (S.meName[0] || "?").toUpperCase();
  showDashboard();
}

function showDashboard() {
  if (!S.meId) return;
  if (S.currentDoc) unlockDoc(S.currentDoc);
  if (S.ws) { S.ws.close(); S.ws = null; }
  resetUI();
  _qs("appShell").classList.add("hidden");
  _qs("landingPage").classList.add("hidden");
  _qs("dashboardPage").classList.remove("hidden");
  _qs("dashboardGreeting").textContent = `Welcome, ${S.meName.split(" ")[0]}`;
  loadProjectList();
  loadTrash();
  renderPendingInvite();
}

function logout() {
  if (S.currentDoc) unlockDoc(S.currentDoc);
  if (S.ws) { S.ws.close(); S.ws = null; }
  localStorage.removeItem("ner_refresh_token");
  S = Object.assign(S, {
    accessToken: null, refreshToken: null, meId: null, meName: "", meEmail: "",
    pid: null, pname: "", myRole: null, ownerId: null, projects: [], shareLinks: {}, confirmRevokeId: null,
  });
  renderDashboardProjects([]);
  _qs("dashboardTrash").textContent = "";
  resetUI();
  _qs("userPill").style.display = "none";
  hideModal();
  _qs("dashboardPage").classList.add("hidden");
  _qs("appShell").classList.add("hidden");
  _qs("landingPage").classList.remove("hidden");
  renderInvitationIntro();
}

/* ══════════════════════════════════════════════════════════
   Project picker
   ══════════════════════════════════════════════════════════ */
function showModal() { _qs("overlay").classList.remove("hidden"); }
function hideModal() { _qs("overlay").classList.add("hidden"); _qs("uploadSection").style.display = "none"; }

let projectListRequest = 0;
async function loadProjectList() {
  const request = ++projectListRequest;
  const userId = S.meId;
  const el = _qs("projectList");
  el.innerHTML = `<div class="empty-state">Loading…</div>`;
  try {
    const list = await api("/projects");
    if (request !== projectListRequest || S.meId !== userId) return;
    S.projects = list;
    renderDashboardProjects(list);
    if (!list.length) { el.innerHTML = `<div class="empty-state">No projects yet — create one above.</div>`; return; }
    el.innerHTML = list.map(p => {
      const isOwner = p.role === "owner";
      return `
      <div class="project-row" onclick="openProject('${p.id}','${escJ(p.name)}')">
        <div>
          <div class="project-name">${esc(p.name)}</div>
          <div class="project-date">${(p.updated_at || p.created_at || "").slice(0,10)}${p.archived_at ? " · Archived" : ""}</div>
        </div>
        <div class="project-actions">
          <span class="project-role">${esc(p.role || (isOwner ? "owner" : "member"))}</span>
          ${isOwner ? `<button class="btn btn-danger btn-tiny" onclick="event.stopPropagation(); deleteProject('${p.id}','${escJ(p.name)}')">Delete</button>` : ""}
        </div>
      </div>`;
    }).join("");
  } catch (e) {
    if (request !== projectListRequest || S.meId !== userId) return;
    el.innerHTML = `<div class="empty-state" style="color:#e5484d">⚠️ ${esc(e.message)}</div>`;
    if (!S.projects.length) _qs("dashboardProjects").textContent = e.message;
  }
}

function renderDashboardProjects(projects) {
  const active = projects.filter(p => !p.archived_at);
  const sections = [
    ["dashboardStarred", active.filter(p => p.starred), "No starred projects."],
    ["dashboardProjects", active.filter(p => !p.starred), "No projects in this section."],
    ["dashboardArchived", projects.filter(p => p.archived_at), "No archived projects."],
  ];
  for (const [id, items, empty] of sections) {
    _qs(id).innerHTML = items.length ? items.map(projectCard).join("") : `<p class="dashboard-empty">${empty}</p>`;
  }
}

function projectCard(p) {
  const modified = p.updated_at || p.created_at;
  return `<article class="dashboard-card">
    <div class="dashboard-card-heading">
      <span class="project-role">${esc(p.role || "member")}</span>
      ${p.archived_at ? "" : `<button class="project-star" type="button" data-project-action="star" data-project-id="${escA(p.id)}"
        aria-label="Star ${escA(p.name)}" aria-pressed="${Boolean(p.starred)}" title="${p.starred ? "Unstar project" : "Star project"}">${p.starred ? "★" : "☆"}</button>`}
    </div>
    <h3><button class="dashboard-card-open" type="button" data-project-action="open" data-project-id="${escA(p.id)}">${esc(p.name)}</button></h3>
    <div class="dashboard-card-meta">
      <p>Modified <time datetime="${escA(modified)}" title="${escA(new Date(modified).toLocaleString())}">${esc(modified.slice(0, 10))}</time></p>
      ${p.role === "owner" ? `<button class="toolbar-btn" type="button" data-project-action="archive" data-project-id="${escA(p.id)}">${p.archived_at ? "Unarchive" : "Archive"}</button>` : ""}
    </div>
    ${p.role === "owner" ? `<div class="dashboard-card-actions">
      <button class="btn btn-ghost" type="button" data-project-action="upload" data-project-id="${escA(p.id)}" aria-label="Upload dataset to ${escA(p.name)}">Upload Dataset
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M12 15V3m0 0L7 8m5-5 5 5M4 16v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3"/></svg>
      </button>
      <button class="btn btn-danger" type="button" data-project-action="delete" data-project-id="${escA(p.id)}" aria-label="Delete ${escA(p.name)}">Delete Project
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M4 7h16M10 11v6m4-6v6M6 7l1 14h10l1-14M9 7V4h6v3"/></svg>
      </button>
    </div><div class="dashboard-card-status" id="dashboard-upload-status-${escA(p.id)}" role="status" aria-live="polite"></div>` : ""}
  </article>`;
}

async function archiveProject(project, button) {
  const archived = !project.archived_at;
  if (archived) {
    const dialog = _qs("archiveDialog");
    _qs("archiveMessage").textContent = `Are you sure you want to archive “${project.name}”? You can unarchive it at any time.`;
    dialog.returnValue = "no";
    dialog.showModal();
    await new Promise(resolve => dialog.addEventListener("close", resolve, {once: true}));
    if (dialog.returnValue !== "yes") return;
  }
  await saveProjectPreference(project, button, "archive", {archived});
}

async function saveProjectPreference(project, button, action, body) {
  const userId = S.meId;
  button.disabled = true;
  try {
    await api(`/projects/${project.id}/${action}`, {method: "PUT", body});
    if (S.meId !== userId) return;
    await loadProjectList();
    if (document.activeElement === document.body || document.activeElement === button) {
      _qs("dashboardContent").querySelector(`[data-project-action="${action}"][data-project-id="${CSS.escape(project.id)}"]`)
        ?.focus({preventScroll: true});
    }
  } catch (e) {
    alert("Could not update project: " + e.message);
  } finally {
    button.disabled = false;
  }
}

function startDashboardUpload(projectId) {
  const input = _qs("dashboardUploadInput");
  input.dataset.projectId = projectId;
  input.click();
}

async function loadTrash() {
  const el = _qs("dashboardTrash");
  const userId = S.meId;
  try {
    const items = await api("/projects/deleted/mine");
    if (userId !== S.meId) return;
    el.innerHTML = items.length ? items.map(p => `<div class="trash-row"><span>${esc(p.name)} <small>· recoverable for 30 days</small></span><button class="btn btn-ghost" onclick="restoreProject('${p.id}')">Restore</button></div>`).join("") : `<div class="empty-state">No deleted projects.</div>`;
  } catch (e) { if (userId === S.meId) el.textContent = e.message; }
}

async function restoreProject(projectId) {
  try { await api(`/projects/${projectId}/restore`, {method:"POST"}); await loadProjectList(); await loadTrash(); }
  catch (e) { alert("Could not restore project: " + e.message); }
}

async function deleteProject(projectId, name) {
  if (prompt(`Type the project name to move it to Recently deleted for 30 days:\n${name}`) !== name) return;
  try {
    await api(`/projects/${projectId}`, { method: "DELETE" });
    if (S.pid === projectId) { resetUI(); }
    loadProjectList(); loadTrash();
  } catch (e) {
    alert("Could not delete project: " + e.message);
  }
}

async function createProject() {
  const name = _qs("newProjectName").value.trim();
  if (!name) { _qs("newProjectName").focus(); return; }
  try {
    const proj = await api("/projects", { method: "POST", body: { name } });
    S.pid = proj.id; S.pname = proj.name;
    _qs("uploadSection").style.display = "block";
    _qs("uploadStatus").textContent = `Project "${proj.name}" created — now upload its dataset.`;
    _qs("newProjectName").value = "";
    loadProjectList();
  } catch (e) { alert("Could not create project: " + e.message); }
}

async function handleUpload(file, projectId = S.pid, projectName = S.pname, statusEl = _qs("uploadStatus")) {
  if (!projectId) { setUploadStatus("❌ Create a project first.", true, statusEl); return; }
  setUploadStatus(`⏳ Uploading ${file.name}…`, false, statusEl);
  const form = new FormData();
  form.append("file", file);
  try {
    const summary = await api(`/projects/${projectId}/upload`, { method: "POST", body: form, isForm: true });
    const repaired = summary.documents_created === 0 && summary.chunks_created === 0;
    const relocated = summary.entities_relocated || 0;
    const withoutHighlights = summary.entities_without_offsets || 0;
    const skipped = summary.entities_skipped || 0;
    setUploadStatus(repaired
      ? `✅ ${summary.entities_created} missing entities added${relocated ? ` · ${relocated} highlights restored` : ""}`
      : `✅ ${summary.documents_created} documents · ${summary.chunks_created} chunks · ${summary.entities_created} entities loaded${withoutHighlights ? ` · ${withoutHighlights} listed without highlights` : ""}${skipped ? ` · ${skipped} skipped` : ""}`, false, statusEl);
    await openProject(projectId, projectName);
    const notices = [];
    if (repaired && (summary.entities_created || relocated)) notices.push(`${summary.entities_created} missing entities added and ${relocated} highlights restored. Existing reviews were kept.`);
    if (withoutHighlights) notices.push(`${withoutHighlights} entities could not be located in the chunk text. They are still listed under their chunks with their original names.`);
    if (skipped) notices.push(`${skipped} predictions were skipped by the backend.`);
    if (notices.length) alert(notices.join("\n"));
  } catch (e) { setUploadStatus(`❌ ${e.message}`, true, statusEl); }
}
function setUploadStatus(msg, err=false, el=_qs("uploadStatus")) {
  if (!el) return;
  el.textContent = msg; el.style.color = err ? "var(--bad)" : "";
}

/* Drag & drop onto the upload zone */
document.addEventListener("dragover", e => {
  if (!_qs("uploadSection") || _qs("uploadSection").style.display === "none") return;
  e.preventDefault(); document.body.classList.add("drag-active");
});
document.addEventListener("dragleave", () => document.body.classList.remove("drag-active"));
document.addEventListener("drop", e => {
  if (!_qs("uploadSection") || _qs("uploadSection").style.display === "none") return;
  e.preventDefault(); document.body.classList.remove("drag-active");
  if (e.dataTransfer.files[0]) handleUpload(e.dataTransfer.files[0]);
});

/* ══════════════════════════════════════════════════════════
   Open project
   ══════════════════════════════════════════════════════════ */
async function openProject(pid, name = "") {
  closeEntityReview();
  if (S.currentDoc) await unlockDoc(S.currentDoc);
  if (S.ws) { S.ws.close(); S.ws = null; }
  clearTimeout(S.wsRetry);
  S.pid = pid; S.pname = name || S.pname || "Project";
  Object.assign(S, {
    documents: [], currentDoc: null, docDetail: null,
    entityIndex: new Map(), entityCounts: {}, labels: new Set(), activeLabels: new Set(),
    units: new Map(), locks: {}, versionPreview: null,
  });

  hideModal();
  _qs("dashboardPage").classList.add("hidden");
  _qs("appShell").classList.remove("hidden");
  _qs("projectSubtitle").textContent = S.pname;
  _qs("statRow").style.display = "flex";
  _qs("welcomeState").style.display = "none";
  _qs("docList").innerHTML = `<div class="empty-state">Loading…</div>`;

  try {
    const proj = await api(`/projects/${pid}`);
    S.ownerId = proj.owner_id;
    S.pname = proj.name || S.pname;
    _qs("projectSubtitle").textContent = S.pname;

    const members = await api(`/projects/${pid}/members`);
    const mine = members.find(m => m.user_id === S.meId);
    S.myRole = mine ? mine.role : "viewer";

    S.documents = await api(`/projects/${pid}/documents`);
    const lockList = await api(`/projects/${pid}/locks`);
    S.locks = {};
    for (const l of lockList) S.locks[l.doc_id_external] = { locked_by: l.locked_by, locked_by_name: l.locked_by_name };
  } catch (e) {
    alert("Failed to open project: " + e.message); showDashboard(); return;
  }

  updateStats();
  buildDocList();
  connectLockSocket();
  _qs("topSaveBtn").style.display = canEdit() ? "inline-flex" : "none";

  if (S.documents.length) selectDoc(S.documents[0].doc_id_external);
  else {
    _qs("mainHeader").style.display = "none";
    _qs("chunkPane").innerHTML = `<div class="empty-state">This project has no documents yet — upload a dataset from the ⊕ Projects menu.</div>`;
    _qs("welcomeState").style.display = "none";
  }
}

function resetUI() {
  closeEntityReview();
  if (S.ws) { S.ws.close(); S.ws = null; }
  S.pid = null; S.pname = ""; S.currentDoc = null; S.tab = "annotate"; S.ownerId = null; S.myRole = null;
  _qs("projectSubtitle").textContent = "No project open";
  _qs("topSaveBtn").style.display = "none";
  _qs("statRow").style.display = "none";
  _qs("docCountBadge").textContent = "0";
  _qs("docList").innerHTML = "";
  _qs("legendItems").innerHTML = "";
  _qs("legendCard").style.display = "none";
  _qs("mainHeader").style.display = "none";
  _qs("chunkPane").innerHTML = "";
  _qs("metricsPanel").innerHTML = "";
  _qs("teamPanel").innerHTML = "";
  _qs("versionsPanel").innerHTML = "";
  _qs("welcomeState").style.display = "flex";
}

function updateStats() {
  _qs("sDoc").textContent = `${S.documents.length} docs`;
  const totalEnt = Object.values(S.entityCounts).reduce((a,b)=>a+b,0);
  _qs("sEnt").textContent = `${totalEnt} entities`;
  _qs("sType").textContent = `${S.labels.size} types`;
}

function buildDocList() {
  const list = _qs("docList");
  const scrollTop = list.scrollTop;
  const focusedDoc = list.contains(document.activeElement) ? document.activeElement.dataset.doc : null;
  const entries = [...S.documents].sort((a,b) => a.doc_id_external.localeCompare(b.doc_id_external, undefined, {numeric:true}));
  _qs("docCountBadge").textContent = entries.length;
  list.innerHTML = entries.map(d => {
    const lock = S.locks[d.doc_id_external];
    const name = d.cleaned_title || d.doc_id_external;
    const mine = lock?.locked_by === S.meId;
    const lockLabel = mine ? "Locked by you" : `Locked by ${lock?.locked_by_name || "another reviewer"}`;
    const glyph = lock ? `<span class="doc-lock${mine ? " mine" : ""}" title="${escA(lockLabel)}">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4m-4 4v2"/></svg>
      <span class="doc-row-sr">${esc(lockLabel)}</span></span>` : "";
    return `<button class="doc-item" type="button" data-doc="${escA(d.doc_id_external)}" aria-current="${d.doc_id_external === S.currentDoc}">
      <span class="doc-pip" aria-hidden="true"></span>
      <span class="doc-name" title="${escA(name)}">${esc(name)}</span>
      ${glyph}
      <span class="doc-progress">${docProgressMarkup(d)}</span>
    </button>`;
  }).join("");
  list.scrollTop = scrollTop;
  if (focusedDoc) list.querySelector(`[data-doc="${CSS.escape(focusedDoc)}"]`)?.focus({preventScroll:true});
  list.onclick = e => {
    const item = e.target.closest(".doc-item");
    if (item) selectDoc(item.dataset.doc);
  };
}

function docProgressMarkup(doc) {
  const { total_model_entities: total, reviewed_model_entities: reviewed } = doc;
  const fraction = total > 0 && Number.isInteger(reviewed) ? reviewed / total : 0;
  const known = Number.isInteger(total) && Number.isInteger(reviewed);
  const complete = known && total > 0 && reviewed === total;
  const percent = complete ? 100 : Math.min(99, Math.round(fraction * 100));
  const value = known && total > 0 ? `${percent}%` : "—";
  const description = !known ? "Review progress unavailable" : total ? `${reviewed} of ${total} reviewed (${value})` : "No entities to review";
  return `<span class="doc-progress-track${complete ? " complete" : ""}" aria-hidden="true" style="--doc-progress:${fraction * 100}%"></span>
    <span class="doc-progress-value" aria-hidden="true" title="${description}">${value}</span>
    <span class="doc-row-sr">${description}</span>`;
}

function updateDocListProgress(doc, total, reviewed) {
  if (!doc || (doc.total_model_entities === total && doc.reviewed_model_entities === reviewed)) return;
  doc.total_model_entities = total;
  doc.reviewed_model_entities = reviewed;
  const progress = _qs("docList").querySelector(`[data-doc="${CSS.escape(doc.doc_id_external)}"] .doc-progress`);
  if (progress) progress.innerHTML = docProgressMarkup(doc);
}

/* ══════════════════════════════════════════════════════════
   Document selection + locking
   ══════════════════════════════════════════════════════════ */
async function selectDoc(docExternal) {
  if (docExternal === S.currentDoc) return;
  closeEntityReview();

  // release our own lock on whatever we were editing before switching
  if (S.currentDoc) await unlockDoc(S.currentDoc);

  S.currentDoc = docExternal;
  S.docDetail = null;
  document.querySelectorAll(".doc-item").forEach(el => el.setAttribute("aria-current", String(el.dataset.doc === docExternal)));

  _qs("mainHeader").style.display = "flex";
  _qs("welcomeState").style.display = "none";
  _qs("chunkPane").innerHTML = `<div class="empty-state">⏳ Loading document…</div>`;
  showTab("annotate");

  try {
    S.docDetail = await api(`/projects/${S.pid}/documents/${encodeURIComponent(docExternal)}`);
  } catch (e) {
    _qs("chunkPane").innerHTML = `<div class="empty-state" style="color:#e5484d">⚠️ ${esc(e.message)}</div>`;
    return;
  }

  indexDocDetail();
  updateDocHeader();
  renderChunks();
  buildLegend();
  updateStats();

  if (canEdit()) await lockCurrentDoc();
}

function canEdit() {
  return S.myRole === "owner" || S.myRole === "reviewer";
}
function docLockedByOther() {
  const lock = S.locks[S.currentDoc];
  return !!(lock && lock.locked_by !== S.meId);
}
function canEditCurrentDoc() { return canEdit() && S.locks[S.currentDoc]?.locked_by === S.meId; }

async function lockCurrentDoc() {
  try {
    const lock = await api(`/projects/${S.pid}/documents/${encodeURIComponent(S.currentDoc)}/lock`, { method: "POST" });
    S.locks[S.currentDoc] = { locked_by: lock.locked_by, locked_by_name: lock.locked_by_name };
  } catch (e) {
    // Someone else already holds it — fine, just stay read-only for this doc
  }
  buildDocList(); updateDocHeader(); renderEntityReview();
}

async function unlockDoc(docExternal) {
  const lock = S.locks[docExternal];
  if (!lock || lock.locked_by !== S.meId) return;
  try { await api(`/projects/${S.pid}/documents/${encodeURIComponent(docExternal)}/unlock`, { method: "POST" }); }
  catch (_) { /* best effort */ }
  delete S.locks[docExternal];
}

/* Manual unlock button in the doc header — covers both "unlock your own
   lock" and "Owner force-unlocks someone else's lock". The backend's
   /unlock endpoint already allows either case server-side; this is just
   the UI entry point for it (unlike unlockDoc() above, which silently
   no-ops for anyone but the lock holder, since that one runs
   automatically on every doc switch / tab close). */
async function manualUnlockClick() {
  const lock = S.locks[S.currentDoc];
  if (!lock || !S.currentDoc) return;
  if (lock.locked_by !== S.meId) {
    if (!confirm(`Force unlock this document? ${lock.locked_by_name} is currently reviewing it and will lose their lock.`)) return;
  }
  try {
    await api(`/projects/${S.pid}/documents/${encodeURIComponent(S.currentDoc)}/unlock`, { method: "POST" });
    delete S.locks[S.currentDoc];
    buildDocList(); updateDocHeader(); renderEntityReview();
  } catch (e) {
    alert("Could not unlock: " + e.message);
  }
}
window.addEventListener("pagehide", () => {
  if (S.pid && S.currentDoc && S.locks[S.currentDoc]?.locked_by === S.meId) {
    fetch(`${API_BASE_URL}/projects/${S.pid}/documents/${encodeURIComponent(S.currentDoc)}/unlock`, {
      method:"POST", headers:{Authorization:`Bearer ${S.accessToken}`}, keepalive:true,
    }).catch(() => {});
  }
});

function updateDocHeader() {
  const d = S.docDetail;
  if (!d) return;
  const mentions = d.chunks.reduce((n,s)=>n+s.entities.filter(e=>e.source==="model").length, 0);
  const unitCount = S.units.size;
  const reviewedCount = [...S.units.values()].filter(u => u.ents.some(e => {
    const verdict = e.current_review?.verdict;
    return verdict === "TP" || verdict === "FP";
  })).length;
  _qs("mainDocTitle").textContent = d.cleaned_title || d.doc_id_external;
  _qs("mainDocMeta").innerHTML = `<span class="meta-chip mono">${esc(d.doc_id_external)}</span>${d.source ? `<span class="meta-chip">${esc(d.source)}</span>` : ""}`;
  _qs("mainDocBadge").textContent = `${unitCount} entities · ${mentions} mentions`;
  _qs("progressChip").textContent = `${reviewedCount}/${unitCount} reviewed`;
  _qs("progressFill").style.width = unitCount ? `${(100 * reviewedCount / unitCount).toFixed(1)}%` : "0%";
  updateDocListProgress(S.documents.find(doc => doc.id === d.id), unitCount, reviewedCount);

  const lock = S.locks[S.currentDoc];
  _qs("lockControls").classList.toggle("hidden", !lock);
  if (!lock) return;

  const mine = lock.locked_by === S.meId;
  const chip = _qs("lockChip");
  chip.textContent = mine ? "Locked by you" : `Locked by ${lock.locked_by_name}`;
  chip.classList.toggle("mine", mine);
  const unlockBtn = _qs("unlockBtn");
  unlockBtn.classList.toggle("hidden", !mine && S.myRole !== "owner");
  unlockBtn.classList.toggle("danger", !mine);
  unlockBtn.textContent = mine ? "Unlock" : "Force unlock";
}

function indexDocDetail(keepFilters = false) {
  const previousLabels = S.labels;
  S.entityIndex = new Map();
  S.entityCounts = {}; S.labels = new Set(); S.units = new Map();
  for (const sent of S.docDetail.chunks) {
    recoverNestedHighlights(sent);
    for (const ent of sent.entities.filter(e => e.source === "model")) {
      S.entityIndex.set(ent.id, ent);
      const key = unitKey(ent);
      if (!S.units.has(key)) {
        S.units.set(key, { label: ent.label, ents: [] });
        S.entityCounts[ent.label] = (S.entityCounts[ent.label]||0) + 1;   // counts normalized entities
      }
      S.units.get(key).ents.push(ent);
      S.labels.add(ent.label);
      if (!keepFilters || !previousLabels.has(ent.label)) S.activeLabels.add(ent.label);
    }
  }
}

function spansCanNest(start, end, assigned) {
  return assigned.every(([otherStart, otherEnd]) =>
    (start !== otherStart || end !== otherEnd) &&
    (end <= otherStart || otherEnd <= start ||
      (start <= otherStart && otherEnd <= end) ||
      (otherStart <= start && end <= otherEnd)));
}

function recoverNestedHighlights(sent) {
  // Older uploads stored a shorter entity without offsets when it sat inside
  // another highlight. Recover its exact span for display and review.
  const text = sent.text || "";
  const assigned = sent.entities
    .filter(e => e.source === "model" && Number.isInteger(e.start_char) && Number.isInteger(e.end_char))
    .map(e => [e.start_char, e.end_char]);
  const pending = sent.entities
    .filter(e => e.source === "model" && (e.start_char == null || e.end_char == null))
    .sort((a, b) => b.text.length - a.text.length);
  for (const ent of pending) {
    if (!ent.text) continue;
    let start = text.indexOf(ent.text);
    while (start !== -1) {
      const end = start + ent.text.length;
      const leftBounded = !/\p{L}|\p{N}/u.test(ent.text[0]) || start === 0 || !/[\p{L}\p{N}]/u.test(text[start - 1]);
      const rightBounded = !/[\p{L}\p{N}]/u.test(ent.text[ent.text.length - 1]) || end === text.length || !/[\p{L}\p{N}]/u.test(text[end]);
      if (leftBounded && rightBounded && spansCanNest(start, end, assigned)) {
        ent.start_char = start;
        ent.end_char = end;
        assigned.push([start, end]);
        break;
      }
      start = text.indexOf(ent.text, start + 1);
    }
  }
}

/* ══════════════════════════════════════════════════════════
   WebSocket — lock/unlock broadcasts
   ══════════════════════════════════════════════════════════ */
function connectLockSocket() {
  if (S.ws) { S.ws.close(); S.ws = null; }
  clearTimeout(S.wsRetry);
  const url = `${wsUrl()}/projects/${S.pid}/ws?token=${encodeURIComponent(S.accessToken)}`;
  const ws = new WebSocket(url);
  const reviewRequests = new Map();
  S.ws = ws;
  ws.onopen  = () => { _qs("wsDot").className = "conn-dot on"; };
  ws.onclose = async event => {
    _qs("wsDot").className = "conn-dot off";
    if (S.ws !== ws || !S.pid || event.code === 4403) return;
    if (event.code === 4401 && !(await tryRefreshToken())) return;
    S.wsRetry = setTimeout(connectLockSocket, 3000);
  };
  ws.onerror = () => ws.close();
  ws.onmessage = (evt) => {
    let msg; try { msg = JSON.parse(evt.data); } catch (_) { return; }
    if (msg.type === "review") {
      const doc = S.documents.find(entry => entry.id === msg.document_id);
      if (!doc) return;
      const request = (reviewRequests.get(doc.id) || 0) + 1;
      reviewRequests.set(doc.id, request);
      const latest = () => ws === S.ws && reviewRequests.get(doc.id) === request;
      const path = `/projects/${S.pid}/documents/${encodeURIComponent(doc.doc_id_external)}`;
      if (S.docDetail?.id === doc.id) {
        api(path).then(detail => {
          if (!latest() || S.docDetail?.id !== detail.id) return;
          S.docDetail = detail; indexDocDetail(true); renderChunks(true); updateDocHeader();
          if (S.tab === "metrics") loadMetrics();
        }).catch(() => {});
      } else {
        api(`${path}/metrics`).then(coverage => {
          if (!latest() || S.docDetail?.id === doc.id) return;
          updateDocListProgress(doc, coverage.total_model_entities, coverage.reviewed_model_entities);
        }).catch(() => {});
      }
      return;
    }
    if (msg.type === "lock") {
      S.locks[msg.doc_id_external] = { locked_by: msg.locked_by, locked_by_name: msg.locked_by_name };
    } else if (msg.type === "unlock") {
      delete S.locks[msg.doc_id_external];
    } else return;
    buildDocList();
    if (msg.doc_id_external === S.currentDoc) { updateDocHeader(); renderEntityReview(); }
  };
}

/* ══════════════════════════════════════════════════════════
   Chunk / entity rendering
   ══════════════════════════════════════════════════════════ */
function renderChunks(preserveScroll = false) {
  const mainBody = _qs("mainBody");
  const scrollTop = mainBody.scrollTop;
  const extrasList = items => items.length
    ? `<div class="unlocated-list"><div class="unlocated-heading">Entities without an inline highlight</div>
        ${items.map(ent => `<div class="unlocated-row" data-type="${escA(ent.label)}">${buildEntitySpan(ent)}<span class="unlocated-class">${esc(ent.label)}</span></div>`).join("")}</div>`
    : "";
  _qs("chunkPane").innerHTML = S.docDetail.chunks.map(sent => {
    const { html, extras } = buildSentHTML(sent);
    return `
    <div class="sent-card">
      ${sent.chunk_id_external !== S.docDetail.doc_id_external ? `<div class="sent-meta">${esc(sent.chunk_id_external)}</div>` : ""}
      <div class="sent-text">${html}</div>
      ${extrasList(extras)}
    </div>`;
  }).join("");
  mainBody.scrollTop = preserveScroll ? scrollTop : 0;
  applyVisibility();
  renderEntityReview();
}

function buildSentHTML(sent) {
  const text = sent.text || "";
  const model = sent.entities.filter(e => e.source === "model");
  const extras = [], ents = [];
  for (const ent of model) {
    const {start_char: start, end_char: end} = ent;
    const valid = Number.isInteger(start) && Number.isInteger(end) && 0 <= start && start < end && end <= text.length;
    (valid ? ents : extras).push(ent);
  }
  ents.sort((a,b) => a.start_char-b.start_char || b.end_char-a.end_char);
  const roots = [], stack = [];
  for (const ent of ents) {
    while (stack.length && ent.start_char >= stack[stack.length - 1].ent.end_char) stack.pop();
    const parent = stack.at(-1);
    if (parent && (ent.end_char > parent.ent.end_char ||
        (ent.start_char === parent.ent.start_char && ent.end_char === parent.ent.end_char))) {
      extras.push(ent);
      continue;
    }
    const node = {ent, children: []};
    (parent ? parent.children : roots).push(node);
    stack.push(node);
  }
  function renderRange(start, end, nodes) {
    let html = "", cursor = start;
    for (const node of nodes) {
      html += esc(text.slice(cursor, node.ent.start_char));
      html += buildEntitySpan(node.ent, renderRange(node.ent.start_char, node.ent.end_char, node.children));
      cursor = node.ent.end_char;
    }
    return html + esc(text.slice(cursor, end));
  }
  return { html: renderRange(0, text.length, roots), extras };
}

function ontologyColor(label) {
  const key = normalizeLabel(label);
  if (ontologyColors.has(key)) return ontologyColors.get(key);
  for (const [name, color] of ontologyColors) {
    if (key && (` ${name} `.includes(` ${key} `) || ` ${key} `.includes(` ${name} `))) return color;
  }
  return "funding";
}

function buildEntitySpan(ent, html = esc(ent.text)) {
  const verdict = ent.current_review?.verdict?.toLowerCase() || "none";
  return `<span class="entity verdict-${escA(verdict)}" data-color="${ontologyColor(ent.label)}" data-type="${escA(ent.label)}" data-eid="${escA(ent.id)}" role="button" tabindex="0" aria-controls="entityReview" aria-expanded="${S.openEntityId === ent.id}">${html}</span>`;
}

function selectedHighlight() {
  return _qs("chunkPane").querySelector('.entity[aria-expanded="true"]');
}

function openEntityReview(highlight) {
  selectedHighlight()?.setAttribute("aria-expanded", "false");
  S.openEntityId = highlight.dataset.eid;
  highlight.setAttribute("aria-expanded", "true");
  renderEntityReview();
  _qs("entityReviewTitle").focus({preventScroll:true});
}

function closeEntityReview(restoreFocus = false) {
  if (!S.openEntityId) return;
  const highlight = selectedHighlight();
  highlight?.setAttribute("aria-expanded", "false");
  S.openEntityId = null;
  _qs("entityReview").classList.add("hidden");
  if (restoreFocus) highlight?.focus({preventScroll:true});
}

function renderEntityReview() {
  const ent = S.entityIndex.get(S.openEntityId);
  if (!ent || S.tab !== "annotate" || !S.activeLabels.has(ent.label)) {
    closeEntityReview();
    return;
  }
  const review = ent.current_review;
  const reviewed = review?.verdict === "TP" || review?.verdict === "FP";
  const saving = S.saving.has(S.units.get(unitKey(ent)).ents[0].id);
  const editable = canEditCurrentDoc();
  _qs("reviewOriginal").textContent = ent.text;
  _qs("reviewNormalized").textContent = normText(ent);
  _qs("reviewClass").textContent = ent.label;
  _qs("reviewClass").dataset.color = ontologyColor(ent.label);
  _qs("reviewConfidence").textContent = ent.confidence_score ?? "Unavailable";
  const status = _qs("reviewStatus");
  const description = reviewed ? `${review.verdict} · ${review.reviewer_name}` : (review?.verdict || "Unreviewed");
  status.textContent = saving ? "Saving…" : editable ? description : `${description} · Read-only`;
  status.className = reviewed && !saving ? `review-status verdict-${review.verdict.toLowerCase()}` : "review-status";
  _qs("reviewTp").hidden = _qs("reviewFp").hidden = reviewed;
  _qs("reviewUndo").hidden = !reviewed;
  _qs("reviewTp").disabled = _qs("reviewFp").disabled = _qs("reviewUndo").disabled = saving || !editable;
  _qs("entityReview").classList.remove("hidden");
}

async function setVerdict(verdict) {
  const ent = S.entityIndex.get(S.openEntityId);
  if (!ent || !canEditCurrentDoc()) return;
  const key = unitKey(ent);
  const saveId = S.units.get(key).ents[0].id;
  if (S.saving.has(saveId)) return;
  const projectId = S.pid;
  const documentId = S.docDetail.id;
  _qs("entityReviewTitle").focus({preventScroll:true});
  S.saving.add(saveId);
  renderEntityReview();
  try {
    const review = await api(`/projects/${projectId}/entities/${ent.id}/review`, { method: "POST", body: { verdict } });
    if (S.pid !== projectId || S.docDetail?.id !== documentId || !S.entityIndex.has(ent.id)) return;
    for (const mention of S.units.get(key).ents) mention.current_review = review.verdict === null ? null : review;
    renderChunks(true);
    updateDocHeader();
  } catch (e) {
    alert("Could not save review: " + e.message);
  } finally {
    S.saving.delete(saveId);
    renderEntityReview();
  }
}
/* ══════════════════════════════════════════════════════════
   Legend / label filtering
   ══════════════════════════════════════════════════════════ */
function buildLegend() {
  _qs("legendCard").style.display = "block";
  const sorted = [...S.labels].sort((a,b)=>(S.entityCounts[b]||0)-(S.entityCounts[a]||0));
  _qs("legendItems").innerHTML = sorted.map(lbl => {
    return `<div class="legend-tag" data-type="${escA(lbl)}" data-color="${ontologyColor(lbl)}" onclick="toggleLabel('${escJ(lbl)}')">
      <div class="legend-dot"></div>
      <span class="legend-label">${esc(lbl)}</span>
      <span class="legend-count">${S.entityCounts[lbl]||0}</span>
    </div>`;
  }).join("");
  applyVisibility();
}
function toggleLabel(t) { S.activeLabels.has(t) ? S.activeLabels.delete(t) : S.activeLabels.add(t); applyVisibility(); }
function selectAllLabels() { S.activeLabels = new Set(S.labels); applyVisibility(); }
function deselectAllLabels() { S.activeLabels.clear(); applyVisibility(); }
function applyVisibility() {
  document.querySelectorAll(".entity").forEach(el => {
    const visible = S.activeLabels.has(el.dataset.type);
    el.classList.toggle("entity-hidden", !visible);
    el.tabIndex = visible ? 0 : -1;
    if (visible) el.setAttribute("role", "button");
    else el.removeAttribute("role");
  });
  document.querySelectorAll(".unlocated-row").forEach(el => { el.classList.toggle("entity-hidden", !S.activeLabels.has(el.dataset.type)); });
  document.querySelectorAll(".legend-tag").forEach(el => { el.classList.toggle("inactive", !S.activeLabels.has(el.dataset.type)); });
  const visibleCount = [...S.labels].filter(label => S.activeLabels.has(label)).length;
  _qs("showAllEntityTypes").setAttribute("aria-pressed", String(visibleCount > 0 && visibleCount === S.labels.size));
  _qs("hideAllEntityTypes").setAttribute("aria-pressed", String(visibleCount === 0));
  if (!S.activeLabels.has(S.entityIndex.get(S.openEntityId)?.label)) closeEntityReview();
}

/* ══════════════════════════════════════════════════════════
   Tabs
   ══════════════════════════════════════════════════════════ */
function showTab(tab) {
  S.tab = tab;
  if (tab !== "annotate") closeEntityReview();
  document.querySelectorAll(".tab").forEach(b => b.classList.toggle("active", b.dataset.tab === tab));
  _qs("chunkPane").style.display  = tab==="annotate" ? "" : "none";
  _qs("metricsPanel").style.display  = tab==="metrics"  ? "" : "none";
  _qs("teamPanel").style.display     = tab==="team"     ? "" : "none";
  _qs("versionsPanel").style.display = tab==="versions" ? "" : "none";
  if (tab==="metrics")  loadMetrics();
  if (tab==="team")     loadTeam();
  if (tab==="versions") loadVersions();
}

/* ── Metrics ── */
async function loadMetrics() {
  if (!S.pid) return;
  const panel = _qs("metricsPanel");
  panel.innerHTML = `<div class="empty-state">Loading metrics…</div>`;
  try {
    const [project, doc] = await Promise.all([
      api(`/projects/${S.pid}/metrics`),
      S.currentDoc ? api(`/projects/${S.pid}/documents/${encodeURIComponent(S.currentDoc)}/metrics`) : Promise.resolve(null),
    ]);
    renderMetrics(project, doc);
  } catch (e) {
    panel.innerHTML = `<div class="empty-state" style="color:#e5484d">⚠️ ${esc(e.message)}</div>`;
  }
}
function metricCards(m, title) {
  return `<h4 style="margin:0 0 10px;font-size:13.5px">${esc(title)}</h4>
    <div class="metric-cards">
      <div class="metric-card"><div class="metric-val" style="color:#12a454">${pct(m.precision)}</div><div class="metric-lbl">Overall precision</div><div class="metric-sub">TP=${m.tp} / FP=${m.fp}</div></div>
      <div class="metric-card"><div class="metric-val" style="color:#0a84ff">${m.percent_reviewed}%</div><div class="metric-lbl">Review coverage</div><div class="metric-sub">${m.reviewed_model_entities} of ${m.total_model_entities} normalized entities</div></div>
      <div class="metric-card"><div class="metric-val">${m.tp + m.fp}</div><div class="metric-lbl">Reviewed entities</div><div class="metric-sub">${m.tp} TP · ${m.fp} FP</div></div>
    </div>`;
}
function classMetricsTable(m, title) {
  const rows = (m.class_metrics || []).map(c => `<tr>
    <td>${esc(c.label)}</td>
    <td class="num">${c.tp}</td>
    <td class="num">${c.fp}</td>
    <td class="num">${pct(c.precision)}</td>
    <td class="num">${c.reviewed_model_entities} / ${c.total_model_entities}</td>
    <td class="num">${c.percent_reviewed}%</td>
  </tr>`).join("");
  return `<h4 style="margin:18px 0 10px;font-size:13.5px">${esc(title)}</h4>
    ${rows ? `<div style="overflow-x:auto"><table class="metrics-table">
      <thead><tr><th>Class</th><th>TP</th><th>FP</th><th>Precision</th><th>Reviewed / Total</th><th>Coverage</th></tr></thead>
      <tbody>${rows}</tbody>
    </table></div>` : `<div class="empty-state">No normalized entities</div>`}`;
}
function renderMetrics(project, doc) {
  let html = `<div class="btn-group" style="margin-bottom:16px"><button class="btn btn-ghost" onclick="downloadExport('csv')">Export CSV</button><button class="btn btn-ghost" onclick="downloadExport('json')">Export JSON</button></div>`
    + metricCards(project, "Project-wide summary")
    + classMetricsTable(project, "Project metrics by class");
  if (doc) html += `<div style="margin-top:28px">${metricCards(doc, `Current document — ${esc(S.currentDoc)}`)}${classMetricsTable(doc, "Current document metrics by class")}</div>`;
  _qs("metricsPanel").innerHTML = html;
}

async function downloadExport(format) {
  const url = `${API_BASE_URL}/projects/${S.pid}/export?format=${format}`;
  let response = await fetch(url, {headers:{Authorization:`Bearer ${S.accessToken}`}});
  if (response.status === 401 && await tryRefreshToken()) response = await fetch(url, {headers:{Authorization:`Bearer ${S.accessToken}`}});
  if (!response.ok) { alert("Export failed. Please try again."); return; }
  const blobUrl = URL.createObjectURL(await response.blob());
  const link = document.createElement("a");
  link.href = blobUrl; link.download = `ner-reviews-${S.pid}.${format}`; link.click();
  setTimeout(() => URL.revokeObjectURL(blobUrl), 1000);
}

/* ── Team ── */
async function loadTeam() {
  if (!S.pid) return;
  const panel = _qs("teamPanel");
  panel.innerHTML = `<div class="empty-state">Loading…</div>`;
  try {
    const [members, invitations] = await Promise.all([
      api(`/projects/${S.pid}/members`),
      S.myRole === "owner" ? api(`/projects/${S.pid}/invitations`) : Promise.resolve([]),
    ]);
    renderTeam(members, invitations);
  } catch (e) {
    panel.innerHTML = `<div class="empty-state" style="color:#e5484d">⚠️ ${esc(e.message)}</div>`;
  }
}
function renderTeam(members, invitations = []) {
  const rows = members.map(m => {
    const isOwnerRow = m.user_id === S.ownerId;
    const canRemove = S.myRole === "owner" && !isOwnerRow;
    return `
    <div class="team-member">
      <div class="team-avatar">${esc((m.user_name||"?")[0].toUpperCase())}</div>
      <div><div class="team-name">${esc(m.user_name||m.user_id)}</div><div class="team-role">${esc(m.role)}${isOwnerRow ? " · project owner" : ""}</div></div>
      ${canRemove ? `<button class="btn btn-danger btn-tiny" style="margin-left:auto" onclick="removeMember('${escJ(m.id)}','${escJ(m.user_name||m.user_email)}')">Remove</button>` : ""}
    </div>`;
  }).join("");
  let inviteForm = "";
  if (S.myRole === "owner") {
    inviteForm = `<div class="invite-form">
      <h4>Share this project</h4>
      <p style="font-size:12.5px;color:var(--t2);margin:2px 0 0">Choose a coworker's email and role, then copy their private link and send it yourself.</p>
      <div class="invite-row">
        <input class="field" id="inviteEmail" type="email" placeholder="colleague@example.com" style="flex:2">
        <select class="field" id="inviteRole" style="flex:1">
          <option value="reviewer">Reviewer</option>
          <option value="viewer">Viewer</option>
          <option value="owner">Owner</option>
        </select>
        <button class="btn btn-primary" type="button" onclick="createShareLink()">Create share link</button>
      </div>
      <div class="invite-result" id="inviteResult"></div>
    </div>`;
  }
  const invites = S.myRole === "owner" ? `<h4>Invitations</h4>${invitations.length ? invitations.map(i => {
    const active = i.status === "pending" || i.status === "expired";
    const link = S.shareLinks[i.id];
    const revokeControls = S.confirmRevokeId === i.id
      ? `<span>Revoke this invitation?</span><button class="btn-tiny danger" type="button" onclick="revokeInvitation('${i.id}')">Confirm revoke</button><button class="btn-tiny" type="button" onclick="cancelRevokeInvitation()">Cancel</button>`
      : `<button class="btn-tiny danger" type="button" onclick="requestRevokeInvitation('${i.id}')">Revoke</button>`;
    return `<div class="invitation-row"><div><strong>${esc(i.email)}</strong> · ${esc(i.role)}<br><small>${esc(i.status)} · expires ${new Date(i.expires_at).toLocaleDateString()}</small></div>
      ${active ? `<div class="btn-group"><button class="btn-tiny" type="button" onclick="generateInvitationLink('${i.id}')">Generate link</button>${revokeControls}</div>` : ""}</div>
      ${i.status === "pending" && link ? `<div class="share-link-panel"><input class="field" id="shareLink-${i.id}" type="text" readonly value="${escA(link)}" aria-label="Share link for ${escA(i.email)}"><button class="btn btn-primary" type="button" onclick="copyShareLink('${i.id}')">Copy link</button><span id="shareLinkStatus-${i.id}" role="status"></span><span class="share-link-note">Send this link to ${esc(i.email)}. It works once and expires ${new Date(i.expires_at).toLocaleDateString()}. Generating another link invalidates this one.</span></div>` : ""}`;
  }).join("") : `<div class="empty-state">No invitations yet.</div>`}` : "";
  _qs("teamPanel").innerHTML = `<div class="team-grid">${rows}</div>${inviteForm}${invites}`;
}
async function createShareLink() {
  const email = _qs("inviteEmail").value.trim();
  const role = _qs("inviteRole").value;
  const resEl = _qs("inviteResult");
  if (!email) { resEl.textContent = "Enter your coworker's email address."; return; }
  try {
    const invitation = await api(`/projects/${S.pid}/share-link`, { method: "POST", body: { email, role } });
    S.shareLinks[invitation.id] = invitation.url;
    await loadTeam();
    _qs(`shareLink-${invitation.id}`)?.focus({preventScroll:true});
  } catch (e) {
    resEl.innerHTML = `<div class="invite-box invite-warn">⚠️ ${esc(e.message)}</div>`;
  }
}

async function generateInvitationLink(id) {
  try {
    const invitation = await api(`/projects/${S.pid}/invitations/${id}/link`, {method:"POST"});
    S.shareLinks[id] = invitation.url;
    await loadTeam();
    _qs(`shareLink-${id}`)?.focus({preventScroll:true});
  } catch (e) {
    _qs("inviteResult").innerHTML = `<div class="invite-box invite-warn">${esc(e.message)}</div>`;
  }
}
async function copyShareLink(id) {
  const url = S.shareLinks[id];
  if (!url) return;
  const status = _qs(`shareLinkStatus-${id}`);
  try {
    if (navigator.clipboard?.writeText) await navigator.clipboard.writeText(url);
    else {
      const input = _qs(`shareLink-${id}`);
      input.focus(); input.select();
      if (!document.execCommand("copy")) throw new Error("Copy unavailable");
    }
    status.textContent = "Copied";
  } catch (_) {
    status.textContent = "Select and copy the link above.";
    _qs(`shareLink-${id}`)?.select();
  }
}
function requestRevokeInvitation(id) { S.confirmRevokeId = id; loadTeam(); }
function cancelRevokeInvitation() { S.confirmRevokeId = null; loadTeam(); }
async function revokeInvitation(id) {
  try {
    await api(`/projects/${S.pid}/invitations/${id}`, {method:"DELETE"});
    delete S.shareLinks[id];
    S.confirmRevokeId = null;
    await loadTeam();
  } catch (e) {
    _qs("inviteResult").innerHTML = `<div class="invite-box invite-warn">${esc(e.message)}</div>`;
  }
}

async function removeMember(memberId, displayName) {
  if (!confirm(`Remove ${displayName} from this project? They will immediately lose all access.`)) return;
  try {
    await api(`/projects/${S.pid}/members/${memberId}`, { method: "DELETE" });
    loadTeam();
  } catch (e) {
    alert("Could not remove member: " + e.message);
  }
}

/* ── Versions ── */
async function loadVersions() {
  if (!S.pid) return;
  const panel = _qs("versionsPanel");
  panel.innerHTML = `<div class="empty-state">Loading…</div>`;
  try {
    const versions = await api(`/projects/${S.pid}/versions`);
    renderVersions(versions);
  } catch (e) {
    panel.innerHTML = `<div class="empty-state" style="color:#e5484d">⚠️ ${esc(e.message)}</div>`;
  }
}
function renderVersions(versions) {
  const toolbar = canEdit() ? `<div class="version-toolbar">
    <input class="field" id="versionLabel" placeholder="Version label (optional)" style="flex:1">
    <button class="btn btn-primary" onclick="saveVersion()">💾 Save version</button>
  </div>` : "";
  const choices = `<label class="field-label">Compare against</label><select class="field" id="compareAgainst"><option value="current">Current project</option>${versions.map(v => `<option value="${v.id}">${esc(v.label)}</option>`).join("")}</select>`;
  const rows = versions.length ? versions.map(v => `
    <div class="version-row">
      <div class="version-dot"></div>
      <div>
        <div class="version-label">${esc(v.label)}</div>
        <div class="version-meta">by ${esc(v.created_by_name)} · ${new Date(v.created_at).toLocaleString()}</div>
      </div>
      <div class="version-actions"><button class="btn btn-ghost" onclick="inspectVersion('${v.id}')">Inspect snapshot</button><button class="btn btn-ghost" onclick="compareVersion('${v.id}','${escJ(v.label)}')">Compare</button></div>
    </div>`).join("") : `<div class="empty-state">No saved versions yet.</div>`;
  _qs("versionsPanel").innerHTML = `${toolbar}${choices}<div class="version-list">${rows}</div><div id="versionInspection"></div><div id="versionPreview"></div>`;
}

async function inspectVersion(versionId) {
  const panel = _qs("versionInspection");
  panel.innerHTML = `<div class="empty-state">Loading saved snapshot…</div>`;
  try {
    const data = await api(`/projects/${S.pid}/versions/${versionId}`);
    S.inspectedSnapshot = data.snapshot;
    const docs = data.snapshot.documents || [];
    const chunkCount = docs.reduce((total, doc) => total + (doc.chunks || doc.sentences || []).length, 0);
    const entityCount = docs.reduce((total, doc) => total + (doc.chunks || doc.sentences || []).reduce((n, chunk) => n + chunk.entities.length, 0), 0);
    panel.innerHTML = `<div class="version-preview"><h4>${esc(data.version.label)}</h4>
      <p>Saved by ${esc(data.version.created_by_name)} on ${new Date(data.version.created_at).toLocaleString()} · ${docs.length} documents · ${chunkCount} chunks · ${entityCount} entities</p>
      ${docs.length ? `<label class="field-label" for="snapshotDocument">Document</label><select class="field" id="snapshotDocument" onchange="showVersionDocument(Number(this.value))">${docs.map((doc, index) => `<option value="${index}">${esc(doc.doc_id_external)}</option>`).join("")}</select><div id="snapshotDocumentDetail"></div>` : `<p>This snapshot has no documents.</p>`}
    </div>`;
    if (docs.length) showVersionDocument(0);
  } catch (e) { panel.textContent = "Could not inspect version: " + e.message; }
}

function showVersionDocument(index) {
  const doc = S.inspectedSnapshot?.documents?.[index];
  const panel = _qs("snapshotDocumentDetail");
  if (!doc || !panel) return;
  panel.innerHTML = `${doc.source ? `<p class="source-note">Source: ${esc(doc.source)}</p>` : ""}` +
    (doc.chunks || doc.sentences || []).map(chunk => `<div class="sent-card"><div class="sent-meta">${esc(chunk.chunk_id_external || chunk.sentence_id_external)}</div><div class="sent-text">${esc(chunk.text)}</div>
      <div class="snapshot-entities">${chunk.entities.map(entity => {
        const reviews = entity.reviews || [];
        const latest = reviews.length ? [...reviews].sort((a, b) => a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id)).at(-1) : null;
        return `<span class="snapshot-entity">${esc(entity.text)}${entity.normalized_text && entity.normalized_text !== entity.text ? ` → ${esc(entity.normalized_text)}` : ""} · ${esc(entity.label)} · ${esc(latest?.verdict || "unreviewed")}</span>`;
      }).join("") || `<span class="metric-sub">No predictions</span>`}</div></div>`).join("");
}

async function compareVersion(versionId, label) {
  const against = _qs("compareAgainst").value;
  const panel = _qs("versionPreview");
  panel.innerHTML = `<div class="empty-state">Comparing versions…</div>`;
  try {
    const diff = await api(`/projects/${S.pid}/versions/${versionId}/compare?against=${encodeURIComponent(against)}`);
    S.versionPreview = {versionId, label, hash:diff.current_hash, against};
    const details = diff.changes.slice(0, 150).map(c => `<div class="version-change"><span>${esc(c.document_id)} · ${esc(c.text)} <small>(${esc(c.label)})</small></span><strong>${esc(c.before || "unreviewed")} → ${esc(c.after || "unreviewed")}</strong></div>`).join("");
    const revert = S.myRole === "owner" && against === "current" ? `<button class="btn btn-danger" onclick="revertVersion('${versionId}','${escJ(label)}')">Revert to this version</button>` : "";
    panel.innerHTML = `<div class="version-preview"><h4>${esc(label)} compared with ${against === "current" ? "current project" : "another version"}</h4><p>${diff.changed} changed · ${diff.added} added · ${diff.removed} removed predictions</p>${details || "No entity changes."}${diff.changes.length > 150 ? `<p>Showing first 150 changes.</p>` : ""}<div style="margin-top:16px">${revert}</div></div>`;
  } catch (e) { panel.textContent = "Could not compare versions: " + e.message; }
}
async function saveVersion() {
  const label = _qs("versionLabel").value.trim() || null;
  try {
    await api(`/projects/${S.pid}/versions`, { method: "POST", body: { label } });
    loadVersions();
  } catch (e) { alert("Could not save version: " + e.message); }
}
async function revertVersion(versionId, label) {
  if (!S.versionPreview || S.versionPreview.versionId !== versionId || S.versionPreview.against !== "current") return;
  if (!confirm(`Revert the project to "${label}"? This replaces all current documents, entities, and review verdicts.`)) return;
  try {
    const result = await api(`/projects/${S.pid}/versions/${versionId}/revert`, { method: "POST", body:{expected_current_hash:S.versionPreview.hash} });
    alert(`Reverted: ${result.documents_restored} documents, ${result.chunks_restored} chunks, ${result.entities_restored} entities, ${result.reviews_restored} reviews restored.`);
    openProject(S.pid, S.pname);
  } catch (e) { alert("Could not revert: " + e.message); }
}

/* ── Quick save-version shortcut (top bar, any tab) ──
   Same API call as the Versions tab's own form — this is just a second,
   always-visible entry point to it, not a separate feature. */
function showSaveVersionModal() {
  if (!S.pid) return;
  _qs("quickVersionLabel").value = "";
  _qs("quickSaveStatus").textContent = ""; _qs("quickSaveStatus").style.color = "";
  _qs("saveVersionOverlay").classList.remove("hidden");
  setTimeout(() => _qs("quickVersionLabel")?.focus(), 0);
}
function hideSaveVersionModal() { _qs("saveVersionOverlay").classList.add("hidden"); }

async function submitQuickSaveVersion() {
  const label = _qs("quickVersionLabel").value.trim() || null;
  const statusEl = _qs("quickSaveStatus");
  statusEl.textContent = "⏳ Saving…"; statusEl.style.color = "";
  try {
    await api(`/projects/${S.pid}/versions`, { method: "POST", body: { label } });
    statusEl.textContent = "✅ Version saved."; statusEl.style.color = "#12a454";
    if (S.tab === "versions") loadVersions();
    setTimeout(hideSaveVersionModal, 700);
  } catch (e) {
    statusEl.textContent = "❌ " + e.message; statusEl.style.color = "#e5484d";
  }
}
