import { evaluateCellFormula } from "../canvas/cardTable.js";

const CHART_COLORS = ["#6366f1", "#38bdf8", "#34d399", "#f59e0b", "#f43f5e", "#a855f7"];

export class ChatUiRenderer {
  constructor({ onSendMessage, onRunAction, onSaveSessions, renderMarkdown } = {}) {
    this.onSendMessage = onSendMessage || (() => {});
    this.onRunAction = onRunAction || (async () => {});
    this.onSaveSessions = onSaveSessions || (() => {});
    this.renderMarkdown = renderMarkdown || (txt => this._escapeHtml(txt).replace(/\n/g, "<br>"));
  }

  renderList(components) {
    if (!Array.isArray(components) || !components.length) return null;
    const container = document.createElement("div");
    container.className = "ai-ui-stack";
    components.slice(0, 3).forEach(comp => {
      const el = this.renderComponent(comp);
      if (el) container.appendChild(el);
    });
    return container.childElementCount > 0 ? container : null;
  }

  renderComponent(comp) {
    if (!comp || typeof comp !== "object") return null;
    switch (comp.type) {
      case "todo": return this._renderTodo(comp);
      case "choices": return this._renderChoices(comp);
      case "suggestions": return this._renderSuggestions(comp);
      case "table": return this._renderTable(comp);
      case "comparison": return this._renderComparison(comp);
      case "accordion": return this._renderAccordion(comp);
      case "tabs": return this._renderTabs(comp);
      case "timeline": return this._renderTimeline(comp);
      case "progress": return this._renderProgress(comp);
      case "callout": return this._renderCallout(comp);
      case "chart": return this._renderChart(comp);
      case "quiz": return this._renderQuiz(comp);
      case "code": return this._renderCode(comp);
      case "links": return this._renderLinks(comp);
      case "buttons": return this._renderButtons(comp);
      default: return null;
    }
  }

