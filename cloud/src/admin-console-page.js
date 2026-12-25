import { Hono } from 'hono'

const ADMIN_CONSOLE_HTML = `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>外贸指纹浏览器管理后台</title>
<style>
:root { color-scheme: light; }
html, body, div, header, main, section, form, table, thead, tbody, tr, th, td, p, h1, h2, span, label, button, input, select, textarea { box-sizing: border-box; }
body { margin: 0; background: #f4f6fa; color: #16202e; font-family: -apple-system, "Segoe UI", "Microsoft YaHei", Arial, sans-serif; font-size: 14px; }
header { display: flex; align-items: center; justify-content: space-between; gap: 16px; padding: 14px 24px; background: #16202e; color: #ffffff; }
header h1 { margin: 0; font-size: 17px; font-weight: 600; letter-spacing: 0.4px; }
header .session-label { font-size: 12px; opacity: 0.75; margin-right: 12px; }
main { max-width: 1080px; margin: 0 auto; padding: 20px 24px 60px; }
.card { background: #ffffff; border: 1px solid #e2e7ef; border-radius: 10px; padding: 18px; margin-bottom: 16px; }
.card h2 { margin: 0 0 14px; font-size: 15px; font-weight: 600; }
.field { display: flex; flex-direction: column; gap: 6px; margin-bottom: 12px; }
.field label { font-size: 12px; color: #5c6b80; }
input, select, button, textarea { font-family: inherit; font-size: 13px; }
input, select, textarea { padding: 8px 10px; border: 1px solid #cfd6e2; border-radius: 7px; background: #ffffff; color: #16202e; }
input:focus, select:focus, textarea:focus { outline: 2px solid #2f6fed; outline-offset: 1px; }
button { padding: 8px 14px; border: 1px solid transparent; border-radius: 7px; background: #2f6fed; color: #ffffff; cursor: pointer; font-weight: 500; }
button:hover { background: #2458c4; }
button.secondary { background: #ffffff; color: #16202e; border-color: #cfd6e2; }
button.secondary:hover { background: #eef2f9; }
button.danger { background: #d93a3a; }
button.danger:hover { background: #b52f2f; }
button:disabled { opacity: 0.55; cursor: not-allowed; }
.row { display: flex; gap: 12px; flex-wrap: wrap; align-items: flex-end; }
.row .field { flex: 1 1 180px; margin-bottom: 0; }
.toolbar { display: flex; gap: 10px; flex-wrap: wrap; align-items: center; margin-bottom: 14px; }
.toolbar input { flex: 1 1 260px; }
table { width: 100%; border-collapse: collapse; font-size: 13px; }
th, td { padding: 9px 10px; text-align: left; border-bottom: 1px solid #edf0f6; vertical-align: middle; }
th { background: #f8fafd; color: #5c6b80; font-weight: 600; font-size: 12px; }
tbody tr:hover { background: #f8fafd; }
.tag { display: inline-block; padding: 2px 8px; border-radius: 999px; font-size: 11px; border: 1px solid transparent; }
.tag-active { background: #e7f6ec; color: #1d7a3c; border-color: #bfe6cc; }
.tag-banned { background: #fdeaea; color: #b52f2f; border-color: #f3c9c9; }
.tag-cancelled { background: #eef1f5; color: #5c6b80; border-color: #d6dce6; }
.tag-warning { background: #fff4e5; color: #b45309; border-color: #f5d1a1; }
.tag-plan { background: #eaf1ff; color: #2458c4; border-color: #ccdcff; }
.readiness-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(260px, 1fr)); gap: 12px; }
.readiness-item { display: flex; flex-direction: column; gap: 4px; padding: 10px 12px; border: 1px solid #e2e7ef; border-radius: 8px; background: #f8fafd; }
.readiness-label { font-size: 11px; color: #5c6b80; font-weight: 600; }
.readiness-value { font-size: 13px; color: #16202e; font-weight: 600; }
.message { min-height: 18px; margin: 10px 0 0; font-size: 12px; }
.message-info { color: #2458c4; }
.message-error { color: #b52f2f; }
.hidden { display: none; }
.hint { font-size: 12px; color: #7b8798; margin: 8px 0 0; }
textarea { width: 100%; min-height: 120px; resize: vertical; font-family: ui-monospace, Consolas, monospace; }
code { font-family: ui-monospace, Consolas, monospace; }
</style>
</head>
<body>
<header>
  <h1>外贸指纹浏览器管理后台</h1>
  <div>
    <span class="session-label" id="sessionLabel">未登录</span>
    <button type="button" class="secondary hidden" id="logoutButton">退出登录</button>
  </div>
</header>
<main>
  <section class="card" id="loginPanel">
    <h2>管理员登录</h2>
    <form id="loginForm">
      <div class="row">
        <div class="field">
          <label for="loginEmail">邮箱</label>
          <input type="email" id="loginEmail" autocomplete="username" required>
        </div>
        <div class="field">
          <label for="loginPassword">密码</label>
          <input type="password" id="loginPassword" autocomplete="current-password" required>
        </div>
        <div class="field" style="flex: 0 0 auto;">
          <button type="submit" id="loginButton">登录</button>
        </div>
      </div>
    </form>
    <p class="message" id="loginMessage"></p>
  </section>

  <section class="hidden" id="consolePanel">
    <section class="card" id="readinessCard">
      <h2>运营就绪状态</h2>
      <div class="toolbar">
        <button type="button" class="secondary" id="refreshReadinessButton">刷新状态</button>
      </div>
      <div class="readiness-grid">
        <div class="readiness-item">
          <span class="readiness-label">免费档配额</span>
          <span class="readiness-value" id="freePlanSummary">加载中...</span>
        </div>
        <div class="readiness-item">
          <span class="readiness-label">线上收银状态</span>
          <span><span class="tag tag-cancelled" id="paymentReadinessTag">检查中</span></span>
          <span class="hint" id="paymentSecretHint"></span>
        </div>
      </div>
      <p class="message" id="readinessMessage"></p>
    </section>

    <section class="card">
      <h2>用户管理</h2>
      <div class="toolbar">
        <input type="search" id="searchInput" placeholder="按邮箱搜索，留空显示全部">
        <button type="button" id="searchButton">搜索</button>
        <button type="button" class="secondary" id="refreshButton">刷新</button>
      </div>
      <table>
        <thead>
          <tr>
            <th>邮箱</th>
            <th>角色</th>
            <th>套餐</th>
            <th>状态</th>
            <th>到期时间</th>
            <th>活跃设备</th>
            <th>操作</th>
          </tr>
        </thead>
        <tbody id="userTableBody"></tbody>
      </table>
      <p class="message" id="listMessage"></p>
    </section>

    <section class="card">
      <h2>编辑选中用户</h2>
      <p class="hint" id="selectedUserHint">尚未选择用户。</p>
      <form id="editForm">
        <div class="row">
          <div class="field">
            <label for="editPlan">套餐</label>
            <select id="editPlan">
              <option value="free">free</option>
              <option value="pro">pro</option>
              <option value="max">max</option>
            </select>
          </div>
          <div class="field">
            <label for="editExpiresAt">到期时间</label>
            <input type="datetime-local" id="editExpiresAt">
          </div>
          <div class="field" style="flex: 0 0 auto;">
            <button type="submit" id="saveUserButton" disabled>保存修改</button>
          </div>
          <div class="field" style="flex: 0 0 auto;">
            <button type="button" class="danger" id="banToggleButton" disabled>封禁</button>
          </div>
        </div>
      </form>
      <p class="message" id="editMessage"></p>
    </section>

    <section class="card">
      <h2>卡密生成</h2>
      <form id="codeForm">
        <div class="row">
          <div class="field">
            <label for="codePlan">套餐</label>
            <select id="codePlan">
              <option value="pro">pro</option>
              <option value="max">max</option>
              <option value="free">free</option>
            </select>
          </div>
          <div class="field">
            <label for="codeDays">天数</label>
            <input type="number" id="codeDays" min="1" max="3650" value="30" required>
          </div>
          <div class="field">
            <label for="codeCount">数量</label>
            <input type="number" id="codeCount" min="1" max="100" value="5" required>
          </div>
          <div class="field" style="flex: 0 0 auto;">
            <button type="submit" id="generateButton">生成卡密</button>
          </div>
          <div class="field" style="flex: 0 0 auto;">
            <button type="button" class="secondary" id="copyButton" disabled>复制全部</button>
          </div>
        </div>
      </form>
      <textarea id="codeOutput" readonly placeholder="生成的卡密会显示在这里"></textarea>
      <p class="message" id="codeMessage"></p>
    </section>

    <section class="card">
      <h2>套餐定价管理</h2>
      <div class="toolbar">
        <button type="button" class="secondary" id="refreshOffersButton">刷新定价</button>
      </div>
      <table>
        <thead>
          <tr>
            <th>档位 ID</th>
            <th>所属版本</th>
            <th>显示名称</th>
            <th>天数</th>
            <th>价格（元）</th>
            <th>启用</th>
            <th>操作</th>
          </tr>
        </thead>
        <tbody id="offerTableBody"></tbody>
      </table>
      <p class="message" id="offerMessage"></p>
    </section>

    <section class="card">
      <h2>订单记录</h2>
      <div class="toolbar">
        <select id="orderStatusFilter">
          <option value="">全部状态</option>
          <option value="paid">已支付</option>
          <option value="pending">待支付</option>
          <option value="cancelled">已关闭</option>
        </select>
        <input type="search" id="orderEmailFilter" placeholder="按用户邮箱筛选">
        <button type="button" id="searchOrdersButton">查询订单</button>
        <button type="button" class="secondary" id="refreshOrdersButton">刷新</button>
      </div>
      <table>
        <thead>
          <tr>
            <th>订单号</th>
            <th>用户邮箱</th>
            <th>套餐</th>
            <th>金额</th>
            <th>状态</th>
            <th>支付截止时间</th>
            <th>支付单号</th>
            <th>创建时间</th>
            <th>关闭信息</th>
            <th>操作</th>
          </tr>
        </thead>
        <tbody id="orderTableBody"></tbody>
      </table>
      <p class="message" id="orderMessage"></p>
    </section>
  </section>
</main>
<script>
(function () {
  var TOKEN_STORAGE_KEY = 'geekezAdminAccessToken';
  var FIXED_DEVICE_ID = 'admin-web-console';
  var FIXED_DEVICE_NAME = 'Admin Web Console';
  var FIXED_DEVICE_OS = 'Web';
  var accessToken = sessionStorage.getItem(TOKEN_STORAGE_KEY) || '';
  var currentUsers = [];
  var currentOffers = [];
  var currentOrders = [];
  var selectedUserId = '';

  function element(id) {
    return document.getElementById(id);
  }

  function escapeHtml(value) {
    return String(value === null || value === undefined ? '' : value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function setMessage(id, text, isError) {
    var box = element(id);
    box.textContent = text || '';
    box.className = isError ? 'message message-error' : 'message message-info';
  }

  function formatExpiry(expiresAt) {
    if (expiresAt === null || expiresAt === undefined || expiresAt === '') return '永久';
    var dateValue = new Date(Number(expiresAt) * 1000);
    if (isNaN(dateValue.getTime())) return String(expiresAt);
    return dateValue.toLocaleString();
  }

  function formatOrderTimestamp(timestampValue) {
    if (timestampValue === null || timestampValue === undefined || timestampValue === '') return '-';
    var dateValue = new Date(Number(timestampValue) * 1000);
    if (isNaN(dateValue.getTime())) return String(timestampValue);
    return dateValue.toLocaleString();
  }

  function readCloseReasonLabel(closeReason) {
    if (closeReason === 'expired') return '已过期';
    if (closeReason === 'admin_closed') return '管理员关闭';
    return closeReason || '-';
  }

  function toDateTimeInputValue(expiresAt) {
    if (expiresAt === null || expiresAt === undefined || expiresAt === '') return '';
    var dateValue = new Date(Number(expiresAt) * 1000);
    if (isNaN(dateValue.getTime())) return '';
    var offsetValue = dateValue.getTimezoneOffset() * 60000;
    return new Date(dateValue.getTime() - offsetValue).toISOString().slice(0, 16);
  }

  async function callApi(requestPath, options) {
    var requestOptions = options || {};
    var headers = { 'Content-Type': 'application/json' };
    if (accessToken) headers.Authorization = 'Bearer ' + accessToken;
    var response = await fetch(requestPath, {
      method: requestOptions.method || 'GET',
      headers: headers,
      body: requestOptions.body === undefined ? undefined : JSON.stringify(requestOptions.body)
    });
    var payload = null;
    try {
      payload = await response.json();
    } catch (parseError) {
      payload = null;
    }
    return { status: response.status, payload: payload };
  }

  function readErrorMessage(payload, fallbackText) {
    if (payload && payload.error && payload.error.message) return payload.error.message;
    return fallbackText;
  }

  function applySessionState() {
    var loggedIn = Boolean(accessToken);
    element('loginPanel').className = loggedIn ? 'card hidden' : 'card';
    element('consolePanel').className = loggedIn ? '' : 'hidden';
    element('logoutButton').className = loggedIn ? 'secondary' : 'secondary hidden';
    element('sessionLabel').textContent = loggedIn ? '已登录' : '未登录';
  }

  function clearSession() {
    accessToken = '';
    currentUsers = [];
    currentOffers = [];
    currentOrders = [];
    selectedUserId = '';
    sessionStorage.removeItem(TOKEN_STORAGE_KEY);
    applySessionState();
  }

  function renderUserRows() {
    var tableBody = element('userTableBody');
    if (currentUsers.length === 0) {
      tableBody.innerHTML = '<tr><td colspan="7">没有匹配的用户。</td></tr>';
      return;
    }
    var rowsHtml = currentUsers.map(function (userRecord) {
      var statusClass = userRecord.status === 'banned' ? 'tag tag-banned' : 'tag tag-active';
      var statusText = userRecord.status === 'banned' ? '已封禁' : '正常';
      return '<tr>' +
        '<td>' + escapeHtml(userRecord.email) + '</td>' +
        '<td>' + escapeHtml(userRecord.role) + '</td>' +
        '<td><span class="tag tag-plan">' + escapeHtml(userRecord.planId || 'none') + '</span></td>' +
        '<td><span class="' + statusClass + '">' + statusText + '</span></td>' +
        '<td>' + escapeHtml(formatExpiry(userRecord.expiresAt)) + '</td>' +
        '<td>' + escapeHtml(userRecord.activeDeviceCount) + '</td>' +
        '<td><button type="button" class="secondary" data-action="select" data-user-id="' + escapeHtml(userRecord.id) + '">编辑</button></td>' +
        '</tr>';
    });
    tableBody.innerHTML = rowsHtml.join('');
  }

  function findUser(userId) {
    for (var index = 0; index < currentUsers.length; index += 1) {
      if (currentUsers[index].id === userId) return currentUsers[index];
    }
    return null;
  }

  function applySelectedUser() {
    var userRecord = findUser(selectedUserId);
    var hasSelection = Boolean(userRecord);
    element('saveUserButton').disabled = !hasSelection;
    element('banToggleButton').disabled = !hasSelection;
    if (!hasSelection) {
      element('selectedUserHint').textContent = '尚未选择用户。';
      element('editExpiresAt').value = '';
      return;
    }
    element('selectedUserHint').textContent = '当前用户：' + userRecord.email;
    element('editPlan').value = userRecord.planId || 'free';
    element('editExpiresAt').value = toDateTimeInputValue(userRecord.expiresAt);
    element('banToggleButton').textContent = userRecord.status === 'banned' ? '解封' : '封禁';
  }

  function renderReadiness(data) {
    var freePlan = data && data.freePlan ? data.freePlan : null;
    if (freePlan) {
      element('freePlanSummary').textContent = '永久免费 · ' + Number(freePlan.maxProfiles || 0) +
        ' 个环境 / ' + Number(freePlan.maxDevices || 0) + ' 台设备，无到期日';
    } else {
      element('freePlanSummary').textContent = '免费档配额数据不可用，请先应用 0005 迁移。';
    }
    var configured = Boolean(data && data.paymentConfigured);
    var tagElement = element('paymentReadinessTag');
    if (configured) {
      tagElement.className = 'tag tag-active';
      tagElement.textContent = '已配置';
      element('paymentSecretHint').textContent = '易支付 3 个 Secret 已写入，可发起线上收款。';
    } else {
      tagElement.className = 'tag tag-warning';
      tagElement.textContent = '待配置';
      element('paymentSecretHint').textContent = '请在 cloud/ 目录写入 3 个 Secret：PAYMENT_API_BASE、PAYMENT_PID、PAYMENT_KEY。';
    }
  }

  async function loadReadiness() {
    var result = await callApi('/api/plans');
    if (result.status !== 200 || !result.payload || result.payload.ok !== true) {
      setMessage('readinessMessage', readErrorMessage(result.payload, '加载运营就绪状态失败。'), true);
      return;
    }
    renderReadiness(result.payload.data || {});
    setMessage('readinessMessage', '', false);
  }

  async function loadUsers() {
    var emailFilter = element('searchInput').value.trim();
    var requestPath = '/api/admin/users';
    if (emailFilter) requestPath += '?email=' + encodeURIComponent(emailFilter);
    var result = await callApi(requestPath);
    if (result.status === 401) {
      setMessage('listMessage', '登录已失效，请重新登录。', true);
      applySessionState();
      return;
    }
    if (result.status !== 200 || !result.payload || result.payload.ok !== true) {
      setMessage('listMessage', readErrorMessage(result.payload, '加载用户列表失败。'), true);
      return;
    }
    currentUsers = (result.payload.data && result.payload.data.users) || [];
    renderUserRows();
    applySelectedUser();
    setMessage('listMessage', '共 ' + currentUsers.length + ' 个用户。', false);
  }

  async function performLogin(event) {
    event.preventDefault();
    var emailValue = element('loginEmail').value.trim();
    var passwordValue = element('loginPassword').value;
    element('loginButton').disabled = true;
    var result = await callApi('/api/auth/login', {
      method: 'POST',
      body: {
        email: emailValue,
        password: passwordValue,
        deviceId: FIXED_DEVICE_ID,
        deviceName: FIXED_DEVICE_NAME,
        os: FIXED_DEVICE_OS
      }
    });
    element('loginButton').disabled = false;
    if (result.status !== 200 || !result.payload || result.payload.ok !== true) {
      setMessage('loginMessage', readErrorMessage(result.payload, '登录失败。'), true);
      return;
    }
    if (result.payload.data.user.role !== 'admin') {
      setMessage('loginMessage', '该账号不是管理员。', true);
      return;
    }
    accessToken = result.payload.data.accessToken;
    sessionStorage.setItem(TOKEN_STORAGE_KEY, accessToken);
    setMessage('loginMessage', '', false);
    applySessionState();
    await Promise.all([loadReadiness(), loadUsers(), loadOffers(), loadOrders()]);
  }

  async function saveSelectedUser(event) {
    event.preventDefault();
    if (!selectedUserId) return;
    var requestBody = { planId: element('editPlan').value };
    var expiresAtValue = element('editExpiresAt').value;
    if (expiresAtValue) {
      requestBody.expiresAt = new Date(expiresAtValue).toISOString();
    } else {
      requestBody.expiresAt = null;
    }
    var result = await callApi('/api/admin/users/' + encodeURIComponent(selectedUserId), {
      method: 'PATCH',
      body: requestBody
    });
    if (result.status !== 200 || !result.payload || result.payload.ok !== true) {
      setMessage('editMessage', readErrorMessage(result.payload, '保存失败。'), true);
      return;
    }
    setMessage('editMessage', '已保存。', false);
    await loadUsers();
  }

  async function toggleBan() {
    var userRecord = findUser(selectedUserId);
    if (!userRecord) return;
    var nextStatus = userRecord.status === 'banned' ? 'active' : 'banned';
    var result = await callApi('/api/admin/users/' + encodeURIComponent(selectedUserId), {
      method: 'PATCH',
      body: { status: nextStatus }
    });
    if (result.status !== 200 || !result.payload || result.payload.ok !== true) {
      setMessage('editMessage', readErrorMessage(result.payload, '操作失败。'), true);
      return;
    }
    setMessage('editMessage', nextStatus === 'banned' ? '已封禁该用户。' : '已解封该用户。', false);
    await loadUsers();
  }

  async function generateCodes(event) {
    event.preventDefault();
    var requestBody = {
      planId: element('codePlan').value,
      days: Number(element('codeDays').value),
      count: Number(element('codeCount').value)
    };
    element('generateButton').disabled = true;
    var result = await callApi('/api/admin/codes', { method: 'POST', body: requestBody });
    element('generateButton').disabled = false;
    if (result.status !== 200 || !result.payload || result.payload.ok !== true) {
      setMessage('codeMessage', readErrorMessage(result.payload, '生成失败。'), true);
      return;
    }
    var codes = (result.payload.data && result.payload.data.codes) || [];
    element('codeOutput').value = codes.join('\\n');
    element('copyButton').disabled = codes.length === 0;
    setMessage('codeMessage', '已生成 ' + codes.length + ' 个卡密。', false);
  }

  async function copyCodes() {
    var outputValue = element('codeOutput').value;
    if (!outputValue) return;
    try {
      await navigator.clipboard.writeText(outputValue);
      setMessage('codeMessage', '卡密已复制到剪贴板。', false);
    } catch (clipboardError) {
      element('codeOutput').select();
      document.execCommand('copy');
      setMessage('codeMessage', '卡密已复制到剪贴板。', false);
    }
  }

  function renderOfferRows() {
    var tableBody = element('offerTableBody');
    if (currentOffers.length === 0) {
      tableBody.innerHTML = '<tr><td colspan="7">暂无套餐档位。</td></tr>';
      return;
    }
    var rowsHtml = currentOffers.map(function (offer) {
      var yuanValue = (Number(offer.amountCents || 0) / 100).toFixed(2);
      var checkedAttr = offer.enabled ? ' checked' : '';
      return '<tr data-offer-id="' + escapeHtml(offer.id) + '">' +
        '<td><code>' + escapeHtml(offer.id) + '</code></td>' +
        '<td><span class="tag tag-plan">' + escapeHtml(offer.planId) + '</span></td>' +
        '<td><input type="text" data-field="name" value="' + escapeHtml(offer.name) + '"></td>' +
        '<td><input type="number" data-field="days" min="1" max="3650" value="' + escapeHtml(offer.days) + '" style="width:88px"></td>' +
        '<td><input type="number" data-field="yuan" min="0.01" step="0.01" value="' + escapeHtml(yuanValue) + '" style="width:104px"></td>' +
        '<td><input type="checkbox" data-field="enabled"' + checkedAttr + '></td>' +
        '<td><button type="button" class="secondary" data-action="save-offer" data-offer-id="' + escapeHtml(offer.id) + '">保存</button></td>' +
        '</tr>';
    });
    tableBody.innerHTML = rowsHtml.join('');
  }

  async function loadOffers() {
    var result = await callApi('/api/admin/offers');
    if (result.status !== 200 || !result.payload || result.payload.ok !== true) {
      setMessage('offerMessage', readErrorMessage(result.payload, '加载套餐定价失败。'), true);
      return;
    }
    currentOffers = (result.payload.data && result.payload.data.offers) || [];
    renderOfferRows();
    setMessage('offerMessage', '共 ' + currentOffers.length + ' 个套餐档位。', false);
  }

  async function saveOfferRow(offerId, rowElement) {
    var nameValue = rowElement.querySelector('[data-field="name"]').value.trim();
    var daysValue = Number(rowElement.querySelector('[data-field="days"]').value);
    var yuanValue = Number(rowElement.querySelector('[data-field="yuan"]').value);
    var enabledValue = Boolean(rowElement.querySelector('[data-field="enabled"]').checked);
    var amountCents = Math.round(yuanValue * 100);
    if (!nameValue || !Number.isFinite(daysValue) || !Number.isFinite(amountCents) || amountCents < 1) {
      setMessage('offerMessage', '请检查名称、天数与价格。', true);
      return;
    }
    var result = await callApi('/api/admin/offers/' + encodeURIComponent(offerId), {
      method: 'PATCH',
      body: { name: nameValue, days: Math.floor(daysValue), amountCents: amountCents, enabled: enabledValue }
    });
    if (result.status !== 200 || !result.payload || result.payload.ok !== true) {
      setMessage('offerMessage', readErrorMessage(result.payload, '保存定价失败。'), true);
      return;
    }
    setMessage('offerMessage', '已保存档位 ' + offerId + '。', false);
    await loadOffers();
  }

  function renderOrderRows() {
    var tableBody = element('orderTableBody');
    if (currentOrders.length === 0) {
      tableBody.innerHTML = '<tr><td colspan="10">暂无订单记录。</td></tr>';
      return;
    }
    var rowsHtml = currentOrders.map(function (order) {
      var statusClass = order.status === 'paid'
        ? 'tag tag-active'
        : order.status === 'cancelled'
          ? 'tag tag-cancelled'
          : 'tag tag-plan';
      var statusLabel = order.status === 'paid' ? '已支付' : order.status === 'pending' ? '待支付' : order.status === 'cancelled' ? '已关闭' : order.status;
      var amountText = '¥' + (Number(order.amountCents || 0) / 100).toFixed(2);
      var closeInfoText = order.status === 'cancelled'
        ? readCloseReasonLabel(order.closeReason) + ' · ' + formatOrderTimestamp(order.closedAt)
        : '-';
      var closeButtonHtml = order.status === 'pending'
        ? '<button type="button" class="danger" data-action="close-order" data-order-no="' + escapeHtml(order.orderNo) + '">关闭订单</button>'
        : '-';
      return '<tr>' +
        '<td><code>' + escapeHtml(order.orderNo) + '</code></td>' +
        '<td>' + escapeHtml(order.userEmail || order.userId) + '</td>' +
        '<td>' + escapeHtml(order.offerName) + '</td>' +
        '<td>' + escapeHtml(amountText) + '</td>' +
        '<td><span class="' + statusClass + '">' + escapeHtml(statusLabel) + '</span></td>' +
        '<td>' + escapeHtml(formatOrderTimestamp(order.expiresAt)) + '</td>' +
        '<td><code>' + escapeHtml(order.providerTradeNo || '-') + '</code></td>' +
        '<td>' + escapeHtml(formatExpiry(order.createdAt)) + '</td>' +
        '<td>' + escapeHtml(closeInfoText) + '</td>' +
        '<td>' + closeButtonHtml + '</td>' +
        '</tr>';
    });
    tableBody.innerHTML = rowsHtml.join('');
  }

  async function closeOrder(orderNo, triggerButton) {
    if (!orderNo) return;
    if (triggerButton) {
      if (triggerButton.disabled) return;
      triggerButton.disabled = true;
    }
    try {
      var result = await callApi('/api/admin/orders/' + encodeURIComponent(orderNo) + '/close', { method: 'POST' });
      if (result.status !== 200 || !result.payload || result.payload.ok !== true) {
        setMessage('orderMessage', readErrorMessage(result.payload, '关闭订单失败。'), true);
        return;
      }
      await loadOrders();
      setMessage('orderMessage', '已关闭订单 ' + orderNo + '。', false);
    } finally {
      if (triggerButton && triggerButton.isConnected) triggerButton.disabled = false;
    }
  }

  async function loadOrders() {
    var params = [];
    var statusValue = element('orderStatusFilter').value.trim();
    var emailValue = element('orderEmailFilter').value.trim();
    if (statusValue) params.push('status=' + encodeURIComponent(statusValue));
    if (emailValue) params.push('email=' + encodeURIComponent(emailValue));
    var requestPath = '/api/admin/orders' + (params.length ? '?' + params.join('&') : '');
    var result = await callApi(requestPath);
    if (result.status !== 200 || !result.payload || result.payload.ok !== true) {
      setMessage('orderMessage', readErrorMessage(result.payload, '加载订单记录失败。'), true);
      return;
    }
    currentOrders = (result.payload.data && result.payload.data.orders) || [];
    renderOrderRows();
    setMessage('orderMessage', '共 ' + currentOrders.length + ' 条订单记录。', false);
  }

  element('loginForm').addEventListener('submit', performLogin);
  element('logoutButton').addEventListener('click', clearSession);
  element('refreshReadinessButton').addEventListener('click', loadReadiness);
  element('searchButton').addEventListener('click', loadUsers);
  element('refreshButton').addEventListener('click', loadUsers);
  element('searchInput').addEventListener('keydown', function (event) {
    if (event.key === 'Enter') loadUsers();
  });
  element('editForm').addEventListener('submit', saveSelectedUser);
  element('banToggleButton').addEventListener('click', toggleBan);
  element('codeForm').addEventListener('submit', generateCodes);
  element('copyButton').addEventListener('click', copyCodes);
  element('refreshOffersButton').addEventListener('click', loadOffers);
  element('offerTableBody').addEventListener('click', function (event) {
    var saveButton = event.target.closest('[data-action="save-offer"]');
    if (!saveButton) return;
    var offerId = saveButton.getAttribute('data-offer-id') || '';
    var rowElement = saveButton.closest('tr');
    if (offerId && rowElement) saveOfferRow(offerId, rowElement);
  });
  element('orderTableBody').addEventListener('click', function (event) {
    var closeButton = event.target.closest('[data-action="close-order"]');
    if (!closeButton) return;
    var orderNo = closeButton.getAttribute('data-order-no') || '';
    closeOrder(orderNo, closeButton);
  });
  element('searchOrdersButton').addEventListener('click', loadOrders);
  element('refreshOrdersButton').addEventListener('click', loadOrders);
  element('orderStatusFilter').addEventListener('change', loadOrders);
  element('orderEmailFilter').addEventListener('keydown', function (event) {
    if (event.key === 'Enter') loadOrders();
  });
  element('userTableBody').addEventListener('click', function (event) {
    var targetButton = event.target.closest('[data-action="select"]');
    if (!targetButton) return;
    selectedUserId = targetButton.getAttribute('data-user-id') || '';
    applySelectedUser();
  });

  applySessionState();
  if (accessToken) {
    loadReadiness();
    loadUsers();
    loadOffers();
    loadOrders();
  }
})();
</script>
</body>
</html>`

export const renderAdminConsolePage = () => ADMIN_CONSOLE_HTML

export const adminConsoleRoute = new Hono()

adminConsoleRoute.get('/admin', (context) => {
  context.header('Content-Type', 'text/html; charset=utf-8')
  return context.body(renderAdminConsolePage())
})
