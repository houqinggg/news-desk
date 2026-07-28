/* ========================================================
   新闻热点创作工作台 · 核心逻辑
   ======================================================== */

/* ===== 工具函数 ===== */
const $ = (s, p = document) => p.querySelector(s);
const $$ = (s, p = document) => [...p.querySelectorAll(s)];
const todayKey = () => new Date().toISOString().slice(0, 10);
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const fmt = (n) => {
  if (n >= 100000000) return (n / 100000000).toFixed(1).replace(/\.0$/, "") + "亿";
  if (n >= 10000) return (n / 10000).toFixed(1).replace(/\.0$/, "") + "万";
  return String(n);
};

function toast(msg, ms = 2000) {
  const t = $(".toast");
  t.textContent = msg;
  t.classList.add("show");
  clearTimeout(toast._t);
  toast._t = setTimeout(() => t.classList.remove("show"), ms);
}

/* ===== 存储层（独立命名空间，与情感版隔离） ===== */
const Store = {
  get(key, def) {
    try {
      const v = localStorage.getItem("news_" + key);
      return v ? JSON.parse(v) : def;
    } catch { return def; }
  },
  set(key, val) {
    try { localStorage.setItem("news_" + key, JSON.stringify(val)); } catch {}
  },
  del(key) { localStorage.removeItem("news_" + key); }
};

/* ===== 默认每日任务（新闻博主日常） ===== */
const DEFAULT_TODOS = [
  { text: "浏览早间新闻简报，记录3条热点", done: false, preset: true },
  { text: "查看头条/抖音/微博热搜榜变化", done: false, preset: true },
  { text: "完成1篇热点选题创作", done: false, preset: true },
  { text: "回复评论区高赞留言，引导互动", done: false, preset: true },
  { text: "复盘昨日作品数据，记录优化点", done: false, preset: true }
];

/* ========================================================
   1. 每日计划模块
   ======================================================== */
const Plan = {
  init() {
    this.render();
    $("#todoAddBtn").addEventListener("click", () => this.add());
    $("#todoInput").addEventListener("keydown", (e) => {
      if (e.key === "Enter") this.add();
    });
  },
  data() {
    let days = Store.get("todos", {});
    const k = todayKey();
    if (!days[k]) {
      days[k] = DEFAULT_TODOS.map((t) => ({ ...t, id: uid() }));
      Store.set("todos", days);
    }
    return days;
  },
  save(days) { Store.set("todos", days); },

  render() {
    const days = this.data();
    const list = days[todayKey()];
    const wrap = $("#todoList");
    wrap.innerHTML = "";

    if (!list.length) {
      wrap.innerHTML = `<div class="empty"><span class="em">📋</span>今天还没有任务，添加一个开始吧</div>`;
    }

    list.forEach((t) => {
      const li = document.createElement("div");
      li.className = "todo-item" + (t.done ? " done" : "");
      li.innerHTML = `
        <div class="checkbox" data-id="${t.id}">✓</div>
        <div class="todo-body">
          <div class="todo-text">${this.esc(t.text)}</div>
          <div class="todo-meta">${t.preset ? "预置任务 · " : ""}${t.done ? "已完成 ✓" : "待完成"}</div>
        </div>
        <button class="todo-del" data-del="${t.id}">✕</button>
      `;
      wrap.appendChild(li);
    });

    const done = list.filter((t) => t.done).length;
    const total = list.length;
    const pct = total ? done / total : 0;
    const C = 2 * Math.PI * 38;
    $("#ringFg").setAttribute("stroke-dasharray", C);
    $("#ringFg").setAttribute("stroke-dashoffset", C * (1 - pct));
    $("#ringNum").textContent = total ? Math.round(pct * 100) + "%" : "0%";
    $("#progressDone").textContent = done;
    $("#progressTotal").textContent = total;

    $$(".checkbox", wrap).forEach((c) =>
      c.addEventListener("click", () => this.toggle(c.dataset.id))
    );
    $$("[data-del]", wrap).forEach((b) =>
      b.addEventListener("click", () => this.del(b.dataset.del))
    );
  },

  add() {
    const input = $("#todoInput");
    const text = input.value.trim();
    if (!text) return toast("请输入任务内容");
    const days = this.data();
    days[todayKey()].push({ id: uid(), text, done: false, preset: false });
    this.save(days);
    input.value = "";
    this.render();
    toast("已添加任务 ✓");
  },

  toggle(id) {
    const days = this.data();
    const t = days[todayKey()].find((x) => x.id === id);
    if (t) {
      t.done = !t.done;
      this.save(days);
      this.render();
      if (t.done) toast("完成打卡！🎉");
    }
  },

  del(id) {
    const days = this.data();
    days[todayKey()] = days[todayKey()].filter((x) => x.id !== id);
    this.save(days);
    this.render();
    toast("已删除");
  },

  esc(s) {
    const d = document.createElement("div");
    d.textContent = s;
    return d.innerHTML;
  }
};

