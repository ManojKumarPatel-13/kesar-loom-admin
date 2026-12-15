(function () {
  'use strict';

  var C = window.APP_CONFIG || {};
  var CATEGORIES = C.categories || [];
  var TYPES = C.inquiryTypes || ['Item Hold', 'Store Visit', 'Bridal Consultation', 'Bulk Order'];
  var STATUSES = ['New', 'Contacted', 'Closed'];
  var TOKEN_KEY = 'kl_admin_token';

  var state = {
    token: null,
    user: null,
    products: [],
    inquiries: [],
    statusFilter: '',
    typeFilter: '',
    editingId: null,
    deleteId: null,
    productReq: 0,
    inquiryReq: 0
  };

  function $(sel) { return document.querySelector(sel); }
  function $$(sel) { return Array.prototype.slice.call(document.querySelectorAll(sel)); }

  /* ------------------------------ helpers ------------------------------ */

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function safeUrl(u) { return /^(https?:\/\/|\/)/i.test(u || '') ? u : ''; }
  function money(n) {
    var v = Number(n);
    return (C.currencySymbol || '') + (isFinite(v) ? v.toLocaleString('en-IN') : '0');
  }
  function fmtDate(d) {
    try { return new Date(d).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' }); }
    catch (e) { return ''; }
  }
  function waNumber(phone) {
    var d = String(phone || '').replace(/\D/g, '');
    if (d.length === 11 && d.charAt(0) === '0') d = d.slice(1);
    if (d.length === 10) d = (C.defaultCountryCode || '91') + d;
    return d;
  }
  function debounce(fn, ms) {
    var t;
    return function () { clearTimeout(t); t = setTimeout(fn, ms); };
  }

  var toastTimer;
  function toast(msg, isError) {
    var el = $('#toast');
    el.textContent = msg;
    el.className = 'toast' + (isError ? ' is-error' : '');
    el.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.hidden = true; }, 3200);
  }

  function showError(el, msg) {
    el.textContent = msg;
    el.hidden = !msg;
  }

  function storeToken(t) {
    try { if (t) localStorage.setItem(TOKEN_KEY, t); else localStorage.removeItem(TOKEN_KEY); } catch (e) { /* storage unavailable */ }
  }
  function loadToken() {
    try { return localStorage.getItem(TOKEN_KEY); } catch (e) { return null; }
  }

  function api(path, opts) {
    opts = opts || {};
    var headers = {};
    if (opts.body !== undefined) headers['Content-Type'] = 'application/json';
    if (state.token) headers.Authorization = 'Bearer ' + state.token;

    return fetch('/api' + path, {
      method: opts.method || 'GET',
      headers: headers,
      credentials: 'same-origin',
      body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined
    }).then(function (res) {
      return res.json().catch(function () { return null; }).then(function (data) {
        if (res.status === 401 && path !== '/auth/login' && path !== '/auth/me') {
          signOut('Your session has expired. Sign in again.');
          throw new Error('Your session has expired. Sign in again.');
        }
        if (!res.ok) throw new Error((data && data.error) || 'Request failed (' + res.status + ')');
        return data;
      });
    }, function () {
      throw new Error('Network error. Check your connection and try again.');
    });
  }

  /* ------------------------------ views ------------------------------- */

  function applyBranding() {
    document.title = (C.shopName || 'Shop') + ' Admin';
    $$('[data-shop-name]').forEach(function (el) { el.textContent = C.shopName || 'Shop'; });

    var catFilter = $('#product-category');
    var catField = $('#pf-category');
    CATEGORIES.forEach(function (c) {
      catFilter.insertAdjacentHTML('beforeend', '<option>' + esc(c) + '</option>');
      catField.insertAdjacentHTML('beforeend', '<option>' + esc(c) + '</option>');
    });
    TYPES.forEach(function (t) {
      $('#inquiry-type').insertAdjacentHTML('beforeend', '<option>' + esc(t) + '</option>');
    });

    if (C.showDemoCredentials && C.demoEmail) {
      $('#demo-email').textContent = C.demoEmail;
      $('#demo-password').textContent = C.demoPassword || '';
      $('#demo-box').hidden = false;
    }

    var link = $('#storefront-link');
    if (safeUrl(C.storefrontUrl)) {
      link.href = C.storefrontUrl;
      link.hidden = false;
    }
  }

  function showLogin(message) {
    $('#app-view').hidden = true;
    $('#login-view').hidden = false;
    showError($('#login-error'), message || '');
    $('#login-password').value = '';
  }

  function showDashboard() {
    $('#login-view').hidden = true;
    $('#app-view').hidden = false;
    $('#user-name').textContent = state.user ? state.user.name : '';
    refreshSummary();
    loadProducts();
    loadInquiries();
  }

  function signOut(message) {
    fetch('/api/auth/logout', { method: 'POST', credentials: 'same-origin' }).catch(function () {});
    state.token = null;
    state.user = null;
    storeToken(null);
    showLogin(typeof message === 'string' ? message : '');
  }

  function switchTab(name) {
    $$('.tab').forEach(function (t) {
      t.setAttribute('aria-current', t.getAttribute('data-tab') === name ? 'true' : 'false');
    });
    $('#panel-inventory').hidden = name !== 'inventory';
    $('#panel-inquiries').hidden = name !== 'inquiries';
  }

  /* ------------------------------ login ------------------------------- */

  function login(email, password) {
    var btn = $('#login-submit');
    var err = $('#login-error');
    showError(err, '');
    if (!email || !password) { showError(err, 'Enter your email and password.'); return; }

    btn.disabled = true;
    btn.textContent = 'Signing in…';
    api('/auth/login', { method: 'POST', body: { email: email, password: password } })
      .then(function (data) {
        state.token = data.token;
        state.user = data.user;
        storeToken(data.token);
        showDashboard();
      })
      .catch(function (e) { showError(err, e.message); })
      .then(function () {
        btn.disabled = false;
        btn.textContent = 'Sign in';
      });
  }

  /* ------------------------------ summary ----------------------------- */

  function refreshSummary() {
    api('/admin/summary').then(function (s) {
      var cards = [
        ['Total Items', s.totalProducts, ''],
        ['Out of Stock', s.outOfStockCount, s.outOfStockCount > 0 ? ' is-warn' : ''],
        ['New Inquiries', s.newInquiriesCount, s.newInquiriesCount > 0 ? ' is-gold' : ''],
        ['Total Inquiries', s.totalInquiries, '']
      ];
      $('#summary').innerHTML = cards.map(function (c) {
        return '<div class="stat' + c[2] + '"><div class="stat-value">' + esc(c[1]) +
          '</div><div class="stat-label">' + esc(c[0]) + '</div></div>';
      }).join('');
    }).catch(function (e) { toast(e.message, true); });
  }

  /* ----------------------------- inventory ---------------------------- */

  function loadProducts() {
    var req = ++state.productReq;
    var params = new URLSearchParams();
    var q = $('#product-search').value.trim();
    if (q) params.set('search', q);
    if ($('#product-category').value) params.set('category', $('#product-category').value);
    if ($('#product-stock').value) params.set('inStock', $('#product-stock').value);
    var qs = params.toString();

    $('#product-grid').innerHTML = '<div class="empty">Loading items…</div>';
    api('/admin/products' + (qs ? '?' + qs : '')).then(function (list) {
      if (req !== state.productReq) return;
      state.products = list;
      renderProducts();
    }).catch(function (e) {
      if (req !== state.productReq) return;
      $('#product-grid').innerHTML = '<div class="empty"><strong>Could not load items</strong>' + esc(e.message) + '</div>';
    });
  }

  function renderProducts() {
    var grid = $('#product-grid');
    if (!state.products.length) {
      grid.innerHTML = '<div class="empty"><strong>No items found</strong>Change the filters, or add your first item with the Add Item button.</div>';
      return;
    }
    grid.innerHTML = state.products.map(function (p) {
      var img = safeUrl(p.imageUrl);
      var media = img
        ? '<img src="' + esc(img) + '" alt="' + esc(p.title) + '" loading="lazy" onerror="this.remove()">'
        : '';
      var sizes = (p.sizes || []).length ? 'Sizes: ' + esc(p.sizes.join(', ')) : 'No sizes listed';
      var out = p.inStock === false;
      return '<article class="item' + (out ? ' is-out' : '') + '" data-id="' + esc(p._id) + '">' +
        '<div class="item-media"><span class="no-img" aria-hidden="true">' + esc((p.title || '?').charAt(0)) + '</span>' + media + '</div>' +
        '<div class="item-body">' +
          '<div class="item-top"><h3 class="item-title">' + esc(p.title) +
            (p.featured ? '<span class="badge">Featured</span>' : '') + '</h3>' +
            '<span class="price">' + esc(money(p.price)) + '</span></div>' +
          '<div class="meta"><span>' + esc(p.code) + '</span><span>' + esc(p.category) + '</span>' +
            (p.fabric ? '<span>' + esc(p.fabric) + '</span>' : '') + '</div>' +
          '<div class="meta"><span>' + sizes + '</span></div>' +
          '<div class="item-actions">' +
            '<button type="button" class="btn stock-btn ' + (out ? 'out' : 'in') + '" data-action="toggle" aria-label="' +
              (out ? 'Sold out. Mark as in stock' : 'In stock. Mark as sold out') + '">' + (out ? 'Sold Out' : 'In Stock') + '</button>' +
            '<button type="button" class="btn btn-ghost" data-action="edit">Edit</button>' +
            '<button type="button" class="btn btn-danger-ghost" data-action="delete">Delete</button>' +
          '</div>' +
        '</div></article>';
    }).join('');
  }

  function findProduct(id) {
    for (var i = 0; i < state.products.length; i++) if (state.products[i]._id === id) return state.products[i];
    return null;
  }

  function toggleStock(id, btn) {
    var p = findProduct(id);
    if (!p) return;
    btn.disabled = true;
    api('/admin/products/' + id, { method: 'PATCH', body: { inStock: p.inStock === false } })
      .then(function (updated) {
        var i = state.products.indexOf(p);
        state.products[i] = updated;
        renderProducts();
        refreshSummary();
        toast(updated.code + ' marked ' + (updated.inStock ? 'in stock' : 'sold out'));
      })
      .catch(function (e) { btn.disabled = false; toast(e.message, true); });
  }

  /* --- add / edit modal --- */

  function updatePreview() {
    var url = safeUrl($('#pf-image').value.trim());
    var wrap = $('#pf-preview');
    var img = $('#pf-preview-img');
    if (!url) { wrap.hidden = true; img.removeAttribute('src'); return; }
    img.onload = function () { wrap.hidden = false; };
    img.onerror = function () { wrap.hidden = true; };
    img.src = url;
  }

  function openProductDialog(product) {
    state.editingId = product ? product._id : null;
    $('#product-dialog-title').textContent = product ? 'Edit item' : 'Add item';
    $('#product-save').textContent = 'Save item';
    showError($('#product-error'), '');

    $('#pf-code').value = product ? product.code || '' : '';
    $('#pf-title').value = product ? product.title || '' : '';
    $('#pf-price').value = product && product.price != null ? product.price : '';
    $('#pf-fabric').value = product ? product.fabric || '' : '';
    $('#pf-sizes').value = product ? (product.sizes || []).join(', ') : '';
    $('#pf-image').value = product ? product.imageUrl || '' : '';
    $('#pf-description').value = product ? product.description || '' : '';
    $('#pf-instock').checked = product ? product.inStock !== false : true;
    $('#pf-featured').checked = product ? !!product.featured : false;

    var cat = $('#pf-category');
    var current = product ? product.category : '';
    if (current && CATEGORIES.indexOf(current) === -1) {
      cat.insertAdjacentHTML('beforeend', '<option data-extra>' + esc(current) + '</option>');
    }
    cat.value = current || CATEGORIES[0] || '';

    updatePreview();
    $('#product-dialog').showModal();
    $('#pf-code').focus();
  }

  function closeProductDialog() {
    $('#product-dialog').close();
    $$('#pf-category option[data-extra]').forEach(function (o) { o.remove(); });
  }

  function submitProduct(e) {
    e.preventDefault();
    var errEl = $('#product-error');
    showError(errEl, '');

    var code = $('#pf-code').value.trim();
    var title = $('#pf-title').value.trim();
    var priceRaw = $('#pf-price').value.trim();
    var category = $('#pf-category').value;
    if (!code || !title || !category) { showError(errEl, 'Code, title and category are required.'); return; }
    if (priceRaw === '' || isNaN(Number(priceRaw)) || Number(priceRaw) < 0) {
      showError(errEl, 'Enter a price of 0 or more.'); return;
    }
    var image = $('#pf-image').value.trim();
    if (image && !safeUrl(image)) { showError(errEl, 'Image URL must start with http:// or https://'); return; }

    var body = {
      code: code,
      title: title,
      category: category,
      price: Number(priceRaw),
      fabric: $('#pf-fabric').value.trim(),
      description: $('#pf-description').value.trim(),
      sizes: $('#pf-sizes').value,
      imageUrl: image,
      inStock: $('#pf-instock').checked,
      featured: $('#pf-featured').checked
    };

    var editing = state.editingId;
    var btn = $('#product-save');
    btn.disabled = true;
    btn.textContent = 'Saving…';

    api(editing ? '/admin/products/' + editing : '/admin/products', { method: editing ? 'PATCH' : 'POST', body: body })
      .then(function (saved) {
        closeProductDialog();
        toast(saved.code + (editing ? ' updated' : ' added'));
        loadProducts();
        refreshSummary();
      })
      .catch(function (err) { showError(errEl, err.message); })
      .then(function () {
        btn.disabled = false;
        btn.textContent = 'Save item';
      });
  }

  /* --- delete --- */

  function askDelete(p) {
    state.deleteId = p._id;
    $('#confirm-text').textContent = p.title + ' (' + p.code + ') will be removed from the shop permanently.';
    $('#confirm-dialog').showModal();
  }

  function confirmDelete() {
    var id = state.deleteId;
    if (!id) return;
    var btn = $('#confirm-delete');
    btn.disabled = true;
    api('/admin/products/' + id, { method: 'DELETE' })
      .then(function () {
        $('#confirm-dialog').close();
        state.deleteId = null;
        toast('Item deleted');
        loadProducts();
        refreshSummary();
      })
      .catch(function (e) { $('#confirm-dialog').close(); toast(e.message, true); })
      .then(function () { btn.disabled = false; });
  }

  /* ----------------------------- inquiries ---------------------------- */

  function loadInquiries() {
    var req = ++state.inquiryReq;
    var params = new URLSearchParams();
    if (state.statusFilter) params.set('status', state.statusFilter);
    if (state.typeFilter) params.set('inquiryType', state.typeFilter);
    var qs = params.toString();

    $('#inquiry-list').innerHTML = '<div class="empty">Loading inquiries…</div>';
    api('/admin/inquiries' + (qs ? '?' + qs : '')).then(function (list) {
      if (req !== state.inquiryReq) return;
      state.inquiries = list;
      renderInquiries();
    }).catch(function (e) {
      if (req !== state.inquiryReq) return;
      $('#inquiry-list').innerHTML = '<div class="empty"><strong>Could not load inquiries</strong>' + esc(e.message) + '</div>';
    });
  }

  function renderInquiries() {
    var host = $('#inquiry-list');
    if (!state.inquiries.length) {
      host.innerHTML = '<div class="empty"><strong>No inquiries here</strong>New customer inquiries from the showroom will show up in this list.</div>';
      return;
    }

    var rows = state.inquiries.map(function (q) {
      var tel = String(q.phone || '').replace(/[^\d+]/g, '');
      var wa = waNumber(q.phone);
      var greeting = 'Hello ' + (q.name || 'there') + ', thank you for contacting ' + (C.shopName || 'our shop') +
        '. Following up on your ' + (q.inquiryType ? q.inquiryType + ' inquiry' : 'inquiry') +
        (q.productCode ? ' for item ' + q.productCode : '') +
        '. Please let us know a convenient time to help you further.';
      var item = q.productCode
        ? esc(q.productCode) + (q.selectedSize ? ' (size ' + esc(q.selectedSize) + ')' : '')
        : '<span class="muted">No item</span>';

      return '<tr data-id="' + esc(q._id) + '">' +
        '<td data-label="Customer"><div><span class="cust-name">' + esc(q.name) + '</span><span class="cust-time">' + esc(fmtDate(q.createdAt)) + '</span></div></td>' +
        '<td data-label="Reply"><div class="reply-links">' +
          '<a href="tel:' + esc(tel) + '">' + esc(q.phone) + '</a>' +
          (wa ? '<a class="wa" href="https://wa.me/' + esc(wa) + '?text=' + encodeURIComponent(greeting) + '" target="_blank" rel="noopener">Reply on WhatsApp</a>' : '') +
        '</div></td>' +
        '<td data-label="Type"><span class="type-tag">' + esc(q.inquiryType || '—') + '</span></td>' +
        '<td data-label="Item">' + item + '</td>' +
        '<td data-label="Preferred date">' + (q.preferredDate ? esc(q.preferredDate) : '<span class="muted">Not given</span>') + '</td>' +
        '<td data-label="Message" class="col-message">' + (q.message ? esc(q.message) : '<span class="muted">No message</span>') + '</td>' +
        '<td data-label="Status"><select class="status-select" data-status="' + esc(q.status) + '" data-prev="' + esc(q.status) + '" aria-label="Status for ' + esc(q.name) + '">' +
          STATUSES.map(function (s) { return '<option' + (s === q.status ? ' selected' : '') + '>' + s + '</option>'; }).join('') +
        '</select></td>' +
      '</tr>';
    }).join('');

    host.innerHTML = '<table class="inq-table"><thead><tr>' +
      '<th>Customer</th><th>Reply</th><th>Type</th><th>Item</th><th>Preferred date</th><th>Message</th><th>Status</th>' +
      '</tr></thead><tbody>' + rows + '</tbody></table>';
  }

  function changeStatus(select) {
    var id = select.closest('tr').getAttribute('data-id');
    var next = select.value;
    var prev = select.getAttribute('data-prev');
    select.disabled = true;
    api('/admin/inquiries/' + id, { method: 'PATCH', body: { status: next } })
      .then(function () {
        select.setAttribute('data-status', next);
        select.setAttribute('data-prev', next);
        toast('Marked as ' + next);
        refreshSummary();
        if (state.statusFilter && state.statusFilter !== next) loadInquiries();
      })
      .catch(function (e) {
        select.value = prev;
        toast(e.message, true);
      })
      .then(function () { select.disabled = false; });
  }

  /* ------------------------------- init ------------------------------- */

  function bind() {
    $('#login-form').addEventListener('submit', function (e) {
      e.preventDefault();
      login($('#login-email').value.trim(), $('#login-password').value);
    });
    $('#demo-fill').addEventListener('click', function () {
      $('#login-email').value = C.demoEmail || '';
      $('#login-password').value = C.demoPassword || '';
      showError($('#login-error'), '');
      $('#login-submit').focus();
    });
    $('#logout-btn').addEventListener('click', function () { signOut(''); });

    $$('.tab').forEach(function (t) {
      t.addEventListener('click', function () { switchTab(t.getAttribute('data-tab')); });
    });

    var reloadProducts = debounce(loadProducts, 250);
    $('#product-search').addEventListener('input', reloadProducts);
    $('#product-category').addEventListener('change', loadProducts);
    $('#product-stock').addEventListener('change', loadProducts);
    $('#add-item-btn').addEventListener('click', function () { openProductDialog(null); });

    $('#product-grid').addEventListener('click', function (e) {
      var btn = e.target.closest('[data-action]');
      if (!btn) return;
      var id = btn.closest('.item').getAttribute('data-id');
      var p = findProduct(id);
      if (!p) return;
      var action = btn.getAttribute('data-action');
      if (action === 'toggle') toggleStock(id, btn);
      else if (action === 'edit') openProductDialog(p);
      else if (action === 'delete') askDelete(p);
    });

    $('#product-form').addEventListener('submit', submitProduct);
    $('#product-cancel').addEventListener('click', closeProductDialog);
    $('#product-dialog').addEventListener('cancel', function () {
      $$('#pf-category option[data-extra]').forEach(function (o) { o.remove(); });
    });
    $('#pf-image').addEventListener('input', debounce(updatePreview, 300));

    $('#confirm-cancel').addEventListener('click', function () { $('#confirm-dialog').close(); });
    $('#confirm-delete').addEventListener('click', confirmDelete);

    $('#status-pills').addEventListener('click', function (e) {
      var pill = e.target.closest('.pill');
      if (!pill) return;
      state.statusFilter = pill.getAttribute('data-status');
      $$('.pill').forEach(function (p) { p.setAttribute('aria-pressed', p === pill ? 'true' : 'false'); });
      loadInquiries();
    });
    $('#inquiry-type').addEventListener('change', function (e) {
      state.typeFilter = e.target.value;
      loadInquiries();
    });
    $('#inquiry-list').addEventListener('change', function (e) {
      if (e.target.classList.contains('status-select')) changeStatus(e.target);
    });
  }

  function init() {
    applyBranding();
    bind();
    state.token = loadToken();
    // Works with a stored token or with the HttpOnly cookie set at login.
    api('/auth/me')
      .then(function (data) { state.user = data.user; showDashboard(); })
      .catch(function () {
        state.token = null;
        storeToken(null);
        showLogin('');
      });
  }

  init();
})();
