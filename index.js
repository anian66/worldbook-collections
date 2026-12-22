(() => {
  // model.js
  var MANAGED_PREFIX = "【合集】";
  function managedBookName(groupName) {
    return `${MANAGED_PREFIX}${String(groupName ?? "").trim()}`;
  }
  function isManagedBook(bookName) {
    return String(bookName ?? "").startsWith(MANAGED_PREFIX);
  }
  function entryRefKey(book, uid) {
    return `${book}\u0000${String(uid)}`;
  }
  function normalizeEntryRefs(entries) {
    if (!Array.isArray(entries)) return [];
    const seen = new Set();
    const out = [];
    for (const item of entries) {
      if (!item || typeof item.book !== "string" || !item.book.trim()) continue;
      if (item.uid === void 0 || item.uid === null || item.uid === "") continue;
      const key = entryRefKey(item.book, item.uid);
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({
        book: item.book,
        uid: String(item.uid),
        name: typeof item.name === "string" ? item.name : ""
      });
    }
    return out;
  }
  function normalizeGroups(groups) {
    if (!Array.isArray(groups)) return [];
    const ids = /* @__PURE__ */ new Set();
    return groups.flatMap((group) => {
      if (!group || typeof group.id !== "string" || !group.id || ids.has(group.id)) return [];
      if (typeof group.name !== "string" || !group.name.trim()) return [];
      ids.add(group.id);
      return [{
        id: group.id,
        name: group.name.trim(),
        members: Array.isArray(group.members) ? [...new Set(group.members.filter((name) => typeof name === "string" && name))] : [],
        entries: normalizeEntryRefs(group.entries)
      }];
    });
  }
  function summarizeGroup(group, catalog, selected) {
    const available = group.members.filter((name) => catalog.has(name));
    const missing = group.members.filter((name) => !catalog.has(name));
    const entryRefs = Array.isArray(group.entries) ? group.entries : [];
    const availableEntries = entryRefs.filter((ref) => catalog.has(ref.book));
    const missingEntries = entryRefs.filter((ref) => !catalog.has(ref.book));
    const hasEntries = entryRefs.length > 0;
    const managedName = hasEntries ? managedBookName(group.name) : "";
    const managedOn = hasEntries && selected.has(managedName);
    const totalUnits = available.length + (availableEntries.length ? 1 : 0);
    const activeUnits = available.filter((name) => selected.has(name)).length + (managedOn ? 1 : 0);
    let status = "off";
    if (!totalUnits) status = (missing.length || missingEntries.length) ? "missing" : "empty";
    else if (activeUnits === totalUnits) status = "on";
    else if (activeUnits) status = "partial";
    return {
      available,
      missing,
      entryRefs,
      availableEntries,
      missingEntries,
      managedName,
      managedOn,
      active: activeUnits,
      total: totalUnits,
      status
    };
  }
  function selectionChange(selected, members, enable) {
    const next = new Set(selected);
    const changed = [];
    for (const name of members) {
      if (next.has(name) === enable) continue;
      if (enable) next.add(name);
      else next.delete(name);
      changed.push(name);
    }
    return { next, changed };
  }
  function cloneValue(value) {
    if (value instanceof RegExp) return new RegExp(value.source, value.flags);
    if (Array.isArray(value)) return value.map(cloneValue);
    if (value && typeof value === "object") {
      const copy = {};
      for (const [k, v] of Object.entries(value)) copy[k] = cloneValue(v);
      return copy;
    }
    return value;
  }
  function cloneEntryPayload(entry) {
    const cloned = cloneValue(entry);
    delete cloned.uid;
    return cloned;
  }
  function formatKey(item) {
    return item instanceof RegExp ? item.toString() : String(item ?? "");
  }
  function entrySearchText(entry) {
    const name = String(entry?.name ?? "");
    const keys = Array.isArray(entry?.strategy?.keys) ? entry.strategy.keys.map(formatKey).join(" ") : "";
    const content = String(entry?.content ?? "");
    return `${name} ${keys} ${content}`.toLocaleLowerCase();
  }
  function parseReplaceRules(text, sourceCharName = "", targetCharName = "") {
    const pairs = [];
    const seen = new Set();
    const pushRule = (from, to) => {
      const f = String(from ?? "").trim();
      const t = String(to ?? "").trim();
      if (!f || f === t || seen.has(f)) return;
      seen.add(f);
      pairs.push([f, t]);
    };
    for (const rawLine of String(text ?? "").split(/\r?\n/)) {
      const line = rawLine.trim();
      if (!line) continue;
      const sep = line.includes("->") ? "->" : line.includes("=>") ? "=>" : line.includes("=") ? "=" : line.includes("→") ? "→" : "";
      if (!sep) continue;
      const idx = line.indexOf(sep);
      pushRule(line.slice(0, idx), line.slice(idx + sep.length));
    }
    if (sourceCharName && targetCharName) {
      pushRule(sourceCharName, targetCharName);
    }
    pairs.sort((a, b) => b[0].length - a[0].length);
    return pairs;
  }
  function replaceTextByRules(text, rules) {
    let out = String(text ?? "");
    for (const [from, to] of rules) {
      out = out.split(from).join(to);
    }
    return out;
  }
  function applyRuleReplacement(entry, rules) {
    const cloned = cloneEntryPayload(entry);
    if (!rules.length) return cloned;
    if (typeof cloned.name === "string") cloned.name = replaceTextByRules(cloned.name, rules);
    if (typeof cloned.content === "string") cloned.content = replaceTextByRules(cloned.content, rules);
    if (Array.isArray(cloned.strategy?.keys)) {
      cloned.strategy.keys = cloned.strategy.keys.map((k) => typeof k === "string" ? replaceTextByRules(k, rules) : k);
    }
    if (Array.isArray(cloned.strategy?.keys_secondary?.keys)) {
      cloned.strategy.keys_secondary.keys = cloned.strategy.keys_secondary.keys.map((k) => typeof k === "string" ? replaceTextByRules(k, rules) : k);
    }
    return cloned;
  }
  function readCharacterSummary(char, detailed = false) {
    if (!char) return "";
    const name = char.name ?? char.data?.name ?? "";
    const desc = char.description ?? char.data?.description ?? "";
    const pers = char.personality ?? char.data?.personality ?? "";
    const scen = char.scenario ?? char.data?.scenario ?? "";
    const firstMes = char.first_mes ?? char.data?.first_mes ?? "";
    const clip = (text, max) => {
      const s = String(text ?? "").trim();
      return s.length > max ? s.slice(0, max) + "..." : s;
    };
    const lines = [];
    if (name) lines.push(`角色名：${name}`);
    if (desc) lines.push(`角色设定：${clip(desc, detailed ? 2400 : 800)}`);
    if (pers) lines.push(`性格特征：${clip(pers, detailed ? 600 : 300)}`);
    if (scen) lines.push(`背景场景：${clip(scen, detailed ? 800 : 400)}`);
    if (detailed && firstMes) lines.push(`开场白与氛围参考：${clip(firstMes, 800)}`);
    return lines.join("\n");
  }
  function summarizeTargetWorldbook(entries) {
    if (!Array.isArray(entries) || !entries.length) return "";
    const snippets = [];
    let total = 0;
    for (const entry of entries.slice(0, 10)) {
      const title = String(entry?.name ?? "").trim();
      const body = String(entry?.content ?? "").replace(/\s+/g, " ").trim().slice(0, 180);
      if (!title && !body) continue;
      const line = `- ${title || "(未命名)"}：${body}`;
      if (total + line.length > 1500) break;
      snippets.push(line);
      total += line.length;
    }
    return snippets.join("\n");
  }
  function protectMacrosForLLM(text, userName = "", targetCharName = "") {
    let out = String(text ?? "");
    out = out.replace(/\{\{\s*user\s*\}\}/gi, "[[USER_MACRO]]");
    out = out.replace(/\{\{([^{}]+)\}\}/g, "[[ST_MACRO:$1]]");
    const u = String(userName ?? "").trim();
    const c = String(targetCharName ?? "").trim();
    if (u && u.length >= 2 && u !== c) {
      out = out.split(u).join("[[USER_MACRO]]");
    }
    return out;
  }
  function restoreMacrosFromLLM(text, userName = "", targetCharName = "") {
    let out = String(text ?? "");
    out = out.replace(/\[\[\s*USER_MACRO\s*\]\]/gi, "{{user}}");
    out = out.replace(/\[\[ST_MACRO:([^\[\]]+)\]\]/g, "{{$1}}");
    const u = String(userName ?? "").trim();
    const c = String(targetCharName ?? "").trim();
    if (u && u.length >= 2 && u !== c) {
      out = out.split(u).join("{{user}}");
    }
    return out;
  }
  function extractJsonArray(rawText) {
    const text = String(rawText ?? "").trim();
    const fence = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
    const candidate = fence ? fence[1].trim() : text;
    try {
      const parsed = JSON.parse(candidate);
      if (Array.isArray(parsed)) return parsed;
      if (parsed && Array.isArray(parsed.entries)) return parsed.entries;
    } catch {
    }
    const start = candidate.indexOf("[");
    const end = candidate.lastIndexOf("]");
    if (start !== -1 && end > start) {
      const parsed = JSON.parse(candidate.slice(start, end + 1));
      if (Array.isArray(parsed)) return parsed;
    }
    throw new Error("模型返回格式无法解析为条目 JSON 数组。");
  }
  function planTransplant(targetEntries, sourceEntries, mode = "append") {
    const base = Array.isArray(targetEntries) ? targetEntries.map(cloneValue) : [];
    let maxUid = base.reduce((max, item) => Number.isFinite(item?.uid) ? Math.max(max, item.uid) : max, -1);
    const nameIndex = new Map();
    base.forEach((item, index) => {
      const key = String(item?.name ?? "").trim();
      if (key && !nameIndex.has(key)) nameIndex.set(key, index);
    });
    const addedPayloads = [];
    let addedCount = 0;
    let overwrittenCount = 0;
    let skippedCount = 0;
    const touchedNames = new Set();

    for (const src of sourceEntries) {
      const payload = cloneEntryPayload(src);
      const nameKey = String(payload?.name ?? "").trim();
      const existingIdx = nameKey ? nameIndex.get(nameKey) : void 0;

      if (mode === "skip" && existingIdx !== void 0) {
        skippedCount += 1;
        continue;
      }
      if (mode === "overwrite" && existingIdx !== void 0) {
        const keepUid = base[existingIdx].uid;
        base[existingIdx] = { ...payload, uid: keepUid };
        overwrittenCount += 1;
        if (nameKey) touchedNames.add(nameKey);
        continue;
      }
      addedPayloads.push(payload);
      maxUid += 1;
      base.push({ ...payload, uid: maxUid });
      addedCount += 1;
      if (nameKey) {
        touchedNames.add(nameKey);
        if (!nameIndex.has(nameKey)) nameIndex.set(nameKey, base.length - 1);
      }
    }
    return {
      nextEntries: base,
      addedPayloads,
      addedCount,
      overwrittenCount,
      skippedCount,
      touchedNames
    };
  }

  // manager.js
  var localeSort = new Intl.Collator("zh-CN", { numeric: true });
  var statusLabels = { on: "全部开启", partial: "部分开启", off: "已关闭", missing: "成员缺失", empty: "空合集" };
  var colors = ["violet", "mint", "peach", "blue"];
  var strategyLabels = { constant: "蓝灯", selective: "绿灯", vectorized: "向量" };
  var adaptModeLabels = { direct: "原样直传", replace: "词表替换", ai: "AI 角色适配" };
  var aiStylePresets = {
    slice_of_life: {
      label: "生活切片风（日常去AI味·推荐）",
      prompt: "文风要求（生活切片风 / 现代日常流）：自然松弛、带真实生活烟火气，通过具体的生活琐事、小习惯、实在的日常物件、空间细节和说话节奏来立住人物与场景，彻底去除说明书式的生硬感，写得像活生生的人与真实世界，不要端着架子。"
    },
    follow: {
      label: "跟随范本文风",
      prompt: "文风要求：整体语感贴近参考范本的节奏与表述方式，但内容完全按目标角色 B 重写，保持自然流畅。"
    },
    archive: {
      label: "冷峻档案风（规则约束流）",
      prompt: "文风要求（冷峻档案风）：第三人称客观短句、高信息密度、零抒情零废话，多用「既定事实 + × 反向禁令」明确边界，干净利落。"
    },
    cinematic: {
      label: "电影白描风（氛围意象流）",
      prompt: "文风要求（电影白描风）：少用空泛形容词，通过具体的光线、材质、气味、温度、声音与空间动线锚定氛围，画面感强、留白自然。"
    },
    psych: {
      label: "心理侧写风（张力关系流）",
      prompt: "文风要求（心理侧写风）：侧重拆解角色的底层动机、边界感、权力关系与行为触发逻辑，用具体互动反应落地，不空喊人设标签，不强行洗白。"
    },
    classic: {
      label: "典籍考据风（古风/民国流）",
      prompt: "文风要求（典籍考据风）：偏雅致书面语或半文半白，借礼法、器物、名物与旧时规矩立背景，严禁出现现代网文腔和跳戏的大白话。"
    },
    custom: {
      label: "自定义文风",
      prompt: ""
    }
  };
  var DEFAULT_AI_BANNED_WORDS = "克制、冷静自持、修长手指、骨节分明、残忍、薄茧、低沉悦耳、眼底闪过一丝、嘴角勾起一抹、不动声色、浑身散发着、不容置疑、居高临下、令人窒息的压迫感、深邃的眼眸、修长的身姿、一丝不易察觉";
  var positionLabels = {
    before_character_definition: "角色前",
    after_character_definition: "角色后",
    before_example_messages: "示例前",
    after_example_messages: "示例后",
    before_author_note: "作者注前",
    after_author_note: "作者注后",
    at_depth: "指定深度",
    outlet: "Outlet"
  };
  function safe(value) {
    return String(value).replace(/[&<>"']/g, (char) => ({
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#39;"
    })[char]);
  }
  function icon(name) {
    return `<span class="wbc-icon wbc-icon-${name}" aria-hidden="true"></span>`;
  }
  function mountManager(root, host, { demo = false, onClose, initialPage = "collections", embedded = false, onToggleFullscreen } = {}) {
    root.classList.add("wbc-app");
    root.innerHTML = `
        <header class="wbc-top">
            <div class="wbc-brand">${icon("books")}<strong>世界书合集</strong></div>
            <div class="wbc-top-actions">
                <span class="wbc-host"><i></i>${demo ? "演示模式" : "SillyTavern 原生"}</span>
                ${onToggleFullscreen ? '<button type="button" class="wbc-button wbc-button-sm wbc-neutral" data-action="toggle-fs" title="切换全屏显示">⤢ 全屏</button>' : ""}
                ${onClose ? '<button type="button" class="wbc-icon-button" data-action="close" aria-label="关闭窗口">×</button>' : ""}
            </div>
        </header>
        <div class="wbc-layout">
            <aside class="wbc-sidebar">
                <nav class="wbc-nav" aria-label="管理页面">
                    <button type="button" class="wbc-nav-item" data-action="collections">${icon("grid")}<span>我的合集</span><b data-count="groups"></b></button>
                    <button type="button" class="wbc-nav-item" data-action="library">${icon("book")}<span>世界书库</span><b data-count="books"></b></button>
                    <button type="button" class="wbc-nav-item" data-action="transplant">${icon("transfer")}<span>条目移植</span></button>
                </nav>
                <div class="wbc-sidebar-note"><strong><i></i>全局世界书</strong><span>支持批量勾选移植、滚动定位保持，以及按角色卡设定进行词表替换或 AI 智能改写。</span></div>
            </aside>
            <main class="wbc-main" aria-label="世界书管理"></main>
        </div>
        <div class="wbc-toast" hidden>
            <span role="status"></span>
            <button type="button" data-action="undo" hidden>撤销</button>
            <button type="button" data-action="dismiss" aria-label="收起提示">×</button>
        </div>`;
    const main = root.querySelector("main");
    const toast = root.querySelector(".wbc-toast");
    let page = initialPage;
    let query = "";
    let editor;
    let pendingDelete;
    let undo;
    let toastTimer;
    let disposed = false;
    const libState = {
      expandedBook: "",
      loadingBook: "",
      search: "",
      expandedEntryKey: "",
      cache: new Map()
    };
    const expandedGroups = new Set();

    const tp = {
      sourceBook: "",
      targetBook: "",
      sourceEntries: [],
      targetEntries: [],
      sourceLoading: false,
      targetLoading: false,
      sourceSearch: "",
      targetSearch: "",
      selectedUids: new Set(),
      expandedKey: "",
      mode: "append",
      adaptOpen: false,
      adaptMode: "direct", // "direct" | "replace" | "ai"
      sourceCharId: "",
      targetCharId: "",
      replaceRulesText: "",
      aiDepth: "recreate",
      aiStyle: "slice_of_life",
      aiCustomStyle: "",
      antiAiCliche: true,
      aiInstruction: "",
      reviewBeforeWrite: true,
      reviewItems: null, // [{ orig, adapted, showOrig }]
      busy: false,
      busyText: "",
      creatingTarget: false,
      newTargetName: "",
      freshNames: new Set(),
      loadSeqSource: 0,
      loadSeqTarget: 0
    };

    function supportsTransplant() {
      return typeof host.getWorldbook === "function" && (typeof host.createWorldbookEntries === "function" || typeof host.replaceWorldbook === "function");
    }
    function supportsAI() {
      return typeof host.generateAI === "function";
    }
    function getCharacters() {
      return typeof host.getCharacters === "function" ? host.getCharacters() : [];
    }
    function snapshot() {
      const names = [...new Set(host.getNames())].sort(localeSort.compare);
      return {
        names,
        catalog: new Set(names),
        selected: host.getSelected(),
        groups: normalizeGroups(host.getGroups())
      };
    }
    function hideToast() {
      if (toastTimer) {
        clearTimeout(toastTimer);
        toastTimer = void 0;
      }
      toast.hidden = true;
      undo = void 0;
    }
    function message(text, change2) {
      if (toastTimer) clearTimeout(toastTimer);
      undo = change2;
      toast.hidden = false;
      toast.querySelector('[role="status"]').textContent = text;
      toast.querySelector('[data-action="undo"]').hidden = !change2;
      toastTimer = setTimeout(() => {
        if (!disposed) hideToast();
      }, change2 ? 4500 : 2500);
    }
    function matches(name, search2) {
      return name.toLocaleLowerCase().includes(search2.trim().toLocaleLowerCase());
    }
    function search(label, value, type) {
      return `<label class="wbc-search">${icon("search")}<input type="search" data-search="${type}" aria-label="${label}" placeholder="${label}" value="${safe(value)}"></label>`;
    }
    function sectionHead(title, description, action = "") {
      return `<div class="wbc-heading"><div><h1 tabindex="-1">${title}</h1><p>${description}</p></div>${action}</div>`;
    }
    function ensureTransplantDefaults(names) {
      if (!tp.targetCharId) {
        const chars = getCharacters();
        const activeChar = chars.find((c) => c.isCurrent);
        if (activeChar) tp.targetCharId = activeChar.id;
      }
      if (!names.length) {
        tp.sourceBook = "";
        tp.targetBook = "";
        tp.sourceEntries = [];
        tp.targetEntries = [];
        return;
      }
      const prevSource = tp.sourceBook;
      const prevTarget = tp.targetBook;
      if (!tp.sourceBook || !names.includes(tp.sourceBook)) {
        tp.sourceBook = names[0];
      }
      if (!tp.targetBook || !names.includes(tp.targetBook)) {
        tp.targetBook = names.find((name) => name !== tp.sourceBook) ?? names[0];
      }
      if (tp.sourceBook !== prevSource) loadPane("source");
      if (tp.targetBook !== prevTarget) loadPane("target");
    }
    async function loadPane(side) {
      if (!supportsTransplant()) return;
      const bookName = side === "source" ? tp.sourceBook : tp.targetBook;
      if (!bookName) {
        if (side === "source") {
          tp.sourceEntries = [];
          tp.selectedUids.clear();
        } else {
          tp.targetEntries = [];
        }
        if (page === "transplant") render();
        return;
      }
      const seqKey = side === "source" ? "loadSeqSource" : "loadSeqTarget";
      const seq = ++tp[seqKey];
      if (side === "source") {
        tp.sourceLoading = true;
        tp.selectedUids.clear();
      } else {
        tp.targetLoading = true;
      }
      if (page === "transplant") render();
      try {
        const entries = await host.getWorldbook(bookName);
        if (disposed || tp[seqKey] !== seq) return;
        const list = Array.isArray(entries) ? entries : [];
        if (side === "source") {
          tp.sourceEntries = list;
          tp.sourceLoading = false;
        } else {
          tp.targetEntries = list;
          tp.targetLoading = false;
        }
      } catch (error) {
        if (disposed || tp[seqKey] !== seq) return;
        if (side === "source") {
          tp.sourceEntries = [];
          tp.sourceLoading = false;
        } else {
          tp.targetEntries = [];
          tp.targetLoading = false;
        }
        message(`读取「${bookName}」失败：${error.message}`, undo);
      }
      if (page === "transplant") render();
    }
    function filterEntries(entries, term) {
      const q = term.trim().toLocaleLowerCase();
      if (!q) return entries;
      return entries.filter((entry) => entrySearchText(entry).includes(q));
    }
    function entryMetaText(entry) {
      const st = entry?.strategy?.type ?? "selective";
      const label = strategyLabels[st] ?? "条目";
      const keys = Array.isArray(entry?.strategy?.keys) ? entry.strategy.keys.map(formatKey).filter(Boolean) : [];
      const order = Number.isFinite(entry?.position?.order) ? `O:${entry.position.order}` : "";
      const parts = [label];
      if (keys.length) parts.push(keys.slice(0, 3).join(", "));
      if (order) parts.push(order);
      return parts.join(" · ");
    }
    function renderEntryPreview(entry) {
      const posType = positionLabels[entry?.position?.type] ?? entry?.position?.type ?? "-";
      const depth = entry?.position?.type === "at_depth" ? ` (深度 ${entry?.position?.depth ?? 0})` : "";
      const keys = Array.isArray(entry?.strategy?.keys) ? entry.strategy.keys.map(formatKey).filter(Boolean) : [];
      const content = String(entry?.content ?? "").trim() || "(无正文内容)";
      return `<div class="wbc-entry-preview">
        <div class="wbc-entry-preview-meta">位置：${safe(posType + depth)} · 顺序：${safe(entry?.position?.order ?? 100)}${keys.length ? ` · 关键词：${safe(keys.join(" / "))}` : ""}</div>
        <pre>${safe(content)}</pre>
      </div>`;
    }
    function renderSourceEntries() {
      if (tp.sourceLoading) return '<div class="wbc-pane-empty">正在读取原版世界书条目...</div>';
      if (!tp.sourceBook) return '<div class="wbc-pane-empty">请先选择原版世界书</div>';
      const visible = filterEntries(tp.sourceEntries, tp.sourceSearch);
      if (!visible.length) {
        return `<div class="wbc-pane-empty">${tp.sourceEntries.length ? "没有匹配的条目" : "该世界书暂无条目"}</div>`;
      }
      return visible.map((entry, idx) => {
        const uidKey = String(entry.uid ?? idx);
        const checked = tp.selectedUids.has(uidKey);
        const expandId = `s:${uidKey}`;
        const expanded = tp.expandedKey === expandId;
        const st = entry?.strategy?.type ?? "selective";
        const title = String(entry?.name ?? "").trim() || `(未命名 #${uidKey})`;
        return `<div class="wbc-entry-item${checked ? " is-selected" : ""}${entry.enabled === false ? " is-disabled" : ""}">
          <div class="wbc-entry-row">
            <input type="checkbox" class="wbc-entry-check" name="tp-entry" value="${safe(uidKey)}" ${checked ? "checked" : ""} aria-label="勾选 ${safe(title)}">
            <span class="wbc-light wbc-light-${safe(st)}" title="${safe(strategyLabels[st] ?? st)}"></span>
            <div class="wbc-entry-body" data-toggle-uid="${safe(uidKey)}">
              <div class="wbc-entry-name-line">
                <span class="wbc-entry-name" title="${safe(title)}">${safe(title)}</span>
                ${entry.enabled === false ? '<span class="wbc-tag wbc-tag-off">关</span>' : ""}
              </div>
              <div class="wbc-entry-meta">${safe(entryMetaText(entry))}</div>
            </div>
            <div class="wbc-entry-btns">
              <button type="button" class="wbc-mini-icon-btn" data-action="tp-preview" data-expand="${safe(expandId)}" title="预览内容" aria-label="预览 ${safe(title)}">${expanded ? "▾" : "详"}</button>
              <button type="button" class="wbc-mini-icon-btn is-send" data-action="tp-single" data-uid="${safe(uidKey)}" title="移植此条到右侧" aria-label="移植 ${safe(title)} 到右侧" ${tp.busy || !tp.targetBook ? "disabled" : ""}>→</button>
            </div>
          </div>
          ${expanded ? renderEntryPreview(entry) : ""}
        </div>`;
      }).join("");
    }
    function renderTargetEntries() {
      if (tp.targetLoading) return '<div class="wbc-pane-empty">正在读取目标世界书条目...</div>';
      if (!tp.targetBook) return '<div class="wbc-pane-empty">请先选择或新建目标世界书</div>';
      const visible = filterEntries(tp.targetEntries, tp.targetSearch);
      if (!visible.length) {
        return `<div class="wbc-pane-empty">${tp.targetEntries.length ? "没有匹配的条目" : "目标世界书为空，可从左侧勾选移植"}</div>`;
      }
      return visible.map((entry, idx) => {
        const uidKey = String(entry.uid ?? idx);
        const expandId = `t:${uidKey}`;
        const expanded = tp.expandedKey === expandId;
        const st = entry?.strategy?.type ?? "selective";
        const rawName = String(entry?.name ?? "").trim();
        const title = rawName || `(未命名 #${uidKey})`;
        const isFresh = rawName && tp.freshNames.has(rawName);
        return `<div class="wbc-entry-item${isFresh ? " is-fresh" : ""}${entry.enabled === false ? " is-disabled" : ""}">
          <div class="wbc-entry-row">
            <span class="wbc-light wbc-light-${safe(st)}" title="${safe(strategyLabels[st] ?? st)}"></span>
            <div class="wbc-entry-body" data-action="tp-preview" data-expand="${safe(expandId)}">
              <div class="wbc-entry-name-line">
                <span class="wbc-entry-name" title="${safe(title)}">${safe(title)}</span>
                ${isFresh ? '<span class="wbc-tag wbc-tag-new">新</span>' : ""}
                ${entry.enabled === false ? '<span class="wbc-tag wbc-tag-off">关</span>' : ""}
              </div>
              <div class="wbc-entry-meta">${safe(entryMetaText(entry))}</div>
            </div>
            <div class="wbc-entry-btns">
              <button type="button" class="wbc-mini-icon-btn" data-action="tp-preview" data-expand="${safe(expandId)}" title="预览内容" aria-label="预览 ${safe(title)}">${expanded ? "▾" : "详"}</button>
              <button type="button" class="wbc-mini-icon-btn is-del" data-action="tp-delete-target" data-uid="${safe(uidKey)}" title="从目标世界书移除此条目" aria-label="删除 ${safe(title)}" ${tp.busy ? "disabled" : ""}>×</button>
            </div>
          </div>
          ${expanded ? renderEntryPreview(entry) : ""}
        </div>`;
      }).join("");
    }
    function renderAdaptPanel() {
      const chars = getCharacters();
      const charOptions = (selectedId, emptyLabel) => {
        const base = `<option value="">${safe(emptyLabel)}</option>`;
        return base + chars.map((c) => `<option value="${safe(c.id)}" ${c.id === selectedId ? "selected" : ""}>${safe(c.name)}${c.isCurrent ? " (当前)" : ""}</option>`).join("");
      };
      return `<div class="wbc-adapt-panel">
        <div class="wbc-adapt-row">
          <div class="wbc-adapt-field">
            <label>移植方式</label>
            <select class="wbc-select" data-transplant="adapt-mode">
              <option value="direct" ${tp.adaptMode === "direct" ? "selected" : ""}>原样直传（直接复制）</option>
              <option value="replace" ${tp.adaptMode === "replace" ? "selected" : ""}>词表替换（瞬时改名/换词）</option>
              <option value="ai" ${tp.adaptMode === "ai" ? "selected" : ""}${supportsAI() ? "" : " disabled"}>AI 角色适配改写（读取角色卡设定）${supportsAI() ? "" : " - 不可用"}</option>
            </select>
          </div>
          <div class="wbc-adapt-field">
            <label>原角色 A（来源设定）</label>
            <select class="wbc-select" data-transplant="source-char">${charOptions(tp.sourceCharId, "不指定 / 自动识别")}</select>
          </div>
          <div class="wbc-adapt-field">
            <label>目标角色 B（适配对象）</label>
            <select class="wbc-select" data-transplant="target-char">${charOptions(tp.targetCharId, "请选择目标角色 B")}</select>
          </div>
        </div>
        ${tp.adaptMode === "replace" ? `<div class="wbc-adapt-field">
          <label>自定义替换词表（每行一条：旧词=新词；已选角色 A/B 时会自动替换角色名）</label>
          <textarea data-tp-rules placeholder="例如：\n沈念晟=陆景行\n深圳=京城\n周叙=林助理">${safe(tp.replaceRulesText)}</textarea>
        </div>` : ""}
        ${tp.adaptMode === "ai" ? `<div class="wbc-adapt-row">
          <div class="wbc-adapt-field">
            <label>AI 创作深度</label>
            <select class="wbc-select" data-transplant="ai-depth">
              <option value="recreate" ${tp.aiDepth === "recreate" ? "selected" : ""}>深度原创重塑（只学结构，100%按角色B重建）</option>
              <option value="adapt" ${tp.aiDepth === "adapt" ? "selected" : ""}>轻量设定适配（保留框架，微调冲突细节）</option>
            </select>
          </div>
          <div class="wbc-adapt-field">
            <label>统一写作风格</label>
            <select class="wbc-select" data-transplant="ai-style">
              ${Object.entries(aiStylePresets).map(([key, item]) => `<option value="${key}" ${tp.aiStyle === key ? "selected" : ""}>${safe(item.label)}</option>`).join("")}
            </select>
          </div>
          <div class="wbc-adapt-field">
            <label>额外创作要求（选填）</label>
            <input type="text" data-tp-ai-inst placeholder="例如：不要沿用原版地名，贴合角色B日常" value="${safe(tp.aiInstruction)}">
          </div>
        </div>
        ${tp.aiStyle === "custom" ? `<div class="wbc-adapt-field">
          <label>自定义文风说明</label>
          <input type="text" data-tp-custom-style placeholder="描述你希望世界书采用的语言风格、节奏和质感" value="${safe(tp.aiCustomStyle)}">
        </div>` : ""}
        <div class="wbc-adapt-foot">
          <label class="wbc-adapt-check"><input type="checkbox" data-tp-anti-ai-check ${tp.antiAiCliche ? "checked" : ""}> 强力去AI味（禁用克制/冷静自持/修长手指/残忍/薄茧等套话）</label>
          <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
            <label class="wbc-adapt-check"><input type="checkbox" data-tp-review-check ${tp.reviewBeforeWrite ? "checked" : ""}> 写入前预览</label>
            <button type="button" class="wbc-chip-btn" data-action="tp-toggle-adapt">收起设置 ▴</button>
          </div>
        </div>` : ""}
      </div>`;
    }
    function renderReviewOverlay() {
      if (!tp.reviewItems?.length) return "";
      return `<div class="wbc-review-overlay">
        <div class="wbc-review-head">
          <div>
            <h2>确认适配后的条目（共 ${tp.reviewItems.length} 条）</h2>
            <p>可直接修改标题、关键词（用英文逗号分隔）和正文，确认后写入「${safe(tp.targetBook)}」。</p>
          </div>
          <button type="button" class="wbc-button wbc-button-sm wbc-neutral" data-action="tp-review-cancel">取消</button>
        </div>
        <div class="wbc-review-list">
          ${tp.reviewItems.map((item, i) => {
            const keysText = Array.isArray(item.adapted?.strategy?.keys)
              ? item.adapted.strategy.keys.map(formatKey).join(", ")
              : "";
            return `<div class="wbc-review-card" data-review-idx="${i}">
              <div class="wbc-review-card-top">
                <span>原条目：<strong>${safe(item.orig?.name || "(未命名)")}</strong></span>
                <button type="button" class="wbc-chip-btn" data-action="tp-review-toggle-orig" data-idx="${i}">${item.showOrig ? "收起原文" : "对比原文"}</button>
              </div>
              ${item.showOrig ? `<div class="wbc-review-orig">${safe(String(item.orig?.content ?? ""))}</div>` : ""}
              <input type="text" data-review-field="name" data-idx="${i}" placeholder="条目标题" value="${safe(item.adapted?.name ?? "")}">
              <input type="text" data-review-field="keys" data-idx="${i}" placeholder="触发关键词（逗号分隔）" value="${safe(keysText)}">
              <textarea data-review-field="content" data-idx="${i}" placeholder="条目正文">${safe(item.adapted?.content ?? "")}</textarea>
            </div>`;
          }).join("")}
        </div>
        <div class="wbc-review-actions">
          <button type="button" class="wbc-button wbc-neutral" data-action="tp-review-cancel">取消</button>
          <button type="button" class="wbc-button wbc-primary" data-action="tp-review-confirm" ${tp.busy ? "disabled" : ""}>${tp.busy ? "写入中..." : `确认写入「${safe(tp.targetBook)}」(${tp.reviewItems.length})`}</button>
        </div>
      </div>`;
    }
    function applyButtonLabel(count) {
      if (tp.busy) return tp.busyText || "处理中...";
      if (tp.adaptMode === "ai") return `AI适配移植 (${count})`;
      if (tp.adaptMode === "replace") return `替换移植已选 (${count})`;
      return `一键移植已选 (${count})`;
    }
    function renderTransplantPage(state) {
      if (!supportsTransplant()) {
        return `${sectionHead("条目移植", "快速将原版世界书中的指定条目复制缝合到目标世界书。")}
          <div class="wbc-empty" style="margin-top:16px"><strong>当前环境不支持条目读写</strong><p>请确认已安装最新版本的 TavernHelper（酒馆助手），以便读取和写入世界书条目。</p></div>`;
      }
      ensureTransplantDefaults(state.names);
      const bookOptions = (selectedBook) => state.names.length
        ? state.names.map((name) => `<option value="${safe(name)}" ${name === selectedBook ? "selected" : ""}>${safe(name)}</option>`).join("")
        : '<option value="">暂无世界书</option>';
      const sameBook = tp.sourceBook && tp.sourceBook === tp.targetBook;
      const selectedCount = tp.selectedUids.size;
      const canApply = !tp.busy && !tp.sourceLoading && !tp.targetLoading && Boolean(tp.sourceBook) && Boolean(tp.targetBook) && selectedCount > 0;
      const chars = getCharacters();
      const targetCharObj = chars.find((c) => c.id === tp.targetCharId);
      const adaptBadge = tp.adaptMode === "direct"
        ? "角色适配：关"
        : `${adaptModeLabels[tp.adaptMode]}${targetCharObj ? ` → ${targetCharObj.name}` : ""}`;

      return `
        <div class="wbc-tp-scroll">
        <div class="wbc-tp-head">
          <div class="wbc-tp-head-text">
            <h1 tabindex="-1">条目移植</h1>
            <p>左侧勾选多条原版条目一键移植到右侧，支持保持滚动位置及按角色卡设定适配改写。</p>
          </div>
          <div class="wbc-tp-controls">
            <button type="button" class="wbc-button wbc-button-sm ${tp.adaptMode !== "direct" || tp.adaptOpen ? "wbc-accent-soft" : "wbc-neutral"}" data-action="tp-toggle-adapt" title="展开角色适配与改写设置">${safe(adaptBadge)} ${tp.adaptOpen ? "▴" : "▾"}</button>
            <select class="wbc-select" data-transplant="mode" aria-label="同名条目处理方式" title="遇到同名条目时的处理方式">
              <option value="append" ${tp.mode === "append" ? "selected" : ""}>同名：追加副本</option>
              <option value="overwrite" ${tp.mode === "overwrite" ? "selected" : ""}>同名：覆盖原条</option>
              <option value="skip" ${tp.mode === "skip" ? "selected" : ""}>同名：跳过</option>
            </select>
            <button type="button" class="wbc-button wbc-button-sm wbc-neutral" data-action="tp-swap" title="互换左右两侧世界书" ${tp.busy ? "disabled" : ""}>⇆</button>
            <button type="button" class="wbc-button wbc-button-sm wbc-neutral" data-action="tp-refresh" title="重新读取两侧条目" ${tp.busy ? "disabled" : ""}>刷新</button>
          </div>
        </div>
        ${tp.adaptOpen ? renderAdaptPanel() : ""}
        <div class="wbc-split">
          <section class="wbc-pane wbc-pane-source" aria-label="原版世界书">
            <div class="wbc-pane-top">
              <div class="wbc-pane-title">
                <span class="wbc-pane-badge">原版 · 来源</span>
                <span class="wbc-pane-count">${tp.sourceEntries.length} 条</span>
              </div>
              <div class="wbc-pane-book-row">
                <select class="wbc-select" data-transplant="source" aria-label="选择原版世界书">${bookOptions(tp.sourceBook)}</select>
              </div>
              <label class="wbc-pane-search">
                ${icon("search")}
                <input type="search" data-search="tp-source" placeholder="搜索原版条目/关键词..." value="${safe(tp.sourceSearch)}">
              </label>
              <div class="wbc-pane-subbar">
                <div class="wbc-pane-mini-actions">
                  <button type="button" class="wbc-chip-btn" data-action="tp-select-all">全选</button>
                  <button type="button" class="wbc-chip-btn" data-action="tp-select-invert">反选</button>
                  <button type="button" class="wbc-chip-btn" data-action="tp-select-clear">清空</button>
                </div>
                <span data-tp-picked>已选 ${selectedCount} 条</span>
              </div>
            </div>
            <div class="wbc-entry-list" data-tp-list="source">${renderSourceEntries()}</div>
          </section>

          <section class="wbc-pane wbc-pane-target" aria-label="待缝合目标世界书">
            <div class="wbc-pane-top">
              <div class="wbc-pane-title">
                <span class="wbc-pane-badge">目标 · 待缝合</span>
                <span class="wbc-pane-count">${tp.targetEntries.length} 条</span>
              </div>
              <div class="wbc-pane-book-row">
                <select class="wbc-select" data-transplant="target" aria-label="选择目标世界书">${bookOptions(tp.targetBook)}</select>
                ${typeof host.createWorldbook === "function" ? '<button type="button" class="wbc-chip-btn" data-action="tp-toggle-newbook" title="新建一本空白目标世界书">+新建</button>' : ""}
              </div>
              ${tp.creatingTarget ? `<div class="wbc-newbook-row">
                <input type="text" data-tp-newbook-input placeholder="新目标世界书名称" value="${safe(tp.newTargetName)}">
                <button type="button" class="wbc-chip-btn" data-action="tp-create-book">创建</button>
                <button type="button" class="wbc-chip-btn" data-action="tp-toggle-newbook">取消</button>
              </div>` : ""}
              <label class="wbc-pane-search">
                ${icon("search")}
                <input type="search" data-search="tp-target" placeholder="搜索目标条目/关键词..." value="${safe(tp.targetSearch)}">
              </label>
              <div class="wbc-pane-subbar">
                <span>${sameBook ? '<span class="wbc-tp-warn">左右为同一本，移植将追加副本</span>' : "右侧条目点 × 可移除"}</span>
                ${tp.freshNames.size ? '<button type="button" class="wbc-chip-btn" data-action="tp-clear-fresh">清高亮</button>' : ""}
              </div>
            </div>
            <div class="wbc-entry-list" data-tp-list="target">${renderTargetEntries()}</div>
          </section>
        </div>
        </div>
        <div class="wbc-tp-bar">
          <div class="wbc-tp-summary">已选 <strong>${selectedCount}</strong> 条 · <strong>${safe(adaptModeLabels[tp.adaptMode])}</strong></div>
          <button type="button" class="wbc-button wbc-primary" data-action="tp-apply" ${canApply ? "" : "disabled"}>${safe(applyButtonLabel(selectedCount))}</button>
        </div>
        ${renderReviewOverlay()}`;
    }

    async function adaptEntriesWithAI(entries) {
      const chars = getCharacters();
      const sourceChar = chars.find((c) => c.id === tp.sourceCharId);
      const targetChar = chars.find((c) => c.id === tp.targetCharId);
      if (!targetChar && !tp.aiInstruction.trim()) {
        throw new Error("请先在「角色适配」中选择目标角色 B，或填写额外改写要求。");
      }
      const userName = typeof host.getCurrentUserName === "function" ? host.getCurrentUserName() : "";
      const targetCharName = targetChar?.name ?? "";
      const protect = (text) => protectMacrosForLLM(text, userName, targetCharName);
      const restore = (text) => restoreMacrosFromLLM(text, userName, targetCharName);

      const isRecreate = tp.aiDepth !== "adapt";
      const targetInfo = targetChar ? protect(readCharacterSummary(targetChar, true)) : "（未指定目标角色卡，请严格按用户额外要求创作）";
      const existingLore = protect(summarizeTargetWorldbook(tp.targetEntries));
      const styleGuide = tp.aiStyle === "custom"
        ? (tp.aiCustomStyle.trim() ? `文风要求（用户自定义）：${protect(tp.aiCustomStyle.trim())}` : "")
        : (aiStylePresets[tp.aiStyle]?.prompt ?? "");
      const antiAiGuide = tp.antiAiCliche
        ? `【严禁 AI 腔与陈词滥调】绝对禁止使用网文/AI 味重的高频套话与刻板词句，包括但不限于：${DEFAULT_AI_BANNED_WORDS}，以及空洞的霸总/装腔形容词堆砌。一律用朴素直白、实在具体的日常动作、生活细节、真实物件和说话习惯来写，像真人写的自然设定。`
        : "";
      const systemPrompt = (isRecreate ? [
        "你是顶级的 SillyTavern 世界书设定架构师与原创作者。",
        "用户提供给你的「参考范本条目」只用于学习它的【写作技法、结构编排、字段颗粒度、防 OOC 反向约束写法（如 × 规则）与创作灵感】。",
        "【严禁照抄换皮】绝对不要在原范本上只改人名或微调字句！必须以「目标角色 B 的人设、地域文化、职业体系、人际关系与目标世界书已有设定」为唯一事实底座，从零为角色 B 原创打造专属的新条目。",
        "具体硬性要求：",
        "1. 剥离原范本里所有的专有名词、组织名、地名、建筑名、配角名、具体设定细节（例如原范本若写欧美财团/纽约庄园/特定房间，而角色 B 是本土世家或古风/校园/其他背景，则必须全部重构为角色 B 自己世界观下真实合理的新地点、新组织、新细节，严禁混搭出戏）。",
        "2. 学习并复刻原范本的优秀写作结构（如 YAML 层级、模块划分、硬规则声明、正反约束、克制凝练的文风与信息密度），使新条目与原范本一样好用、精致且具可执行性。",
        "3. 条目标题（name）与触发关键词（keys）也必须完全重写为贴合角色 B 新条目的专属名称与高频触发词。",
        "4. 所有指代玩家/用户的地方，必须统一使用占位符 [[USER_MACRO]]，绝对不要写死任何具体玩家名字；保留原有的 [[ST_MACRO:...]] 宏占位符。",
        "5. 只输出合法的 JSON 数组，不要输出任何解释文字。数组元素格式为：",
        '[{"index": 0, "name": "为角色B原创的条目标题", "keys": ["专属关键词1", "专属关键词2"], "content": "为角色B原创打造的完整条目正文"}]'
      ]: [
        "你是 SillyTavern 世界书条目移植与设定适配专家。",
        "你的任务是在保留原条目基本框架的前提下，将原版世界书条目自然适配为契合目标角色 B 设定的条目。",
        "要求：",
        "1. 将原条目的名称、触发关键词（keys）与正文（content）中与角色 B 冲突的身份、人名、地点、关系与设定替换为贴合角色 B 的内容。",
        "2. 所有指代玩家/用户的地方，必须统一保留或写成占位符 [[USER_MACRO]]，绝对不要写死或绑定任何具体的玩家名字。",
        "3. 保留原条目的结构、信息密度、写作风格以及所有 [[ST_MACRO:...]] 宏占位符、XML 标签或规则格式。",
        "4. 只输出合法的 JSON 数组，不要输出任何解释文字。数组元素格式为：",
        '[{"index": 0, "name": "适配后的条目标题", "keys": ["关键词1", "关键词2"], "content": "适配后的条目正文"}]'
      ]).concat([styleGuide, antiAiGuide].filter(Boolean)).join("\n");

      const adaptedList = [];
      const batchSize = isRecreate ? 1 : 2;
      for (let i = 0; i < entries.length; i += batchSize) {
        const chunk = entries.slice(i, i + batchSize);
        tp.busyText = `${isRecreate ? "AI原创重塑" : "AI适配"} (${Math.min(i + chunk.length, entries.length)}/${entries.length})...`;
        updateTransplantSelectionUI();

        const payload = chunk.map((entry, idx) => ({
          index: idx,
          name: protect(entry?.name ?? ""),
          keys: Array.isArray(entry?.strategy?.keys) ? entry.strategy.keys.filter((k) => typeof k === "string").map(protect) : [],
          content: protect(entry?.content ?? "")
        }));
        const userPrompt = [
          "【目标角色 B 完整设定（所有事实与世界观必须以此为准）】",
          targetInfo,
          existingLore ? `\n【目标世界书「${protect(tp.targetBook)}」中已有的其他条目摘要（请保持世界观、地名、人设高度一致）】\n${existingLore}` : "",
          tp.aiInstruction.trim() ? `\n【用户的额外创作要求】\n${protect(tp.aiInstruction.trim())}` : "",
          "",
          isRecreate
            ? "【写法与结构参考范本（仅借鉴写法、排版格式、防OOC约束思路与灵感，严禁照抄原版专有名词与设定）】"
            : "【待适配的原版世界书条目 JSON】",
          JSON.stringify(payload, null, 2),
          "",
          isRecreate
            ? "请基于目标角色 B 的设定，借鉴上述范本的写法与结构，从零原创打造专属条目并直接返回 JSON 数组（玩家一律使用 [[USER_MACRO]]）。"
            : "请直接返回改写后的 JSON 数组（玩家一律使用 [[USER_MACRO]]，不要写死具体名字）。"
        ].join("\n");

        const raw = await host.generateAI({ systemPrompt, prompt: userPrompt });
        const parsed = extractJsonArray(raw);
        for (let j = 0; j < chunk.length; j += 1) {
          const orig = chunk[j];
          const match = parsed.find((item) => Number(item?.index) === j) ?? parsed[j];
          if (!match || typeof match !== "object") {
            throw new Error(`第 ${i + j + 1} 条 AI 返回缺失，已中止写入。`);
          }
          const cloned = cloneEntryPayload(orig);
          if (typeof match.name === "string") cloned.name = restore(match.name);
          if (typeof match.content === "string") cloned.content = restore(match.content);
          if (Array.isArray(match.keys)) {
            const regKeys = Array.isArray(cloned.strategy?.keys) ? cloned.strategy.keys.filter((k) => k instanceof RegExp) : [];
            const strKeys = match.keys.map((k) => restore(String(k ?? "")).trim()).filter(Boolean);
            if (!cloned.strategy) cloned.strategy = { type: "selective", keys: [], keys_secondary: { logic: "and_any", keys: [] }, scan_depth: "same_as_global" };
            cloned.strategy.keys = [...strKeys, ...regKeys];
          }
          adaptedList.push({ orig, adapted: cloned, showOrig: false });
        }
      }
      return adaptedList;
    }

    async function writeEntriesToTarget(payloads, clearSelection = false) {
      const targetName = tp.targetBook;
      const latestTarget = await host.getWorldbook(targetName);
      const beforeSnapshot = Array.isArray(latestTarget) ? latestTarget.map(cloneValue) : [];
      const plan = planTransplant(beforeSnapshot, payloads, tp.mode);

      if (!plan.addedCount && !plan.overwrittenCount) {
        message(`已跳过 ${plan.skippedCount} 条同名条目，目标世界书未改动。`, undo);
        return;
      }

      if (plan.overwrittenCount === 0 && typeof host.createWorldbookEntries === "function") {
        const res = await host.createWorldbookEntries(targetName, plan.addedPayloads, { render: "immediate" });
        tp.targetEntries = Array.isArray(res?.worldbook) ? res.worldbook : await host.getWorldbook(targetName);
      } else if (typeof host.replaceWorldbook === "function") {
        await host.replaceWorldbook(targetName, plan.nextEntries, { render: "immediate" });
        tp.targetEntries = await host.getWorldbook(targetName);
      } else {
        throw new Error("当前酒馆助手版本不支持覆盖写入世界书。");
      }

      tp.freshNames = plan.touchedNames;
      if (clearSelection) tp.selectedUids.clear();
      if (tp.sourceBook === targetName) {
        tp.sourceEntries = tp.targetEntries.map(cloneValue);
      }
      const parts = [];
      if (plan.addedCount) parts.push(`新增 ${plan.addedCount} 条`);
      if (plan.overwrittenCount) parts.push(`覆盖 ${plan.overwrittenCount} 条`);
      if (plan.skippedCount) parts.push(`跳过 ${plan.skippedCount} 条`);
      const canUndo = typeof host.replaceWorldbook === "function";
      message(
        `已向「${targetName}」${parts.join("，")}`,
        canUndo ? { kind: "transplant", targetBook: targetName, previousEntries: beforeSnapshot } : void 0
      );
    }

    async function executeTransplant(entriesToCopy, clearSelection = false) {
      if (!tp.targetBook || !entriesToCopy.length || tp.busy) return;
      tp.busy = true;
      tp.busyText = tp.adaptMode === "ai" ? "AI适配中..." : "移植中...";
      updateTransplantSelectionUI();
      try {
        if (tp.adaptMode === "ai") {
          const reviewed = await adaptEntriesWithAI(entriesToCopy);
          if (tp.reviewBeforeWrite) {
            tp.reviewItems = reviewed;
            tp.busy = false;
            tp.busyText = "";
            if (!disposed && page === "transplant") render();
            return;
          }
          await writeEntriesToTarget(reviewed.map((item) => item.adapted), clearSelection);
        } else if (tp.adaptMode === "replace") {
          const chars = getCharacters();
          const srcName = chars.find((c) => c.id === tp.sourceCharId)?.name ?? "";
          const tgtName = chars.find((c) => c.id === tp.targetCharId)?.name ?? "";
          const rules = parseReplaceRules(tp.replaceRulesText, srcName, tgtName);
          const transformed = entriesToCopy.map((entry) => applyRuleReplacement(entry, rules));
          await writeEntriesToTarget(transformed, clearSelection);
        } else {
          await writeEntriesToTarget(entriesToCopy, clearSelection);
        }
      } catch (error) {
        message(`移植失败：${error.message}`, undo);
      } finally {
        tp.busy = false;
        tp.busyText = "";
        if (!disposed && page === "transplant") render();
      }
    }

    async function confirmReviewWrite() {
      if (!tp.reviewItems?.length || tp.busy) return;
      tp.busy = true;
      tp.busyText = "写入中...";
      render();
      try {
        const payloads = tp.reviewItems.map((item) => item.adapted);
        await writeEntriesToTarget(payloads, true);
        tp.reviewItems = null;
      } catch (error) {
        message(`写入失败：${error.message}`, undo);
      } finally {
        tp.busy = false;
        tp.busyText = "";
        if (!disposed && page === "transplant") render();
      }
    }

    async function deleteTargetEntry(uidStr) {
      if (!tp.targetBook || tp.busy) return;
      tp.busy = true;
      tp.busyText = "移除中...";
      updateTransplantSelectionUI();
      try {
        const targetName = tp.targetBook;
        const latestTarget = await host.getWorldbook(targetName);
        const beforeSnapshot = Array.isArray(latestTarget) ? latestTarget.map(cloneValue) : [];
        const targetEntry = beforeSnapshot.find((item) => String(item.uid) === uidStr);
        if (!targetEntry) {
          tp.targetEntries = beforeSnapshot;
          return;
        }
        if (typeof host.deleteWorldbookEntries === "function") {
          const res = await host.deleteWorldbookEntries(targetName, (item) => String(item.uid) === uidStr, { render: "immediate" });
          tp.targetEntries = Array.isArray(res?.worldbook) ? res.worldbook : await host.getWorldbook(targetName);
        } else if (typeof host.replaceWorldbook === "function") {
          const next = beforeSnapshot.filter((item) => String(item.uid) !== uidStr);
          await host.replaceWorldbook(targetName, next, { render: "immediate" });
          tp.targetEntries = await host.getWorldbook(targetName);
        } else {
          throw new Error("当前酒馆助手版本不支持删除世界书条目。");
        }
        if (tp.sourceBook === targetName) {
          tp.sourceEntries = tp.targetEntries.map(cloneValue);
        }
        const label = String(targetEntry.name ?? "").trim() || `#${uidStr}`;
        const canUndo = typeof host.replaceWorldbook === "function";
        message(
          `已从「${targetName}」移除「${label}」`,
          canUndo ? { kind: "transplant", targetBook: targetName, previousEntries: beforeSnapshot } : void 0
        );
      } catch (error) {
        message(`移除失败：${error.message}`, undo);
      } finally {
        tp.busy = false;
        tp.busyText = "";
        if (!disposed && page === "transplant") render();
      }
    }

    async function createNewTargetBook() {
      const name = tp.newTargetName.trim();
      if (!name || typeof host.createWorldbook !== "function") {
        message("请输入新世界书名称", undo);
        return;
      }
      const { catalog } = snapshot();
      if (catalog.has(name)) {
        message("已有同名世界书，请换一个名称", undo);
        return;
      }
      tp.busy = true;
      render();
      try {
        await host.createWorldbook(name, []);
        tp.creatingTarget = false;
        tp.newTargetName = "";
        tp.targetBook = name;
        tp.freshNames.clear();
        message(`已新建目标世界书「${name}」`, undo);
        await loadPane("target");
      } catch (error) {
        message(`新建失败：${error.message}`, undo);
      } finally {
        tp.busy = false;
        if (!disposed && page === "transplant") render();
      }
    }

    function renderGroupDetail(group, state) {
      const members = group.members ?? [];
      const refs = group.entries ?? [];
      const byBook = new Map();
      for (const ref of refs) {
        if (!byBook.has(ref.book)) byBook.set(ref.book, []);
        byBook.get(ref.book).push(ref);
      }
      return `<div class="wbc-card-detail">
        ${members.length ? `<div>
          <div class="wbc-detail-sec-title">整本世界书 (${members.length})</div>
          <div class="wbc-detail-list">${members.map((name) => {
            const exists = state.catalog.has(name);
            const on = state.selected.has(name);
            return `<div class="wbc-detail-item">
              <span title="${safe(name)}">${safe(name)}</span>
              <span class="wbc-status wbc-status-${!exists ? "missing" : on ? "on" : "off"}"><i></i>${!exists ? "已缺失" : on ? "已开启" : "已关闭"}</span>
            </div>`;
          }).join("")}</div>
        </div>` : ""}
        ${refs.length ? `<div>
          <div class="wbc-detail-sec-title">单选条目 (${refs.length})</div>
          <div class="wbc-detail-list">${[...byBook.entries()].map(([bookName, items]) => `
            <div style="font-size:11px;color:var(--accent);font-weight:700;margin-top:4px;">${safe(bookName)}（${items.length} 条）</div>
            ${items.map((ref) => `<div class="wbc-detail-item"><span title="${safe(ref.name || `#${ref.uid}`)}">${safe(ref.name || `(未命名 #${ref.uid})`)}</span></div>`).join("")}
          `).join("")}</div>
        </div>` : ""}
      </div>`;
    }
    function collectionsContent(state) {
      const groups = state.groups.filter((group) => matches(group.name, query) || group.members.some((name) => matches(name, query)) || (group.entries || []).some((ref) => matches(ref.book, query) || matches(ref.name, query)));
      if (!groups.length) {
        return `<div class="wbc-empty">${icon("grid")}<strong>${query.trim() ? "没有匹配的合集" : "还没有合集"}</strong>
                <p>${query.trim() ? "试试其他合集名或世界书名。" : "新建合集，把常用的世界书放在一起。"}</p></div>`;
      }
      return `<div class="wbc-cards">${groups.map((group) => {
        const summary = summarizeGroup(group, state.catalog, state.selected);
        const color = colors[state.groups.indexOf(group) % colors.length];
        const label = safe(group.name);
        const key = safe(group.id);
        const shared = group.members.filter((name) => state.catalog.has(name) && state.groups.some((other) => other.id !== group.id && other.members.includes(name))).length;
        return `<article class="wbc-card wbc-${color}" data-group="${key}">
                <div class="wbc-card-top">
                    <span class="wbc-tile">${icon("stack")}</span>
                    <span class="wbc-status wbc-status-${summary.status}"><i></i>${statusLabels[summary.status]}</span>
                    <button type="button" class="wbc-icon-button wbc-edit" data-action="edit" aria-label="编辑 ${label}" title="编辑合集">${icon("edit")}</button>
                </div>
                <h2>${label}</h2>
                <p class="wbc-card-meta">${[
                  group.members.length ? `${group.members.length} 本世界书` : "",
                  summary.entryRefs.length ? `${summary.entryRefs.length} 条单选条目` : "",
                  !group.members.length && !summary.entryRefs.length ? "0 本世界书" : "",
                  shared ? `${shared} 本共享` : "",
                  summary.missing.length ? `${summary.missing.length} 本缺失` : ""
                ].filter(Boolean).join("<span>·</span>")}</p>
                <div class="wbc-card-progress">
                    <span>已开启 <strong>${summary.active} / ${summary.total}</strong></span>
                    <progress aria-label="${label}已开启比例" value="${summary.active}" max="${summary.total || 1}"></progress>
                </div>
                <div class="wbc-card-actions">
                    <button type="button" class="wbc-button wbc-enable" data-action="enable" aria-label="全部开启 ${label}" ${summary.total === 0 || summary.active === summary.total ? "disabled" : ""}>${icon("power")}全部开启</button>
                    <button type="button" class="wbc-button wbc-neutral" data-action="disable" aria-label="全部关闭 ${label}" ${summary.active ? "" : "disabled"}>全部关闭</button>
                </div>
                ${(group.members.length || summary.entryRefs.length) ? `<button type="button" class="wbc-card-detail-toggle" data-action="toggle-group-detail" data-group-id="${key}">
                  <span>查看合集内世界书与条目明细</span>
                  <span>${expandedGroups.has(group.id) ? "收起 ▴" : "展开 ▾"}</span>
                </button>` : ""}
                ${expandedGroups.has(group.id) ? renderGroupDetail(group, state) : ""}
            </article>`;
      }).join("")}</div>`;
    }
    function renderLibraryEntries(bookName) {
      if (libState.loadingBook === bookName) {
        return '<div class="wbc-lib-drawer"><span class="wbc-picker-empty">正在读取世界书条目...</span></div>';
      }
      const list = libState.cache.get(bookName) ?? [];
      const term = libState.search.trim().toLocaleLowerCase();
      const visible = term ? list.filter((e) => entrySearchText(e).includes(term)) : list;
      return `<div class="wbc-lib-drawer">
        <div class="wbc-pane-subbar">
          <input type="search" data-search="lib-entries" placeholder="搜索本书条目/关键词..." value="${safe(libState.search)}" style="flex:1;min-width:0;padding:5px 8px;border:1px solid #dfd8ea;border-radius:7px;background:#fff;font-size:12px;">
          <span>共 ${list.length} 条</span>
        </div>
        <div class="wbc-lib-entries">
          ${visible.length ? visible.map((entry, idx) => {
            const uidKey = String(entry.uid ?? idx);
            const expandId = `${bookName}::${uidKey}`;
            const expanded = libState.expandedEntryKey === expandId;
            const st = entry?.strategy?.type ?? "selective";
            const title = String(entry?.name ?? "").trim() || `(未命名 #${uidKey})`;
            return `<div class="wbc-entry-item${entry.enabled === false ? " is-disabled" : ""}">
              <div class="wbc-entry-row" data-action="lib-entry-preview" data-expand="${safe(expandId)}" style="cursor:pointer;">
                <span class="wbc-light wbc-light-${safe(st)}" title="${safe(strategyLabels[st] ?? st)}"></span>
                <div class="wbc-entry-body">
                  <div class="wbc-entry-name-line">
                    <span class="wbc-entry-name" title="${safe(title)}">${safe(title)}</span>
                    ${entry.enabled === false ? '<span class="wbc-tag wbc-tag-off">关</span>' : ""}
                  </div>
                  <div class="wbc-entry-meta">${safe(entryMetaText(entry))}</div>
                </div>
                <span class="wbc-chip-btn">${expanded ? "收起 ▴" : "详情 ▾"}</span>
              </div>
              ${expanded ? renderEntryPreview(entry) : ""}
            </div>`;
          }).join("") : '<span class="wbc-picker-empty">没有匹配的条目</span>'}
        </div>
      </div>`;
    }
    function libraryContent(state) {
      const names = state.names.filter((name) => matches(name, query));
      if (!names.length) return `<div class="wbc-empty"><strong>${query.trim() ? "没有匹配的世界书" : "世界书库为空"}</strong><p>${query.trim() ? "试试其他世界书名。" : "可在酒馆的世界书面板新建或导入世界书。"}</p></div>`;
      const canRead = typeof host.getWorldbook === "function";
      return `<ul class="wbc-library">${names.map((name) => {
        const memberships = state.groups.filter((group) => group.members.includes(name) || (group.entries || []).some((r) => r.book === name)).map((group) => safe(group.name));
        const isOpen = libState.expandedBook === name;
        return `<li>
          <div class="wbc-lib-row" ${canRead ? `data-action="lib-expand" data-book="${safe(name)}"` : ""}>
            <div class="wbc-book-name">${icon("book")}<div><strong>${safe(name)}</strong><small>${isManagedBook(name) ? "合集托管世界书" : (memberships.join("、") || "未加入合集")}</small></div></div>
            <div class="wbc-lib-right">
              <span class="wbc-status wbc-status-${state.selected.has(name) ? "on" : "off"}"><i></i>${state.selected.has(name) ? "已开启" : "已关闭"}</span>
              ${canRead ? `<span class="wbc-chip-btn">${isOpen ? "收起 ▴" : "条目 ▾"}</span>` : ""}
            </div>
          </div>
          ${isOpen ? renderLibraryEntries(name) : ""}
        </li>`;
      }).join("")}</ul>`;
    }
    async function toggleLibraryBook(bookName) {
      if (typeof host.getWorldbook !== "function") return;
      if (libState.expandedBook === bookName) {
        libState.expandedBook = "";
        libState.search = "";
        libState.expandedEntryKey = "";
        render();
        return;
      }
      libState.expandedBook = bookName;
      libState.search = "";
      libState.expandedEntryKey = "";
      libState.loadingBook = bookName;
      render();
      try {
        const list = await host.getWorldbook(bookName);
        if (disposed || libState.expandedBook !== bookName) return;
        libState.cache.set(bookName, Array.isArray(list) ? list : []);
      } catch (err) {
        message(`读取「${bookName}」条目失败：${err.message}`, undo);
        libState.expandedBook = "";
      } finally {
        if (libState.loadingBook === bookName) libState.loadingBook = "";
      }
      if (!disposed && page === "library") render();
    }
    function editorPickedSummary() {
      const parts = [];
      if (editor.members.size) parts.push(`${editor.members.size} 本整书`);
      if (editor.entries.size) parts.push(`${editor.entries.size} 条单选条目`);
      return parts.length ? `已选 ${parts.join(" + ")}` : "已选 0 项";
    }
    function countBookEntries(bookName) {
      let n = 0;
      for (const ref of editor.entries.values()) {
        if (ref.book === bookName) n += 1;
      }
      return n;
    }
    function renderEditorSubentries(bookName) {
      if (editor.loadingBook === bookName) return '<div class="wbc-entry-subpicker"><span class="wbc-picker-empty">正在读取条目...</span></div>';
      const list = editor.entryCache.get(bookName) ?? [];
      const term = (editor.entrySearch ?? "").trim().toLocaleLowerCase();
      const visible = term ? list.filter((e) => entrySearchText(e).includes(term)) : list;
      return `<div class="wbc-entry-subpicker">
        <div class="wbc-pane-subbar">
          <input type="search" data-search="editor-entries" placeholder="筛选本书条目..." value="${safe(editor.entrySearch)}" style="flex:1;min-width:0;padding:4px 8px;border:1px solid #dfd8ea;border-radius:6px;background:#fff;font-size:12px;">
          <button type="button" class="wbc-chip-btn" data-action="ed-entries-all" data-book="${safe(bookName)}">全选</button>
          <button type="button" class="wbc-chip-btn" data-action="ed-entries-clear" data-book="${safe(bookName)}">清空</button>
        </div>
        <div class="wbc-entry-sublist">
          ${visible.length ? visible.map((entry, idx) => {
            const uidStr = String(entry.uid ?? idx);
            const key = entryRefKey(bookName, uidStr);
            const checked = editor.entries.has(key);
            const title = String(entry?.name ?? "").trim() || `(未命名 #${uidStr})`;
            return `<label class="wbc-subchoice">
              <input type="checkbox" name="ed-entry" data-book="${safe(bookName)}" data-uid="${safe(uidStr)}" data-ename="${safe(title)}" ${checked ? "checked" : ""}>
              <span title="${safe(title)}">${safe(title)}</span>
            </label>`;
          }).join("") : '<span class="wbc-picker-empty">没有可显示的条目</span>'}
        </div>
      </div>`;
    }
    function pickerContent(state) {
      const visibleCatalog = state.names.filter((name) => !isManagedBook(name));
      const extraBooks = [...editor.members, ...[...editor.entries.values()].map((r) => r.book)].filter((name) => !state.catalog.has(name) && !isManagedBook(name));
      const names = [...new Set([...visibleCatalog, ...extraBooks])].filter((name) => matches(name, editor.search));
      if (!names.length) return '<p class="wbc-picker-empty">没有可显示的世界书。</p>';
      const canPickEntries = typeof host.getWorldbook === "function";
      return names.map((name) => {
        const pickedEntryCount = countBookEntries(name);
        const wholeChecked = editor.members.has(name);
        const isExpanded = editor.expandedBook === name;
        return `<div class="wbc-picker-book${wholeChecked || pickedEntryCount ? " has-picked" : ""}">
          <div class="wbc-picker-book-row">
            <label class="wbc-choice">
              <input type="checkbox" name="member" value="${safe(name)}" ${wholeChecked ? "checked" : ""}>
              <span>${safe(name)} ${state.catalog.has(name) ? "" : "<small>已缺失</small>"}</span>
            </label>
            ${canPickEntries && state.catalog.has(name) ? `<button type="button" class="wbc-chip-btn" data-action="ed-expand-book" data-book="${safe(name)}">${pickedEntryCount ? `已挑 ${pickedEntryCount} 条` : "选单条"} ${isExpanded ? "▴" : "▾"}</button>` : ""}
          </div>
          ${isExpanded ? renderEditorSubentries(name) : ""}
        </div>`;
      }).join("");
    }
    function renderEditor(state) {
      return `${sectionHead(editor.id ? "编辑合集" : "新建合集", "可勾选整本世界书，或点击右侧「选单条」按需挑出个别条目加入合集（启用时仅激活已挑条目，不启用整本原书）。")}
            <form class="wbc-editor">
                <label class="wbc-field"><span>合集名称</span><input name="group-name" maxlength="80" required placeholder="为合集取个名字" value="${safe(editor.name)}"></label>
                <div class="wbc-picker-head"><strong>合集成员与单选条目</strong><span data-picked>${editorPickedSummary()}</span></div>
                ${search("搜索世界书", editor.search, "picker")}
                <div class="wbc-picker">${pickerContent(state)}</div>
                <p class="wbc-error" role="alert" hidden></p>
                <div class="wbc-editor-actions">
                    ${editor.id ? '<button type="button" class="wbc-button wbc-danger" data-action="delete">删除合集</button>' : ""}
                    <div><button type="button" class="wbc-button wbc-neutral" data-action="back">取消</button><button type="submit" class="wbc-button wbc-primary">保存合集</button></div>
                </div>
            </form>`;
    }
    function renderDelete(state) {
      const group = state.groups.find((item) => item.id === pendingDelete);
      if (!group) {
        pendingDelete = void 0;
        return renderPage(state);
      }
      return `${sectionHead("删除合集", `将删除「${safe(group.name)}」的合集记录，世界书文件及全局开关保留。`)}
            <div class="wbc-editor">
                <div class="wbc-editor-actions"><div>
                    <button type="button" class="wbc-button wbc-neutral" data-action="cancel-delete">取消</button>
                    <button type="button" class="wbc-button wbc-danger-fill" data-action="confirm-delete">删除合集</button>
                </div></div>
            </div>`;
    }
    function renderPage(state) {
      if (pendingDelete) return renderDelete(state);
      if (editor) return renderEditor(state);
      if (page === "transplant") return renderTransplantPage(state);
      if (page === "library") {
        return `${sectionHead("世界书库", "浏览当前酒馆的世界书和它们所在的合集。")}
                <div class="wbc-toolbar">${search("搜索世界书", query, "page")}</div>
                <section class="wbc-results" aria-label="世界书列表">${libraryContent(state)}</section>`;
      }
      const totalActive = state.names.filter((name) => state.selected.has(name)).length;
      return `${sectionHead("我的合集", "把常用的世界书放在一起，按场景一键切换。", `<button type="button" class="wbc-button wbc-primary" data-action="new">${icon("plus")}新建合集</button>`)}
            <div class="wbc-toolbar">${search("搜索合集或世界书", query, "page")}<div class="wbc-overview"><i></i>全局开启 <strong>${totalActive} / ${state.names.length}</strong></div></div>
            ${state.groups.length ? '<p class="wbc-shared-note">共享世界书使用同一个全局开关，整组关闭会同步影响其他合集。</p>' : ""}
            <section class="wbc-results" aria-label="合集列表">${collectionsContent(state)}</section>`;
    }
    function render(focusHeading = false) {
      if (disposed) return;
      const savedTpScroll = main.querySelector(".wbc-tp-scroll")?.scrollTop ?? 0;
      const savedSourceScroll = main.querySelector('[data-tp-list="source"]')?.scrollTop ?? 0;
      const savedTargetScroll = main.querySelector('[data-tp-list="target"]')?.scrollTop ?? 0;
      const savedReviewScroll = main.querySelector(".wbc-review-list")?.scrollTop ?? 0;
      const savedMainScroll = main.scrollTop;

      const state = snapshot();
      root.querySelector('[data-count="groups"]').textContent = state.groups.length;
      root.querySelector('[data-count="books"]').textContent = state.names.length;
      for (const tab of root.querySelectorAll(".wbc-nav-item")) {
        if (tab.dataset.action === page) tab.setAttribute("aria-current", "page");
        else tab.removeAttribute("aria-current");
      }
      const isTransplant = !pendingDelete && !editor && page === "transplant";
      main.classList.toggle("wbc-main-transplant", isTransplant);
      main.innerHTML = renderPage(state);

      if (isTransplant) {
        const nextTpScroll = main.querySelector(".wbc-tp-scroll");
        const nextSource = main.querySelector('[data-tp-list="source"]');
        const nextTarget = main.querySelector('[data-tp-list="target"]');
        const nextReview = main.querySelector(".wbc-review-list");
        if (nextTpScroll) nextTpScroll.scrollTop = savedTpScroll;
        if (nextSource) nextSource.scrollTop = savedSourceScroll;
        if (nextTarget) nextTarget.scrollTop = savedTargetScroll;
        if (nextReview) nextReview.scrollTop = savedReviewScroll;
      } else {
        main.scrollTop = savedMainScroll;
      }
      if (focusHeading) main.querySelector("h1")?.focus();
    }
    function updateTransplantSelectionUI() {
      const picked = main.querySelector("[data-tp-picked]");
      if (picked) picked.textContent = `已选 ${tp.selectedUids.size} 条`;
      const summary = main.querySelector(".wbc-tp-summary");
      if (summary) summary.innerHTML = `已选 <strong>${tp.selectedUids.size}</strong> 条 · <strong>${safe(adaptModeLabels[tp.adaptMode])}</strong>`;
      const applyBtn = main.querySelector('[data-action="tp-apply"]');
      if (applyBtn) {
        applyBtn.textContent = applyButtonLabel(tp.selectedUids.size);
        applyBtn.disabled = tp.busy || tp.sourceLoading || tp.targetLoading || !tp.sourceBook || !tp.targetBook || tp.selectedUids.size === 0;
      }
      for (const btn of main.querySelectorAll('[data-action="tp-single"], [data-action="tp-delete-target"]')) {
        btn.disabled = tp.busy || !tp.targetBook;
      }
    }
    function updatePaneListPreservingScroll(side) {
      const list = main.querySelector(`[data-tp-list="${side}"]`);
      if (!list) return;
      const top = list.scrollTop;
      list.innerHTML = side === "source" ? renderSourceEntries() : renderTargetEntries();
      list.scrollTop = top;
    }
    function sharedEffects(group, state) {
      const enabled = new Set(group.members.filter((name) => state.catalog.has(name) && state.selected.has(name)));
      return state.groups.filter((other) => other.id !== group.id && other.members.some((name) => enabled.has(name))).map((other) => other.name);
    }
    async function syncManagedCollectionBook(group) {
      const refs = Array.isArray(group.entries) ? group.entries : [];
      if (!refs.length) return { bookName: "", count: 0 };
      if (typeof host.getWorldbook !== "function" || (typeof host.createOrReplaceWorldbook !== "function" && (typeof host.createWorldbook !== "function" || typeof host.replaceWorldbook !== "function"))) {
        throw new Error("当前酒馆助手版本不支持按条目托管启用。");
      }
      const byBook = new Map();
      for (const ref of refs) {
        if (!byBook.has(ref.book)) byBook.set(ref.book, []);
        byBook.get(ref.book).push(ref);
      }
      const assembled = [];
      for (const [bookName, bookRefs] of byBook.entries()) {
        let bookEntries = [];
        try {
          bookEntries = await host.getWorldbook(bookName);
        } catch {
          continue;
        }
        if (!Array.isArray(bookEntries)) continue;
        for (const ref of bookRefs) {
          const found = bookEntries.find((e) => String(e.uid) === String(ref.uid))
            ?? (ref.name ? bookEntries.find((e) => String(e.name ?? "").trim() === ref.name.trim()) : void 0);
          if (!found) continue;
          const payload = cloneEntryPayload(found);
          payload.enabled = true;
          assembled.push(payload);
        }
      }
      if (!assembled.length) {
        throw new Error("该合集里选中的单条条目在原世界书中未找到。");
      }
      const targetName = managedBookName(group.name);
      if (typeof host.createOrReplaceWorldbook === "function") {
        await host.createOrReplaceWorldbook(targetName, assembled, { render: "immediate" });
      } else {
        const names = host.getNames();
        if (!names.includes(targetName)) await host.createWorldbook(targetName, []);
        await host.replaceWorldbook(targetName, assembled, { render: "immediate" });
      }
      return { bookName: targetName, count: assembled.length };
    }
    async function toggleGroup(group, enable, state) {
      const members = group.members.filter((name) => state.catalog.has(name));
      const hasEntries = Array.isArray(group.entries) && group.entries.length > 0;
      const targets = [...members];
      let syncedCount = 0;
      if (hasEntries) {
        const mName = managedBookName(group.name);
        if (enable) {
          const res = await syncManagedCollectionBook(group);
          syncedCount = res.count;
          if (res.bookName) targets.push(res.bookName);
        } else if (state.selected.has(mName) || state.catalog.has(mName)) {
          targets.push(mName);
        }
      }
      const affected = enable ? [] : sharedEffects(group, state);
      const { next, changed } = selectionChange(state.selected, targets, enable);
      if (!changed.length && !syncedCount) return;
      await host.setSelected(next);
      const impact = affected.length ? `，同时影响${affected.map((name) => `「${name}」`).join("、")}` : "";
      const detailParts = [];
      const wholeChanged = changed.filter((n) => !isManagedBook(n)).length;
      if (wholeChanged) detailParts.push(`${wholeChanged} 本世界书`);
      if (hasEntries) detailParts.push(enable ? `${syncedCount || group.entries.length} 条单选条目` : `${group.entries.length} 条单选条目`);
      message(`「${group.name}」已${enable ? "开启" : "关闭"} ${detailParts.join(" + ") || `${changed.length} 项`}${impact}`, { kind: "selection", names: changed, enabled: enable });
      render();
    }
    function startEditor(group) {
      const entryMap = new Map();
      for (const ref of normalizeEntryRefs(group?.entries)) {
        entryMap.set(entryRefKey(ref.book, ref.uid), ref);
      }
      editor = {
        id: group?.id,
        name: group?.name ?? "",
        members: new Set(group?.members),
        entries: entryMap,
        search: "",
        expandedBook: "",
        loadingBook: "",
        entrySearch: "",
        entryCache: new Map()
      };
      render();
      main.querySelector('[name="group-name"]').focus();
    }
    async function loadEditorBookEntries(bookName) {
      if (!editor || typeof host.getWorldbook !== "function") return;
      if (editor.expandedBook === bookName) {
        editor.expandedBook = "";
        editor.entrySearch = "";
        const picker = main.querySelector(".wbc-picker");
        if (picker) picker.innerHTML = pickerContent(snapshot());
        return;
      }
      editor.expandedBook = bookName;
      editor.entrySearch = "";
      if (!editor.entryCache.has(bookName)) {
        editor.loadingBook = bookName;
        const picker = main.querySelector(".wbc-picker");
        if (picker) picker.innerHTML = pickerContent(snapshot());
        try {
          const list = await host.getWorldbook(bookName);
          if (!editor || disposed) return;
          editor.entryCache.set(bookName, Array.isArray(list) ? list : []);
        } catch (err) {
          message(`读取「${bookName}」条目失败：${err.message}`, undo);
          editor.expandedBook = "";
        } finally {
          if (editor) editor.loadingBook = "";
        }
      }
      if (!editor || disposed) return;
      const picker = main.querySelector(".wbc-picker");
      if (picker) picker.innerHTML = pickerContent(snapshot());
    }
    async function submit(event) {
      if (!event.target.matches(".wbc-editor") || !editor) return;
      event.preventDefault();
      const name = editor.name.trim();
      const state = snapshot();
      const { groups } = state;
      const error = main.querySelector(".wbc-error");
      if (!name || groups.some((group) => group.name === name && group.id !== editor.id)) {
        error.textContent = name ? "已有同名合集，请换一个名称。" : "请输入合集名称。";
        error.hidden = false;
        return;
      }
      if (editor.id && !groups.some((group) => group.id === editor.id)) {
        error.textContent = "此合集已经不存在。";
        error.hidden = false;
        return;
      }
      const id = editor.id ?? globalThis.crypto?.randomUUID?.() ?? `wbc-${Array.from(globalThis.crypto.getRandomValues(new Uint32Array(4))).join("-")}`;
      const saved = { id, name, members: [...editor.members], entries: [...editor.entries.values()] };
      try {
        host.saveGroups(editor.id ? groups.map((group) => group.id === id ? saved : group) : [...groups, saved]);
        const mName = managedBookName(name);
        if (state.selected.has(mName)) {
          if (saved.entries.length) {
            await syncManagedCollectionBook(saved);
          } else {
            const { next } = selectionChange(state.selected, [mName], false);
            await host.setSelected(next);
          }
        }
        message(editor.id ? "合集已保存" : "合集已创建", undo);
        editor = void 0;
        query = "";
        render(true);
      } catch (error2) {
        message(error2.message, undo);
      }
    }
    async function handleUndo(state) {
      if (!undo) return;
      if (undo.kind === "transplant") {
        if (typeof host.replaceWorldbook !== "function") {
          message("当前环境不支持撤销世界书修改");
          return;
        }
        const { targetBook, previousEntries } = undo;
        tp.busy = true;
        tp.busyText = "撤销中...";
        updateTransplantSelectionUI();
        try {
          await host.replaceWorldbook(targetBook, previousEntries, { render: "immediate" });
          tp.freshNames.clear();
          if (tp.targetBook === targetBook) tp.targetEntries = await host.getWorldbook(targetBook);
          if (tp.sourceBook === targetBook) tp.sourceEntries = await host.getWorldbook(targetBook);
          message(`已撤销对「${targetBook}」的条目修改`);
        } catch (error) {
          message(`撤销失败：${error.message}`);
        } finally {
          tp.busy = false;
          tp.busyText = "";
          render();
        }
        return;
      }
      const members = undo.names.filter((name) => state.catalog.has(name) && state.selected.has(name) === undo.enabled);
      const { next, changed } = selectionChange(state.selected, members, !undo.enabled);
      if (changed.length) await host.setSelected(next);
      message(changed.length ? `已恢复 ${changed.length} 本世界书的开关` : "没有可恢复的世界书开关");
      render();
    }
    function click(event) {
      const toggleRow = event.target.closest("[data-toggle-uid]");
      if (toggleRow && page === "transplant" && !event.target.closest("button")) {
        const uidKey = toggleRow.dataset.toggleUid;
        if (tp.selectedUids.has(uidKey)) tp.selectedUids.delete(uidKey);
        else tp.selectedUids.add(uidKey);
        const item = toggleRow.closest(".wbc-entry-item");
        if (item) {
          const checked = tp.selectedUids.has(uidKey);
          item.classList.toggle("is-selected", checked);
          const box = item.querySelector('input[name="tp-entry"]');
          if (box) box.checked = checked;
        }
        updateTransplantSelectionUI();
        return;
      }

      const button = event.target.closest("[data-action]");
      if (!button || button.disabled) return;
      const action = button.dataset.action;
      const state = snapshot();
      const id = button.closest("[data-group]")?.dataset.group ?? pendingDelete;
      const group = state.groups.find((item) => item.id === id);
      try {
        switch (action) {
          case "close":
            onClose?.();
            break;
          case "toggle-fs":
            onToggleFullscreen?.();
            break;
          case "collections":
          case "library":
          case "transplant":
            page = action;
            query = "";
            editor = void 0;
            pendingDelete = void 0;
            if (page === "transplant") {
              ensureTransplantDefaults(state.names);
            }
            render(true);
            break;
          case "new":
            startEditor();
            break;
          case "edit":
            if (group) startEditor(group);
            break;
          case "back":
            editor = void 0;
            render(true);
            break;
          case "enable":
            if (group) toggleGroup(group, true, state).catch((err) => message(err.message, undo));
            break;
          case "disable":
            if (group) toggleGroup(group, false, state).catch((err) => message(err.message, undo));
            break;
          case "toggle-group-detail": {
            const gid = button.dataset.groupId;
            if (!gid) break;
            if (expandedGroups.has(gid)) expandedGroups.delete(gid);
            else expandedGroups.add(gid);
            render();
            break;
          }
          case "lib-expand":
            if (button.dataset.book) toggleLibraryBook(button.dataset.book);
            break;
          case "lib-entry-preview": {
            const key = button.dataset.expand ?? "";
            libState.expandedEntryKey = libState.expandedEntryKey === key ? "" : key;
            const entriesEl = main.querySelector(".wbc-lib-entries");
            const top = entriesEl?.scrollTop ?? 0;
            const drawer = main.querySelector(".wbc-lib-drawer");
            if (drawer && libState.expandedBook) {
              drawer.outerHTML = renderLibraryEntries(libState.expandedBook);
              const nextEl = main.querySelector(".wbc-lib-entries");
              if (nextEl) nextEl.scrollTop = top;
            }
            break;
          }
          case "ed-expand-book":
            if (editor && button.dataset.book) loadEditorBookEntries(button.dataset.book);
            break;
          case "ed-entries-all": {
            if (!editor || !button.dataset.book) break;
            const b = button.dataset.book;
            const list = editor.entryCache.get(b) ?? [];
            const term = (editor.entrySearch ?? "").trim().toLocaleLowerCase();
            const visible = term ? list.filter((e) => entrySearchText(e).includes(term)) : list;
            visible.forEach((e, idx) => {
              const uidStr = String(e.uid ?? idx);
              const title = String(e?.name ?? "").trim() || `(未命名 #${uidStr})`;
              editor.entries.set(entryRefKey(b, uidStr), { book: b, uid: uidStr, name: title });
            });
            const picker = main.querySelector(".wbc-picker");
            const top = picker?.scrollTop ?? 0;
            if (picker) { picker.innerHTML = pickerContent(state); picker.scrollTop = top; }
            const pickedEl = main.querySelector("[data-picked]");
            if (pickedEl) pickedEl.textContent = editorPickedSummary();
            break;
          }
          case "ed-entries-clear": {
            if (!editor || !button.dataset.book) break;
            const b = button.dataset.book;
            for (const [k, ref] of [...editor.entries.entries()]) {
              if (ref.book === b) editor.entries.delete(k);
            }
            const picker = main.querySelector(".wbc-picker");
            const top = picker?.scrollTop ?? 0;
            if (picker) { picker.innerHTML = pickerContent(state); picker.scrollTop = top; }
            const pickedEl = main.querySelector("[data-picked]");
            if (pickedEl) pickedEl.textContent = editorPickedSummary();
            break;
          }
          case "delete":
            pendingDelete = editor.id;
            render(true);
            break;
          case "cancel-delete":
            pendingDelete = void 0;
            render(true);
            break;
          case "confirm-delete":
            if (!group) break;
            host.saveGroups(state.groups.filter((item) => item.id !== id));
            editor = void 0;
            pendingDelete = void 0;
            message("合集已删除", undo);
            render(true);
            break;
          case "undo":
            handleUndo(state);
            break;
          case "dismiss":
            hideToast();
            break;
          case "tp-toggle-adapt":
            tp.adaptOpen = !tp.adaptOpen;
            render();
            break;
          case "tp-swap": {
            const oldSource = tp.sourceBook;
            const oldTarget = tp.targetBook;
            tp.sourceBook = oldTarget;
            tp.targetBook = oldSource;
            const oldSrcEntries = tp.sourceEntries;
            tp.sourceEntries = tp.targetEntries;
            tp.targetEntries = oldSrcEntries;
            tp.selectedUids.clear();
            tp.freshNames.clear();
            tp.expandedKey = "";
            render();
            break;
          }
          case "tp-refresh":
            tp.freshNames.clear();
            loadPane("source");
            loadPane("target");
            break;
          case "tp-select-all": {
            const visible = filterEntries(tp.sourceEntries, tp.sourceSearch);
            visible.forEach((entry, idx) => tp.selectedUids.add(String(entry.uid ?? idx)));
            updatePaneListPreservingScroll("source");
            updateTransplantSelectionUI();
            break;
          }
          case "tp-select-invert": {
            const visible = filterEntries(tp.sourceEntries, tp.sourceSearch);
            visible.forEach((entry, idx) => {
              const k = String(entry.uid ?? idx);
              if (tp.selectedUids.has(k)) tp.selectedUids.delete(k);
              else tp.selectedUids.add(k);
            });
            updatePaneListPreservingScroll("source");
            updateTransplantSelectionUI();
            break;
          }
          case "tp-select-clear": {
            tp.selectedUids.clear();
            updatePaneListPreservingScroll("source");
            updateTransplantSelectionUI();
            break;
          }
          case "tp-preview": {
            const key = button.dataset.expand ?? "";
            tp.expandedKey = tp.expandedKey === key ? "" : key;
            const side = key.startsWith("s:") ? "source" : "target";
            updatePaneListPreservingScroll(side);
            break;
          }
          case "tp-single": {
            const uidKey = button.dataset.uid;
            const entry = tp.sourceEntries.find((item, idx) => String(item.uid ?? idx) === uidKey);
            if (entry) executeTransplant([entry], false);
            break;
          }
          case "tp-apply": {
            const selectedEntries = tp.sourceEntries.filter((item, idx) => tp.selectedUids.has(String(item.uid ?? idx)));
            if (selectedEntries.length) executeTransplant(selectedEntries, true);
            break;
          }
          case "tp-delete-target": {
            const uidKey = button.dataset.uid;
            if (uidKey !== void 0) deleteTargetEntry(uidKey);
            break;
          }
          case "tp-clear-fresh":
            tp.freshNames.clear();
            render();
            break;
          case "tp-toggle-newbook":
            tp.creatingTarget = !tp.creatingTarget;
            tp.newTargetName = "";
            render();
            if (tp.creatingTarget) main.querySelector("[data-tp-newbook-input]")?.focus();
            break;
          case "tp-create-book":
            createNewTargetBook();
            break;
          case "tp-review-cancel":
            tp.reviewItems = null;
            render();
            break;
          case "tp-review-confirm":
            confirmReviewWrite();
            break;
          case "tp-review-toggle-orig": {
            const idx = Number(button.dataset.idx);
            if (tp.reviewItems?.[idx]) {
              tp.reviewItems[idx].showOrig = !tp.reviewItems[idx].showOrig;
              render();
            }
            break;
          }
        }
      } catch (error) {
        message(error.message, undo);
      }
    }
    function input(event) {
      const field = event.target;
      if (field.name === "group-name" && editor) {
        editor.name = field.value;
        return;
      }
      if (field.hasAttribute("data-tp-newbook-input")) {
        tp.newTargetName = field.value;
        return;
      }
      if (field.hasAttribute("data-tp-rules")) {
        tp.replaceRulesText = field.value;
        return;
      }
      if (field.hasAttribute("data-tp-ai-inst")) {
        tp.aiInstruction = field.value;
        return;
      }
      if (field.hasAttribute("data-tp-custom-style")) {
        tp.aiCustomStyle = field.value;
        return;
      }
      if (field.dataset.reviewField && tp.reviewItems) {
        const idx = Number(field.dataset.idx);
        const item = tp.reviewItems[idx];
        if (!item) return;
        const kind = field.dataset.reviewField;
        if (kind === "name") item.adapted.name = field.value;
        else if (kind === "content") item.adapted.content = field.value;
        else if (kind === "keys") {
          const parsedKeys = field.value.split(/[,，]/).map((s) => s.trim()).filter(Boolean);
          if (!item.adapted.strategy) item.adapted.strategy = { type: "selective", keys: [], keys_secondary: { logic: "and_any", keys: [] }, scan_depth: "same_as_global" };
          item.adapted.strategy.keys = parsedKeys;
        }
        return;
      }
      if (field.dataset.search === "tp-source") {
        tp.sourceSearch = field.value;
        updatePaneListPreservingScroll("source");
        return;
      }
      if (field.dataset.search === "tp-target") {
        tp.targetSearch = field.value;
        updatePaneListPreservingScroll("target");
        return;
      }
      const state = snapshot();
      if (field.dataset.search === "lib-entries" && libState.expandedBook) {
        libState.search = field.value;
        const container = main.querySelector(".wbc-lib-entries");
        if (container) {
          const list = libState.cache.get(libState.expandedBook) ?? [];
          const term = libState.search.trim().toLocaleLowerCase();
          const visible = term ? list.filter((e) => entrySearchText(e).includes(term)) : list;
          container.innerHTML = visible.length ? visible.map((entry, idx) => {
            const uidKey = String(entry.uid ?? idx);
            const expandId = `${libState.expandedBook}::${uidKey}`;
            const expanded = libState.expandedEntryKey === expandId;
            const st = entry?.strategy?.type ?? "selective";
            const title = String(entry?.name ?? "").trim() || `(未命名 #${uidKey})`;
            return `<div class="wbc-entry-item${entry.enabled === false ? " is-disabled" : ""}">
              <div class="wbc-entry-row" data-action="lib-entry-preview" data-expand="${safe(expandId)}" style="cursor:pointer;">
                <span class="wbc-light wbc-light-${safe(st)}" title="${safe(strategyLabels[st] ?? st)}"></span>
                <div class="wbc-entry-body">
                  <div class="wbc-entry-name-line">
                    <span class="wbc-entry-name" title="${safe(title)}">${safe(title)}</span>
                    ${entry.enabled === false ? '<span class="wbc-tag wbc-tag-off">关</span>' : ""}
                  </div>
                  <div class="wbc-entry-meta">${safe(entryMetaText(entry))}</div>
                </div>
                <span class="wbc-chip-btn">${expanded ? "收起 ▴" : "详情 ▾"}</span>
              </div>
              ${expanded ? renderEntryPreview(entry) : ""}
            </div>`;
          }).join("") : '<span class="wbc-picker-empty">没有匹配的条目</span>';
        }
        return;
      }
      if (field.dataset.search === "editor-entries" && editor) {
        editor.entrySearch = field.value;
        const sub = main.querySelector(".wbc-entry-sublist");
        if (sub && editor.expandedBook) {
          const list = editor.entryCache.get(editor.expandedBook) ?? [];
          const term = editor.entrySearch.trim().toLocaleLowerCase();
          const visible = term ? list.filter((e) => entrySearchText(e).includes(term)) : list;
          sub.innerHTML = visible.length ? visible.map((entry, idx) => {
            const uidStr = String(entry.uid ?? idx);
            const key = entryRefKey(editor.expandedBook, uidStr);
            const checked = editor.entries.has(key);
            const title = String(entry?.name ?? "").trim() || `(未命名 #${uidStr})`;
            return `<label class="wbc-subchoice"><input type="checkbox" name="ed-entry" data-book="${safe(editor.expandedBook)}" data-uid="${safe(uidStr)}" data-ename="${safe(title)}" ${checked ? "checked" : ""}><span title="${safe(title)}">${safe(title)}</span></label>`;
          }).join("") : '<span class="wbc-picker-empty">没有可显示的条目</span>';
        }
        return;
      }
      if (field.dataset.search === "picker" && editor) {
        editor.search = field.value;
        const picker = main.querySelector(".wbc-picker");
        picker.innerHTML = pickerContent(state);
        picker.scrollTop = 0;
      } else if (field.dataset.search === "page") {
        query = field.value;
        main.querySelector(".wbc-results").innerHTML = page === "library" ? libraryContent(state) : collectionsContent(state);
      }
    }
    function change(event) {
      const field = event.target;
      if (field.dataset.transplant === "source") {
        tp.sourceBook = field.value;
        tp.sourceSearch = "";
        tp.expandedKey = "";
        loadPane("source");
        return;
      }
      if (field.dataset.transplant === "target") {
        tp.targetBook = field.value;
        tp.targetSearch = "";
        tp.freshNames.clear();
        tp.expandedKey = "";
        loadPane("target");
        return;
      }
      if (field.dataset.transplant === "mode") {
        tp.mode = field.value;
        return;
      }
      if (field.dataset.transplant === "adapt-mode") {
        tp.adaptMode = field.value;
        render();
        return;
      }
      if (field.dataset.transplant === "ai-depth") {
        tp.aiDepth = field.value;
        return;
      }
      if (field.dataset.transplant === "ai-style") {
        tp.aiStyle = field.value;
        render();
        return;
      }
      if (field.dataset.transplant === "source-char") {
        tp.sourceCharId = field.value;
        return;
      }
      if (field.dataset.transplant === "target-char") {
        tp.targetCharId = field.value;
        render();
        return;
      }
      if (field.hasAttribute("data-tp-review-check")) {
        tp.reviewBeforeWrite = field.checked;
        return;
      }
      if (field.hasAttribute("data-tp-anti-ai-check")) {
        tp.antiAiCliche = field.checked;
        return;
      }
      if (field.name === "tp-entry") {
        if (field.checked) tp.selectedUids.add(field.value);
        else tp.selectedUids.delete(field.value);
        field.closest(".wbc-entry-item")?.classList.toggle("is-selected", field.checked);
        updateTransplantSelectionUI();
        return;
      }
      if (editor && field.name === "ed-entry") {
        const b = field.dataset.book;
        const u = field.dataset.uid;
        const n = field.dataset.ename ?? "";
        const k = entryRefKey(b, u);
        if (field.checked) editor.entries.set(k, { book: b, uid: u, name: n });
        else editor.entries.delete(k);
        const pickedEl = main.querySelector("[data-picked]");
        if (pickedEl) pickedEl.textContent = editorPickedSummary();
        const bookWrap = field.closest(".wbc-picker-book");
        const cnt = countBookEntries(b);
        if (bookWrap) {
          bookWrap.classList.toggle("has-picked", editor.members.has(b) || cnt > 0);
          const btn = bookWrap.querySelector('[data-action="ed-expand-book"]');
          if (btn) btn.textContent = `${cnt ? `已挑 ${cnt} 条` : "选单条"} ▴`;
        }
        return;
      }
      if (!editor || field.name !== "member") return;
      if (field.checked) editor.members.add(field.value);
      else editor.members.delete(field.value);
      const bookWrap = field.closest(".wbc-picker-book");
      if (bookWrap) bookWrap.classList.toggle("has-picked", field.checked || countBookEntries(field.value) > 0);
      main.querySelector("[data-picked]").textContent = editorPickedSummary();
    }
    function refresh() {
      if (disposed || editor || pendingDelete) return;
      if (page === "transplant") {
        const state = snapshot();
        root.querySelector('[data-count="groups"]').textContent = state.groups.length;
        root.querySelector('[data-count="books"]').textContent = state.names.length;
        return;
      }
      const focused = root.getRootNode().activeElement;
      const field = main.querySelector('[data-search="page"]');
      if (focused === field) {
        const state = snapshot();
        main.querySelector(".wbc-results").innerHTML = page === "library" ? libraryContent(state) : collectionsContent(state);
        const overview = main.querySelector(".wbc-overview strong");
        if (overview) overview.textContent = `${state.names.filter((name) => state.selected.has(name)).length} / ${state.names.length}`;
        root.querySelector('[data-count="books"]').textContent = state.names.length;
      } else {
        render();
      }
    }
    render();
    const unsubscribe = host.subscribe?.(refresh);
    root.addEventListener("click", click);
    root.addEventListener("input", input);
    root.addEventListener("change", change);
    root.addEventListener("submit", submit);
    const dispose = () => {
      disposed = true;
      if (toastTimer) clearTimeout(toastTimer);
      unsubscribe?.();
      root.removeEventListener("click", click);
      root.removeEventListener("input", input);
      root.removeEventListener("change", change);
      root.removeEventListener("submit", submit);
      root.replaceChildren();
    };
    dispose.setPage = (nextPage) => {
      if (disposed) return;
      page = nextPage;
      query = "";
      editor = void 0;
      pendingDelete = void 0;
      if (page === "transplant") ensureTransplantDefaults(snapshot().names);
      render();
    };
    return dispose;
  }

  // native-st-adapter.js
  var KEY = "worldbook_collections";
  var POS_NUM_TO_STR = {
    0: "before_character_definition",
    1: "after_character_definition",
    2: "before_author_note",
    3: "after_author_note",
    4: "at_depth",
    5: "before_example_messages",
    6: "after_example_messages",
    7: "outlet"
  };
  var POS_STR_TO_NUM = {
    before_character_definition: 0,
    after_character_definition: 1,
    before_author_note: 2,
    after_author_note: 3,
    at_depth: 4,
    before_example_messages: 5,
    after_example_messages: 6,
    outlet: 7
  };
  var ROLE_NUM_TO_STR = { 0: "system", 1: "user", 2: "assistant" };
  var ROLE_STR_TO_NUM = { system: 0, user: 1, assistant: 2 };
  var LOGIC_NUM_TO_STR = { 0: "and_any", 1: "not_all", 2: "not_any", 3: "and_all" };
  var LOGIC_STR_TO_NUM = { and_any: 0, not_all: 1, not_any: 2, and_all: 3 };

  function stEntryToNormalized(raw, fallbackUid) {
    const uid = Number.isFinite(Number(raw?.uid)) ? Number(raw.uid) : fallbackUid;
    const type = raw?.constant ? "constant" : raw?.vectorized ? "vectorized" : "selective";
    const posNum = Number(raw?.position ?? 0);
    const roleNum = Number(raw?.role ?? 0);
    const logicNum = Number(raw?.selectiveLogic ?? 0);
    return {
      uid,
      name: String(raw?.comment ?? ""),
      enabled: raw?.disable !== true,
      strategy: {
        type,
        keys: Array.isArray(raw?.key) ? [...raw.key] : [],
        keys_secondary: {
          logic: LOGIC_NUM_TO_STR[logicNum] ?? "and_any",
          keys: Array.isArray(raw?.keysecondary) ? [...raw.keysecondary] : []
        },
        scan_depth: raw?.scanDepth ?? "same_as_global"
      },
      position: {
        type: POS_NUM_TO_STR[posNum] ?? "before_character_definition",
        role: ROLE_NUM_TO_STR[roleNum] ?? "system",
        depth: Number.isFinite(Number(raw?.depth)) ? Number(raw.depth) : 4,
        order: Number.isFinite(Number(raw?.order)) ? Number(raw.order) : 100
      },
      content: String(raw?.content ?? ""),
      probability: Number.isFinite(Number(raw?.probability)) ? Number(raw.probability) : 100,
      recursion: {
        prevent_incoming: Boolean(raw?.excludeRecursion),
        prevent_outgoing: Boolean(raw?.preventRecursion),
        delay_until: raw?.delayUntilRecursion ?? null
      },
      effect: {
        sticky: raw?.sticky ?? null,
        cooldown: raw?.cooldown ?? null,
        delay: raw?.delay ?? null
      },
      _stRaw: cloneValue(raw)
    };
  }

  function normalizedToStEntry(entry, uid) {
    const base = entry?._stRaw && typeof entry._stRaw === "object"
      ? cloneValue(entry._stRaw)
      : {
        uid,
        key: [],
        keysecondary: [],
        comment: "",
        content: "",
        constant: false,
        vectorized: false,
        selective: true,
        selectiveLogic: 0,
        addMemo: true,
        order: 100,
        position: 0,
        disable: false,
        excludeRecursion: false,
        preventRecursion: false,
        delayUntilRecursion: false,
        probability: 100,
        useProbability: true,
        depth: 4,
        group: "",
        groupOverride: false,
        groupWeight: 100,
        scanDepth: null,
        caseSensitive: null,
        matchWholeWords: null,
        useGroupScoring: null,
        automationId: "",
        role: 0,
        sticky: 0,
        cooldown: 0,
        delay: 0,
        displayIndex: uid
      };
    base.uid = uid;
    base.displayIndex = Number.isFinite(base.displayIndex) ? base.displayIndex : uid;
    base.comment = String(entry?.name ?? "");
    base.content = String(entry?.content ?? "");
    base.disable = entry?.enabled === false;
    if (entry?.strategy) {
      base.constant = entry.strategy.type === "constant";
      base.vectorized = entry.strategy.type === "vectorized";
      base.selective = !base.constant && !base.vectorized;
      if (Array.isArray(entry.strategy.keys)) {
        base.key = entry.strategy.keys.map((k) => k instanceof RegExp ? k.toString() : String(k));
      }
      if (Array.isArray(entry.strategy.keys_secondary?.keys)) {
        base.keysecondary = entry.strategy.keys_secondary.keys.map((k) => k instanceof RegExp ? k.toString() : String(k));
      }
      if (entry.strategy.keys_secondary?.logic && LOGIC_STR_TO_NUM[entry.strategy.keys_secondary.logic] !== void 0) {
        base.selectiveLogic = LOGIC_STR_TO_NUM[entry.strategy.keys_secondary.logic];
      }
    }
    if (entry?.position) {
      if (POS_STR_TO_NUM[entry.position.type] !== void 0) base.position = POS_STR_TO_NUM[entry.position.type];
      if (ROLE_STR_TO_NUM[entry.position.role] !== void 0) base.role = ROLE_STR_TO_NUM[entry.position.role];
      if (Number.isFinite(Number(entry.position.depth))) base.depth = Number(entry.position.depth);
      if (Number.isFinite(Number(entry.position.order))) base.order = Number(entry.position.order);
    }
    return base;
  }

  function createNativeStHost(uiWindow) {
    const { document } = uiWindow;
    const getCtx = () => uiWindow.SillyTavern.getContext();

    function getSelect() {
      const select = document.querySelector("select#world_info[multiple]");
      if (!select || typeof uiWindow.jQuery !== "function") {
        throw new Error("当前酒馆页面缺少全局世界书选择器。");
      }
      return select;
    }

    function readNamesFromDom() {
      const select = document.querySelector("select#world_info[multiple]");
      if (!select) return [];
      return [...select.options]
        .filter((opt) => /^\d+$/.test(opt.value))
        .map((opt) => opt.textContent?.trim() ?? "")
        .filter(Boolean);
    }

    async function loadRawWorldInfo(bookName) {
      const ctx = getCtx();
      if (typeof ctx.loadWorldInfo === "function") {
        const data = await ctx.loadWorldInfo(bookName);
        if (data && typeof data === "object") return data;
      }
      const headers = typeof ctx.getRequestHeaders === "function"
        ? ctx.getRequestHeaders()
        : { "Content-Type": "application/json" };
      const res = await uiWindow.fetch("/api/worldinfo/get", {
        method: "POST",
        headers,
        body: JSON.stringify({ name: bookName })
      });
      if (!res.ok) throw new Error(`读取世界书失败 (HTTP ${res.status})`);
      return await res.json();
    }

    async function saveRawWorldInfo(bookName, data) {
      const ctx = getCtx();
      if (typeof ctx.saveWorldInfo === "function") {
        await ctx.saveWorldInfo(bookName, data, true);
      } else {
        const headers = typeof ctx.getRequestHeaders === "function"
          ? ctx.getRequestHeaders()
          : { "Content-Type": "application/json" };
        const res = await uiWindow.fetch("/api/worldinfo/edit", {
          method: "POST",
          headers,
          body: JSON.stringify({ name: bookName, data })
        });
        if (!res.ok) throw new Error(`保存世界书失败 (HTTP ${res.status})`);
      }
      if (typeof ctx.updateWorldInfoList === "function") {
        await ctx.updateWorldInfoList();
      }
      const editorSelect = document.querySelector("#world_editor_select");
      if (editorSelect && editorSelect.selectedOptions?.[0]?.textContent?.trim() === bookName) {
        if (typeof ctx.reloadWorldInfoEditor === "function") ctx.reloadWorldInfoEditor(bookName);
        else if (typeof ctx.reloadEditor === "function") ctx.reloadEditor(bookName);
      }
    }

    const host = {
      validate: getSelect,
      getNames() {
        const ctx = getCtx();
        if (typeof ctx.getWorldInfoNames === "function") {
          const list = ctx.getWorldInfoNames();
          if (Array.isArray(list) && list.length) return list;
        }
        return readNamesFromDom();
      },
      getSelected() {
        const select = getSelect();
        return new Set(
          [...select.selectedOptions]
            .filter((opt) => /^\d+$/.test(opt.value))
            .map((opt) => opt.textContent?.trim() ?? "")
            .filter(Boolean)
        );
      },
      async setSelected(next) {
        const ctx = getCtx();
        if (typeof ctx.updateWorldInfoList === "function") {
          await ctx.updateWorldInfoList();
        }
        const select = getSelect();
        const options = [...select.options].map((option) => ({
          option,
          name: /^\d+$/.test(option.value) ? (option.textContent?.trim() ?? "") : void 0
        }));
        for (const { option, name } of options) {
          if (name !== void 0) option.selected = next.has(name);
        }
        uiWindow.jQuery(select).trigger("change");
      },
      getGroups() {
        const ctx = getCtx();
        return ctx.extensionSettings?.[KEY]?.groups;
      },
      saveGroups(groups) {
        const ctx = getCtx();
        if (!ctx.extensionSettings) ctx.extensionSettings = {};
        ctx.extensionSettings[KEY] = { groups };
        ctx.saveSettingsDebounced?.();
      },
      async getWorldbook(bookName) {
        const data = await loadRawWorldInfo(bookName);
        const rawEntries = data?.entries && typeof data.entries === "object" ? Object.values(data.entries) : [];
        return rawEntries.map((item, idx) => stEntryToNormalized(item, idx));
      },
      async createWorldbook(bookName, entries = []) {
        await host.createOrReplaceWorldbook(bookName, entries);
        return true;
      },
      async createOrReplaceWorldbook(bookName, entries = []) {
        const map = {};
        entries.forEach((entry, idx) => {
          const uid = Number.isFinite(Number(entry?.uid)) ? Number(entry.uid) : idx;
          map[String(uid)] = normalizedToStEntry(entry, uid);
        });
        await saveRawWorldInfo(bookName, { entries: map });
        return true;
      },
      async replaceWorldbook(bookName, entries = []) {
        const map = {};
        let nextUid = 0;
        const used = new Set();
        for (const entry of entries) {
          let uid = Number.isFinite(Number(entry?.uid)) ? Number(entry.uid) : nextUid;
          while (used.has(uid)) uid += 1;
          used.add(uid);
          nextUid = Math.max(nextUid, uid + 1);
          map[String(uid)] = normalizedToStEntry(entry, uid);
        }
        await saveRawWorldInfo(bookName, { entries: map });
      },
      async createWorldbookEntries(bookName, newEntries = []) {
        const data = await loadRawWorldInfo(bookName);
        const map = data?.entries && typeof data.entries === "object" ? { ...data.entries } : {};
        let maxUid = Object.values(map).reduce((m, e) => Number.isFinite(Number(e?.uid)) ? Math.max(m, Number(e.uid)) : m, -1);
        const created = [];
        for (const entry of newEntries) {
          maxUid += 1;
          const stObj = normalizedToStEntry(entry, maxUid);
          map[String(maxUid)] = stObj;
          created.push(stEntryToNormalized(stObj, maxUid));
        }
        await saveRawWorldInfo(bookName, { ...data, entries: map });
        const worldbook = Object.values(map).map((item, idx) => stEntryToNormalized(item, idx));
        return { worldbook, new_entries: created };
      },
      async deleteWorldbookEntries(bookName, predicate) {
        const data = await loadRawWorldInfo(bookName);
        const rawList = data?.entries && typeof data.entries === "object" ? Object.values(data.entries) : [];
        const map = {};
        const deleted = [];
        rawList.forEach((raw, idx) => {
          const norm = stEntryToNormalized(raw, idx);
          if (predicate(norm)) deleted.push(norm);
          else map[String(raw.uid ?? idx)] = raw;
        });
        await saveRawWorldInfo(bookName, { ...data, entries: map });
        const worldbook = Object.values(map).map((item, idx) => stEntryToNormalized(item, idx));
        return { worldbook, deleted_entries: deleted };
      },
      getCurrentUserName() {
        const ctx = getCtx();
        return String(ctx?.name1 ?? "").trim();
      },
      getCharacters() {
        const ctx = getCtx();
        const list = Array.isArray(ctx?.characters) ? ctx.characters : [];
        const currentIdx = ctx?.characterId;
        return list.map((char, index) => ({
          id: String(char?.avatar ?? index),
          name: String(char?.name ?? char?.data?.name ?? `角色 #${index}`),
          isCurrent: String(index) === String(currentIdx),
          description: char?.description ?? char?.data?.description ?? "",
          personality: char?.personality ?? char?.data?.personality ?? "",
          scenario: char?.scenario ?? char?.data?.scenario ?? "",
          first_mes: char?.first_mes ?? char?.data?.first_mes ?? "",
          data: char?.data
        })).sort((a, b) => (a.isCurrent === b.isCurrent ? localeSort.compare(a.name, b.name) : a.isCurrent ? -1 : 1));
      },
      generateAI: ({ systemPrompt, prompt }) => {
        const ctx = getCtx();
        if (typeof ctx?.generateRaw === "function") {
          return ctx.generateRaw({ systemPrompt, prompt, trimNames: false });
        }
        throw new Error("当前酒馆版本不支持原生 generateRaw 模型调用。");
      },
      subscribe(refresh) {
        const select = getSelect();
        const observer = new uiWindow.MutationObserver(refresh);
        observer.observe(select, { childList: true, subtree: true, characterData: true });
        const ctx = getCtx();
        const event = ctx.eventTypes?.WORLDINFO_SETTINGS_UPDATED;
        const notify = () => queueMicrotask(refresh);
        if (event && ctx.eventSource) ctx.eventSource.on(event, notify);
        uiWindow.jQuery(select).on("change.worldbookCollectionsNative", notify);
        return () => {
          observer.disconnect();
          if (event && ctx.eventSource) ctx.eventSource.removeListener(event, notify);
          uiWindow.jQuery(select).off("change.worldbookCollectionsNative", notify);
        };
      }
    };
    return host;
  }

  function mountIntoWorldInfo(uiWindow, host, shadowCssText) {
    const { document } = uiWindow;
    const panel = document.getElementById("WorldInfo");
    if (!panel || document.getElementById("wbc-native-host")) return false;

    const hostEl = document.createElement("div");
    hostEl.id = "wbc-native-host";
    const shadow = hostEl.attachShadow({ mode: "open" });

    const extraCss = [
      "[hidden], .wbc-app [hidden], .wbc-launch[hidden] { display: none !important; }",
      ".wbc-embed-shell { width: 100%; height: calc(100vh - 108px); height: calc(100dvh - 108px); min-height: 500px; max-height: none; border: 1px solid #d8d0e5; border-radius: 14px; background: #f8f7fb; overflow: hidden; display: flex; flex-direction: column; } .wbc-embed-bar { background: linear-gradient(180deg, #fff 0%, #f5f0fd 100%) !important; border-color: #d5c6f0 !important; box-shadow: 0 2px 10px rgba(85,56,170,.08) !important; } .wbc-embed-tab.is-active { background: linear-gradient(135deg, #6242bc, #4e329d) !important; border-color: #4b2f98 !important; color: #fff !important; box-shadow: 0 2px 6px rgba(85,56,170,.26) !important; } .wbc-embed-fs-btn { border-color: #cbb9ef !important; background: #f2ebfe !important; color: #4b2d9c !important; }",
      ".wbc-embed-root { flex: 1; min-height: 0; height: 100%; display: flex; flex-direction: column; overflow: hidden; }",
      ".wbc-fs-dialog { position: fixed !important; inset: 0 !important; margin: 0 !important; width: 100vw !important; width: 100dvw !important; height: 100vh !important; height: 100dvh !important; max-width: 100vw !important; max-height: 100vh !important; max-height: 100dvh !important; padding: 0 !important; border: 0 !important; border-radius: 0 !important; background: #f8f7fb !important; overflow: hidden !important; box-shadow: none !important; } .wbc-fs-dialog::backdrop { background: #f8f7fb !important; }",
      ".wbc-fs-dialog[open] { display: flex; flex-direction: column; }",
      ".wbc-fs-dialog::backdrop { background: #22192b7d; }",
      ".wbc-embed-shell.is-fullscreen { position: static !important; inset: auto !important; width: 100% !important; height: 100% !important; min-height: 0 !important; max-height: none !important; border: 0 !important; border-radius: 0 !important; flex: 1 !important; box-shadow: none !important; }",
      ".wbc-embed-shell:not(.is-fullscreen) .wbc-top, .wbc-embed-shell:not(.is-fullscreen) .wbc-sidebar { display: none !important; }",
      ".wbc-embed-shell:not(.is-fullscreen) .wbc-layout { display: flex; flex-direction: column; flex: 1; min-height: 0; }",
      ".wbc-embed-shell.is-fullscreen .wbc-top { display: flex !important; min-height: 46px; padding: 6px 14px; }",
      ".wbc-embed-shell.is-fullscreen .wbc-sidebar { display: flex !important; }"
    ].join("\n");

    const styleEl = document.createElement("style");
    styleEl.textContent = shadowCssText + "\n" + extraCss;

    const bar = document.createElement("div");
    bar.className = "wbc-embed-bar";
    bar.innerHTML = `
      <button type="button" class="wbc-embed-tab is-active" data-tab="native">原生世界书</button>
      <button type="button" class="wbc-embed-tab" data-tab="collections">我的合集</button>
      <button type="button" class="wbc-embed-tab" data-tab="library">世界书库</button>
      <button type="button" class="wbc-embed-tab" data-tab="transplant">条目移植</button>
      <button type="button" class="wbc-embed-fs-btn" data-fs hidden>⤢ 全屏</button>
    `;

    const shell = document.createElement("div");
    shell.className = "wbc-embed-shell";
    shell.hidden = true;
    const appRoot = document.createElement("div");
    appRoot.className = "wbc-embed-root";
    shell.append(appRoot);

    const fsDialog = document.createElement("dialog");
    fsDialog.className = "wbc-fs-dialog";

    shadow.append(styleEl, bar, shell); let fsHost = document.getElementById("wbc-fs-host"); if (!fsHost) { fsHost = document.createElement("div"); fsHost.id = "wbc-fs-host"; document.body.appendChild(fsHost); } const fsShadow = fsHost.shadowRoot || fsHost.attachShadow({ mode: "open" }); fsShadow.innerHTML = ""; fsShadow.append(styleEl.cloneNode(true), fsDialog);
    panel.prepend(hostEl);

    let activeTab = "native";
    let isFullscreen = false;
    let managerCtrl = null;

    function syncBarActive(tabName) {
      activeTab = tabName;
      for (const btn of bar.querySelectorAll(".wbc-embed-tab")) {
        btn.classList.toggle("is-active", btn.dataset.tab === activeTab);
      }
    }

    function updateFullscreenUI() {
      shell.classList.toggle("is-fullscreen", isFullscreen);
      if (isFullscreen) {
        if (shell.parentElement !== fsDialog) fsDialog.append(shell);
        if (!fsDialog.open && typeof fsDialog.showModal === "function") {
          try { fsDialog.showModal(); } catch {}
        }
      } else {
        if (fsDialog.open) {
          try { fsDialog.close(); } catch {}
        }
        if (shell.parentElement !== shadow) bar.after(shell);
        const currentNav = appRoot.querySelector(".wbc-nav-item[aria-current]");
        if (currentNav?.dataset?.action && currentNav.dataset.action !== activeTab && activeTab !== "native") {
          syncBarActive(currentNav.dataset.action);
        }
      }
      const fsBtn = bar.querySelector("[data-fs]");
      if (fsBtn) {
        fsBtn.hidden = activeTab === "native";
        fsBtn.textContent = isFullscreen ? "⤡ 退出全屏" : "⤢ 全屏";
      }
      const innerFsBtn = appRoot.querySelector('[data-action="toggle-fs"]');
      if (innerFsBtn) {
        innerFsBtn.textContent = isFullscreen ? "⤡ 退出全屏" : "⤢ 全屏";
      }
    }

    function toggleFullscreen() {
      if (activeTab === "native") return;
      if (isFullscreen) { switchTab("native"); return; } isFullscreen = true;
      updateFullscreenUI();
    }

    fsDialog.addEventListener("close", () => {
      if (isFullscreen) {
        switchTab("native");
      }
    });

    function switchTab(nextTab) {
      syncBarActive(nextTab);
      if (activeTab === "native") {
        isFullscreen = false;
        panel.classList.remove("wbc-panel-replaced");
        shell.hidden = true;
        if (managerCtrl) {
          managerCtrl();
          managerCtrl = null;
        }
        updateFullscreenUI();
        return;
      }
      panel.classList.add("wbc-panel-replaced");
      shell.hidden = false;
      if (!managerCtrl) {
        managerCtrl = mountManager(appRoot, host, {
          initialPage: activeTab,
          embedded: true,
          onToggleFullscreen: toggleFullscreen
        });
      } else {
        managerCtrl.setPage(activeTab);
      }
      updateFullscreenUI();
    }

    bar.addEventListener("click", (event) => {
      const tabBtn = event.target.closest("[data-tab]");
      if (tabBtn) {
        switchTab(tabBtn.dataset.tab);
        return;
      }
      if (event.target.closest("[data-fs]")) {
        toggleFullscreen();
      }
    });

    const isWorldbookNativeBtn = (el) => { if (el.closest("#WorldInfo")) return true; let panel = el.parentElement; for (let i = 0; i < 6 && panel && panel !== document.body; i++) { const t = panel.textContent || ""; if (t.includes("预设") && t.includes("API") && t.includes("世界书") && t.includes("美化")) break; if (/连接站子|同步酒馆库|主对话模型|副\s*API\s*通道|配置连接|拉取模型|导入已有/.test(t)) return false; if (/当前对话|角色主书|角色附加书|新增条目|条目库|一直生效|提到词触发|搜书|回书架|本生效/.test(t)) return true; panel = panel.parentElement; } return Boolean(el.closest("[id*='world' i], [id*='lore' i], [class*='worldbook' i], [class*='world-info' i], [data-tab='world'], [data-panel='world']")); }; const enhance = () => { for (const el of document.querySelectorAll("button,a,span,div")) { if (el.closest("#wbc-native-host") || el.children.length > 1) continue; if (!/^原生面板\s*[›>»]?$/.test((el.textContent || "").trim())) continue; const p = el.parentElement; if (!isWorldbookNativeBtn(el)) { el.classList.remove("wbc-native-entry-enhanced"); if (p) p.querySelectorAll(".wbc-quick-open-btn").forEach((n) => n.remove()); continue; } el.classList.add("wbc-native-entry-enhanced"); if (p && !p.querySelector(".wbc-quick-open-btn")) { const b = document.createElement("button"); b.type = "button"; b.className = "wbc-quick-open-btn"; b.textContent = "合集 · 移植"; b.addEventListener("click", (ev) => { ev.preventDefault(); ev.stopPropagation(); switchTab("collections"); isFullscreen = true; updateFullscreenUI(); }); p.insertBefore(b, el); } } }; let raf = 0; enhance(); new MutationObserver(() => { if (raf) return; raf = uiWindow.requestAnimationFrame(() => { raf = 0; enhance(); }); }).observe(document.body, { childList: true, subtree: true }); return true;
  }

  // style.css (Shadow DOM)
  var style_default = ":host {\n    all: initial;\n}\n\n.wbc-app, .wbc-launch, .wbc-dialog {\n    --ink: #201b31;\n    --muted: #625c73;\n    --quiet: #746d84;\n    --line: #e8e3ee;\n    --accent: #5538aa;\n    --accent-hover: #462990;\n    --face: #fff;\n    --back: #f8f7fb;\n    font: 14px/1.55 Inter, \"PingFang SC\", \"Microsoft YaHei\", system-ui, sans-serif;\n    color: var(--ink);\n    color-scheme: light;\n    letter-spacing: normal;\n    text-align: start;\n}\n\n.wbc-app *, .wbc-launch, .wbc-dialog {\n    box-sizing: border-box;\n}\n\n.wbc-app button, .wbc-app input, .wbc-app select, .wbc-app textarea, .wbc-launch {\n    font: inherit;\n    color: inherit;\n}\n\n.wbc-app button, .wbc-launch {\n    cursor: pointer;\n    -webkit-tap-highlight-color: transparent;\n}\n\n.wbc-app button:disabled {\n    cursor: default;\n}\n\n.wbc-app :focus-visible, .wbc-launch:focus-visible {\n    outline: 2px solid #7757d1;\n    outline-offset: 2px;\n}\n\n.wbc-app [hidden], .wbc-launch[hidden] { display: none !important; }\n\n.wbc-launch {\n    position: fixed;\n    z-index: 2147483646;\n    inset-inline-end: max(12px, env(safe-area-inset-right));\n    top: var(--wbc-launch-top, min(72vh, calc(100vh - 56px)));\n    top: var(--wbc-launch-top, min(72dvh, calc(100dvh - 56px)));\n    display: grid;\n    place-items: center;\n    width: 48px;\n    height: 48px;\n    padding: 0;\n    border: 1px solid #ffffff40;\n    border-radius: 16px;\n    background: var(--accent);\n    color: white;\n    box-shadow: 0 6px 20px #25166055;\n    touch-action: none;\n}\n\n.wbc-dialog {\n    position: fixed;\n    inset: 0;\n    margin: auto;\n    width: min(1320px, calc(100vw - 24px));\n    height: min(92vh, calc(100vh - 24px));\n    height: min(92dvh, calc(100dvh - 24px));\n    max-width: none;\n    max-height: calc(100dvh - 24px);\n    padding: 0;\n    overflow: hidden;\n    overscroll-behavior: contain;\n    border: 1px solid #d8d0e5;\n    border-radius: 22px;\n    background: var(--back);\n    box-shadow: 0 18px 70px #21163763;\n}\n\n.wbc-dialog[open] {\n    display: flex;\n    flex-direction: column;\n}\n\n.wbc-dialog::backdrop { background: #22192b7d; }\n\n.wbc-app {\n    position: relative;\n    isolation: isolate;\n    flex: 1;\n    min-height: 0;\n    height: 100%;\n    display: flex;\n    flex-direction: column;\n    overflow: hidden;\n    background: var(--back);\n}\n\n.wbc-top {\n    flex: 0 0 auto;\n    z-index: 2;\n    min-height: 60px;\n    padding: 9px 24px;\n    display: flex;\n    align-items: center;\n    justify-content: space-between;\n    gap: 12px;\n    border-bottom: 1px solid var(--line);\n    background: #fff;\n}\n\n.wbc-brand, .wbc-top-actions {\n    display: flex;\n    align-items: center;\n    gap: 11px;\n}\n\n.wbc-brand { font-size: 17px; letter-spacing: .02em; }\n.wbc-brand > .wbc-icon {\n    width: 34px;\n    height: 34px;\n    border-radius: 10px;\n    color: #fff;\n    background: var(--accent);\n}\n\n.wbc-host, .wbc-overview {\n    display: inline-flex;\n    align-items: center;\n    gap: 8px;\n    color: var(--muted);\n    font-size: 12px;\n    white-space: nowrap;\n}\n\n.wbc-host {\n    min-height: 30px;\n    padding: 3px 10px;\n    background: #f9f7fc;\n    border: 1px solid var(--line);\n    border-radius: 100px;\n}\n\n.wbc-app i {\n    display: inline-block;\n    width: 7px;\n    height: 7px;\n    flex: 0 0 auto;\n    border-radius: 50%;\n    background: currentColor;\n}\n.wbc-host i, .wbc-overview i, .wbc-sidebar-note i { color: #318a6b; }\n\n.wbc-layout {\n    flex: 1;\n    min-height: 0;\n    display: grid;\n    grid-template-columns: 205px minmax(0, 1fr);\n}\n\n.wbc-sidebar {\n    background: #fff;\n    border-inline-end: 1px solid var(--line);\n    padding: 20px 14px 18px;\n    display: flex;\n    flex-direction: column;\n    gap: 24px;\n    overflow-y: auto;\n}\n\n.wbc-nav { display: grid; gap: 5px; }\n.wbc-nav-item {\n    display: flex;\n    align-items: center;\n    gap: 9px;\n    padding: 8px 11px;\n    min-height: 44px;\n    border: 1px solid transparent;\n    border-radius: 9px;\n    background: transparent;\n    color: var(--muted);\n    text-align: left;\n    min-width: 0;\n}\n.wbc-nav-item span {\n    overflow: hidden;\n    text-overflow: ellipsis;\n    white-space: nowrap;\n}\n.wbc-nav-item b {\n    margin-inline-start: auto;\n    padding: 0 5px;\n    font-size: 11px;\n    border-radius: 5px;\n    background: #f2eff7;\n}\n.wbc-nav-item:hover { background: #f8f5fc; }\n.wbc-nav-item[aria-current] {\n    color: #4e329d;\n    background: #f0e9fc;\n    border-color: #e8ddf8;\n    font-weight: 700;\n}\n.wbc-nav-item[aria-current] b { background: #e8ddf8; }\n\n.wbc-sidebar-note {\n    margin-top: auto;\n    padding: 12px;\n    border: 1px solid var(--line);\n    border-radius: 11px;\n    color: var(--muted);\n    background: #faf8fc;\n    font-size: 12px;\n}\n.wbc-sidebar-note strong { display: flex; align-items: center; gap: 8px; color: var(--ink); }\n.wbc-sidebar-note span { display: block; margin-top: 5px; }\n\n.wbc-main {\n    min-width: 0;\n    min-height: 0;\n    overflow-y: auto;\n    padding: 24px 28px 34px;\n}\n\n.wbc-main.wbc-main-transplant {\n    display: flex;\n    flex-direction: column;\n    overflow: hidden;\n    padding: 12px 18px 12px;\n    gap: 8px;\n    position: relative;\n}\n.wbc-tp-scroll {\n    flex: 1;\n    min-height: 0;\n    overflow-y: auto;\n    display: flex;\n    flex-direction: column;\n    gap: 10px;\n    padding-bottom: 4px;\n    -webkit-overflow-scrolling: touch;\n}\n\n.wbc-heading { display: flex; align-items: center; justify-content: space-between; gap: 12px 18px; }\n.wbc-heading h1 {\n    margin: 0 0 4px;\n    font-size: clamp(22px, 3.2vw, 32px);\n    line-height: 1.25;\n    letter-spacing: .015em;\n}\n.wbc-heading h1:focus { outline: none; }\n.wbc-heading p { margin: 0; color: var(--muted); font-size: 13px; }\n\n.wbc-button {\n    display: inline-flex;\n    align-items: center;\n    justify-content: center;\n    gap: 6px;\n    min-height: 40px;\n    padding: 6px 13px;\n    border: 1px solid transparent;\n    border-radius: 9px;\n    background: transparent;\n    font-weight: 650 !important;\n    white-space: nowrap;\n}\n.wbc-button-sm {\n    min-height: 32px;\n    padding: 4px 10px;\n    font-size: 12px;\n    border-radius: 7px;\n}\n.wbc-primary { background: var(--accent); color: #fff !important; }\n.wbc-primary:hover:not(:disabled) { background: var(--accent-hover); }\n.wbc-primary:disabled { background: #cfc6e3; color: #fff !important; opacity: 0.85; }\n.wbc-neutral { border-color: #e3deeb; background: #fff; color: #4b435c !important; }\n.wbc-neutral:not(:disabled):hover { background: #f7f2fc; }\n.wbc-accent-soft { border-color: #d6c5f2; background: #f1e9fc; color: #4e329d !important; }\n.wbc-accent-soft:not(:disabled):hover { background: #e6d7fb; }\n.wbc-danger { color: #a02e48 !important; }\n.wbc-danger:hover { background: #faeaf0; }\n.wbc-danger-fill { background: #a02e48; color: white !important; }\n.wbc-danger-fill:hover { background: #87223a; }\n\n.wbc-toolbar {\n    display: flex;\n    align-items: center;\n    justify-content: space-between;\n    gap: 12px;\n    margin: 20px 0 16px;\n}\n.wbc-overview strong { color: var(--ink); font-variant-numeric: tabular-nums; }\n.wbc-search {\n    display: flex;\n    align-items: center;\n    gap: 8px;\n    width: min(100%, 330px);\n    min-height: 42px;\n    padding: 0 11px;\n    border: 1px solid #e1dbe9;\n    border-radius: 10px;\n    color: var(--quiet);\n    background: #fff;\n}\n.wbc-search:focus-within { border-color: var(--accent); box-shadow: 0 0 0 2px #dacdf2; }\n.wbc-app .wbc-search input {\n    width: 100%;\n    min-width: 0;\n    padding: 7px 0;\n    border: 0;\n    outline: 0;\n    background: transparent;\n    color: var(--ink);\n}\n.wbc-search input::placeholder, .wbc-field input::placeholder { color: var(--quiet); }\n\n.wbc-cards { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 235px), 1fr)); gap: 15px; align-items: start; }\n.wbc-card {\n    padding: 15px;\n    border: 1px solid var(--line);\n    border-radius: 14px;\n    background: #fff;\n    box-shadow: 0 2px 4px #32224808;\n}\n.wbc-violet { --tile: #eee5fb; --tile-ink: #6543b0; }\n.wbc-mint { --tile: #e0f4eb; --tile-ink: #217958; }\n.wbc-peach { --tile: #fbebe4; --tile-ink: #9b4c33; }\n.wbc-blue { --tile: #e2eafa; --tile-ink: #395b98; }\n.wbc-card-top { display: flex; align-items: center; gap: 7px; }\n.wbc-tile {\n    display: grid;\n    place-items: center;\n    width: 41px;\n    height: 41px;\n    margin-inline-end: auto;\n    border-radius: 11px;\n    background: var(--tile);\n    color: var(--tile-ink);\n}\n.wbc-icon-button {\n    display: inline-grid;\n    place-items: center;\n    width: 40px;\n    height: 40px;\n    padding: 0;\n    border: 0;\n    border-radius: 8px;\n    color: var(--muted) !important;\n    background: transparent;\n    font-size: 22px !important;\n    line-height: 1 !important;\n}\n.wbc-icon-button:hover { background: #f3edf8; }\n.wbc-card h2 {\n    margin: 13px 0 2px;\n    font-size: 19px;\n    line-height: 1.36;\n    overflow-wrap: anywhere;\n}\n.wbc-card-meta { margin: 0; color: var(--muted); font-size: 12px; }\n.wbc-card-meta span { margin: 0 7px; }\n.wbc-status {\n    display: inline-flex;\n    align-items: center;\n    gap: 5px;\n    min-height: 24px;\n    padding: 2px 8px;\n    border-radius: 100px;\n    background: #f0edf4;\n    color: #62586e;\n    font-size: 11px;\n    white-space: nowrap;\n}\n.wbc-status i { width: 6px; height: 6px; }\n.wbc-status-on { color: #22694d; background: #e4f5ed; }\n.wbc-status-partial { color: #875509; background: #fdf0d9; }\n.wbc-status-missing { color: #963751; background: #fae8ef; }\n\n.wbc-card-progress { margin-top: 16px; }\n.wbc-card-progress > span { display: flex; justify-content: space-between; color: var(--muted); font-size: 12px; }\n.wbc-card-progress strong { color: var(--ink); font-variant-numeric: tabular-nums; }\n.wbc-card progress {\n    display: block;\n    width: 100%;\n    height: 6px;\n    margin-top: 7px;\n    appearance: none;\n    border: 0;\n    border-radius: 8px;\n    overflow: hidden;\n    background: #f0edf5;\n    color: var(--tile-ink);\n}\n.wbc-card progress::-webkit-progress-bar { background: #f0edf5; border-radius: 8px; }\n.wbc-card progress::-webkit-progress-value { background: var(--tile-ink); border-radius: 8px; }\n.wbc-card progress::-moz-progress-bar { background: var(--tile-ink); border-radius: 8px; }\n.wbc-card-actions { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; margin-top: 16px; }\n.wbc-card-actions .wbc-button { min-height: 42px; padding: 5px; font-size: 12px; }\n.wbc-enable { background: #eee7fb; color: #53359d !important; }\n.wbc-enable:not(:disabled):hover { background: #e5d8fb; }\n.wbc-card-actions .wbc-button:disabled { background: #f5f3f7; border-color: #ede9f1; color: #80768e !important; }\n\n.wbc-empty {\n    display: grid;\n    justify-items: center;\n    gap: 8px;\n    padding: 34px 15px;\n    border: 1px dashed #ddd5e7;\n    border-radius: 14px;\n    text-align: center;\n}\n.wbc-empty > .wbc-icon { color: var(--accent); }\n.wbc-empty strong { font-size: 16px; }\n.wbc-empty p { margin: 0; color: var(--muted); }\n\n.wbc-library {\n    margin: 0;\n    padding: 0 14px;\n    list-style: none;\n    background: #fff;\n    border: 1px solid var(--line);\n    border-radius: 12px;\n}\n.wbc-library li {\n    display: flex;\n    flex-direction: column;\n    padding: 4px 0;\n}\n.wbc-lib-row {\n    display: flex;\n    align-items: center;\n    justify-content: space-between;\n    gap: 10px;\n    min-height: 54px;\n    padding: 6px 4px;\n    border-radius: 8px;\n    cursor: pointer;\n}\n.wbc-lib-row:hover { background: #faf7fe; }\n.wbc-lib-right {\n    display: flex;\n    align-items: center;\n    gap: 6px;\n    flex: 0 0 auto;\n}\n.wbc-lib-drawer {\n    margin: 4px 0 8px;\n    padding: 9px 10px;\n    border: 1px solid var(--line);\n    border-radius: 10px;\n    background: #faf8fc;\n    display: flex;\n    flex-direction: column;\n    gap: 7px;\n}\n.wbc-lib-entries {\n    display: flex;\n    flex-direction: column;\n    gap: 5px;\n    max-height: 320px;\n    overflow-y: auto;\n}\n.wbc-card-detail-toggle {\n    margin-top: 10px;\n    width: 100%;\n    display: flex;\n    align-items: center;\n    justify-content: space-between;\n    padding: 6px 9px;\n    border: 1px solid var(--line);\n    border-radius: 8px;\n    background: #faf8fc;\n    color: var(--muted);\n    font-size: 12px;\n}\n.wbc-card-detail-toggle:hover { background: #f2ebfc; color: var(--ink); }\n.wbc-card-detail {\n    margin-top: 8px;\n    padding: 9px 10px;\n    border: 1px solid var(--line);\n    border-radius: 9px;\n    background: #faf8fc;\n    display: flex;\n    flex-direction: column;\n    gap: 8px;\n    max-height: 280px;\n    overflow-y: auto;\n    font-size: 12px;\n}\n.wbc-detail-sec-title {\n    font-size: 11px;\n    font-weight: 700;\n    color: var(--muted);\n    margin-bottom: 4px;\n}\n.wbc-detail-list {\n    display: flex;\n    flex-direction: column;\n    gap: 4px;\n}\n.wbc-detail-item {\n    display: flex;\n    align-items: center;\n    justify-content: space-between;\n    gap: 8px;\n    padding: 5px 8px;\n    border-radius: 6px;\n    background: #fff;\n    border: 1px solid #ece7f3;\n}\n.wbc-detail-item span {\n    overflow: hidden;\n    text-overflow: ellipsis;\n    white-space: nowrap;\n}\n.wbc-library li + li { border-top: 1px solid var(--line); }\n.wbc-book-name { display: flex; align-items: baseline; gap: 10px; min-width: 0; }\n.wbc-book-name > .wbc-icon { color: var(--accent); }\n.wbc-book-name strong, .wbc-book-name small { display: block; overflow-wrap: anywhere; }\n.wbc-book-name small { color: var(--muted); }\n\n.wbc-editor {\n    display: grid;\n    gap: 13px;\n    max-width: 650px;\n    margin-top: 21px;\n    padding: 17px;\n    border: 1px solid var(--line);\n    background: #fff;\n    border-radius: 13px;\n}\n.wbc-field { display: grid; gap: 6px; font-weight: 650; }\n.wbc-field input {\n    min-width: 0;\n    min-height: 44px;\n    padding: 8px 10px;\n    border: 1px solid #e1dbe9;\n    border-radius: 8px;\n    background: white;\n}\n.wbc-picker-head { display: flex; justify-content: space-between; gap: 9px; }\n.wbc-picker-head span, .wbc-picker-empty { color: var(--muted); }\n.wbc-picker {\n    display: flex;\n    flex-direction: column;\n    gap: 7px;\n    max-height: min(420px, 52vh);\n    overflow-y: auto;\n    padding: 2px;\n}\n.wbc-picker-book {\n    flex: 0 0 auto;\n    border: 1px solid var(--line);\n    border-radius: 9px;\n    background: #fff;\n    overflow: hidden;\n}\n.wbc-picker-book.has-picked {\n    border-color: #d6c5f2;\n    background: #faf7fe;\n}\n.wbc-picker-book-row {\n    display: flex;\n    align-items: center;\n    gap: 8px;\n    min-height: 44px;\n    padding: 6px 9px;\n}\n.wbc-choice {\n    flex: 1;\n    min-width: 0;\n    display: flex;\n    gap: 8px;\n    align-items: center;\n    overflow-wrap: anywhere;\n    cursor: pointer;\n}\n.wbc-choice input { width: 17px; height: 17px; flex: 0 0 auto; margin: 0; accent-color: var(--accent); }\n.wbc-entry-subpicker {\n    border-top: 1px dashed var(--line);\n    background: #fbfafd;\n    padding: 8px 10px;\n    display: flex;\n    flex-direction: column;\n    gap: 6px;\n}\n.wbc-entry-sublist {\n    display: flex;\n    flex-direction: column;\n    gap: 4px;\n    max-height: 210px;\n    overflow-y: auto;\n}\n.wbc-subchoice {\n    flex: 0 0 auto;\n    display: flex;\n    align-items: center;\n    gap: 7px;\n    padding: 5px 7px;\n    border: 1px solid #ece7f3;\n    border-radius: 6px;\n    background: #fff;\n    font-size: 12.5px;\n    cursor: pointer;\n}\n.wbc-subchoice:has(:checked) { background: #f2ebfc; border-color: #cdbaf0; }\n.wbc-subchoice input { width: 16px; height: 16px; margin: 0; flex: 0 0 auto; accent-color: var(--accent); }\n.wbc-subchoice span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }\n.wbc-choice small, .wbc-error { color: #923249; }\n.wbc-editor-actions { display: flex; justify-content: space-between; gap: 8px; flex-wrap: wrap; }\n.wbc-editor-actions > div { display: flex; margin-inline-start: auto; gap: 8px; }\n.wbc-shared-note { margin: -6px 0 14px; color: var(--muted); font-size: 12px; }\n\n/* Transplant split workspace */\n.wbc-tp-head {\n    flex: 0 0 auto;\n    display: flex;\n    align-items: center;\n    justify-content: space-between;\n    gap: 8px;\n    flex-wrap: wrap;\n}\n.wbc-tp-head-text h1 {\n    margin: 0;\n    font-size: clamp(18px, 2.3vw, 23px);\n    line-height: 1.25;\n}\n.wbc-tp-head-text p {\n    margin: 2px 0 0;\n    font-size: 12px;\n    color: var(--muted);\n}\n.wbc-tp-controls {\n    display: flex;\n    align-items: center;\n    gap: 6px;\n    flex-wrap: wrap;\n}\n.wbc-select {\n    min-height: 34px;\n    padding: 4px 8px;\n    border: 1px solid #dfd8ea;\n    border-radius: 8px;\n    background: #fff;\n    color: var(--ink);\n    font-size: 12.5px;\n    min-width: 0;\n    max-width: 100%;\n}\n.wbc-select:focus { border-color: var(--accent); outline: none; box-shadow: 0 0 0 2px #dacdf2; }\n\n/* Character Adaptation Panel */\n.wbc-adapt-panel {\n    flex: 0 0 auto;\n    padding: 10px 12px;\n    border: 1px solid #dcd0f2;\n    border-radius: 12px;\n    background: #faf7fe;\n    display: flex;\n    flex-direction: column;\n    gap: 8px;\n}\n.wbc-adapt-row {\n    display: grid;\n    grid-template-columns: repeat(3, minmax(0, 1fr));\n    gap: 8px;\n    align-items: end;\n}\n.wbc-adapt-field {\n    display: flex;\n    flex-direction: column;\n    gap: 3px;\n    min-width: 0;\n}\n.wbc-adapt-field label {\n    font-size: 11px;\n    font-weight: 650;\n    color: var(--muted);\n}\n.wbc-adapt-field input, .wbc-adapt-field textarea {\n    width: 100%;\n    min-width: 0;\n    padding: 6px 8px;\n    border: 1px solid #dfd8ea;\n    border-radius: 8px;\n    background: #fff;\n    font-size: 12px;\n    color: var(--ink);\n}\n.wbc-adapt-field textarea {\n    resize: vertical;\n    min-height: 52px;\n    max-height: 110px;\n    line-height: 1.45;\n}\n.wbc-adapt-foot {\n    display: flex;\n    align-items: center;\n    justify-content: space-between;\n    gap: 8px;\n    flex-wrap: wrap;\n    font-size: 11.5px;\n    color: var(--muted);\n}\n.wbc-adapt-check {\n    display: inline-flex;\n    align-items: center;\n    gap: 6px;\n    cursor: pointer;\n    color: var(--ink);\n    font-weight: 600;\n}\n.wbc-adapt-check input {\n    width: 15px;\n    height: 15px;\n    margin: 0;\n    accent-color: var(--accent);\n}\n\n.wbc-split {\n    flex: 1 0 auto;\n    min-height: min(520px, 64vh);\n    min-height: min(520px, 64dvh);\n    display: grid;\n    grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);\n    gap: 12px;\n}\n\n.wbc-pane {\n    min-width: 0;\n    min-height: 360px;\n    max-height: 76vh;\n    max-height: 76dvh;\n    display: flex;\n    flex-direction: column;\n    background: #fff;\n    border: 1px solid var(--line);\n    border-radius: 14px;\n    overflow: hidden;\n    box-shadow: 0 2px 6px #32224808;\n}\n.wbc-pane-source { border-top: 3px solid #5538aa; }\n.wbc-pane-target { border-top: 3px solid #217958; }\n\n.wbc-pane-top {\n    flex: 0 0 auto;\n    padding: 9px 11px;\n    border-bottom: 1px solid var(--line);\n    background: #fcfbfe;\n    display: flex;\n    flex-direction: column;\n    gap: 7px;\n}\n.wbc-pane-title {\n    display: flex;\n    align-items: center;\n    justify-content: space-between;\n    gap: 6px;\n}\n.wbc-pane-badge {\n    display: inline-flex;\n    align-items: center;\n    gap: 5px;\n    padding: 2px 8px;\n    border-radius: 999px;\n    font-size: 11px;\n    font-weight: 700;\n    white-space: nowrap;\n}\n.wbc-pane-source .wbc-pane-badge { background: #eee7fb; color: #4e329d; }\n.wbc-pane-target .wbc-pane-badge { background: #e0f4eb; color: #1c6b4d; }\n.wbc-pane-count { font-size: 11px; color: var(--muted); white-space: nowrap; }\n\n.wbc-pane-book-row {\n    display: flex;\n    align-items: center;\n    gap: 6px;\n}\n.wbc-pane-book-row .wbc-select { flex: 1; width: 100%; font-weight: 600; }\n\n.wbc-pane-search {\n    display: flex;\n    align-items: center;\n    gap: 6px;\n    min-height: 32px;\n    padding: 0 8px;\n    border: 1px solid #e1dbe9;\n    border-radius: 8px;\n    background: #fff;\n    color: var(--quiet);\n}\n.wbc-pane-search:focus-within { border-color: var(--accent); box-shadow: 0 0 0 2px #dacdf2; }\n.wbc-pane-search input {\n    width: 100%;\n    min-width: 0;\n    border: 0;\n    outline: 0;\n    padding: 4px 0;\n    background: transparent;\n    color: var(--ink);\n    font-size: 12px;\n}\n\n.wbc-pane-subbar {\n    display: flex;\n    align-items: center;\n    justify-content: space-between;\n    gap: 6px;\n    flex-wrap: wrap;\n    font-size: 11px;\n    color: var(--muted);\n}\n.wbc-pane-mini-actions {\n    display: flex;\n    align-items: center;\n    gap: 4px;\n    flex-wrap: wrap;\n}\n.wbc-chip-btn {\n    padding: 2px 7px;\n    min-height: 24px;\n    border: 1px solid #e2dce9;\n    border-radius: 6px;\n    background: #fff;\n    color: var(--muted);\n    font-size: 11px;\n    line-height: 1.2;\n}\n.wbc-chip-btn:hover { background: #f3edf9; color: var(--ink); }\n\n.wbc-newbook-row {\n    display: flex;\n    align-items: center;\n    gap: 6px;\n    padding: 6px 8px;\n    border: 1px solid #d9efe4;\n    border-radius: 8px;\n    background: #f4fbf7;\n}\n.wbc-newbook-row input {\n    flex: 1;\n    min-width: 0;\n    min-height: 30px;\n    padding: 4px 8px;\n    border: 1px solid #cde5d8;\n    border-radius: 6px;\n    background: #fff;\n    font-size: 12px;\n}\n\n.wbc-entry-list {\n    flex: 1;\n    min-height: 0;\n    overflow-y: auto;\n    padding: 6px 8px;\n    display: flex;\n    flex-direction: column;\n    gap: 6px;\n}\n\n.wbc-entry-item {\n    border: 1px solid var(--line);\n    border-radius: 9px;\n    background: #fff;\n    transition: border-color .12s, background .12s;\n}\n.wbc-entry-item.is-selected {\n    border-color: #7c5cd6;\n    background: #f4edfe;\n    box-shadow: 0 0 0 1px #7c5cd630;\n}\n.wbc-entry-item.is-fresh {\n    border-color: #82cca8;\n    background: #effaf4;\n}\n.wbc-entry-item.is-disabled {\n    opacity: 0.65;\n}\n\n.wbc-entry-row {\n    display: flex;\n    align-items: center;\n    gap: 7px;\n    padding: 7px 8px;\n    min-height: 44px;\n}\n.wbc-entry-check {\n    width: 18px;\n    height: 18px;\n    flex: 0 0 auto;\n    margin: 0;\n    accent-color: var(--accent);\n    cursor: pointer;\n}\n.wbc-light {\n    width: 8px;\n    height: 8px;\n    flex: 0 0 auto;\n    border-radius: 50%;\n    background: #2f9e44;\n}\n.wbc-light-constant { background: #2b6cb0; }\n.wbc-light-selective { background: #2f9e44; }\n.wbc-light-vectorized { background: #7950f2; }\n\n.wbc-entry-body {\n    flex: 1;\n    min-width: 0;\n    cursor: pointer;\n}\n.wbc-entry-name-line {\n    display: flex;\n    align-items: center;\n    gap: 5px;\n    min-width: 0;\n}\n.wbc-entry-name {\n    font-size: 13px;\n    font-weight: 600;\n    color: var(--ink);\n    overflow: hidden;\n    text-overflow: ellipsis;\n    white-space: nowrap;\n}\n.wbc-entry-meta {\n    font-size: 11px;\n    color: var(--muted);\n    overflow: hidden;\n    text-overflow: ellipsis;\n    white-space: nowrap;\n    margin-top: 1px;\n}\n.wbc-tag {\n    display: inline-block;\n    flex: 0 0 auto;\n    padding: 0 5px;\n    border-radius: 4px;\n    font-size: 10px;\n    font-weight: 700;\n    line-height: 1.5;\n}\n.wbc-tag-new { background: #d6f5e6; color: #1a6648; }\n.wbc-tag-off { background: #eeeaf3; color: #6e657d; }\n\n.wbc-entry-btns {\n    display: flex;\n    align-items: center;\n    gap: 3px;\n    flex: 0 0 auto;\n}\n.wbc-mini-icon-btn {\n    display: inline-grid;\n    place-items: center;\n    width: 26px;\n    height: 26px;\n    padding: 0;\n    border: 1px solid #e5dfee;\n    border-radius: 6px;\n    background: #fff;\n    color: var(--muted);\n    font-size: 12px;\n    line-height: 1;\n}\n.wbc-mini-icon-btn:hover { background: #f2ebfc; color: var(--accent); border-color: #d6c5f2; }\n.wbc-mini-icon-btn.is-send { background: #f2ebfc; color: var(--accent); border-color: #dfd1f6; font-weight: 700; }\n.wbc-mini-icon-btn.is-send:hover { background: var(--accent); color: #fff; }\n.wbc-mini-icon-btn.is-del:hover { background: #fcebef; color: #a02e48; border-color: #f2c4cf; }\n\n.wbc-entry-preview {\n    padding: 7px 10px 9px;\n    border-top: 1px dashed var(--line);\n    background: #faf9fc;\n    font-size: 11.5px;\n    color: var(--muted);\n    border-radius: 0 0 8px 8px;\n}\n.wbc-entry-preview-meta {\n    margin-bottom: 4px;\n    color: #5b526d;\n    word-break: break-all;\n}\n.wbc-entry-preview pre {\n    margin: 0;\n    white-space: pre-wrap;\n    word-break: break-word;\n    font: 11.5px/1.45 ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;\n    color: var(--ink);\n    max-height: 130px;\n    overflow-y: auto;\n}\n\n.wbc-pane-empty {\n    margin: auto;\n    padding: 24px 12px;\n    text-align: center;\n    color: var(--muted);\n    font-size: 12px;\n}\n\n.wbc-tp-bar {\n    flex: 0 0 auto;\n    display: flex;\n    align-items: center;\n    justify-content: space-between;\n    gap: 10px;\n    padding: 9px 12px;\n    border: 1px solid var(--line);\n    border-radius: 12px;\n    background: #fff;\n    box-shadow: 0 -2px 10px #2116370a;\n}\n.wbc-tp-summary {\n    font-size: 12px;\n    color: var(--muted);\n    min-width: 0;\n    overflow: hidden;\n    text-overflow: ellipsis;\n    white-space: nowrap;\n}\n.wbc-tp-summary strong { color: var(--ink); }\n.wbc-tp-warn { color: #8c5a08; font-size: 11px; }\n\n/* AI Review Overlay */\n.wbc-review-overlay {\n    position: absolute;\n    inset: 0;\n    z-index: 6;\n    background: var(--back);\n    display: flex;\n    flex-direction: column;\n    padding: 16px 20px;\n    gap: 12px;\n}\n.wbc-review-head {\n    flex: 0 0 auto;\n    display: flex;\n    align-items: center;\n    justify-content: space-between;\n    gap: 10px;\n}\n.wbc-review-head h2 { margin: 0; font-size: 18px; }\n.wbc-review-head p { margin: 2px 0 0; font-size: 12px; color: var(--muted); }\n.wbc-review-list {\n    flex: 1;\n    min-height: 0;\n    overflow-y: auto;\n    display: flex;\n    flex-direction: column;\n    gap: 10px;\n}\n.wbc-review-card {\n    background: #fff;\n    border: 1px solid var(--line);\n    border-radius: 12px;\n    padding: 12px;\n    display: flex;\n    flex-direction: column;\n    gap: 8px;\n}\n.wbc-review-card-top {\n    display: flex;\n    align-items: center;\n    justify-content: space-between;\n    gap: 8px;\n    font-size: 12px;\n    color: var(--muted);\n}\n.wbc-review-card input, .wbc-review-card textarea {\n    width: 100%;\n    padding: 7px 9px;\n    border: 1px solid #dfd8ea;\n    border-radius: 8px;\n    background: #fff;\n    font-size: 12.5px;\n    color: var(--ink);\n}\n.wbc-review-card textarea {\n    min-height: 96px;\n    resize: vertical;\n    line-height: 1.5;\n}\n.wbc-review-orig {\n    padding: 8px 10px;\n    border-radius: 8px;\n    background: #f7f5fb;\n    font-size: 11.5px;\n    color: var(--muted);\n    white-space: pre-wrap;\n    word-break: break-word;\n    max-height: 110px;\n    overflow-y: auto;\n}\n.wbc-review-actions {\n    flex: 0 0 auto;\n    display: flex;\n    align-items: center;\n    justify-content: flex-end;\n    gap: 8px;\n}\n\n.wbc-toast {\n    position: absolute;\n    top: 64px;\n    left: 50%;\n    transform: translateX(-50%);\n    z-index: 20;\n    display: flex;\n    align-items: center;\n    gap: 7px;\n    width: fit-content;\n    max-width: calc(100% - 24px);\n    padding: 4px 7px 4px 13px;\n    border-radius: 11px;\n    background: #322451ee;\n    color: #fff;\n    box-shadow: 0 6px 24px #32245145;\n}\n.wbc-toast span { overflow-wrap: anywhere; font-size: 13px; }\n.wbc-toast button {\n    padding: 3px 8px;\n    min-width: 35px;\n    min-height: 36px;\n    border: 0;\n    border-radius: 7px;\n    background: transparent;\n    color: #fff;\n    white-space: nowrap;\n}\n.wbc-toast button:hover { background: #ffffff25; }\n\n.wbc-icon {\n    width: 18px;\n    height: 18px;\n    flex: 0 0 auto;\n    position: relative;\n    display: inline-grid;\n    place-items: center;\n}\n.wbc-icon::before, .wbc-icon::after { box-sizing: border-box; display: block; position: absolute; }\n.wbc-icon-books::before, .wbc-icon-books::after {\n    content: \"\";\n    width: 6px;\n    height: 14px;\n    border: 1.5px solid currentColor;\n    border-radius: 2px;\n}\n.wbc-icon-books::before { transform: translateX(-4px); }\n.wbc-icon-books::after { transform: translateX(4px) rotate(-15deg); }\n.wbc-icon-book::before { content: \"\"; width: 12px; height: 14px; border: 1.5px solid currentColor; border-inline-start-width: 3px; border-radius: 2px; }\n.wbc-icon-stack::before { content: \"\"; width: 12px; height: 9px; margin: -4px 0 0 -3px; border: 1.5px solid currentColor; border-radius: 2px; }\n.wbc-icon-stack::after { content: \"\"; width: 12px; height: 9px; margin: 3px 0 0 3px; border-inline-end: 1.5px solid currentColor; border-bottom: 1.5px solid currentColor; border-radius: 2px; }\n.wbc-icon-grid::before { content: \"\"; width: 5px; height: 5px; background: currentColor; border-radius: 1px; transform: translate(-4px, -4px); box-shadow: 8px 0, 0 8px, 8px 8px; }\n.wbc-icon-search::before { content: \"\"; width: 10px; height: 10px; border: 1.5px solid currentColor; border-radius: 50%; transform: translate(-2px, -2px); }\n.wbc-icon-search::after { content: \"\"; width: 6px; height: 1.5px; background: currentColor; transform: translate(4px, 4px) rotate(45deg); }\n.wbc-icon-edit::before { content: \"\"; width: 13px; height: 5px; border: 1.5px solid currentColor; border-radius: 2px; transform: rotate(-45deg); }\n.wbc-icon-plus::before { content: \"+\"; font-size: 21px; line-height: 1; font-weight: 400; }\n.wbc-icon-power::before { content: \"⏻\"; font: 16px/1 system-ui, sans-serif; }\n.wbc-icon-transfer::before { content: \"⇄\"; font: 16px/1 system-ui, sans-serif; font-weight: 600; }\n\n@media (max-width: 700px) {\n    .wbc-dialog {\n        width: calc(100vw - 10px);\n        height: calc(100vh - 14px);\n        height: calc(100dvh - 14px);\n        max-height: calc(100dvh - 14px);\n        border-radius: 15px;\n    }\n    .wbc-top { min-height: 48px; padding: 5px 12px; }\n    .wbc-brand { font-size: 15px; }\n    .wbc-brand > .wbc-icon { width: 28px; height: 28px; }\n    .wbc-layout { display: flex; flex-direction: column; }\n    .wbc-sidebar {\n        flex: 0 0 auto;\n        padding: 6px 8px;\n        border-inline-end: 0;\n        border-bottom: 1px solid var(--line);\n        gap: 0;\n        overflow: visible;\n    }\n    .wbc-nav { grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 5px; }\n    .wbc-nav-item {\n        padding: 5px 6px;\n        min-height: 36px;\n        gap: 5px;\n        font-size: 12.5px;\n        justify-content: center;\n    }\n    .wbc-nav-item b { display: none; }\n    .wbc-sidebar-note { display: none; }\n    .wbc-main { padding: 14px 12px 24px; }\n    .wbc-main.wbc-main-transplant { padding: 8px 7px 8px; gap: 7px; }\n    .wbc-tp-head-text p { display: none; }\n    .wbc-tp-head-text h1 { font-size: 16px; }\n    .wbc-tp-controls { gap: 4px; }\n    .wbc-select { min-height: 30px; padding: 3px 6px; font-size: 11.5px; }\n    .wbc-adapt-panel { padding: 8px; gap: 6px; }\n    .wbc-adapt-row { grid-template-columns: 1fr 1fr; gap: 6px; }\n    .wbc-adapt-row .wbc-adapt-field:first-child { grid-column: 1 / -1; }\n    .wbc-split { gap: 6px; min-height: 66dvh; }\n    .wbc-pane { min-height: 64dvh; max-height: 76dvh; }\n    .wbc-pane { border-radius: 11px; }\n    .wbc-pane-top { padding: 6px 6px; gap: 5px; }\n    .wbc-pane-badge { padding: 1px 6px; font-size: 10px; }\n    .wbc-pane-search { min-height: 28px; padding: 0 6px; }\n    .wbc-pane-search input { font-size: 11.5px; }\n    .wbc-entry-list { padding: 4px; gap: 5px; }\n    .wbc-entry-row { padding: 6px 5px; gap: 5px; min-height: 40px; }\n    .wbc-entry-check { width: 18px; height: 18px; }\n    .wbc-entry-name { font-size: 12px; }\n    .wbc-entry-meta { font-size: 10px; }\n    .wbc-mini-icon-btn { width: 22px; height: 22px; font-size: 11px; }\n    .wbc-tp-bar { padding: 7px 9px; gap: 6px; }\n    .wbc-tp-bar .wbc-button { min-height: 36px; padding: 5px 10px; font-size: 12px; }\n    .wbc-review-overlay { padding: 10px 10px; }\n    .wbc-toolbar { margin-top: 14px; }\n    .wbc-card-actions .wbc-button { min-height: 42px; }\n    .wbc-search input, .wbc-field input { font-size: 16px !important; }\n}\n@media (max-width: 430px) {\n    .wbc-heading { flex-wrap: wrap; }\n    .wbc-heading p { font-size: 13px; }\n    .wbc-cards { grid-template-columns: 1fr; }\n    .wbc-overview { gap: 5px; }\n    .wbc-search { min-width: 0; }\n}\n\n/* Native #WorldInfo Embedded Mode Overrides */\n.wbc-embed-shell {\n    width: 100%;\n    border: 1px solid #d8d0e5;\n    border-radius: 14px;\n    background: var(--back);\n    overflow: hidden;\n    display: flex;\n    flex-direction: column;\n    min-height: 540px;\n    max-height: 78vh;\n    max-height: 78dvh;\n}\n.wbc-embed-shell.is-fullscreen {\n    position: fixed;\n    inset: 10px;\n    z-index: 2147483645;\n    width: auto;\n    height: auto;\n    min-height: 0;\n    max-height: none;\n    border-radius: 18px;\n    box-shadow: 0 20px 80px #1b122f75;\n}\n.wbc-embed-bar {\n    display: flex;\n    align-items: center;\n    gap: 6px;\n    padding: 8px 10px;\n    background: #fff;\n    border: 1px solid #dfd8ea;\n    border-radius: 12px;\n    margin-bottom: 10px;\n    flex-wrap: wrap;\n}\n.wbc-embed-tab {\n    display: inline-flex;\n    align-items: center;\n    gap: 5px;\n    min-height: 34px;\n    padding: 5px 11px;\n    border: 1px solid transparent;\n    border-radius: 8px;\n    background: transparent;\n    color: #5e5770;\n    font-size: 13px;\n    font-weight: 600;\n    cursor: pointer;\n}\n.wbc-embed-tab:hover { background: #f6f2fc; color: #201b31; }\n.wbc-embed-tab.is-active {\n    background: #efe7fc;\n    border-color: #dfd0f7;\n    color: #4e329d;\n}\n.wbc-embed-tab b {\n    padding: 0 5px;\n    font-size: 11px;\n    border-radius: 5px;\n    background: #e9e2f5;\n}\n.wbc-embed-fs-btn {\n    margin-inline-start: auto;\n    display: inline-flex;\n    align-items: center;\n    gap: 4px;\n    min-height: 32px;\n    padding: 4px 10px;\n    border: 1px solid #dfd8ea;\n    border-radius: 8px;\n    background: #faf8fc;\n    color: #4b435c;\n    font-size: 12px;\n    font-weight: 600;\n    cursor: pointer;\n}\n.wbc-embed-fs-btn:hover { background: #f1e9fc; color: #4e329d; }\n.wbc-embed-shell .wbc-sidebar { display: none; }\n.wbc-embed-shell .wbc-layout { display: flex; flex-direction: column; flex: 1; min-height: 0; }\n.wbc-embed-shell .wbc-top { min-height: 46px; padding: 6px 14px; }\n@media (max-width: 700px) {\n    .wbc-embed-shell { min-height: 62dvh; max-height: 82dvh; border-radius: 12px; }\n    .wbc-embed-shell.is-fullscreen { inset: 6px; border-radius: 14px; }\n    .wbc-embed-bar { padding: 6px; gap: 4px; }\n    .wbc-embed-tab { padding: 4px 8px; font-size: 12px; min-height: 32px; }\n    .wbc-embed-tab b { display: none; }\n}\n";

  // Extension bootstrap
  function bootNativeExtension() {
    if (!window.SillyTavern?.getContext) return;
    const host = createNativeStHost(window);
    const tryMount = () => {
      if (mountIntoWorldInfo(window, host, style_default)) return true;
      return false;
    };
    if (tryMount()) return;
    const obs = new MutationObserver(() => {
      if (tryMount()) obs.disconnect();
    });
    obs.observe(document.body, { childList: true, subtree: true });
    setTimeout(() => obs.disconnect(), 30000);
  }

  if (typeof window.jQuery === "function") {
    window.jQuery(() => {
      const ctx = window.SillyTavern?.getContext?.();
      const readyEvt = ctx?.eventTypes?.APP_READY;
      if (readyEvt && ctx?.eventSource) {
        ctx.eventSource.on(readyEvt, bootNativeExtension);
      }
      bootNativeExtension();
    });
  } else {
    window.addEventListener("DOMContentLoaded", bootNativeExtension, { once: true });
  }
})();