/* ========================================================
   2 & 3. 采集引擎（新闻热点版）
   ======================================================== */
const Collector = {
  lastCollect: 0,
  running: false,

  async init(autoRun = true) {
    this.lastCollect = Store.get("lastCollect", 0);
    if (autoRun) {
      const now = Date.now();
      const need = this.shouldRun(now);
      if (need) this.runAll(false);
    }
  },

  shouldRun(now) {
    const last = this.lastCollect;
    if (!last) return true;
    const d = new Date(now);
    const today9 = new Date(d.getFullYear(), d.getMonth(), d.getDate(), 9, 0, 0).getTime();
    return now >= today9 && last < today9;
  },

  async runAll(manual = true) {
    if (this.running) return;
    this.running = true;
    this.setStatus(true, manual ? "采集中..." : "每日9:00自动采集中...");

    // 第一步：立即用内置素材库填充
    const seedInsp = this.seedRotation("inspiration").map((it) => this.enrichInspiration(it));
    const seedHot = this.seedRotation("hotRecreate").map((it) => this.enrichHot(it));
    Store.set("inspiration", seedInsp);
    Store.set("hotRecreate", seedHot);
    Inspiration.render();
    HotRecreate.render();
    this.setStatus(false, manual ? "已更新内容 ✓" : "已更新今日热点 ✓");
    if (manual) toast("内容已更新 ✓");

    // 第二步：后台尝试抓取真实热点
    try {
      const [inspiration, hot] = await Promise.all([
        this.fetchInspiration(),
        this.fetchHotRecreate()
      ]);
      Store.set("inspiration", inspiration);
      Store.set("hotRecreate", hot);
      Store.set("lastCollect", Date.now());
      this.lastCollect = Date.now();
      Inspiration.render();
      HotRecreate.render();
      this.setStatus(false, "已采集实时热点 ✓");
      if (manual) toast("已采集实时热点 ✓");
    } catch (e) {
      console.warn("实时采集未成功，使用内置素材", e);
      Store.set("lastCollect", Date.now());
      this.lastCollect = Date.now();
    } finally {
      this.running = false;
      this.updateTime();
    }
  },

  async fetchInspiration() {
    let items = [];
    try { items = items.concat(await this.fetchToutiao()); } catch (e) {}
    items = this.dedupe(items);
    if (!items.length) items = this.seedRotation("inspiration");
    return items.slice(0, 12).map((it) => this.enrichInspiration(it));
  },

  async fetchHotRecreate() {
    let items = [];
    try { items = items.concat(await this.fetchToutiao()); } catch (e) {}
    items = this.dedupe(items);
    if (!items.length) items = this.seedRotation("hotRecreate");
    return items.slice(0, 10).map((it) => this.enrichHot(it));
  },

  seedRotation(type) {
    const all = (window.SEED_DATA && window.SEED_DATA[type]) || [];
    if (!all.length) return [];
    const dayIdx = Math.floor(Date.now() / 86400000);
    const start = (dayIdx * 3) % all.length;
    const picked = [];
    for (let i = 0; i < Math.min(all.length, 8); i++) {
      picked.push({ ...all[(start + i) % all.length] });
    }
    return picked;
  },

  /* ---- 数据源：头条热搜（CORS 代理容错） ---- */
  async fetchToutiao() {
    const target = "https://www.toutiao.com/hot-event/hot-board/?origin=toutiao_pc";
    let json = null;
    try {
      const r = await fetch(target, { signal: AbortSignal.timeout(5000) });
      if (r.ok) json = await r.json();
    } catch (e) {}
    if (!json) {
      const proxies = [
        "https://api.allorigins.win/raw?url=",
        "https://corsproxy.io/?url=",
        "https://thingproxy.freeboard.io/fetch/"
      ];
      for (const px of proxies) {
        try {
          const r = await fetch(px + encodeURIComponent(target), { signal: AbortSignal.timeout(6000) });
          if (r.ok) { json = await r.json(); break; }
        } catch (e) {}
      }
    }
    if (!json || !json.data) return [];
    return json.data.slice(0, 20).map((d) => ({
      platform: "toutiao",
      title: d.Title,
      hot: parseInt(d.HotValue) || 0,
      url: d.Url || "https://www.toutiao.com/hot/",
      author: "头条热搜"
    }));
  },

  dedupe(arr) {
    const seen = new Set();
    return arr.filter((it) => {
      const k = (it.title || "").trim();
      if (!k || seen.has(k)) return false;
      seen.add(k);
      return true;
    });
  },

  /* ---- 分析引擎：选题灵感（新闻版） ---- */
  enrichInspiration(it) {
    const title = it.title || "";
    const reason = this.analyzeReason(title, it.platform);
    const idea = this.makeIdea(title, it.platform);
    return { ...it, id: uid(), reason, idea, collectedAt: Date.now() };
  },

  /* ---- 分析引擎：爆款二创（新闻版） ---- */
  enrichHot(it) {
    const title = it.title || "";
    const plan = this.makeRecreatePlan(title, it.platform);
    return { ...it, id: uid(), plan, collectedAt: Date.now() };
  },

  /* ---- 新闻爆款原因分析 ---- */
  analyzeReason(title, plat) {
    const reasons = [];
    // 时效性
    if (/突发|最新|刚刚|紧急|速报|今晚|今日|昨日/.test(title)) reasons.push("时效性极强，抢占首发红利，平台流量倾斜明显");
    // 民生关切
    if (/房价|楼市|养老金|工资|医保|教育|食品安全|就业|裁员/.test(title)) reasons.push("民生刚需议题，触达全年龄段受众，转发收藏意愿强");
    // 争议性
    if (/争议|怒斥|集体|抗议|反转|回应|曝光|质疑/.test(title)) reasons.push("争议性议题天然带站队效应，评论区互动率高");
    // 情感共鸣
    if (/泪目|致敬|破防|感动|暖心|救援|救人|守护/.test(title)) reasons.push("正能量情绪共鸣，触发点赞转发传播链");
    // 数字冲击
    if (/\d+亿|\d+万|\d+小时|\d+岁|第[一二三四五]/.test(title)) reasons.push("数字量化制造信息差，标题点击率有保障");
    // 悬念
    if (/这类人|真相|背后|揭秘|居然|意想不到|万万没想到/.test(title)) reasons.push("悬念式标题制造好奇心缺口，拉高点击完播");
    // 反差
    if (/却|但是|然而|反而|没想到/.test(title)) reasons.push("反差叙事打破认知预期，信息增量驱动分享");
    // 平台特性
    if (plat === "toutiao") reasons.push("头条算法偏好信息增量大的深度内容，长尾搜索流量稳定");
    if (plat === "douyin") reasons.push("抖音前3秒画面冲击力决定完播，热点BGM加权传播");
    if (plat === "weibo") reasons.push("微博话题发酵快，热搜位曝光+大V转发形成传播链");
    if (plat === "xhs") reasons.push("小红书生活方式视角切入，年轻女性群体收藏率高");
    if (!reasons.length) reasons.push("话题具备公共讨论价值，借势热点可获自然流量倾斜");
    return reasons.join("；");
  },

  /* ---- 原创创作思路（新闻版） ---- */
  makeIdea(title, plat) {
    const ideas = [];
    if (/楼市|房价|养老金|工资|医保|教育/.test(title)) {
      ideas.push("做政策解读类：《XXX全文解读｜这3类人最受益》逐条拆解+影响人群分类");
      ideas.push("做数据可视化：梳理近3年同类政策变化趋势，配「你能涨多少/省多少」计算式图文");
    } else if (/争议|怒斥|抗议|反转|曝光/.test(title)) {
      ideas.push("做平衡报道：采访事件双方+第三方专家观点，做「三方说法」对比呈现");
      ideas.push("做深度评论：梳理事件背后深层原因，给出建设性解决方案而非情绪宣泄");
    } else if (/泪目|致敬|破防|感动|救援|救人/.test(title)) {
      ideas.push("做人物特稿：深挖当事人背景故事，用细节叙事增强情感代入");
      ideas.push("做群像报道：盘点同类事件做「XX中的坚守者」系列，升华主题");
    } else if (/突发|最新|刚刚|紧急|速报/.test(title)) {
      ideas.push("抢首发速报：30秒说清5W1H（何人何事何时何地何因），配现场画面");
      ideas.push("做持续跟进：第一篇速报，第二篇调查，第三篇深度，形成报道矩阵");
    } else if (/AI|芯片|科技|新技术/.test(title)) {
      ideas.push("做科普解读：用类比讲清技术原理，配「对普通人意味着什么」落点");
      ideas.push("做影响分析：梳理受影响行业/岗位清单，出「应对指南」实用内容");
    } else if (/国际|外交|油价|海外/.test(title)) {
      ideas.push("做一图看懂：用信息图拆解国际事件如何影响普通人生活");
      ideas.push("做连锁反应分析：讲清事件传导链路，配各国应对对比");
    } else {
      ideas.push("做热点借势：从新闻赛道视角切入，提供信息增量而非简单复述");
      ideas.push("做盘点梳理：把该热点放进同类事件序列，做横向对比增加深度");
    }
    return ideas.join("｜");
  },

  /* ---- 二创改编方案（新闻版） ---- */
  makeRecreatePlan(title, plat) {
    const steps = [];
    // 标题
    if (/楼市|养老金|工资|医保/.test(title)) {
      steps.push("标题二创：叠加利益钩子，如「XXX落地｜算算你能涨多少，这部分人涨幅最大」");
    } else if (/争议|怒斥|反转|曝光/.test(title)) {
      steps.push("标题二创：叠加调查深度，如「XXX调查：3年127起事件，问题出在哪」");
    } else if (/泪目|致敬|救援/.test(title)) {
      steps.push("标题二创：保留事件核心+情感钩子，如「XXX：一个普通人让全城泪目」");
    } else {
      steps.push("标题二创：叠加悬念+信息增量，如「XXX背后：你不知道的3个真相」");
    }
    // 内容结构
    if (/突发|最新|刚刚|紧急/.test(title)) {
      steps.push("内容结构：① 30秒速报开场 ② 5W1H事件还原 ③ 现场画面/证据 ④ 各方回应 ⑤ 持续跟进预告");
    } else if (/楼市|养老金|工资|教育/.test(title)) {
      steps.push("内容结构：① 政策速递30秒 ② 逐条拆解3个核心变化 ③ 影响人群分类 ④ 实用建议 ⑤ 互动提问");
    } else if (/争议|反转|曝光/.test(title)) {
      steps.push("内容结构：① 事件经过速览 ② 争议焦点拆解 ③ 同类事件数据梳理 ④ 深层原因分析 ⑤ 建设性方案");
    } else {
      steps.push("内容结构：① 热点回顾开场 ② 信息增量补充 ③ 多方观点呈现 ④ 深度解读 ⑤ 互动引导");
    }
    steps.push("封面：大字标题+现场图/数据图，关键数字放大占封面50%以上");
    if (plat === "toutiao") steps.push("发布时间：头条用户早7-9点、午12-13点、晚19-22点三高峰，政策类抢首发");
    if (plat === "douyin") steps.push("发布时间：抖音晚18-22点流量高峰，前3秒必须抛出冲突/反差/数字钩子");
    if (plat === "weibo") steps.push("发布时间：微博午12-13点、晚20-23点讨论高峰，带话题标签蹭热搜位");
    if (plat === "xhs") steps.push("发布时间：小红书晚20-22点、周末全天，封面文案要 lifestyle 化");
    steps.push("互动设计：结尾抛出立场选择型问题（如「你支持哪方」），引导评论区站队讨论");
    return steps;
  },

  setStatus(running, text) {
    const bar = $("#collectStatus");
    if (!bar) return;
    if (running) {
      bar.querySelector(".ic").innerHTML = '<span class="spin">🔄</span>';
    } else {
      bar.querySelector(".ic").textContent = "✅";
    }
    bar.querySelector(".info b").textContent = text;
  },

  updateTime() {
    const el = $("#lastCollectTime");
    if (!el) return;
    if (!this.lastCollect) { el.textContent = "尚未采集"; return; }
    const d = new Date(this.lastCollect);
    el.textContent = `${d.getMonth() + 1}月${d.getDate()}日 ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
  }
};

/* ========================================================
   2. 选题灵感 渲染
   ======================================================== */
const Inspiration = {
  filter: "all",
  init() {
    this.render();
    $$(".pf-chip", $("#inspirationFilter")).forEach((c) =>
      c.addEventListener("click", () => {
        this.filter = c.dataset.plat;
        $$(".pf-chip", $("#inspirationFilter")).forEach((x) => x.classList.toggle("active", x === c));
        this.render();
      })
    );
    $("#inspirationRefresh")?.addEventListener("click", () => Collector.runAll(true));
  },
  data() { return Store.get("inspiration", []); },
  render() {
    const wrap = $("#inspirationList");
    let list = this.data();
    if (this.filter !== "all") list = list.filter((x) => x.platform === this.filter);
    if (!list.length) {
      wrap.innerHTML = `<div class="empty"><span class="em">💡</span>暂无数据，点击右上角刷新采集</div>`;
      return;
    }
    wrap.innerHTML = list.map((it) => this.card(it)).join("");
    $$("[data-copy]", wrap).forEach((b) =>
      b.addEventListener("click", () => {
        navigator.clipboard?.writeText(b.dataset.copy).then(() => toast("创作思路已复制 ✓"));
      })
    );
  },
  card(it) {
    const platName = { toutiao: "今日头条", douyin: "抖音", weibo: "微博", xhs: "小红书" }[it.platform] || "综合";
    const platClass = { toutiao: "plat-toutiao", douyin: "plat-douyin", weibo: "plat-weibo", xhs: "plat-xhs" }[it.platform] || "plat-toutiao";
    const searchUrl = this.searchUrl(it);
    return `
      <div class="feed-card">
        <div class="feed-top">
          <div class="feed-platform">
            <span class="plat-badge ${platClass}">${platName}</span>
            <span class="tag">热度 ${fmt(parseInt(it.hot) || 0) || it.hot}</span>
          </div>
          <div class="feed-title">${this.esc(it.title)}</div>
          <div class="feed-stats">
            <span>来源 <b>${this.esc(it.author || "")}</b></span>
          </div>
        </div>
        <div class="feed-mid">
          <div class="feed-reason">
            <div class="lab">🔥 爆款核心原因</div>
            ${this.esc(it.reason)}
          </div>
          <div class="feed-idea">
            <div class="lab">✍️ 原创创作思路</div>
            ${this.esc(it.idea)}
          </div>
        </div>
        <div class="feed-bottom">
          <a class="btn ghost sm" href="${searchUrl}" target="_blank" rel="noopener">🔗 查看原内容</a>
          <button class="btn sm" data-copy="${this.esc(it.idea)}">📋 复制思路</button>
        </div>
      </div>
    `;
  },
  /* 生成对应平台的原文搜索链接 */
  searchUrl(it) {
    if (it.url && !/\/hot\/?$|\/summary$|\/popular\/all$|search\/?\?keyword=$/.test(it.url)) {
      // 如果是真实头条热搜URL直接用
      if (it.url.startsWith("http")) return it.url;
    }
    const t = encodeURIComponent(it.title || "");
    const plat = it.platform;
    if (plat === "toutiao") return `https://www.toutiao.com/search/?keyword=${t}`;
    if (plat === "douyin") return `https://www.douyin.com/search/${t}`;
    if (plat === "weibo") return `https://s.weibo.com/weibo?q=${t}`;
    if (plat === "xhs") return `https://www.xiaohongshu.com/search_result?keyword=${t}`;
    return `https://www.toutiao.com/search/?keyword=${t}`;
  },
  esc(s) { const d = document.createElement("div"); d.textContent = s || ""; return d.innerHTML; }
};