  _escapeHtml(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  _renderTodo(comp) {
    const items = Array.isArray(comp.items) ? comp.items : [];
    if (!items.length) return null;
    const card = document.createElement("div");
    card.className = "ai-chat-checklist-card";

    const head = document.createElement("div");
    head.className = "ai-chat-checklist-head";
    const title = document.createElement("strong");
    title.className = "ai-chat-checklist-title";
    title.textContent = comp.title || "Lista de tarefas";
    const count = document.createElement("span");
    count.className = "ai-chat-checklist-count";
    head.append(title, count);

    const bar = document.createElement("div");
    bar.className = "ai-chat-checklist-bar";
    const fill = document.createElement("div");
    fill.className = "ai-chat-checklist-bar-fill";
    bar.appendChild(fill);

    const list = document.createElement("ul");
    list.className = "ai-chat-checklist-list";

    const sync = () => {
      const done = items.filter(it => it.checked).length;
      count.textContent = `${done}/${items.length}`;
      fill.style.width = `${Math.round((done / items.length) * 100)}%`;
      card.classList.toggle("is-all-done", done === items.length);
    };

    items.forEach(item => {
      const li = document.createElement("li");
      li.className = `ai-chat-checklist-item${item.checked ? " is-done" : ""}`;
      const label = document.createElement("label");
      label.className = "ai-chat-checklist-row";
      const input = document.createElement("input");
      input.type = "checkbox";
      input.className = "ai-chat-checklist-input";
      input.checked = Boolean(item.checked);
      const box = document.createElement("span");
      box.className = "ai-chat-checklist-box";
      box.innerHTML = `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polyline points="3.5 8.5 6.8 11.8 12.8 4.8"/></svg>`;
      const copy = document.createElement("span");
      copy.className = "ai-chat-checklist-copy";
      const textEl = document.createElement("span");
      textEl.className = "ai-chat-checklist-text";
      textEl.textContent = String(item.text || "");
      copy.appendChild(textEl);
      if (item.note) {
        const noteEl = document.createElement("small");
        noteEl.className = "ai-chat-checklist-detail";
        noteEl.textContent = String(item.note);
        copy.appendChild(noteEl);
      }
      input.addEventListener("change", () => {
        item.checked = input.checked;
        li.classList.toggle("is-done", item.checked);
        sync();
        this.onSaveSessions();
      });
      label.append(input, box, copy);
      li.appendChild(label);
      list.appendChild(li);
    });

    sync();
    card.append(head, bar, list);
    return card;
  }

  _renderChoices(comp) {
    const options = Array.isArray(comp.options) ? comp.options : [];
    if (!options.length) return null;
    const card = document.createElement("div");
    card.className = "ai-ui-card";
    if (comp.prompt) {
      const p = document.createElement("div");
      p.className = "ai-ui-title";
      p.textContent = comp.prompt;
      card.appendChild(p);
    }

    const selected = new Set();
    const list = document.createElement("div");
    list.className = "ai-ui-choices";

    options.forEach(opt => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "ai-ui-choice-btn";
      const label = String(opt.label || opt.value || "");
      btn.innerHTML = `<span class="ai-ui-choice-head"><strong>${this._escapeHtml(label)}</strong>${opt.badge ? `<span class="ai-ui-badge">${this._escapeHtml(opt.badge)}</span>` : ""}</span>${opt.description ? `<small>${this._escapeHtml(opt.description)}</small>` : ""}`;
      btn.addEventListener("click", () => {
        if (comp.multiSelect) {
          if (selected.has(label)) { selected.delete(label); btn.classList.remove("is-selected"); }
          else { selected.add(label); btn.classList.add("is-selected"); }
        } else {
          this.onSendMessage(label);
        }
      });
      list.appendChild(btn);
    });
    card.appendChild(list);

    if (comp.multiSelect) {
      const sendBtn = document.createElement("button");
      sendBtn.type = "button";
      sendBtn.className = "ai-ui-primary-btn";
      sendBtn.textContent = "Confirmar seleção";
      sendBtn.addEventListener("click", () => {
        if (selected.size > 0) this.onSendMessage([...selected].join(", "));
      });
      card.appendChild(sendBtn);
    }
    return card;
  }

  _renderSuggestions(comp) {
    const items = Array.isArray(comp.items) ? comp.items.filter(Boolean).slice(0, 3) : [];
    if (!items.length) return null;
    const wrap = document.createElement("div");
    wrap.className = "ai-ui-suggestions";
    items.forEach(text => {
      const chip = document.createElement("button");
      chip.type = "button";
      chip.className = "ai-ui-suggestion-chip";
      chip.textContent = String(text);
      chip.addEventListener("click", () => this.onSendMessage(String(text)));
      wrap.appendChild(chip);
    });
    return wrap;
  }

