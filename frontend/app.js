const API = "/api/snippets";

const searchForm = document.getElementById("searchForm");
const searchInput = document.getElementById("searchInput");
const keywordsInput = document.getElementById("keywordsInput");
const langFilter = document.getElementById("langFilter");
const uploadForm = document.getElementById("uploadForm");
const resultsSection = document.getElementById("resultsSection");
const resultsCount = document.getElementById("resultsCount");
const resultsList = document.getElementById("resultsList");
const paginationEl = document.getElementById("pagination");
const statusBar = document.getElementById("statusBar");
const modal = document.getElementById("modal");
const modalTitle = document.getElementById("modalTitle");
const modalBody = document.getElementById("modalBody");

let currentPage = 1;
let currentQuery = "";
let currentLang = "";
let currentKeywords = "";

function esc(str) {
  const d = document.createElement("div");
  d.textContent = str;
  return d.innerHTML;
}

async function checkHealth() {
  try {
    const res = await fetch("/api/health");
    const data = await res.json();
    const parts = [];
    if (data.elasticsearch) parts.push("ES ✓");
    else parts.push("ES ✗");
    if (data.embedding) parts.push("Embedding ✓");
    else parts.push("Embedding ✗");
    const allOk = data.elasticsearch && data.embedding;
    statusBar.textContent = parts.join("  |  ");
    statusBar.className = "status-bar " + (allOk ? "ok" : "error");
  } catch {
    statusBar.textContent = "服务连接失败";
    statusBar.className = "status-bar error";
  }
}

async function loadLanguages() {
  try {
    const res = await fetch(API + "/languages");
    const data = await res.json();
    const sel = langFilter;
    data.languages.forEach((lang) => {
      if (!sel.querySelector(`option[value="${lang}"]`)) {
        const opt = document.createElement("option");
        opt.value = lang;
        opt.textContent = lang;
        sel.appendChild(opt);
      }
    });
  } catch {}
}

async function doSearch(page) {
  const q = searchInput.value.trim();
  if (!q) return;

  currentPage = page;
  currentQuery = q;
  currentLang = langFilter.value;
  currentKeywords = keywordsInput.value.trim();

  resultsList.innerHTML = '<div style="text-align:center;padding:30px;color:var(--text2)">搜索中...</div>';
  resultsSection.style.display = "block";

  try {
    const params = new URLSearchParams({ q, page: String(page), size: "10" });
    if (currentLang) params.set("language", currentLang);
    if (currentKeywords) params.set("keywords", currentKeywords);

    const res = await fetch(API + "/search?" + params);
    if (!res.ok) throw new Error("Search failed");
    const data = await res.json();

    resultsCount.textContent = `找到 ${data.total} 个结果`;
    renderResults(data.results);
    renderPagination(data.total, data.page, data.size);
  } catch (err) {
    resultsList.innerHTML = `<div style="color:var(--orange);text-align:center;padding:20px">搜索出错: ${esc(err.message)}</div>`;
  }
}

function renderResults(hits) {
  if (!hits.length) {
    resultsList.innerHTML = '<div style="text-align:center;padding:30px;color:var(--text2)">没有找到相关代码片段</div>';
    return;
  }

  resultsList.innerHTML = hits
    .map(
      (hit) => `
    <div class="result-card" data-id="${esc(hit.id)}">
      <div class="result-header">
        <span class="result-title">${esc(hit.title || "无标题")}</span>
        <div class="result-meta">
          <span class="lang-badge">${esc(hit.language)}</span>
          ${hit.version ? `<span class="version-badge">v${hit.version}</span>` : ""}
          <span class="score-badge">${(hit.score - 1).toFixed(3)}</span>
        </div>
      </div>
      <div class="result-body">
        ${hit.description ? `<div class="result-desc">${esc(hit.description)}</div>` : ""}
        <pre class="code-block">${hit.highlight?.code ? hit.highlight.code.join("\n…\n") : esc(hit.code)}</pre>
      </div>
      <div class="result-actions">
        <button class="btn-feedback" data-id="${esc(hit.id)}" data-type="like" onclick="sendFeedback(this,'like')">👍 <span>${hit.feedback_score > 0 ? hit.feedback_score : 0}</span></button>
        <button class="btn-feedback" data-id="${esc(hit.id)}" data-type="dislike" onclick="sendFeedback(this,'dislike')">👎</button>
        <button class="btn-action" onclick="openEditModal('${esc(hit.id)}')">✏️ 编辑</button>
        <button class="btn-action" onclick="openVersionsModal('${esc(hit.id)}')">📜 版本历史</button>
      </div>
    </div>`
    )
    .join("");
}

function renderPagination(total, page, size) {
  const totalPages = Math.ceil(total / size);
  if (totalPages <= 1) {
    paginationEl.innerHTML = "";
    return;
  }

  let html = "";
  html += `<button ${page <= 1 ? "disabled" : ""} onclick="doSearch(${page - 1})">上一页</button>`;

  const start = Math.max(1, page - 2);
  const end = Math.min(totalPages, page + 2);
  for (let i = start; i <= end; i++) {
    html += `<button class="${i === page ? "active" : ""}" onclick="doSearch(${i})">${i}</button>`;
  }

  html += `<button ${page >= totalPages ? "disabled" : ""} onclick="doSearch(${page + 1})">下一页</button>`;
  paginationEl.innerHTML = html;
}