/* ========================================================
   3. 爆款热点二创 渲染
   ======================================================== */
const HotRecreate = {
  filter: "all",
  init() {
    this.render();
    $$(".pf-chip", $("#hotFilter")).forEach((c) =>
      c.addEventListener("click", () => {
        this.filter = c.dataset.plat;
        $$(".pf-chip", $("#hotFilter")).forEach((x) => x.classList.toggle("active", x === c));
        this.render();
      })
    );
    $("#hotRefresh")?.addEventListener("click", () => Collector.runAll(true));
  },
  data() { return Store.get("hotRecreate", []); },
  render() {
    const wrap = $("#hotList");
    let list = this.data();
    if (this.filter !== "all") list = list.filter((x) => x.platform === this.filter);
    if (!list.length) {
      wrap.innerHTML = `<div class="empty"><span class="em">🔥</span>暂无数据，点击右上角刷新采集</div>`;
      return;
    }
    wrap.innerHTML = list.map((it) => this.card(it)).join("");
    $$("[data-copy]", wrap).forEach((b) =>
      b.addEventListener("click", () => {
        navigator.clipboard?.writeText(b.dataset.copy).then(() => toast("二创方案已复制 ✓"));
      })
    );
  },
  card(it) {
    const platName = { toutiao: "今日头条", douyin: "抖音", weibo: "微博", xhs: "小红书" }[it.platform] || "综合";
    const platClass = { toutiao: "plat-toutiao", douyin: "plat-douyin", weibo: "plat-weibo", xhs: "plat-xhs" }[it.platform] || "plat-toutiao";
    const steps = (it.plan || []).map((s) => `<li>${this.esc(s)}</li>`).join("");
    const searchUrl = this.searchUrl(it);
    return `
      <div class="feed-card">
        <div class="feed-top">
          <div class="feed-platform">
            <span class="plat-badge ${platClass}">${platName}</span>
            <span class="tag pink">热度 ${fmt(parseInt(it.hot) || 0) || it.hot}</span>
          </div>
          <div class="feed-title">${this.esc(it.title)}</div>
        </div>
        <div class="feed-mid">
          <div class="recreate">
            <div class="lab">🎨 二创改编方案</div>
            <ol>${steps}</ol>
          </div>
        </div>
        <div class="feed-bottom">
          <a class="btn ghost sm" href="${searchUrl}" target="_blank" rel="noopener">🔗 原爆款入口</a>
          <button class="btn sm" data-copy="${this.esc((it.plan || []).join('\n'))}">📋 复制方案</button>
        </div>
      </div>
    `;
  },
  searchUrl(it) {
    if (it.url && it.url.startsWith("http") && !/\/hot\/?$|\/summary$|\/popular\/all$/.test(it.url)) return it.url;
    const t = encodeURIComponent(it.title || "");
    const plat = it.platform;
    if (plat === "toutiao") return `https://www.toutiao.com/search/?keyword=${t}`;
    if (plat === "douyin") return `https://www.douyin.com/search/${t}`;
    if (plat === "weibo") return `https://s.weibo.com/weibo?q=${t}`;
    if (plat === "xhs") return `https://www.xiaohongshu.com/search_result?keyword=${t}`;
    return `https://www.toutiao.com/search/?keyword=${t}`;
  },
  esc(s) { const d = document.createElement("div"); d.textContent = s || ""; return d.innerHTML; }
};