  _renderTable(comp) {
    const headers = Array.isArray(comp.headers) ? comp.headers : [];
    const rawRows = Array.isArray(comp.rows) ? comp.rows : [];
    if (!headers.length && !rawRows.length) return null;

    const card = document.createElement("div");
    card.className = "ai-ui-card ai-ui-table-card";
    if (comp.title) {
      const title = document.createElement("div");
      title.className = "ai-ui-title";
      title.textContent = comp.title;
      card.appendChild(title);
    }

    const matrix = [headers, ...rawRows].map(r => (Array.isArray(r) ? r.map(c => String(c ?? "")) : [String(r ?? "")]));
    let sortCol = -1;
    let sortAsc = true;
    const rowsState = rawRows.map((row, idx) => ({
      cells: (Array.isArray(row) ? row : [row]).map((cell, cIdx) => {
        const s = String(cell ?? "");
        return s.startsWith("=") ? evaluateCellFormula(s, matrix, idx + 1, cIdx) : s;
      })
    }));

    const scroll = document.createElement("div");
    scroll.className = "ai-ui-table-scroll";
    const table = document.createElement("table");
    table.className = "ai-ui-table";

    const renderBody = () => {
      table.innerHTML = "";
      if (headers.length) {
        const thead = document.createElement("thead");
        const tr = document.createElement("tr");
        headers.forEach((h, idx) => {
          const th = document.createElement("th");
          th.textContent = String(h) + (sortCol === idx ? (sortAsc ? " ↑" : " ↓") : "");
          if (comp.sortable !== false) {
            th.classList.add("is-sortable");
            th.addEventListener("click", () => {
              if (sortCol === idx) sortAsc = !sortAsc;
              else { sortCol = idx; sortAsc = true; }
              rowsState.sort((a, b) => {
                const va = a.cells[idx] ?? "";
                const vb = b.cells[idx] ?? "";
                const na = Number(String(va).replace(",", "."));
                const nb = Number(String(vb).replace(",", "."));
                if (!Number.isNaN(na) && !Number.isNaN(nb)) return sortAsc ? na - nb : nb - na;
                return sortAsc ? String(va).localeCompare(String(vb)) : String(vb).localeCompare(String(va));
              });
              renderBody();
            });
          }
          tr.appendChild(th);
        });
        thead.appendChild(tr);
        table.appendChild(thead);
      }
      const tbody = document.createElement("tbody");
      rowsState.forEach(r => {
        const tr = document.createElement("tr");
        r.cells.forEach(val => {
          const td = document.createElement("td");
          td.textContent = String(val ?? "");
          tr.appendChild(td);
        });
        tbody.appendChild(tr);
      });
      table.appendChild(tbody);
    };

    renderBody();
    scroll.appendChild(table);
    card.appendChild(scroll);
    return card;
  }

  _renderComparison(comp) {
    const items = Array.isArray(comp.items) ? comp.items.slice(0, 4) : [];
    if (!items.length) return null;
    const grid = document.createElement("div");
    grid.className = "ai-ui-comparison";
    items.forEach(item => {
      const col = document.createElement("div");
      col.className = "ai-ui-comp-col";
      const head = document.createElement("div");
      head.className = "ai-ui-comp-head";
      head.innerHTML = `<strong>${this._escapeHtml(item.name || "")}</strong>${item.badge ? `<span class="ai-ui-badge">${this._escapeHtml(item.badge)}</span>` : ""}`;
      col.appendChild(head);
      const attrs = item.attributes && typeof item.attributes === "object" ? Object.entries(item.attributes) : [];
      attrs.forEach(([k, v]) => {
        const row = document.createElement("div");
        row.className = "ai-ui-comp-row";
        row.innerHTML = `<span class="ai-ui-comp-key">${this._escapeHtml(k)}</span><span class="ai-ui-comp-val">${this._escapeHtml(v)}</span>`;
        col.appendChild(row);
      });
      grid.appendChild(col);
    });
    return grid;
  }

  _renderAccordion(comp) {
    const sections = Array.isArray(comp.sections) ? comp.sections : [];
    if (!sections.length) return null;
    const wrap = document.createElement("div");
    wrap.className = "ai-ui-accordion";
    sections.forEach((sec, idx) => {
      const det = document.createElement("details");
      det.className = "ai-ui-acc-item";
      if (idx === 0) det.open = true;
      const sum = document.createElement("summary");
      sum.textContent = String(sec.title || `Seção ${idx + 1}`);
      const body = document.createElement("div");
      body.className = "ai-ui-acc-body";
      body.innerHTML = this.renderMarkdown(String(sec.body || ""));
      det.append(sum, body);
      wrap.appendChild(det);
    });
    return wrap;
  }

