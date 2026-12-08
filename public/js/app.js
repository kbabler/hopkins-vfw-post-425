(() => {
  const STORAGE_KEY = 'hopkins-vfw-post-425-v2';
  const SITE_ADMIN_TOKEN_KEY = 'hopkins-vfw-site-admin-token';
  const LEGACY_TOKEN_KEY = 'hopkins-vfw-newsletter-token';
  const DEFAULT_FACEBOOK_URL = 'https://www.facebook.com/HopkinsVFWPost';
  // Official Post location (VFW MN roster / City of Hopkins / OSM "Hopkins VFW" stop)
  const DEFAULT_MAP = { lat: 44.9224, lng: -93.4273 };

  const defaultSettings = {
    announcement:
      'Welcome to Hopkins VFW Post 425! Open to Veterans, Families, and Community Guests.',
    mission:
      'Your local gathering place in Hopkins, MN — weekly meat raffles, taco nights, live music, hall rentals, and support for those who served.',
    address: '100 Shady Oak Rd, Hopkins, MN 55343',
    phone: '(952) 938-9916',
    hours:
      'Mon - Thu: 12:00 PM – 10:00 PM\nFri - Sat: 11:00 AM – 12:00 AM\nSunday: 12:00 PM – 8:00 PM',
    facebookUrl: DEFAULT_FACEBOOK_URL,
    mapLat: DEFAULT_MAP.lat,
    mapLng: DEFAULT_MAP.lng,
  };

  const state = {
    events: [],
    inquiries: [],
    settings: { ...defaultSettings },
    selectedCategory: 'All',
    calendarMode: 'list',
    calendarMonth: new Date(2026, 11, 1),
    isManagerLoggedIn: false,
    managerEmail: '',
    adminInquiryFilter: 'All',
    pendingImport: [],
    lastNewsletterHtml: '',
    lastNewsletterPlain: '',
    calendarError: false,
    legacyCalendarUploaded: false,
  };

  function loadStore() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return null;
      return JSON.parse(raw);
    } catch {
      return null;
    }
  }

  function saveStore() {
    const existing = loadStore() || {};
    const payload = {
      inquiries: state.inquiries,
      settings: state.settings,
    };
    if (state.legacyCalendarUploaded || existing.legacyCalendarUploaded) {
      payload.legacyCalendarUploaded = true;
    } else if (Array.isArray(existing.events)) {
      payload.events = existing.events;
    }
    localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
  }

  function legacyLocalEvents() {
    if (state.legacyCalendarUploaded) return [];
    const stored = loadStore();
    if (stored?.legacyCalendarUploaded) return [];
    if (!Array.isArray(stored?.events)) return [];
    return stored.events.filter((event) => event && event.title && event.date);
  }

  function chicagoToday() {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: 'America/Chicago',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date());
  }

  function uid(prefix) {
    return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  }

  window.showToast = function showToast(message, type = 'success') {
    const container = document.getElementById('toast-container');
    const toast = document.createElement('div');
    toast.className = `toast ${type}`;
    toast.innerHTML = '<span></span>';
    toast.querySelector('span').textContent = message;
    container.appendChild(toast);
    requestAnimationFrame(() => toast.classList.add('show'));
    setTimeout(() => {
      toast.classList.remove('show');
      setTimeout(() => toast.remove(), 280);
    }, 3500);
  };

  function formatDisplayDate(dateStr) {
    if (!dateStr) return 'TBD';
    const [y, m, d] = dateStr.split('-').map(Number);
    return new Date(y, m - 1, d).toLocaleDateString('en-US', {
      weekday: 'short',
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    });
  }

  function categoryBadgeClass(cat) {
    switch (cat) {
      case 'Raffle & Food':
        return 'badge-raffle';
      case 'Live Music':
        return 'badge-music';
      case 'Post Meeting':
        return 'badge-meeting';
      default:
        return 'badge-community';
    }
  }

  function updateMapEmbed(address, lat, lng) {
    const iframe = document.getElementById('location-map');
    const larger = document.getElementById('map-larger-link');
    const directions = document.getElementById('directions-link');
    if (!iframe || !Number.isFinite(lat) || !Number.isFinite(lng)) return;

    const padLon = 0.015;
    const padLat = 0.0085;
    const west = lng - padLon;
    const south = lat - padLat;
    const east = lng + padLon;
    const north = lat + padLat;
    const bbox = `${west}%2C${south}%2C${east}%2C${north}`;
    iframe.src = `https://www.openstreetmap.org/export/embed.html?bbox=${bbox}&layer=mapnik&marker=${lat}%2C${lng}`;

    const encoded = encodeURIComponent(address || defaultSettings.address);
    if (larger) larger.href = `https://maps.google.com/?q=${encoded}`;
    if (directions) directions.href = `https://maps.google.com/?q=${encoded}`;
  }

  function applySettingsToUI() {
    const s = state.settings;
    document.getElementById('display-announcement').textContent = s.announcement;
    document.getElementById('display-hero-mission').textContent = s.mission;
    document.getElementById('display-address').textContent = s.address;
    document.getElementById('display-phone').textContent = s.phone;
    document.getElementById('display-hours').textContent = s.hours;

    const facebookUrl = s.facebookUrl || DEFAULT_FACEBOOK_URL;
    ['nav-fb-link', 'mobile-fb-link', 'footer-card-fb-link', 'bottom-fb-link', 'facebook-open-link'].forEach((id) => {
      const el = document.getElementById(id);
      if (el) el.href = facebookUrl;
    });
    const plugin = document.getElementById('facebook-page-plugin');
    if (plugin) plugin.setAttribute('data-href', facebookUrl);
    const facebookSection = document.getElementById('on-facebook');
    if (plugin && facebookSection && window.FB?.XFBML) {
      window.FB.XFBML.parse(facebookSection);
    }

    document.getElementById('set-announcement').value = s.announcement;
    document.getElementById('set-mission').value = s.mission;
    document.getElementById('set-address').value = s.address;
    document.getElementById('set-phone').value = s.phone;
    document.getElementById('set-hours').value = s.hours;
    document.getElementById('set-facebook').value = s.facebookUrl;
    document.getElementById('set-map-lat').value = s.mapLat;
    document.getElementById('set-map-lng').value = s.mapLng;

    updateMapEmbed(s.address, Number(s.mapLat), Number(s.mapLng));
  }

  window.filterEvents = function filterEvents(category) {
    state.selectedCategory = category;
    document.querySelectorAll('.cat-btn').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.cat === category);
    });
    renderPublicEvents();
  };

  window.setCalendarDisplayMode = function setCalendarDisplayMode(mode) {
    state.calendarMode = mode;
    document.getElementById('events-list-container').classList.toggle('hidden', mode !== 'list');
    document.getElementById('events-grid-container').classList.toggle('hidden', mode !== 'grid');
    document.getElementById('btn-view-list').classList.toggle('active', mode === 'list');
    document.getElementById('btn-view-grid').classList.toggle('active', mode === 'grid');
    renderPublicEvents();
  };

  window.changeCalendarMonth = function changeCalendarMonth(delta) {
    const cur = state.calendarMonth;
    state.calendarMonth = new Date(cur.getFullYear(), cur.getMonth() + delta, 1);
    renderMonthGrid();
  };

  function activeEvents() {
    return state.events.filter((event) => event.status !== 'CANCELLED');
  }

  function filteredEvents(list) {
    return state.selectedCategory === 'All'
      ? list
      : list.filter((event) => event.category === state.selectedCategory);
  }

  function upcomingEvents() {
    const today = chicagoToday();
    return activeEvents().filter((event) => String(event.date) >= today);
  }

  function renderPublicEvents() {
    const filtered = filteredEvents(upcomingEvents());
    const container = document.getElementById('events-list-container');

    if (state.calendarError) {
      container.innerHTML =
        '<div class="empty-state">Calendar is temporarily unavailable.</div>';
    } else if (!filtered.length) {
      container.innerHTML =
        '<div class="empty-state">No upcoming events found in this category.</div>';
    } else {
      container.innerHTML = filtered
        .map(
          (ev) => `
        <button type="button" class="event-card" onclick="openEventModal('${ev.id}')">
          <div class="event-card-top">
            <span class="badge ${categoryBadgeClass(ev.category)}">${ev.category}</span>
            <span class="event-date-chip">${formatDisplayDate(ev.date)}</span>
          </div>
          <h3>${escapeHtml(ev.title)}</h3>
          <p class="event-meta">${escapeHtml(ev.time)}</p>
          <p>${escapeHtml(ev.description || 'Join us at Hopkins VFW Post 425!')}</p>
          <div class="event-card-foot">
            <span>View Details</span>
          </div>
        </button>`
        )
        .join('');
    }

    renderMonthGrid(filteredEvents(activeEvents()));
  }

  function renderMonthGrid(list = null) {
    const events = list || filteredEvents(activeEvents());
    const year = state.calendarMonth.getFullYear();
    const month = state.calendarMonth.getMonth();
    document.getElementById('calendar-month-label').textContent =
      state.calendarMonth.toLocaleDateString('en-US', { month: 'long', year: 'numeric' });

    const firstDayIndex = new Date(year, month, 1).getDay();
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    const grid = document.getElementById('calendar-days-grid');
    let html = '';

    for (let i = 0; i < firstDayIndex; i += 1) {
      html += '<div class="day-cell empty"></div>';
    }

    for (let day = 1; day <= daysInMonth; day += 1) {
      const dateStr = `${year}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
      const dayEvents = events.filter((e) => e.date === dateStr);
      html += `<div class="day-cell"><span class="day-num">${day}</span>${dayEvents
        .map(
          (ev) =>
            `<button type="button" class="day-event badge ${categoryBadgeClass(ev.category)}" onclick="openEventModal('${ev.id}')">${escapeHtml(ev.title)}</button>`
        )
        .join('')}</div>`;
    }

    grid.innerHTML = html;
  }

  function escapeHtml(value) {
    return String(value ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  window.openEventModal = function openEventModal(eventId) {
    const ev = state.events.find((e) => e.id === eventId);
    if (!ev) return;
    document.getElementById('modal-ev-category').textContent = ev.category;
    document.getElementById('modal-ev-category').className = `badge ${categoryBadgeClass(ev.category)}`;
    document.getElementById('modal-ev-title').textContent = ev.title;
    document.getElementById('modal-ev-date').textContent = formatDisplayDate(ev.date);
    document.getElementById('modal-ev-time').textContent = ev.time;
    document.getElementById('modal-ev-desc').textContent =
      ev.description || 'Open to members and guests at Hopkins VFW Post 425.';
    document.getElementById('event-modal').classList.remove('hidden');
  };

  window.closeEventModal = function closeEventModal() {
    document.getElementById('event-modal').classList.add('hidden');
  };

  window.selectInquiryTab = function selectInquiryTab(tab) {
    const rentalForm = document.getElementById('form-rental');
    const memberForm = document.getElementById('form-membership');
    const tabRental = document.getElementById('tab-rental');
    const tabMember = document.getElementById('tab-membership');

    if (tab === 'rental') {
      rentalForm.classList.remove('hidden');
      memberForm.classList.add('hidden');
      tabRental.className = 'active-rental';
      tabMember.className = '';
    } else {
      memberForm.classList.remove('hidden');
      rentalForm.classList.add('hidden');
      tabMember.className = 'active-membership';
      tabRental.className = '';
    }
  };

  window.handleInquirySubmit = async function handleInquirySubmit(e, inquiryType) {
    e.preventDefault();
    const form = e.target;
    const formData = new FormData(form);
    const payload = {
      type: inquiryType,
      status: 'New',
      createdAt: Date.now(),
      name: String(formData.get('name') || '').trim(),
      email: String(formData.get('email') || '').trim(),
      phone: String(formData.get('phone') || '').trim(),
      notes: String(formData.get('notes') || '').trim(),
      hp_field: String(formData.get('hp_field') || '').trim(),
    };

    if (inquiryType === 'Hall Rental') {
      payload.eventDate = formData.get('eventDate');
      payload.guests = formData.get('guests');
      payload.eventType = String(formData.get('eventType') || 'General Event').trim();
    } else {
      payload.membershipType = formData.get('membershipType');
      payload.serviceDetails = String(formData.get('serviceDetails') || '').trim();
    }

    try {
      state.inquiries.unshift({ id: uid('inq'), ...payload });
      saveStore();
      renderAdminInquiries();

      fetch('/api/notify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      }).catch((err) => console.warn('Email notification skipped:', err));

      form.reset();
      showToast(`Thank you! Your ${inquiryType} inquiry has been sent to Post 425 leadership.`);
    } catch (err) {
      console.error(err);
      showToast('Could not submit inquiry right now. Please call the Post.', 'error');
    }
  };

  window.switchView = function switchView(view) {
    const pub = document.getElementById('public-view');
    const mgr = document.getElementById('manager-view');
    if (view === 'manager') {
      pub.classList.add('hidden');
      mgr.classList.remove('hidden');
      updateManagerAuthUI();
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } else {
      mgr.classList.add('hidden');
      pub.classList.remove('hidden');
    }
  };

  window.openManagerPortal = function openManagerPortal() {
    switchView('manager');
  };

  window.closeMobileMenu = function closeMobileMenu() {
    document.getElementById('mobile-menu').classList.remove('open');
  };

  function updateManagerAuthUI() {
    const loginCard = document.getElementById('manager-login-card');
    const dashboard = document.getElementById('manager-dashboard');
    const footerText = document.getElementById('footer-manager-text');

    if (state.isManagerLoggedIn) {
      loginCard.classList.add('hidden');
      dashboard.classList.remove('hidden');
      document.getElementById('manager-user-badge').textContent = state.managerEmail;
      if (footerText) footerText.textContent = 'Manager Dashboard';
      renderNewsletterPicker();
    } else {
      loginCard.classList.remove('hidden');
      dashboard.classList.add('hidden');
      if (footerText) footerText.textContent = 'Manager Login';
    }
  }

  window.handleManagerLogin = function handleManagerLogin(e) {
    e.preventDefault();
    const email = document.getElementById('login-email').value.trim();
    const password = document.getElementById('login-password').value;
    const errEl = document.getElementById('login-error-msg');
    errEl.classList.add('hidden');

    if (password.length < 6) {
      errEl.textContent = 'Password must be at least 6 characters.';
      errEl.classList.remove('hidden');
      return;
    }

    // Phase 1: local demo auth. Replace with real restricted accounts before go-live.
    state.isManagerLoggedIn = true;
    state.managerEmail = email;
    updateManagerAuthUI();
    showToast('Signed in to Manager Portal');
  };

  window.demoManagerLogin = function demoManagerLogin() {
    state.isManagerLoggedIn = true;
    state.managerEmail = 'kb@krisbabler.com (Demo)';
    updateManagerAuthUI();
    showToast('Logged in with Demo Manager Account');
  };

  window.handleManagerLogout = function handleManagerLogout() {
    state.isManagerLoggedIn = false;
    state.managerEmail = '';
    updateManagerAuthUI();
    switchView('public');
    showToast('Signed out of Manager Portal', 'info');
  };

  window.switchDashboardTab = function switchDashboardTab(tabName) {
    ['events', 'newsletter', 'subscribers', 'inquiries', 'settings'].forEach((t) => {
      document.getElementById(`dash-panel-${t}`).classList.toggle('hidden', t !== tabName);
      document.getElementById(`dash-tab-${t}`).classList.toggle('active', t === tabName);
    });
    if (tabName === 'newsletter') {
      refreshEvents().then(() => refreshNewsletterPreview());
    }
    if (tabName === 'subscribers') {
      ensureSiteAdminToken();
      loadNewsletterSubscribers();
    }
  };

  window.saveEvent = async function saveEvent(e) {
    e.preventDefault();
    const editId = document.getElementById('edit-event-id').value;
    const eventData = {
      title: document.getElementById('ev-title').value.trim(),
      date: document.getElementById('ev-date').value,
      time: document.getElementById('ev-time').value.trim(),
      category: document.getElementById('ev-category').value,
      description: document.getElementById('ev-desc').value.trim(),
    };
    if (!getSiteAdminToken()) {
      showToast('Enter the site admin token before changing the calendar.', 'error');
      return;
    }

    try {
      const res = await fetch('/api/events', {
        method: editId ? 'PUT' : 'POST',
        headers: authHeaders(true),
        body: JSON.stringify(editId ? { id: editId, ...eventData } : eventData),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        showToast(data.error || 'Could not save the event.', 'error');
        return;
      }
      showToast(editId ? 'Event updated on the shared calendar.' : 'New event published to the shared calendar.');
      resetEventForm();
      await refreshEvents();
    } catch (err) {
      console.error(err);
      showToast('Could not reach the calendar. Nothing was saved on this device.', 'error');
    }
  };

  window.editEvent = function editEvent(id) {
    const ev = state.events.find((e) => e.id === id);
    if (!ev) return;
    document.getElementById('edit-event-id').value = ev.id;
    document.getElementById('ev-title').value = ev.title;
    document.getElementById('ev-date').value = ev.date;
    document.getElementById('ev-time').value = ev.time;
    document.getElementById('ev-category').value = ev.category;
    document.getElementById('ev-desc').value = ev.description || '';
    document.getElementById('event-form-title').textContent = 'Edit Calendar Event';
    document.getElementById('ev-submit-label').textContent = 'Update Event';
    document.getElementById('ev-cancel-edit').classList.remove('hidden');
  };

  window.resetEventForm = function resetEventForm() {
    document.getElementById('admin-event-form').reset();
    document.getElementById('edit-event-id').value = '';
    document.getElementById('event-form-title').textContent = 'Add New Calendar Event';
    document.getElementById('ev-submit-label').textContent = 'Publish Event';
    document.getElementById('ev-cancel-edit').classList.add('hidden');
  };

  window.deleteEvent = async function deleteEvent(id) {
    if (!getSiteAdminToken()) {
      showToast('Enter the site admin token before changing the calendar.', 'error');
      return;
    }
    try {
      const res = await fetch(`/api/events?id=${encodeURIComponent(id)}`, {
        method: 'DELETE',
        headers: authHeaders(true),
        body: JSON.stringify({ id }),
        cache: 'no-store',
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (res.status === 404) await refreshEvents();
        showToast(data.error || 'Could not remove the event.', res.status === 404 ? 'info' : 'error');
        return;
      }
      showToast('Event removed from the calendar. Subscribers will see it cancelled.', 'info');
      await refreshEvents();
    } catch (err) {
      console.error(err);
      showToast('Could not reach the calendar.', 'error');
    }
  };

  function renderAdminEvents() {
    const container = document.getElementById('admin-events-list');
    if (state.calendarError) {
      container.innerHTML =
        '<p class="empty-state" style="padding:1.5rem">Calendar is temporarily unavailable.</p>';
      return;
    }
    const events = activeEvents();
    if (!events.length) {
      container.innerHTML =
        '<p class="empty-state" style="padding:1.5rem">No events scheduled yet. Use the form or import an ICS/CSV file.</p>';
      return;
    }

    container.innerHTML = events
      .map(
        (ev) => `
      <div class="admin-item">
        <div>
          <div style="display:flex;gap:0.45rem;align-items:center;flex-wrap:wrap">
            <span class="badge ${categoryBadgeClass(ev.category)}">${ev.category}</span>
            <span style="font-size:0.75rem;font-weight:800;color:#475569">${formatDisplayDate(ev.date)} • ${escapeHtml(ev.time)}</span>
          </div>
          <h4 style="margin:0.4rem 0 0;color:var(--navy-900)">${escapeHtml(ev.title)}</h4>
        </div>
        <div class="admin-item-actions">
          <button type="button" class="mini-btn" onclick="editEvent('${ev.id}')">Edit</button>
          <button type="button" class="mini-btn danger" onclick="deleteEvent('${ev.id}')">Remove</button>
        </div>
      </div>`
      )
      .join('');
  }

  /* ---------- Calendar file import (ICS / CSV) ---------- */

  function setImportUi(pending, message, isError = false) {
    state.pendingImport = pending || [];
    const status = document.getElementById('import-status');
    const preview = document.getElementById('import-preview');
    const confirmBtn = document.getElementById('import-confirm-btn');
    const clearBtn = document.getElementById('import-clear-btn');
    const label = document.getElementById('import-confirm-label');

    status.textContent = message || '';
    status.classList.toggle('error', Boolean(isError));

    if (!state.pendingImport.length) {
      preview.classList.add('hidden');
      preview.innerHTML = '';
      confirmBtn.classList.add('hidden');
      clearBtn.classList.add('hidden');
      return;
    }

    preview.classList.remove('hidden');
    confirmBtn.classList.remove('hidden');
    clearBtn.classList.remove('hidden');
    label.textContent = `Merge ${state.pendingImport.length} event${state.pendingImport.length === 1 ? '' : 's'}`;
    preview.innerHTML = state.pendingImport
      .slice(0, 12)
      .map(
        (ev) =>
          `<div class="import-preview-row"><strong>${escapeHtml(ev.title)}</strong><span>${escapeHtml(ev.date)} · ${escapeHtml(ev.time)} · ${escapeHtml(ev.category)}</span></div>`
      )
      .join('') +
      (state.pendingImport.length > 12
        ? `<div class="import-preview-row muted">…and ${state.pendingImport.length - 12} more</div>`
        : '');
  }

  window.clearCalendarImport = function clearCalendarImport() {
    const input = document.getElementById('calendar-import-file');
    if (input) input.value = '';
    setImportUi([], '');
  };

  window.confirmCalendarImport = async function confirmCalendarImport() {
    if (!state.pendingImport.length) return;
    if (!getSiteAdminToken()) {
      showToast('Enter the site admin token before importing.', 'error');
      return;
    }
    const skipDuplicates = document.getElementById('import-skip-duplicates').checked;
    try {
      const res = await fetch('/api/events/import', {
        method: 'POST',
        headers: authHeaders(true),
        body: JSON.stringify({ events: state.pendingImport, skipDuplicates }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        showToast(data.error || 'Could not import events.', 'error');
        return;
      }
      const added = Number(data.added || 0);
      const skipped = Number(data.skipped || 0);
      clearCalendarImport();
      await refreshEvents();
      showToast(
        added
          ? `Imported ${added} event${added === 1 ? '' : 's'}${skipped ? ` (${skipped} duplicate${skipped === 1 ? '' : 's'} skipped)` : ''}.`
          : `No new events imported${skipped ? ` (${skipped} duplicate${skipped === 1 ? '' : 's'} skipped)` : ''}.`,
        added ? 'success' : 'info'
      );
    } catch (err) {
      console.error(err);
      showToast('Could not reach the calendar.', 'error');
    }
  };

  async function handleCalendarFile(file) {
    if (!file) return;
    if (!getSiteAdminToken()) {
      setImportUi([], 'Enter the site admin token before importing.', true);
      return;
    }
    const defaultCategory = document.getElementById('import-default-category').value || 'Community';
    const text = await file.text();

    try {
      const res = await fetch('/api/events/import', {
        method: 'POST',
        headers: authHeaders(true),
        body: JSON.stringify({
          preview: true,
          text,
          filename: file.name,
          defaultCategory,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Could not parse calendar file.');
      const parsed = Array.isArray(data.events) ? data.events : [];
      if (!parsed.length) {
        setImportUi([], 'No events found in that file.', true);
        return;
      }
      setImportUi(
        parsed,
        `Ready to merge ${parsed.length} event${parsed.length === 1 ? '' : 's'} from ${file.name}.`
      );
    } catch (err) {
      console.error(err);
      setImportUi([], err.message || 'Could not parse calendar file.', true);
    }
  }

  window.uploadLegacyCalendar = async function uploadLegacyCalendar() {
    const legacy = legacyLocalEvents();
    const status = document.getElementById('legacy-calendar-status');
    if (!legacy.length) {
      updateLegacyUploadUi();
      return;
    }
    if (!getSiteAdminToken()) {
      if (status) status.textContent = 'Enter the site admin token before uploading.';
      showToast('Enter the site admin token before uploading.', 'error');
      return;
    }
    if (status) status.textContent = 'Uploading this browser’s calendar…';
    try {
      const res = await fetch('/api/events/import', {
        method: 'POST',
        headers: authHeaders(true),
        body: JSON.stringify({
          events: legacy.map((event) => ({
            title: event.title,
            date: event.date,
            time: event.time,
            category: event.category,
            description: event.description || '',
            source: event.source === 'ics' || event.source === 'csv' ? event.source : 'manual',
          })),
          skipDuplicates: true,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (status) status.textContent = data.error || 'Upload failed.';
        showToast(data.error || 'Could not upload the local calendar.', 'error');
        return;
      }
      state.legacyCalendarUploaded = true;
      const existing = loadStore() || {};
      localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({
          inquiries: state.inquiries.length ? state.inquiries : existing.inquiries || [],
          settings: state.settings || existing.settings,
          legacyCalendarUploaded: true,
        })
      );
      updateLegacyUploadUi();
      await refreshEvents();
      const added = Number(data.added || 0);
      showToast(
        added
          ? `Uploaded ${added} event${added === 1 ? '' : 's'} from this browser.`
          : 'Local calendar merged. Matching events were already on the shared calendar.',
        'success'
      );
    } catch (err) {
      console.error(err);
      if (status) status.textContent = 'Could not reach the calendar.';
      showToast('Could not reach the calendar.', 'error');
    }
  };

  /* ---------- Newsletter builder ---------- */

  function renderNewsletterPicker() {
    const picker = document.getElementById('nl-events-picker');
    if (!picker) return;

    const sorted = activeEvents().sort((a, b) => String(a.date).localeCompare(String(b.date)));
    if (state.calendarError) {
      picker.innerHTML = '<p class="empty-state" style="padding:0.75rem">Calendar is temporarily unavailable.</p>';
      return;
    }
    if (!sorted.length) {
      picker.innerHTML = '<p class="empty-state" style="padding:0.75rem">No calendar events yet. Add or import events first.</p>';
      return;
    }

    picker.innerHTML = sorted
      .map((ev) => {
        const checked = document.getElementById(`nl-ev-${ev.id}`)?.checked;
        const defaultChecked = checked == null ? true : checked;
        return `
        <label class="check-row nl-event-row">
          <input type="checkbox" class="nl-event-check" id="nl-ev-${ev.id}" data-event-id="${ev.id}" ${defaultChecked ? 'checked' : ''}>
          <span><strong>${escapeHtml(ev.title)}</strong><br><span class="muted">${formatDisplayDate(ev.date)} · ${escapeHtml(ev.time)} · ${escapeHtml(ev.category)}</span></span>
        </label>`;
      })
      .join('');

    picker.querySelectorAll('.nl-event-check').forEach((el) => {
      el.addEventListener('change', () => refreshNewsletterPreview());
    });
  }

  window.newsletterSelectEvents = function newsletterSelectEvents(selectAll) {
    document.querySelectorAll('.nl-event-check').forEach((el) => {
      el.checked = Boolean(selectAll);
    });
    refreshNewsletterPreview();
  };

  function selectedNewsletterEvents() {
    const ids = [...document.querySelectorAll('.nl-event-check:checked')].map((el) => el.dataset.eventId);
    return state.events
      .filter((ev) => ids.includes(ev.id))
      .sort((a, b) => String(a.date).localeCompare(String(b.date)));
  }

  function buildNewsletterContent() {
    const s = state.settings;
    const subject = document.getElementById('nl-subject')?.value.trim() || 'Hopkins VFW Post 425 Update';
    const intro = document.getElementById('nl-intro')?.value.trim() || '';
    const closing = document.getElementById('nl-closing')?.value.trim() || '';
    const includeAnnouncement = document.getElementById('nl-include-announcement')?.checked;
    const includeMission = document.getElementById('nl-include-mission')?.checked;
    const includeLocation = document.getElementById('nl-include-location')?.checked;
    const includeFacebook = document.getElementById('nl-include-facebook')?.checked;
    const events = selectedNewsletterEvents();

    const eventRowsHtml = events.length
      ? events
          .map(
            (ev) => `
            <tr>
              <td style="padding:14px 16px;border-bottom:1px solid #C6C8CA;font-family:Georgia,'Times New Roman',serif;color:#231F20;vertical-align:top;">
                <div style="font-family:Roboto,Helvetica,Arial,sans-serif;font-size:12px;font-weight:700;letter-spacing:0.04em;text-transform:uppercase;color:#991A1E;margin-bottom:4px;">${escapeHtml(ev.category)}</div>
                <div style="font-family:Roboto,Helvetica,Arial,sans-serif;font-size:18px;font-weight:700;color:#231F20;margin-bottom:6px;">${escapeHtml(ev.title)}</div>
                <div style="font-family:Roboto,Helvetica,Arial,sans-serif;font-size:13px;color:#626366;margin-bottom:8px;">${escapeHtml(formatDisplayDate(ev.date))} · ${escapeHtml(ev.time)}</div>
                <div style="font-size:15px;line-height:1.55;">${escapeHtml(ev.description || 'Join us at Hopkins VFW Post 425.')}</div>
              </td>
            </tr>`
          )
          .join('')
      : `<tr><td style="padding:16px;font-family:Georgia,serif;color:#767779;">No events selected for this issue.</td></tr>`;

    const announcementHtml = includeAnnouncement
      ? `<tr><td style="padding:12px 16px;background:#164C83;color:#FFFFFF;font-family:Roboto,Helvetica,Arial,sans-serif;font-size:14px;font-weight:500;">${escapeHtml(s.announcement)}</td></tr>`
      : '';

    const missionHtml = includeMission
      ? `<tr><td style="padding:16px;font-family:Georgia,'Times New Roman',serif;font-size:15px;line-height:1.6;color:#231F20;">${escapeHtml(s.mission)}</td></tr>`
      : '';

    const locationHtml = includeLocation
      ? `<tr><td style="padding:16px;border-top:3px solid #A79055;font-family:Roboto,Helvetica,Arial,sans-serif;font-size:14px;color:#231F20;line-height:1.55;">
          <strong style="display:block;margin-bottom:6px;letter-spacing:0.04em;text-transform:uppercase;font-size:12px;color:#991A1E;">Visit Post 425</strong>
          ${escapeHtml(s.address)}<br>
          ${escapeHtml(s.phone)}<br>
          <span style="white-space:pre-line;color:#626366;">${escapeHtml(s.hours)}</span>
        </td></tr>`
      : '';

    const facebookHtml = includeFacebook
      ? `<tr><td style="padding:14px 16px;font-family:Roboto,Helvetica,Arial,sans-serif;font-size:14px;">
          <a href="${escapeHtml(s.facebookUrl || DEFAULT_FACEBOOK_URL)}" style="color:#164C83;font-weight:700;">Follow Hopkins VFW on Facebook</a>
        </td></tr>`
      : '';

    const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${escapeHtml(subject)}</title>
</head>
<body style="margin:0;padding:0;background:#F5F5F6;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#F5F5F6;padding:24px 12px;">
    <tr>
      <td align="center">
        <table role="presentation" width="600" cellpadding="0" cellspacing="0" style="max-width:600px;width:100%;background:#FFFFFF;border:1px solid #C6C8CA;">
          <tr>
            <td style="background:#231F20;padding:22px 20px;border-bottom:4px solid #A79055;">
              <div style="font-family:Roboto,Helvetica,Arial,sans-serif;font-size:12px;letter-spacing:0.12em;text-transform:uppercase;color:#A79055;margin-bottom:8px;">Veterans of Foreign Wars</div>
              <div style="font-family:Roboto,Helvetica,Arial,sans-serif;font-size:24px;font-weight:700;color:#FFFFFF;line-height:1.25;">Hopkins VFW Post 425</div>
              <div style="font-family:Roboto,Helvetica,Arial,sans-serif;font-size:12px;letter-spacing:0.08em;text-transform:uppercase;color:#C6C8CA;margin-top:8px;">NO ONE DOES MORE FOR VETERANS</div>
            </td>
          </tr>
          ${announcementHtml}
          <tr>
            <td style="padding:20px 16px 8px;font-family:Roboto,Helvetica,Arial,sans-serif;font-size:20px;font-weight:700;color:#231F20;">${escapeHtml(subject)}</td>
          </tr>
          ${
            intro
              ? `<tr><td style="padding:0 16px 16px;font-family:Georgia,'Times New Roman',serif;font-size:16px;line-height:1.6;color:#231F20;">${escapeHtml(intro)}</td></tr>`
              : ''
          }
          ${missionHtml}
          <tr>
            <td style="padding:8px 16px 4px;font-family:Roboto,Helvetica,Arial,sans-serif;font-size:13px;font-weight:700;letter-spacing:0.08em;text-transform:uppercase;color:#991A1E;">Upcoming Events</td>
          </tr>
          ${eventRowsHtml}
          ${
            closing
              ? `<tr><td style="padding:18px 16px;font-family:Georgia,'Times New Roman',serif;font-size:15px;line-height:1.6;color:#231F20;">${escapeHtml(closing)}</td></tr>`
              : ''
          }
          ${locationHtml}
          ${facebookHtml}
          <tr>
            <td style="padding:14px 16px;background:#231F20;color:#C6C8CA;font-family:Roboto,Helvetica,Arial,sans-serif;font-size:12px;text-align:center;">
              George R. Wolff VFW Post 425 · Hopkins, Minnesota<br>
              FOR VETERANS
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;

    const plainParts = [
      subject,
      '',
      intro,
      includeAnnouncement ? `Announcement: ${s.announcement}` : '',
      includeMission ? s.mission : '',
      '',
      'Upcoming Events',
      ...events.map(
        (ev) =>
          `- ${ev.title} | ${formatDisplayDate(ev.date)} | ${ev.time} | ${ev.category}\n  ${ev.description || ''}`
      ),
      '',
      closing,
      includeLocation ? `\nVisit: ${s.address}\nPhone: ${s.phone}\nHours:\n${s.hours}` : '',
      includeFacebook ? `\nFacebook: ${s.facebookUrl || DEFAULT_FACEBOOK_URL}` : '',
      '',
      'NO ONE DOES MORE FOR VETERANS',
    ].filter((part, idx, arr) => !(part === '' && arr[idx - 1] === ''));

    return {
      subject,
      html,
      plain: plainParts.join('\n').trim(),
    };
  }

  window.refreshNewsletterPreview = function refreshNewsletterPreview() {
    const built = buildNewsletterContent();
    state.lastNewsletterHtml = built.html;
    state.lastNewsletterPlain = built.plain;
    const frame = document.getElementById('nl-preview-frame');
    if (frame) {
      frame.srcdoc = built.html;
    }
  };

  window.downloadNewsletterHtml = function downloadNewsletterHtml() {
    refreshNewsletterPreview();
    const blob = new Blob([state.lastNewsletterHtml], { type: 'text/html;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    const stamp = new Date().toISOString().slice(0, 10);
    a.href = url;
    a.download = `hopkins-vfw-post-425-newsletter-${stamp}.html`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    showToast('Newsletter HTML downloaded.');
  };

  async function copyText(text, successMsg) {
    try {
      await navigator.clipboard.writeText(text);
      showToast(successMsg);
    } catch {
      showToast('Could not copy to clipboard. Download HTML instead.', 'error');
    }
  }

  window.copyNewsletterHtml = function copyNewsletterHtml() {
    refreshNewsletterPreview();
    copyText(state.lastNewsletterHtml, 'Email-ready HTML copied to clipboard.');
  };

  window.copyNewsletterPlain = function copyNewsletterPlain() {
    refreshNewsletterPreview();
    copyText(state.lastNewsletterPlain, 'Plain-text newsletter copied to clipboard.');
  };

  /* ---------- Public newsletter signup + admin subscriber list ---------- */

  state.subscribers = [];

  function defaultLocalToken() {
    const host = window.location.hostname;
    if (host === '127.0.0.1' || host === 'localhost') return 'local-dev-token';
    return '';
  }

  function readStoredAdminToken() {
    return localStorage.getItem(SITE_ADMIN_TOKEN_KEY) || localStorage.getItem(LEGACY_TOKEN_KEY) || '';
  }

  function ensureSiteAdminToken() {
    const input = document.getElementById('site-admin-token');
    if (!input || input.value.trim()) return input?.value?.trim() || '';
    input.value = readStoredAdminToken() || defaultLocalToken();
    return input.value.trim();
  }

  function getSiteAdminToken() {
    const input = document.getElementById('site-admin-token');
    const fromInput = input?.value?.trim() || '';
    if (fromInput) {
      localStorage.setItem(SITE_ADMIN_TOKEN_KEY, fromInput);
      return fromInput;
    }
    return readStoredAdminToken();
  }

  function authHeaders(json) {
    const headers = {};
    if (json) headers['Content-Type'] = 'application/json';
    const token = getSiteAdminToken();
    if (token) headers.Authorization = `Bearer ${token}`;
    const email = String(state.managerEmail || '').trim().toLowerCase();
    if (email.includes('@') && !email.includes(' ')) headers['X-Manager-Email'] = email;
    return headers;
  }

  function setCalendarSync(message, isError = false) {
    const status = document.getElementById('calendar-sync-status');
    const label = document.getElementById('calendar-sync-label');
    if (status) {
      status.textContent = message || '';
      status.classList.toggle('error', isError);
    }
    if (label) label.textContent = isError ? 'Calendar unavailable' : 'Shared Post calendar';
  }

  function updateLegacyUploadUi() {
    const box = document.getElementById('legacy-calendar-upload');
    if (!box) return;
    box.classList.toggle('hidden', legacyLocalEvents().length === 0);
  }

  async function refreshEvents() {
    try {
      const res = await fetch(`/api/events?all=1&_=${Date.now()}`, {
        headers: { Accept: 'application/json' },
        cache: 'no-store',
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Calendar request failed');
      state.events = (Array.isArray(data.events) ? data.events : []).filter(
        (event) => event.status !== 'CANCELLED'
      );
      state.calendarError = false;
      const where = data.backend === 'vercel-kv' ? 'Vercel KV' : 'shared calendar';
      setCalendarSync(`Synced with the ${where}. Last save wins if two officers edit at once.`);
    } catch (err) {
      console.error(err);
      state.events = [];
      state.calendarError = true;
      setCalendarSync('Calendar is temporarily unavailable.', true);
    }
    renderPublicEvents();
    renderAdminEvents();
    renderNewsletterPicker();
  }

  window.handleNewsletterSignup = async function handleNewsletterSignup(e) {
    e.preventDefault();
    const form = e.target;
    const emailInput = document.getElementById('newsletter-email');
    const status = document.getElementById('newsletter-signup-status');
    const email = String(emailInput?.value || '').trim();
    const hpField = String(form.querySelector('[name="hp_field"]')?.value || '').trim();
    status.classList.remove('error');
    status.textContent = 'Signing you up…';

    try {
      const res = await fetch('/api/newsletter', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, source: 'site-signup', hp_field: hpField }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        status.classList.add('error');
        status.textContent = data.error || 'Could not join the newsletter right now.';
        showToast(status.textContent, 'error');
        return;
      }
      status.textContent = data.message || 'Thanks — you are on the list.';
      showToast(status.textContent, data.alreadySubscribed ? 'info' : 'success');
      form.reset();
    } catch (err) {
      console.error(err);
      status.classList.add('error');
      status.textContent = 'Network error. Please try again or call the Post.';
      showToast(status.textContent, 'error');
    }
  };

  window.loadNewsletterSubscribers = async function loadNewsletterSubscribers() {
    const status = document.getElementById('subscribers-status');
    const listEl = document.getElementById('admin-subscribers-list');
    const badge = document.getElementById('subscriber-count-badge');
    const token = getSiteAdminToken();
    if (!token) {
      status.classList.add('error');
      status.textContent = 'Enter the site admin token to load the durable subscriber list.';
      listEl.innerHTML = '';
      if (badge) badge.textContent = '0';
      return;
    }

    status.classList.remove('error');
    status.textContent = 'Loading subscribers…';
    try {
      const res = await fetch('/api/newsletter', {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        status.classList.add('error');
        status.textContent = data.error || 'Could not load subscribers.';
        listEl.innerHTML = '';
        return;
      }
      state.subscribers = Array.isArray(data.subscribers) ? data.subscribers : [];
      if (badge) badge.textContent = String(state.subscribers.length);
      status.textContent = `${state.subscribers.length} subscriber${state.subscribers.length === 1 ? '' : 's'} (${data.backend || 'store'})`;
      if (!state.subscribers.length) {
        listEl.innerHTML = '<div class="empty-state">No newsletter signups yet.</div>';
        return;
      }
      listEl.innerHTML = state.subscribers
        .map(
          (row) => `
        <div class="admin-item">
          <div>
            <h4 style="margin:0;color:var(--vfw-black)">${escapeHtml(row.email)}</h4>
            <p style="margin:0.35rem 0 0;font-size:0.78rem;color:var(--vfw-gray)">${escapeHtml(row.createdAt || '')}${row.source ? ` · ${escapeHtml(row.source)}` : ''}</p>
          </div>
          <div class="admin-item-actions">
            <button type="button" class="mini-btn danger" onclick='removeNewsletterSubscriber(${JSON.stringify(String(row.email || ""))})'>Remove</button>
          </div>
        </div>`
        )
        .join('');
    } catch (err) {
      console.error(err);
      status.classList.add('error');
      status.textContent = 'Network error loading subscribers.';
    }
  };

  window.exportNewsletterSubscribersCsv = function exportNewsletterSubscribersCsv() {
    if (!state.subscribers.length) {
      showToast('No subscribers to export yet.', 'info');
      return;
    }
    const rows = [['email', 'createdAt', 'source']].concat(
      state.subscribers.map((row) => [row.email || '', row.createdAt || '', row.source || ''])
    );
    const csv = rows
      .map((cols) => cols.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(','))
      .join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `hopkins-vfw-newsletter-subscribers-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    showToast('Subscriber CSV downloaded.');
  };

  window.removeNewsletterSubscriber = async function removeNewsletterSubscriber(email) {
    const token = getSiteAdminToken();
    if (!token) {
      showToast('Enter the site admin token first.', 'error');
      return;
    }
    try {
      const res = await fetch('/api/newsletter', {
        method: 'DELETE',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ email }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        showToast(data.error || 'Could not remove subscriber.', 'error');
        return;
      }
      showToast(`Removed ${email}`, 'info');
      loadNewsletterSubscribers();
    } catch (err) {
      console.error(err);
      showToast('Network error removing subscriber.', 'error');
    }
  };

  window.filterAdminInquiries = function filterAdminInquiries(type) {
    state.adminInquiryFilter = type;
    renderAdminInquiries();
  };

  window.updateInquiryStatus = function updateInquiryStatus(id, newStatus) {
    const item = state.inquiries.find((i) => i.id === id);
    if (item) item.status = newStatus;
    saveStore();
    renderAdminInquiries();
    showToast(`Inquiry marked as ${newStatus}`);
  };

  function renderAdminInquiries() {
    const newCount = state.inquiries.filter((i) => i.status === 'New').length;
    document.getElementById('inquiry-count-badge').textContent = String(newCount);

    const filtered =
      state.adminInquiryFilter === 'All'
        ? state.inquiries
        : state.inquiries.filter((i) => i.type === state.adminInquiryFilter);

    const container = document.getElementById('admin-inquiries-list');
    if (!filtered.length) {
      container.innerHTML =
        '<div class="empty-state">No inquiries received yet. Submissions from the public Hall Rental & Membership forms appear here automatically.</div>';
      return;
    }

    container.innerHTML = filtered
      .map((inq) => {
        const statusColor =
          inq.status === 'New'
            ? 'badge-raffle'
            : inq.status === 'Contacted'
              ? 'badge-music'
              : 'badge-community';
        const details =
          inq.type === 'Hall Rental'
            ? `<strong>Event Date:</strong> ${escapeHtml(inq.eventDate || 'TBD')} • <strong>Guests:</strong> ${escapeHtml(inq.guests || 'N/A')} • <strong>Type:</strong> ${escapeHtml(inq.eventType || 'Event')}`
            : `<strong>Category:</strong> ${escapeHtml(inq.membershipType || 'Veteran')} • <strong>Service/Eligibility:</strong> ${escapeHtml(inq.serviceDetails || 'Not specified')}`;

        return `
        <div class="admin-item" style="display:block">
          <div style="display:flex;justify-content:space-between;gap:0.75rem;flex-wrap:wrap;align-items:flex-start">
            <div>
              <span class="badge ${inq.type === 'Hall Rental' ? 'badge-meeting' : 'badge-music'}" style="margin-right:0.35rem">${escapeHtml(inq.type)}</span>
              <span class="badge ${statusColor}">${escapeHtml(inq.status)}</span>
              <h4 style="margin:0.5rem 0 0.25rem;color:var(--navy-900);font-size:1.1rem">${escapeHtml(inq.name)}</h4>
              <p style="margin:0;font-size:0.8rem;color:#64748b">${escapeHtml(inq.email)} · ${escapeHtml(inq.phone)}</p>
            </div>
            <div style="display:flex;align-items:center;gap:0.45rem">
              <label style="font-size:0.72rem;font-weight:800;color:#64748b">Status:</label>
              <select onchange="updateInquiryStatus('${inq.id}', this.value)" style="border:1px solid #cbd5e1;border-radius:8px;padding:0.35rem 0.5rem;font-size:0.75rem;font-weight:800">
                <option value="New" ${inq.status === 'New' ? 'selected' : ''}>New</option>
                <option value="Contacted" ${inq.status === 'Contacted' ? 'selected' : ''}>Contacted</option>
                <option value="Completed" ${inq.status === 'Completed' ? 'selected' : ''}>Completed / Booked</option>
              </select>
            </div>
          </div>
          <div style="margin-top:0.75rem;background:#fff;border:1px solid var(--line);border-radius:10px;padding:0.7rem 0.85rem;font-size:0.8rem;color:#334155">${details}</div>
          ${inq.notes ? `<p style="margin:0.65rem 0 0;font-size:0.9rem;color:#334155;font-style:italic">"${escapeHtml(inq.notes)}"</p>` : ''}
        </div>`;
      })
      .join('');
  }

  window.saveSiteSettings = function saveSiteSettings(e) {
    e.preventDefault();
    const mapLat = Number(document.getElementById('set-map-lat').value);
    const mapLng = Number(document.getElementById('set-map-lng').value);
    state.settings = {
      announcement: document.getElementById('set-announcement').value.trim(),
      mission: document.getElementById('set-mission').value.trim(),
      address: document.getElementById('set-address').value.trim(),
      phone: document.getElementById('set-phone').value.trim(),
      hours: document.getElementById('set-hours').value.trim(),
      facebookUrl: document.getElementById('set-facebook').value.trim(),
      mapLat: Number.isFinite(mapLat) ? mapLat : DEFAULT_MAP.lat,
      mapLng: Number.isFinite(mapLng) ? mapLng : DEFAULT_MAP.lng,
    };
    saveStore();
    applySettingsToUI();
    showToast('Site content & hours updated live!');
  };

  function migrateSettings(storedSettings) {
    const next = { ...defaultSettings, ...(storedSettings || {}) };

    // Prefer the confirmed public address form; migrate roster-style "Rd S" if still defaulted.
    if (
      !storedSettings?.address ||
      storedSettings.address === '100 Shady Oak Rd S, Hopkins, MN 55343'
    ) {
      next.address = defaultSettings.address;
    }
    if (!storedSettings?.phone || storedSettings.phone === '(952) 938-9946') {
      next.phone = defaultSettings.phone;
    }
    if (!Number.isFinite(Number(next.mapLat)) || !Number.isFinite(Number(next.mapLng))) {
      next.mapLat = DEFAULT_MAP.lat;
      next.mapLng = DEFAULT_MAP.lng;
    }
    // If old wrong defaults somehow persisted without coords, force official pin.
    if (
      Number(next.mapLat) === 44.9236 &&
      Number(next.mapLng) === -93.4105
    ) {
      next.mapLat = DEFAULT_MAP.lat;
      next.mapLng = DEFAULT_MAP.lng;
    }

    const fb = String(next.facebookUrl || '').replace(/\/$/, '');
    if (!fb || fb === 'https://www.facebook.com' || fb === 'http://www.facebook.com') {
      next.facebookUrl = DEFAULT_FACEBOOK_URL;
    }
    return next;
  }

  /* ---------- Hero photo rotator ---------- */

  function initHeroRotator() {
    const root = document.getElementById('hero-rotator');
    if (!root) return;

    const slides = [...root.querySelectorAll('.hero-slide')];
    const dotsWrap = document.getElementById('hero-dots');
    const prevBtn = document.getElementById('hero-prev');
    const nextBtn = document.getElementById('hero-next');
    const pauseBtn = document.getElementById('hero-pause');
    const live = document.getElementById('hero-live');
    if (!slides.length || !dotsWrap || !prevBtn || !nextBtn || !pauseBtn) return;

    let index = 0;
    let timer = null;
    let paused = false;
    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const INTERVAL_MS = 6500;

    slides.forEach((slide, i) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'hero-dot';
      btn.setAttribute('role', 'tab');
      btn.setAttribute('aria-label', `Show photo ${i + 1} of ${slides.length}`);
      btn.setAttribute('aria-selected', i === 0 ? 'true' : 'false');
      btn.addEventListener('click', () => goTo(i, true));
      dotsWrap.appendChild(btn);
    });

    const dots = [...dotsWrap.querySelectorAll('.hero-dot')];

    function announce() {
      const img = slides[index]?.querySelector('img');
      if (live && img) {
        live.textContent = `Photo ${index + 1} of ${slides.length}: ${img.alt || 'Post photo'}`;
      }
    }

    function render() {
      slides.forEach((slide, i) => {
        const active = i === index;
        slide.classList.toggle('is-active', active);
        slide.setAttribute('aria-hidden', active ? 'false' : 'true');
      });
      dots.forEach((dot, i) => {
        dot.setAttribute('aria-selected', i === index ? 'true' : 'false');
      });
      announce();
    }

    function goTo(nextIndex, userInitiated = false) {
      index = (nextIndex + slides.length) % slides.length;
      render();
      if (userInitiated) restartTimer();
    }

    function next(userInitiated = false) {
      goTo(index + 1, userInitiated);
    }

    function prev(userInitiated = false) {
      goTo(index - 1, userInitiated);
    }

    function stopTimer() {
      if (timer) {
        clearInterval(timer);
        timer = null;
      }
    }

    function startTimer() {
      stopTimer();
      if (paused || reduceMotion || slides.length < 2) return;
      timer = setInterval(() => next(false), INTERVAL_MS);
    }

    function restartTimer() {
      if (!paused && !reduceMotion) startTimer();
    }

    function setPaused(nextPaused) {
      paused = nextPaused;
      pauseBtn.setAttribute('aria-pressed', paused ? 'true' : 'false');
      pauseBtn.setAttribute('aria-label', paused ? 'Play photo slideshow' : 'Pause photo slideshow');
      pauseBtn.textContent = paused ? '▶' : '❚❚';
      if (paused) stopTimer();
      else startTimer();
    }

    prevBtn.addEventListener('click', () => prev(true));
    nextBtn.addEventListener('click', () => next(true));
    pauseBtn.addEventListener('click', () => setPaused(!paused));

    root.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        prev(true);
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        next(true);
      }
    });

    root.addEventListener('mouseenter', stopTimer);
    root.addEventListener('mouseleave', () => {
      if (!paused) startTimer();
    });
    root.addEventListener('focusin', stopTimer);
    root.addEventListener('focusout', (e) => {
      if (!root.contains(e.relatedTarget) && !paused) startTimer();
    });

    document.addEventListener('visibilitychange', () => {
      if (document.hidden) stopTimer();
      else if (!paused) startTimer();
    });

    render();
    // Prefer reduced motion: keep manual controls, disable autoplay.
    if (reduceMotion) setPaused(true);
    else startTimer();
  }

  function initReveal() {
    const nodes = document.querySelectorAll('.reveal');
    if (!('IntersectionObserver' in window)) {
      nodes.forEach((n) => n.classList.add('in'));
      return;
    }
    const io = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            entry.target.classList.add('in');
            io.unobserve(entry.target);
          }
        });
      },
      { threshold: 0.12 }
    );
    nodes.forEach((n) => io.observe(n));
  }

  function bindNewsletterLivePreview() {
    ['nl-subject', 'nl-intro', 'nl-closing'].forEach((id) => {
      const el = document.getElementById(id);
      if (!el) return;
      el.addEventListener('input', () => refreshNewsletterPreview());
    });
    [
      'nl-include-announcement',
      'nl-include-mission',
      'nl-include-location',
      'nl-include-facebook',
    ].forEach((id) => {
      const el = document.getElementById(id);
      if (!el) return;
      el.addEventListener('change', () => refreshNewsletterPreview());
    });
  }

  let facebookSdkStarted = false;

  function loadFacebookSdk() {
    if (facebookSdkStarted) return;
    facebookSdkStarted = true;
    window.fbAsyncInit = function fbAsyncInit() {
      window.FB.init({ xfbml: true, version: 'v21.0' });
    };
    const script = document.createElement('script');
    script.async = true;
    script.defer = true;
    script.crossOrigin = 'anonymous';
    script.src = 'https://connect.facebook.net/en_US/sdk.js';
    document.body.appendChild(script);
  }

  function initFacebookSection() {
    const section = document.getElementById('on-facebook');
    if (!section) return;
    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduceMotion) return;
    const start = () => loadFacebookSdk();
    if (!('IntersectionObserver' in window)) {
      start();
      return;
    }
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          start();
          io.disconnect();
        }
      },
      { rootMargin: '240px' }
    );
    io.observe(section);
  }

  async function initApp() {
    const stored = loadStore();
    state.legacyCalendarUploaded = Boolean(stored?.legacyCalendarUploaded);
    state.inquiries = stored?.inquiries || [];
    state.settings = migrateSettings(stored?.settings);
    state.events = [];
    saveStore();

    ensureSiteAdminToken();
    applySettingsToUI();
    updateLegacyUploadUi();
    renderAdminInquiries();
    initHeroRotator();
    initReveal();
    initFacebookSection();
    bindNewsletterLivePreview();
    await refreshEvents();

    document.getElementById('mobile-menu-btn').addEventListener('click', () => {
      document.getElementById('mobile-menu').classList.toggle('open');
    });

    document.getElementById('event-modal').addEventListener('click', (e) => {
      if (e.target.id === 'event-modal') closeEventModal();
    });

    const importInput = document.getElementById('calendar-import-file');
    if (importInput) {
      importInput.addEventListener('change', (e) => {
        const file = e.target.files?.[0];
        if (file) handleCalendarFile(file);
      });
    }

    const tokenInput = document.getElementById('site-admin-token');
    if (tokenInput) {
      tokenInput.addEventListener('change', () => {
        const value = tokenInput.value.trim();
        if (value) localStorage.setItem(SITE_ADMIN_TOKEN_KEY, value);
        else localStorage.removeItem(SITE_ADMIN_TOKEN_KEY);
      });
    }
  }

  document.addEventListener('DOMContentLoaded', initApp);
})();