async function sendFeedback(btn, type) {
  const id = btn.dataset.id;
  try {
    const res = await fetch(`${API}/${id}/feedback`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ feedback_type: type, query_text: currentQuery }),
    });
    if (!res.ok) throw new Error("Feedback failed");

    const allBtns = document.querySelectorAll(`.btn-feedback[data-id="${id}"]`);
    allBtns.forEach((b) => {
      b.classList.remove("liked", "disliked");
      if (b.dataset.type === type) {
        b.classList.add(type === "like" ? "liked" : "disliked");
      }
    });

    if (type === "like") {
      const span = btn.querySelector("span");
      if (span) span.textContent = parseInt(span.textContent || "0") + 1;
    }
  } catch {}
}

function openModal(title, bodyHtml) {
  modalTitle.textContent = title;
  modalBody.innerHTML = bodyHtml;
  modal.style.display = "flex";
}

function closeModal() {
  modal.style.display = "none";
}

modal.addEventListener("click", (e) => {
  if (e.target === modal) closeModal();
});

async function openEditModal(id) {
  try {
    const res = await fetch(`${API}/${id}`);
    if (!res.ok) throw new Error("Failed to load snippet");
    const data = await res.json();

    const html = `
      <form class="edit-form" onsubmit="submitEdit(event, '${esc(id)}')">
        <input type="text" id="editTitle" value="${esc(data.title || "")}" placeholder="标题" />
        <textarea id="editCode" placeholder="代码">${esc(data.code || "")}</textarea>
        <input type="text" id="editDesc" value="${esc(data.description || "")}" placeholder="描述" />
        <button type="submit">保存新版本</button>
      </form>
    `;
    openModal("编辑代码片段", html);
  } catch (err) {
    alert("加载失败: " + err.message);
  }
}

async function submitEdit(e, id) {
  e.preventDefault();
  const title = document.getElementById("editTitle").value.trim();
  const code = document.getElementById("editCode").value.trim();
  const description = document.getElementById("editDesc").value.trim();

  if (!code) return;

  try {
    const res = await fetch(`${API}/${id}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ title, code, description }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || "Update failed");

    closeModal();
    doSearch(currentPage);
    alert(`更新成功！当前版本: v${data.version}`);
  } catch (err) {
    alert("更新失败: " + err.message);
  }
}

async function openVersionsModal(id) {
  try {
    const res = await fetch(`${API}/${id}/versions`);
    if (!res.ok) throw new Error("Failed to load versions");
    const data = await res.json();

    if (!data.versions.length) {
      openModal("版本历史", "<p style='color:var(--text2)'>暂无历史版本</p>");
      return;
    }

    const html = data.versions
      .map(
        (v) => `
        <div class="version-item">
          <div class="version-item-header">
            <span><strong>v${v.version}</strong> — ${esc(v.title || "无标题")} <span style="color:var(--text2);font-size:0.75rem">${v.created_at ? new Date(v.created_at).toLocaleString() : ""}</span></span>
            <button class="btn-rollback" onclick="doRollback('${esc(id)}', ${v.version})">回滚到此版本</button>
          </div>
          <pre>${esc(v.code || "")}</pre>
        </div>
      `
      )
      .join("");

    openModal("版本历史", html);
  } catch (err) {
    alert("加载版本失败: " + err.message);
  }
}

async function doRollback(id, version) {
  if (!confirm(`确定要回滚到 v${version} 吗？`)) return;
  try {
    const res = await fetch(`${API}/${id}/rollback`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ version }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || "Rollback failed");

    closeModal();
    doSearch(currentPage);
    alert(`已回滚到 v${version}，当前版本号: v${data.new_version}`);
  } catch (err) {
    alert("回滚失败: " + err.message);
  }
}

searchForm.addEventListener("submit", (e) => {
  e.preventDefault();
  doSearch(1);
});

uploadForm.addEventListener("submit", async (e) => {
  e.preventDefault();

  const code = document.getElementById("uploadCode").value.trim();
  const language = document.getElementById("uploadLang").value;
  const title = document.getElementById("uploadTitle").value.trim();
  const description = document.getElementById("uploadDesc").value.trim();

  if (!code) return;

  const btn = uploadForm.querySelector("button");
  btn.textContent = "上传中...";
  btn.disabled = true;

  try {
    const res = await fetch(API, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ title, code, language, description }),
    });

    const data = await res.json();

    if (res.status === 409) {
      alert(`检测到相似片段（相似度 ${data.duplicate ? (data.duplicate.score || data.message.match(/[\d.]+/)?.[0]) : ""}），已自动去重。\n\n已有片段标题: ${data.duplicate?.title || "无标题"}`);
      return;
    }

    if (!res.ok) throw new Error(data.error || "Upload failed");

    uploadForm.reset();
    loadLanguages();

    const msg = data.language_detected
      ? `上传成功！已自动检测语言为: ${data.language || "未知"}`
      : "上传成功！";
    alert(msg);
  } catch (err) {
    alert("上传失败: " + err.message);
  } finally {
    btn.textContent = "上传";
    btn.disabled = false;
  }
});

checkHealth();
loadLanguages();
setInterval(checkHealth, 30000);