/* ========================================================
   4. 内容复盘模块（新闻版诊断引擎）
   ======================================================== */
const Review = {
  init() {
    this.renderHistory();
    $("#reviewForm").addEventListener("submit", (e) => {
      e.preventDefault();
      this.save();
    });
    $("#reviewCancel").addEventListener("click", () => this.resetForm());
  },
  save() {
    const data = {
      id: uid(),
      date: Date.now(),
      title: $("#rTitle").value.trim(),
      platform: $("#rPlatform").value,
      track: $("#rTrack").value,
      plays: parseInt($("#rPlays").value) || 0,
      likes: parseInt($("#rLikes").value) || 0,
      comments: parseInt($("#rComments").value) || 0,
      shares: parseInt($("#rShares").value) || 0,
      finishRate: parseFloat($("#rFinish").value) || 0,
      traffic: $("#rTraffic").value
    };
    if (!data.title) return toast("请填写作品标题");
    data.diagnosis = this.diagnose(data);
    const list = Store.get("reviews", []);
    list.unshift(data);
    Store.set("reviews", list);
    $("#reviewForm").reset();
    this.showDiagnosis(data.diagnosis);
    this.renderHistory();
    toast("复盘已保存并永久存档 ✓");
  },

  resetForm() {
    $("#reviewForm").reset();
    $("#diagWrap").innerHTML = "";
  },

  /* 新闻爆款诊断引擎 */
  diagnose(d) {
    const items = [];
    // 点击率（新闻核心指标）
    const ctr = d.plays ? d.likes / d.plays : 0;
    const cmRate = d.plays ? d.comments / d.plays : 0;
    const shRate = d.plays ? d.shares / d.plays : 0;
    let level = "good";
    const track = d.track || "时事热点";

    // 完播率/阅读完成率
    if (d.finishRate < 20) {
      level = "bad";
      items.push({ type: "bad", icon: "⚠️", title: "完播率过低（<20%）", act: "新闻内容前3秒必须抛出核心信息点（谁+发生了什么+影响谁）；中段每15秒一个信息增量；删除冗长铺垫，新闻忌讳慢热" });
    } else if (d.finishRate < 35) {
      if (level !== "bad") level = "warn";
      items.push({ type: "warn", icon: "⚡", title: "完播率偏低（20-35%）", act: "优化开头：用「这件事影响XX万人」式数字钩子；中段插入现场画面/数据图表维持注意力；检查是否信息密度不足" });
    } else {
      items.push({ type: "good", icon: "✅", title: "完播率良好", act: "保持现有节奏，可尝试增加深度调查内容，拉长用户停留" });
    }

    // 点击率/互动率（头条算法核心）
    if (ctr < 0.05) {
      if (level !== "bad") level = "warn";
      items.push({ type: "warn", icon: "💡", title: `点击率偏低（${(ctr * 100).toFixed(1)}% < 5%）`, act: "新闻标题决定生死：叠加数字+悬念+利益钩子，如「XXX｜这3类人受影响最大」；封面用大字+现场图，标题字号占封面60%" });
    } else if (ctr >= 0.1) {
      items.push({ type: "good", icon: "✅", title: "点击率优秀", act: "标题策略有效，提炼爆款标题模板复用到后续内容" });
    }

    // 评论率（新闻争议性指标）
    if (cmRate < 0.01) {
      if (level !== "bad") level = "warn";
      items.push({ type: "warn", icon: "💬", title: "评论互动少", act: "新闻内容结尾必须抛出立场选择型问题：「你支持哪方」「你怎么看」；争议性议题留出讨论空间，不要给绝对结论；可置顶一条带立场的评论引导站队" });
    } else if (cmRate >= 0.03) {
      items.push({ type: "good", icon: "✅", title: "评论互动活跃", act: "议题选择精准，持续追踪该话题系列内容；置顶神评论引导二次讨论" });
    }

    // 转发率
    if (shRate < 0.01) {
      items.push({ type: "warn", icon: "📤", title: "转发率偏低", act: "新闻转发靠信息增量：补充「别处看不到」的数据/图表/独家视角；民生类加「转给需要的家人」引导；结尾明确转发价值点" });
    }

    // 流量来源
    if (d.traffic === "推荐") {
      items.push({ type: "good", icon: "🎯", title: "推荐流量为主", act: "账号权重健康，持续优化完播率+互动率即可突破流量池；新闻账号建议保持日更维持推荐权重" });
    } else if (d.traffic === "搜索") {
      items.push({ type: "warn", icon: "🔍", title: "搜索流量为主", act: "标题叠加热搜关键词（人物名+事件名+地点）；做系列化内容提升搜索权重；检查是否推荐流量未打开" });
    } else if (d.traffic === "热点") {
      items.push({ type: "good", icon: "🔥", title: "热点流量为主", act: "蹭热点策略有效，继续追踪热搜榜；注意热点+原创观点结合，避免纯搬运被限流" });
    } else if (d.traffic === "关注") {
      items.push({ type: "warn", icon: "👥", title: "关注流量为主", act: "推荐流量未打开，重点优化标题点击率；检查内容是否过于垂直导致推荐池窄" });
    }

    // 赛道专属建议
    const trackAdvice = {
      "时事热点": "时效性是生命线：热点发生后30分钟内发布抢首发；建立「速报→调查→深度」三段式报道矩阵；配置新闻推送提醒第一时间响应",
      "社会新闻": "平衡报道是底线：必须采访事件双方+第三方观点；用数据梳理性价比高（同类事件统计）；避免情绪化表达影响公信力",
      "民生财经": "利益落点是关键：每个政策都要落到「对普通人意味着什么」；配计算器式图文（你能涨多少/省多少）；银发群体内容上午9-10点发布",
      "国际新闻": "连锁反应要讲清：用信息图拆解「国际事件如何影响你」；避免过度渲染情绪，保持理性分析；配各国应对对比增加信息量",
      "科技热点": "科普降门槛：用类比讲清技术原理；落点永远在「对普通人的影响」；避免术语堆砌，AI/芯片类话题要讲人话",
      "深度评论": "信息增量是核心：提供别处看不到的视角/数据/采访；避免简单复述事件；立场鲜明但有论据支撑，争议性反而拉互动"
    };
    items.push({ type: "good", icon: "⭐", title: `${track}赛道专属建议`, act: trackAdvice[track] || trackAdvice["时事热点"] });

    return { level, items };
  },

  showDiagnosis(diag) {
    const cls = { good: "good", warn: "warn", bad: "bad" }[diag.level] || "good";
    const headIcon = { good: "🎯", warn: "⚡", bad: "⚠️" }[diag.level];
    const html = `
      <div class="diag ${cls}">
        <div class="diag-head">${headIcon} 新闻爆款诊断报告</div>
        ${diag.items.map((it) => `
          <div class="diag-item">
            <div class="b">${it.icon}</div>
            <div class="t">
              <b>${this.esc(it.title)}</b>
              <div class="act">→ ${this.esc(it.act)}</div>
            </div>
          </div>
        `).join("")}
      </div>
    `;
    $("#diagWrap").innerHTML = html;
    $("#diagWrap").scrollIntoView({ behavior: "smooth", block: "center" });
  },

  renderHistory() {
    const list = Store.get("reviews", []);
    const wrap = $("#reviewHistory");
    const cntEl = $("#reviewCount");
    if (cntEl) cntEl.textContent = list.length + " 条";
    if (!list.length) {
      wrap.innerHTML = `<div class="empty"><span class="em">📊</span>还没有复盘记录，发布作品后填写第一条数据吧</div>`;
      return;
    }
    wrap.innerHTML = list.map((r) => this.historyCard(r)).join("");
    $$("[data-view]", wrap).forEach((b) =>
      b.addEventListener("click", () => this.showDetail(b.dataset.view))
    );
    $$("[data-del-rev]", wrap).forEach((b) =>
      b.addEventListener("click", () => this.del(b.dataset.delRev))
    );
  },

  historyCard(r) {
    const d = new Date(r.date);
    const date = `${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
    const platName = { toutiao: "头条", douyin: "抖音", xhs: "小红书", weibo: "微博" }[r.platform] || r.platform;
    const lvlTag = { good: "🟢", warn: "🟡", bad: "🔴" }[r.diagnosis?.level] || "🟢";
    return `
      <div class="history-item">
        <div class="date">${date} · ${platName} · ${r.track || ""} ${lvlTag}</div>
        <div class="title">${this.esc(r.title)}</div>
        <div class="stats">
          <span>展现 ${fmt(r.plays)}</span>
          <span>点击 ${fmt(r.likes)}</span>
          <span>评 ${fmt(r.comments)}</span>
          <span>转 ${fmt(r.shares)}</span>
          <span>完播 ${r.finishRate}%</span>
          <span>${r.traffic}</span>
        </div>
        <div style="margin-top:10px;display:flex;gap:8px">
          <button class="btn ghost sm" data-view="${r.id}">查看诊断</button>
          <button class="btn sm" data-del-rev="${r.id}" style="background:var(--card-2)">删除</button>
        </div>
      </div>
    `;
  },

  showDetail(id) {
    const list = Store.get("reviews", []);
    const r = list.find((x) => x.id === id);
    if (!r) return;
    this.showDiagnosis(r.diagnosis);
    toast("已生成诊断报告，请查看下方");
  },

  del(id) {
    let list = Store.get("reviews", []);
    list = list.filter((x) => x.id !== id);
    Store.set("reviews", list);
    this.renderHistory();
    toast("已删除复盘记录");
  },

  esc(s) { const d = document.createElement("div"); d.textContent = s || ""; return d.innerHTML; }
};

/* ========================================================
   路由
   ======================================================== */
const Router = {
  current: "plan",
  go(name) {
    this.current = name;
    $$(".page").forEach((p) => p.classList.toggle("active", p.dataset.page === name));
    $$(".nav-item").forEach((n) => n.classList.toggle("active", n.dataset.page === name));
    window.scrollTo({ top: 0, behavior: "smooth" });
    if (name === "plan") Plan.render();
    if (name === "inspiration") Inspiration.render();
    if (name === "hot") HotRecreate.render();
    if (name === "review") Review.renderHistory();
    const titles = {
      plan: ["每日计划", "追踪热点 · 把握时效 📰"],
      inspiration: ["选题灵感", "每日9:00自动采集全网新闻热点"],
      hot: ["爆款热点 · 二创", "全网热点 · 新闻赛道适配"],
      review: ["内容复盘", "数据驱动 · 爆款优化"]
    };
    const [t, s] = titles[name] || ["", ""];
    $("#pageTitle").textContent = t;
    $("#pageSub").textContent = s;
    $("#topRefresh").style.display = (name === "inspiration" || name === "hot") ? "flex" : "none";
  }
};

/* ========================================================
   启动
   ======================================================== */
let deferredPrompt;
window.addEventListener("beforeinstallprompt", (e) => {
  e.preventDefault();
  deferredPrompt = e;
  $("#installBanner").classList.add("show");
});
window.addEventListener("appinstalled", () => {
  $("#installBanner").classList.remove("show");
  toast("已安装到桌面，可像App一样使用 🎉");
});

document.addEventListener("DOMContentLoaded", () => {
  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.register("sw.js").catch(() => {});
  }

  $$(".nav-item").forEach((n) =>
    n.addEventListener("click", () => Router.go(n.dataset.page))
  );

  $("#topRefresh").addEventListener("click", () => Collector.runAll(true));

  $("#installBtn").addEventListener("click", async () => {
    if (deferredPrompt) {
      deferredPrompt.prompt();
      const { outcome } = await deferredPrompt.userChoice;
      if (outcome === "accepted") $("#installBanner").classList.remove("show");
      deferredPrompt = null;
    } else {
      toast("使用浏览器菜单「添加到主屏幕」即可安装");
    }
  });

  Plan.init();
  Inspiration.init();
  HotRecreate.init();
  Review.init();
  Router.go("plan");

  Collector.init(true).then(() => Collector.updateTime());

  const bar = $("#collectStatus");
  if (bar) {
    bar.addEventListener("click", () => Collector.runAll(true));
  }
});