  _renderTabs(comp) {
    const tabs = Array.isArray(comp.tabs) ? comp.tabs : [];
    if (!tabs.length) return null;
    const card = document.createElement("div");
    card.className = "ai-ui-card";
    const bar = document.createElement("div");
    bar.className = "ai-ui-tabs-bar";
    const body = document.createElement("div");
    body.className = "ai-ui-tabs-body";

    const selectTab = idx => {
      bar.querySelectorAll("button").forEach((b, i) => b.classList.toggle("is-active", i === idx));
      body.innerHTML = this.renderMarkdown(String(tabs[idx]?.body || ""));
    };

    tabs.forEach((tab, idx) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "ai-ui-tab-btn";
      btn.textContent = String(tab.label || `Aba ${idx + 1}`);
      btn.addEventListener("click", () => selectTab(idx));
      bar.appendChild(btn);
    });

    card.append(bar, body);
    selectTab(0);
    return card;
  }

  _renderTimeline(comp) {
    const items = Array.isArray(comp.items) ? comp.items : [];
    if (!items.length) return null;
    const card = document.createElement("div");
    card.className = "ai-ui-card ai-ui-timeline";
    items.forEach(item => {
      const status = ["done", "current", "next"].includes(item.status) ? item.status : "next";
      const row = document.createElement("div");
      row.className = `ai-ui-tl-item status-${status}`;
      row.innerHTML = `<span class="ai-ui-tl-dot"></span><div class="ai-ui-tl-copy">${item.date ? `<span class="ai-ui-tl-date">${this._escapeHtml(item.date)}</span>` : ""}<strong>${this._escapeHtml(item.title || "")}</strong>${item.detail ? `<small>${this._escapeHtml(item.detail)}</small>` : ""}</div>`;
      card.appendChild(row);
    });
    return card;
  }

  _renderProgress(comp) {
    const max = Math.max(1, Number(comp.max) || 100);
    const val = Math.max(0, Math.min(max, Number(comp.value) || 0));
    const pct = Math.round((val / max) * 100);
    const card = document.createElement("div");
    card.className = "ai-ui-card ai-ui-progress";
    card.innerHTML = `<div class="ai-ui-progress-head"><span>${this._escapeHtml(comp.label || "Progresso")}</span><strong>${val}/${max} (${pct}%)</strong></div><div class="ai-chat-checklist-bar"><div class="ai-chat-checklist-bar-fill" style="width:${pct}%"></div></div>`;
    return card;
  }

  _renderCallout(comp) {
    const tone = ["info", "success", "warning", "danger"].includes(comp.tone) ? comp.tone : "info";
    const el = document.createElement("div");
    el.className = `ai-ui-callout tone-${tone}`;
    el.innerHTML = this.renderMarkdown(String(comp.text || ""));
    return el;
  }

  _renderChart(comp) {
    const labels = Array.isArray(comp.labels) ? comp.labels : [];
    const series = Array.isArray(comp.series) ? comp.series : [];
    if (!labels.length || !series.length) return null;

    const card = document.createElement("div");
    card.className = "ai-ui-card ai-ui-chart";
    if (comp.title) {
      const t = document.createElement("div");
      t.className = "ai-ui-title";
      t.textContent = comp.title;
      card.appendChild(t);
    }

    const style = comp.style === "pie" || comp.style === "line" ? comp.style : "bar";
    const firstVals = (series[0]?.values || []).map(v => Number(v) || 0);
    const maxVal = Math.max(1, ...series.flatMap(s => (s.values || []).map(v => Number(v) || 0)));

    if (style === "pie") {
      const total = firstVals.reduce((a, b) => a + Math.max(0, b), 0) || 1;
      let acc = 0;
      const paths = firstVals.map((v, idx) => {
        const frac = Math.max(0, v) / total;
        const a0 = acc * Math.PI * 2 - Math.PI / 2;
        acc += frac;
        const a1 = acc * Math.PI * 2 - Math.PI / 2;
        const x0 = 60 + 48 * Math.cos(a0);
        const y0 = 60 + 48 * Math.sin(a0);
        const x1 = 60 + 48 * Math.cos(a1);
        const y1 = 60 + 48 * Math.sin(a1);
        const large = frac > 0.5 ? 1 : 0;
        const col = CHART_COLORS[idx % CHART_COLORS.length];
        return `<path d="M60,60 L${x0.toFixed(1)},${y0.toFixed(1)} A48,48 0 ${large},1 ${x1.toFixed(1)},${y1.toFixed(1)} Z" fill="${col}" />`;
      }).join("");
      const legend = labels.map((lb, idx) => `<span class="ai-ui-chart-leg"><i style="background:${CHART_COLORS[idx % CHART_COLORS.length]}"></i>${this._escapeHtml(lb)} (${firstVals[idx] ?? 0})</span>`).join("");
      card.insertAdjacentHTML("beforeend", `<div class="ai-ui-pie-wrap"><svg viewBox="0 0 120 120" width="120" height="120">${paths}</svg><div class="ai-ui-chart-legend">${legend}</div></div>`);
      return card;
    }

    const w = 320;
    const h = 150;
    const padL = 28;
    const padB = 26;
    const plotW = w - padL - 10;
    const plotH = h - padB - 14;
    let svgInner = `<line x1="${padL}" y1="${14 + plotH}" x2="${w - 10}" y2="${14 + plotH}" stroke="rgba(255,255,255,0.16)" />`;

    if (style === "line") {
      series.forEach((s, sIdx) => {
        const col = CHART_COLORS[sIdx % CHART_COLORS.length];
        const pts = (s.values || []).map((v, i) => {
          const x = padL + (labels.length > 1 ? (i / (labels.length - 1)) * plotW : plotW / 2);
          const y = 14 + plotH - ((Number(v) || 0) / maxVal) * plotH;
          return `${x.toFixed(1)},${y.toFixed(1)}`;
        });
        svgInner += `<polyline fill="none" stroke="${col}" stroke-width="2.4" points="${pts.join(" ")}" />`;
      });
    } else {
      const groupW = plotW / Math.max(1, labels.length);
      const barW = Math.max(8, (groupW * 0.72) / Math.max(1, series.length));
      labels.forEach((_, i) => {
        series.forEach((s, sIdx) => {
          const v = Number(s.values?.[i]) || 0;
          const bh = (v / maxVal) * plotH;
          const x = padL + i * groupW + groupW * 0.14 + sIdx * barW;
          const y = 14 + plotH - bh;
          svgInner += `<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${(barW - 2).toFixed(1)}" height="${bh.toFixed(1)}" rx="3" fill="${CHART_COLORS[sIdx % CHART_COLORS.length]}" />`;
        });
      });
    }

    labels.forEach((lb, i) => {
      const x = padL + (i + 0.5) * (plotW / Math.max(1, labels.length));
      svgInner += `<text x="${x.toFixed(1)}" y="${h - 7}" text-anchor="middle" fill="currentColor" opacity="0.65" font-size="9.5">${this._escapeHtml(String(lb).slice(0, 10))}</text>`;
    });

    card.insertAdjacentHTML("beforeend", `<svg class="ai-ui-chart-svg" viewBox="0 0 ${w} ${h}">${svgInner}</svg>`);
    return card;
  }

  _renderQuiz(comp) {
    const questions = Array.isArray(comp.questions) ? comp.questions : [];
    if (!questions.length) return null;
    const card = document.createElement("div");
    card.className = "ai-ui-card ai-ui-quiz";

    questions.forEach((q, qIdx) => {
      const box = document.createElement("div");
      box.className = "ai-ui-quiz-q";
      const prompt = document.createElement("strong");
      prompt.textContent = `${qIdx + 1}. ${q.prompt || ""}`;
      box.appendChild(prompt);

      if (comp.mode === "flashcards") {
        const ans = document.createElement("div");
        ans.className = "ai-ui-flash-answer";
        ans.hidden = true;
        ans.textContent = q.options?.[q.answer] || q.explanation || "";
        const flipBtn = document.createElement("button");
        flipBtn.type = "button";
        flipBtn.className = "ai-ui-suggestion-chip";
        flipBtn.textContent = "Mostrar resposta";
        flipBtn.addEventListener("click", () => {
          ans.hidden = !ans.hidden;
          flipBtn.textContent = ans.hidden ? "Mostrar resposta" : "Ocultar resposta";
        });
        box.append(flipBtn, ans);
      } else {
        const feedback = document.createElement("small");
        feedback.className = "ai-ui-quiz-feedback";
        const optsWrap = document.createElement("div");
        optsWrap.className = "ai-ui-quiz-opts";
        (q.options || []).forEach((opt, oIdx) => {
          const btn = document.createElement("button");
          btn.type = "button";
          btn.className = "ai-ui-choice-btn";
          btn.textContent = String(opt);
          btn.addEventListener("click", () => {
            const correct = oIdx === Number(q.answer);
            optsWrap.querySelectorAll("button").forEach(b => b.classList.remove("is-correct", "is-wrong"));
            btn.classList.add(correct ? "is-correct" : "is-wrong");
            feedback.textContent = (correct ? "Correto! " : "Incorreto. ") + (q.explanation || "");
          });
          optsWrap.appendChild(btn);
        });
        box.append(optsWrap, feedback);
      }
      card.appendChild(box);
    });
    return card;
  }

  _renderCode(comp) {
    const card = document.createElement("div");
    card.className = "ai-ui-code-card";
    const head = document.createElement("div");
    head.className = "ai-ui-code-head";
    const lang = document.createElement("span");
    lang.textContent = String(comp.language || "code");
    const copyBtn = document.createElement("button");
    copyBtn.type = "button";
    copyBtn.className = "ai-ui-code-copy";
    copyBtn.textContent = "Copiar";
    copyBtn.addEventListener("click", async () => {
      try {
        await navigator.clipboard.writeText(String(comp.code || ""));
        copyBtn.textContent = "Copiado ✓";
        setTimeout(() => { copyBtn.textContent = "Copiar"; }, 1400);
      } catch (_) {}
    });
    head.append(lang, copyBtn);
    const pre = document.createElement("pre");
    const code = document.createElement("code");
    code.textContent = String(comp.code || "");
    pre.appendChild(code);
    card.append(head, pre);
    return card;
  }

  _renderLinks(comp) {
    const items = Array.isArray(comp.items) ? comp.items : [];
    if (!items.length) return null;
    const wrap = document.createElement("div");
    wrap.className = "ai-ui-links";
    items.forEach(item => {
      if (!item?.url) return;
      const a = document.createElement("a");
      a.className = "ai-ui-link-card";
      a.href = String(item.url);
      a.target = "_blank";
      a.rel = "noopener noreferrer";
      a.innerHTML = `<strong>${this._escapeHtml(item.title || item.url)}</strong>${item.snippet ? `<small>${this._escapeHtml(item.snippet)}</small>` : ""}`;
      wrap.appendChild(a);
    });
    return wrap;
  }

  _renderButtons(comp) {
    const items = Array.isArray(comp.items) ? comp.items : [];
    if (!items.length) return null;
    const wrap = document.createElement("div");
    wrap.className = "ai-ui-buttons";
    items.forEach(item => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "ai-ui-action-btn";
      btn.textContent = String(item.label || "Executar");
      btn.addEventListener("click", async () => {
        if (!item.action) return;
        btn.disabled = true;
        const prev = btn.textContent;
        btn.textContent = "Executando...";
        try {
          await this.onRunAction(item.action);
          btn.textContent = `${prev} ✓`;
        } catch (_) {
          btn.textContent = prev;
          btn.disabled = false;
        }
      });
      wrap.appendChild(btn);
    });
    return wrap;
  }
}
