(() => {
  const STORAGE_KEY = 'hopkins-vfw-post-425-v2';
  const SITE_ADMIN_TOKEN_KEY = 'hopkins-vfw-site-admin-token';
  const LEGACY_TOKEN_KEY = 'hopkins-vfw-newsletter-token';
  const SESSION_KEY = 'hopkins-vfw-manager-session';
  const GOD_EMAIL = 'kbabler@gmail.com';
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
    series: [],
    inquiries: [],
    settings: { ...defaultSettings },
    selectedCategory: 'All',
    calendarMode: 'list',
    calendarMonth: new Date(2026, 11, 1),
    isManagerLoggedIn: false,
    managerEmail: '',
    managerRole: '',
    managerRoleLabel: '',
    canManageRoster: false,
    canUseNewsletter: false,
    capabilities: {},
    sessionToken: '',
    adminInquiryFilter: 'All',
    pendingImport: [],
    lastNewsletterHtml: '',
    lastNewsletterPlain: '',
    newsletterIssues: [],
    newsletterIssueId: '',
    newsletterDirty: false,
    newsletterHydrating: false,
    newsletterSending: false,
    calendarError: false,
    legacyCalendarUploaded: false,
    pendingLocalSettings: null,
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
    const payload = {};
    if (state.legacyCalendarUploaded || existing.legacyCalendarUploaded) {
      payload.legacyCalendarUploaded = true;
    } else if (Array.isArray(existing.events)) {
      payload.events = existing.events;
    }
    if (state.pendingLocalSettings) payload.settings = state.pendingLocalSettings;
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
      case 'Hall Reserved':
        return 'badge-hall';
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

  function addIsoDays(iso, days) {
    const [year, month, day] = String(iso).split('-').map(Number);
    const utc = new Date(Date.UTC(year, month - 1, day));
    utc.setUTCDate(utc.getUTCDate() + days);
    return utc.toISOString().slice(0, 10);
  }

  function listedEvents() {
    const horizon = addIsoDays(chicagoToday(), 90);
    return filteredEvents(upcomingEvents()).filter(
      (event) => !event.recurrence || String(event.date) <= horizon
    );
  }

  function managedEvents() {
    const source = Array.isArray(state.series) ? state.series : activeEvents();
    return source
      .filter((event) => event.status !== 'CANCELLED')
      .sort((a, b) => String(a.nextDate || a.date).localeCompare(String(b.nextDate || b.date)));
  }

  function renderPublicEvents() {
    const filtered = listedEvents();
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
          ${ev.recurrenceLabel ? `<p class="event-meta">${escapeHtml(ev.recurrenceLabel)}</p>` : ''}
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
    const repeat = document.getElementById('modal-ev-repeat');
    if (repeat) {
      repeat.textContent = ev.recurrenceLabel || '';
      repeat.classList.toggle('hidden', !ev.recurrenceLabel);
    }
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
      const res = await fetch('/api/notify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok && !data.saved) {
        showToast(data.error || 'Could not send that inquiry. Please call the clubroom.', 'error');
        return;
      }

      form.reset();
      const note = document.getElementById('rental-date-note');
      if (note) note.textContent = '';
      showToast(`Thank you! Your ${inquiryType} inquiry has been sent to Post 425 leadership.`);
      if (state.isManagerLoggedIn && allowsCap('inquiries')) loadInquiries();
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

  const TAB_CAPABILITY = {
    events: 'calendar',
    newsletter: 'newsletter',
    subscribers: 'newsletter',
    inquiries: 'inquiries',
    settings: 'siteInfo',
    roster: 'roster',
  };

  const CAPABILITY_PRESETS = {
    commander: { calendar: true, inquiries: true, siteInfo: true, newsletter: true, roster: true },
    adjutant: { calendar: true, inquiries: true, siteInfo: true, newsletter: true, roster: true },
    bar_manager: { calendar: true, inquiries: true, siteInfo: true, newsletter: false, roster: false },
  };

  let routingDomain = 'vfwpost425.org';

  const CAPABILITY_LABELS = {
    calendar: 'Calendar',
    inquiries: 'Inquiries',
    siteInfo: 'Site info',
    newsletter: 'Newsletter',
    roster: 'Roster & roles',
  };

  let rosterRoles = [
    { id: 'commander', label: 'Commander', builtin: true, capabilities: CAPABILITY_PRESETS.commander },
    { id: 'adjutant', label: 'Adjutant', builtin: true, capabilities: CAPABILITY_PRESETS.adjutant },
    { id: 'bar_manager', label: 'Bar manager', builtin: true, capabilities: CAPABILITY_PRESETS.bar_manager },
  ];

  function allowsCap(key) {
    if (state.managerRole === 'god') return true;
    return Boolean(state.capabilities?.[key]);
  }

  function updateManagerAuthUI() {
    const loginCard = document.getElementById('manager-login-card');
    const dashboard = document.getElementById('manager-dashboard');
    const footerText = document.getElementById('footer-manager-text');
    const tokenField = document.getElementById('site-admin-token-field');

    if (state.isManagerLoggedIn) {
      loginCard.classList.add('hidden');
      dashboard.classList.remove('hidden');
      const badge = state.managerRoleLabel
        ? `${state.managerEmail} · ${state.managerRoleLabel}`
        : state.managerEmail;
      document.getElementById('manager-user-badge').textContent = badge;
      if (footerText) footerText.textContent = 'Manager Dashboard';
      Object.entries(TAB_CAPABILITY).forEach(([tab, key]) => {
        const button = document.getElementById(`dash-tab-${tab}`);
        if (button) button.classList.toggle('hidden', !allowsCap(key));
      });
      if (tokenField) tokenField.classList.toggle('hidden', Boolean(state.sessionToken));
      const blocked = Object.entries(TAB_CAPABILITY).find(([tab, key]) => {
        const panel = document.getElementById(`dash-panel-${tab}`);
        return panel && !panel.classList.contains('hidden') && !allowsCap(key);
      });
      if (blocked) {
        const next = Object.entries(TAB_CAPABILITY).find(([, key]) => allowsCap(key));
        switchDashboardTab(next ? next[0] : 'events');
      }
      if (allowsCap('newsletter')) renderNewsletterPicker();
    } else {
      loginCard.classList.remove('hidden');
      dashboard.classList.add('hidden');
      Object.keys(TAB_CAPABILITY).forEach((tab) => {
        const button = document.getElementById(`dash-tab-${tab}`);
        if (button) button.classList.toggle('hidden', tab === 'roster');
      });
      if (tokenField) tokenField.classList.remove('hidden');
      if (footerText) footerText.textContent = 'Manager Login';
    }
  }

  function applyManagerSession(data) {
    if (data.token) writeSessionToken(data.token);
    state.isManagerLoggedIn = true;
    state.managerEmail = data.email || '';
    state.managerRole = data.role || '';
    state.managerRoleLabel = data.roleLabel || '';
    state.capabilities = data.capabilities || {};
    state.canManageRoster = Boolean(state.capabilities.roster ?? data.canManageRoster);
    state.canUseNewsletter = Boolean(state.capabilities.newsletter ?? data.canUseNewsletter);
  }

  function clearManagerSession() {
    writeSessionToken('');
    state.isManagerLoggedIn = false;
    state.managerEmail = '';
    state.managerRole = '';
    state.managerRoleLabel = '';
    state.canManageRoster = false;
    state.canUseNewsletter = false;
    state.capabilities = {};
  }

  window.handleManagerLogin = async function handleManagerLogin(e) {
    e.preventDefault();
    const email = document.getElementById('login-email').value.trim();
    const password = document.getElementById('login-password').value;
    const errEl = document.getElementById('login-error-msg');
    errEl.classList.add('hidden');

    try {
      const res = await fetch('/api/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        errEl.textContent = data.error || 'Email or password is incorrect.';
        errEl.classList.remove('hidden');
        return;
      }
      applyManagerSession(data);
      document.getElementById('login-password').value = '';
      updateManagerAuthUI();
      updateLocalSettingsOffer();
      if (allowsCap('inquiries')) loadInquiries();
      showToast('Signed in to Manager Portal');
    } catch (err) {
      console.error(err);
      errEl.textContent = 'Could not reach the sign-in service.';
      errEl.classList.remove('hidden');
    }
  };

  window.handleManagerLogout = function handleManagerLogout() {
    clearManagerSession();
    const emailInput = document.getElementById('login-email');
    const passwordInput = document.getElementById('login-password');
    if (emailInput) emailInput.value = '';
    if (passwordInput) passwordInput.value = '';
    updateManagerAuthUI();
    switchView('public');
    showToast('Signed out of Manager Portal', 'info');
  };

  window.switchDashboardTab = function switchDashboardTab(tabName) {
    const needed = TAB_CAPABILITY[tabName];
    if (needed && !allowsCap(needed)) {
      const label = CAPABILITY_LABELS[needed] || 'that section';
      showToast(`Your account cannot open ${label}.`, 'error');
      return;
    }
    ['events', 'newsletter', 'subscribers', 'inquiries', 'settings', 'roster'].forEach((t) => {
      document.getElementById(`dash-panel-${t}`).classList.toggle('hidden', t !== tabName);
      document.getElementById(`dash-tab-${t}`).classList.toggle('active', t === tabName);
    });
    if (tabName === 'newsletter') {
      refreshEvents().then(async () => {
        if (state.newsletterDirty && state.newsletterIssueId) await saveNewsletterIssue({ silent: true });
        await loadNewsletterIssues();
      });
    }
    if (tabName === 'subscribers') {
      ensureSiteAdminToken();
      loadNewsletterSubscribers();
    }
    if (tabName === 'roster') loadRoster();
    if (tabName === 'inquiries') loadInquiries();
    if (tabName === 'settings') updateLocalSettingsOffer();
  };

  const REPEAT_WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  const REPEAT_MONTHS = [
    'January', 'February', 'March', 'April', 'May', 'June',
    'July', 'August', 'September', 'October', 'November', 'December',
  ];
  const REPEAT_ORDINALS = ['first', 'second', 'third', 'fourth'];

  function repeatDayOrdinal(day) {
    const teen = day % 100;
    if (teen >= 11 && teen <= 13) return `${day}th`;
    if (day % 10 === 1) return `${day}st`;
    if (day % 10 === 2) return `${day}nd`;
    if (day % 10 === 3) return `${day}rd`;
    return `${day}th`;
  }

  function nthWeekdayOf(year, month, weekday, nth) {
    const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
    if (nth === -1) {
      const lastDow = new Date(Date.UTC(year, month - 1, daysInMonth)).getUTCDay();
      const delta = (lastDow - weekday + 7) % 7;
      const day = daysInMonth - delta;
      return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    }
    const firstDow = new Date(Date.UTC(year, month - 1, 1)).getUTCDay();
    const delta = (weekday - firstDow + 7) % 7;
    const day = 1 + delta + (nth - 1) * 7;
    if (day > daysInMonth) return '';
    return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  }

  function nextMonthlyWeekday(start, nth, weekday) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(start || '')) return '';
    let [year, month] = start.split('-').map(Number);
    for (let guard = 0; guard < 24; guard += 1) {
      const iso = nthWeekdayOf(year, month, weekday, nth);
      if (iso && iso >= start) return iso;
      month += 1;
      if (month > 12) {
        month = 1;
        year += 1;
      }
    }
    return '';
  }

  function repeatPhrase(date, frequency) {
    if (!frequency) return '';
    if (frequency === 'monthly-weekday') {
      const nth = Number(document.getElementById('ev-nth')?.value || 1);
      const weekday = Number(document.getElementById('ev-weekday')?.value || 4);
      const word = nth === -1 ? 'last' : REPEAT_ORDINALS[nth - 1] || 'first';
      const start = nextMonthlyWeekday(date, nth, weekday);
      const when = start ? `, starting ${formatDisplayDate(start)}` : '';
      return `Monthly on the ${word} ${REPEAT_WEEKDAYS[weekday]}${when}`;
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date || '')) return '';
    const [year, month, day] = date.split('-').map(Number);
    const utc = new Date(Date.UTC(year, month - 1, day));
    const weekday = REPEAT_WEEKDAYS[utc.getUTCDay()];
    if (frequency === 'weekly') return `Every ${weekday}`;
    if (frequency === 'biweekly') return `Every other ${weekday}`;
    if (frequency === 'monthly') return `Monthly on the ${repeatDayOrdinal(day)}`;
    if (frequency === 'yearly') return `Every year on ${REPEAT_MONTHS[month - 1]} ${day}`;
    return '';
  }

  function readRecurrence() {
    const frequency = document.getElementById('ev-repeat')?.value || '';
    if (!frequency) return null;
    const recurrence = {
      frequency,
      until: document.getElementById('ev-until')?.value || '',
    };
    if (frequency === 'monthly-weekday') {
      recurrence.nth = Number(document.getElementById('ev-nth')?.value || 1);
      recurrence.weekday = Number(document.getElementById('ev-weekday')?.value || 4);
    }
    return recurrence;
  }

  function timeValueToMinutes(value) {
    const match = String(value || '').match(/^(\d{2}):(\d{2})$/);
    if (!match) return null;
    return Number(match[1]) * 60 + Number(match[2]);
  }

  function formatClock(total) {
    const within = ((total % (24 * 60)) + 24 * 60) % (24 * 60);
    const hours24 = Math.floor(within / 60);
    const minutes = within % 60;
    const suffix = hours24 >= 12 ? 'PM' : 'AM';
    const hours = hours24 % 12 || 12;
    return `${hours}:${String(minutes).padStart(2, '0')} ${suffix}`;
  }

  function formatEventTime() {
    const start = timeValueToMinutes(document.getElementById('ev-start')?.value);
    const endRaw = timeValueToMinutes(document.getElementById('ev-end')?.value);
    if (start == null || endRaw == null) return '';
    const end = endRaw === 0 ? 24 * 60 : endRaw;
    if (end <= start) return null;
    return `${formatClock(start)} – ${formatClock(end === 24 * 60 ? 0 : end)}`;
  }

  function fillTimeInputs(text) {
    const startInput = document.getElementById('ev-start');
    const endInput = document.getElementById('ev-end');
    if (!startInput || !endInput) return;
    const match = String(text || '').match(
      /(\d{1,2})(?::(\d{2}))?\s*(AM|PM)?\s*(?:[–—-]|to)\s*(\d{1,2})(?::(\d{2}))?\s*(AM|PM)?/i
    );
    if (!match) {
      startInput.value = '';
      endInput.value = '';
      return;
    }
    const toValue = (hoursRaw, minutesRaw, meridiem, otherMeridiem) => {
      let hours = Number(hoursRaw);
      const minutes = Number(minutesRaw || 0);
      const marker = String(meridiem || otherMeridiem || '').toUpperCase();
      if (marker === 'PM' && hours < 12) hours += 12;
      if (marker === 'AM' && hours === 12) hours = 0;
      const rounded = Math.round((hours * 60 + minutes) / 15) * 15;
      const bounded = Math.min(rounded, 23 * 60 + 45);
      return `${String(Math.floor(bounded / 60)).padStart(2, '0')}:${String(bounded % 60).padStart(2, '0')}`;
    };
    startInput.value = toValue(match[1], match[2], match[3], match[6]);
    endInput.value = toValue(match[4], match[5], match[6], match[3]);
  }

  window.updateRepeatFields = function updateRepeatFields() {
    const frequency = document.getElementById('ev-repeat')?.value || '';
    const untilWrap = document.getElementById('ev-until-wrap');
    const weekdayWrap = document.getElementById('ev-weekday-wrap');
    const hint = document.getElementById('ev-repeat-hint');
    const dateLabel = document.querySelector('label[for="ev-date"]');
    if (untilWrap) untilWrap.classList.toggle('hidden', !frequency);
    if (weekdayWrap) weekdayWrap.classList.toggle('hidden', frequency !== 'monthly-weekday');
    if (!frequency) {
      const until = document.getElementById('ev-until');
      if (until) until.value = '';
    }
    if (dateLabel) dateLabel.textContent = frequency ? 'Starts *' : 'Date *';
    if (!hint) return;
    const phrase = repeatPhrase(document.getElementById('ev-date')?.value || '', frequency);
    hint.textContent = phrase
      ? `${phrase}. Leave the end date blank to keep repeating.`
      : '';
  };

  window.saveEvent = async function saveEvent(e) {
    e.preventDefault();
    const editId = document.getElementById('edit-event-id').value;
    const time = formatEventTime();
    if (time == null) {
      showToast('End time must be after the start time.', 'error');
      return;
    }
    if (!time) {
      showToast('Choose a start time and an end time.', 'error');
      return;
    }
    const eventData = {
      title: document.getElementById('ev-title').value.trim(),
      date: document.getElementById('ev-date').value,
      time,
      startTime: document.getElementById('ev-start')?.value || '',
      endTime: document.getElementById('ev-end')?.value || '',
      category: document.getElementById('ev-category').value,
      description: document.getElementById('ev-desc').value.trim(),
      recurrence: readRecurrence(),
    };
    if (!allowsCap('calendar')) {
      showToast('Your account cannot change the calendar.', 'error');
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
    const ev =
      (state.series || []).find((event) => event.id === id) ||
      state.events.find((event) => event.id === id);
    if (!ev) return;
    document.getElementById('edit-event-id').value = ev.seriesId || ev.id;
    document.getElementById('ev-title').value = ev.title;
    document.getElementById('ev-date').value = ev.date;
    fillTimeInputs(ev.time);
    document.getElementById('ev-category').value = ev.category;
    document.getElementById('ev-desc').value = ev.description || '';
    const repeat = document.getElementById('ev-repeat');
    const until = document.getElementById('ev-until');
    const nth = document.getElementById('ev-nth');
    const weekday = document.getElementById('ev-weekday');
    if (repeat) repeat.value = ev.recurrence?.frequency || '';
    if (until) until.value = ev.recurrence?.until || '';
    if (nth && ev.recurrence?.nth != null) nth.value = String(ev.recurrence.nth);
    if (weekday && ev.recurrence?.weekday != null) weekday.value = String(ev.recurrence.weekday);
    updateRepeatFields();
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
    updateRepeatFields();
  };

  window.deleteEvent = async function deleteEvent(id) {
    if (!allowsCap('calendar')) {
      showToast('Your account cannot change the calendar.', 'error');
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
      const removed = (state.series || []).find((event) => event.id === id);
      showToast(
        removed?.recurrence
          ? 'Repeating event removed from the calendar. Subscribers will see it cancelled.'
          : 'Event removed from the calendar. Subscribers will see it cancelled.',
        'info'
      );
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
    const events = managedEvents();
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
            <span style="font-size:0.75rem;font-weight:800;color:#475569">${ev.recurrenceLabel ? `${escapeHtml(ev.recurrenceLabel)}${ev.nextDate ? ` · Next ${formatDisplayDate(ev.nextDate)}` : ''} · ${escapeHtml(ev.time)}` : `${formatDisplayDate(ev.date)} • ${escapeHtml(ev.time)}`}</span>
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
    if (!allowsCap('calendar')) {
      showToast('Your account cannot change the calendar.', 'error');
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
    if (!allowsCap('calendar')) {
      setImportUi([], 'Your account cannot change the calendar.', true);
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
    if (!allowsCap('calendar')) {
      if (status) status.textContent = 'Your account cannot change the calendar.';
      showToast('Your account cannot change the calendar.', 'error');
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
      saveStore();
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

    const sorted = managedEvents();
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
        const defaultChecked = checked == null ? false : checked;
        return `
        <label class="check-row nl-event-row">
          <input type="checkbox" class="nl-event-check" id="nl-ev-${ev.id}" data-event-id="${ev.id}" ${defaultChecked ? 'checked' : ''}>
          <span><strong>${escapeHtml(ev.title)}</strong><br><span class="muted">${formatDisplayDate(ev.nextDate || ev.date)} · ${escapeHtml(ev.time)} · ${escapeHtml(ev.category)}${ev.recurrenceLabel ? ` · ${escapeHtml(ev.recurrenceLabel)}` : ''}</span></span>
        </label>`;
      })
      .join('');

  }

  window.newsletterSelectEvents = function newsletterSelectEvents(selectAll) {
    document.querySelectorAll('.nl-event-check').forEach((el) => {
      el.checked = Boolean(selectAll);
    });
  };

  function selectedNewsletterEvents() {
    const ids = [...document.querySelectorAll('.nl-event-check:checked')].map((el) => el.dataset.eventId);
    return managedEvents()
      .filter((ev) => ids.includes(ev.id))
      .sort((a, b) => String(a.nextDate || a.date).localeCompare(String(b.nextDate || b.date)));
  }

  let newsletterPreviewTimer = 0;
  let newsletterSaveTimer = 0;
  let newsletterPreviewSeq = 0;

  function nlStatus(text) {
    const el = document.getElementById('nl-save-status');
    if (el) el.textContent = text || '';
  }

  function nlSendStatus(text, isError) {
    const el = document.getElementById('nl-send-status');
    if (!el) return;
    el.textContent = text || '';
    el.classList.toggle('error', Boolean(isError));
  }

  function newsletterFields() {
    return {
      subject: document.getElementById('nl-subject')?.value || '',
      preheader: document.getElementById('nl-preheader')?.value || '',
      bodyMarkdown: document.getElementById('nl-body')?.value || '',
      address: state.settings.address || '',
    };
  }

  function newsletterBody() {
    return document.getElementById('nl-body');
  }

  function currentNewsletterIssue() {
    return state.newsletterIssues.find((issue) => issue.id === state.newsletterIssueId) || null;
  }

  function markNewsletterDirty() {
    if (state.newsletterHydrating) return;
    state.newsletterDirty = true;
    nlStatus('Unsaved changes');
    clearTimeout(newsletterPreviewTimer);
    newsletterPreviewTimer = setTimeout(() => refreshNewsletterPreview(), 300);
    clearTimeout(newsletterSaveTimer);
    if (!state.newsletterSending && state.newsletterIssueId && currentNewsletterIssue()?.status !== 'sent') {
      newsletterSaveTimer = setTimeout(() => saveNewsletterIssue({ silent: true }), 1500);
    }
  }

  function insertAroundSelection(before, after = '') {
    const box = newsletterBody();
    if (!box || box.readOnly) return;
    const start = box.selectionStart ?? box.value.length;
    const end = box.selectionEnd ?? start;
    const selected = box.value.slice(start, end);
    box.value = `${box.value.slice(0, start)}${before}${selected}${after}${box.value.slice(end)}`;
    const from = start + before.length;
    box.focus();
    box.setSelectionRange(from, from + selected.length);
    if (!selected) box.setSelectionRange(from, from);
    markNewsletterDirty();
  }

  function insertAtCursor(snippet) {
    const box = newsletterBody();
    if (!box || box.readOnly) return;
    const start = box.selectionStart ?? box.value.length;
    const end = box.selectionEnd ?? start;
    const lead = start > 0 && box.value[start - 1] !== '\n' ? '\n' : '';
    const trail = /\s$/.test(snippet) ? '' : '\n';
    const text = `${lead}${snippet}${trail}`;
    box.value = box.value.slice(0, start) + text + box.value.slice(end);
    const caret = start + text.length;
    box.focus();
    box.setSelectionRange(caret, caret);
    markNewsletterDirty();
  }

  window.formatNewsletter = function formatNewsletter(kind) {
    if (kind === 'h2') return insertAtCursor('## ');
    if (kind === 'h3') return insertAtCursor('### ');
    if (kind === 'bold') return insertAroundSelection('**', '**');
    if (kind === 'italic') return insertAroundSelection('*', '*');
    if (kind === 'divider') return insertAtCursor('---');
    if (kind === 'list') {
      const box = newsletterBody();
      if (!box || box.readOnly) return;
      const start = box.selectionStart ?? 0;
      const end = box.selectionEnd ?? start;
      const selected = box.value.slice(start, end);
      if (!selected.trim()) return insertAtCursor('- ');
      const next = selected
        .split('\n')
        .map((line) => (line.trim() ? `- ${line.replace(/^[-*]\s+/, '')}` : line))
        .join('\n');
      box.value = box.value.slice(0, start) + next + box.value.slice(end);
      box.focus();
      box.setSelectionRange(start, start + next.length);
      markNewsletterDirty();
      return;
    }
    if (kind === 'link') {
      const url = window.prompt('Link URL (https://...)', 'https://');
      if (!url) return;
      if (!/^https?:\/\//i.test(url.trim())) {
        showToast('Use an http or https link.', 'error');
        return;
      }
      insertAroundSelection('[', `](${url.trim()})`);
    }
  };

  window.insertSelectedNewsletterEvents = function insertSelectedNewsletterEvents() {
    const events = selectedNewsletterEvents();
    if (!events.length) {
      showToast('Select at least one calendar event.', 'info');
      return;
    }
    const block = events.map((event) => `[[event:${event.id}]]`).join('\n');
    insertAtCursor(block);
  };

  window.pickNewsletterImage = function pickNewsletterImage() {
    document.getElementById('nl-image-input')?.click();
  };

  function resizeNewsletterImage(file) {
    const maxBytes = 3 * 1024 * 1024;
    const maxWidth = 1200;
    if (!/^image\/(png|jpeg|webp)$/.test(file.type)) {
      return Promise.reject(new Error('Use a PNG, JPEG, or WebP image.'));
    }
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        URL.revokeObjectURL(url);
        if (img.width <= maxWidth && file.size <= maxBytes) {
          resolve(file);
          return;
        }
        const scale = img.width > maxWidth ? maxWidth / img.width : 1;
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(img.width * scale));
        canvas.height = Math.max(1, Math.round(img.height * scale));
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        const qualities = [0.86, 0.72, 0.58, 0.45];
        const tryNext = (index) => {
          canvas.toBlob(
            (blob) => {
              if (!blob) {
                reject(new Error('Could not prepare that image.'));
                return;
              }
              if (blob.size <= maxBytes) {
                resolve(new File([blob], 'newsletter.jpg', { type: 'image/jpeg' }));
                return;
              }
              if (index === qualities.length - 1) {
                reject(new Error('That photo is still over 3 MB after resizing. Try a smaller image.'));
                return;
              }
              tryNext(index + 1);
            },
            'image/jpeg',
            qualities[index]
          );
        };
        tryNext(0);
      };
      img.onerror = () => {
        URL.revokeObjectURL(url);
        reject(new Error('Could not read that image.'));
      };
      img.src = url;
    });
  }

  async function uploadNewsletterImage(file) {
    if (currentNewsletterIssue()?.status === 'sent') {
      showToast('Sent issues stay as sent. Duplicate it to add a photo.', 'info');
      return;
    }
    nlStatus('Uploading image…');
    try {
      const prepared = await resizeNewsletterImage(file);
      const body = new FormData();
      body.append('file', prepared, prepared.name || 'newsletter.jpg');
      const res = await fetch('/api/newsletter-upload', {
        method: 'POST',
        headers: authHeaders(false),
        body,
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        nlStatus('Image not uploaded');
        showToast(data.error || 'Could not upload that image.', 'error');
        return;
      }
      insertAtCursor(`![](${data.url})`);
      nlStatus('Image inserted');
    } catch (err) {
      console.error(err);
      nlStatus('Image not uploaded');
      showToast(err.message || 'Could not upload that image.', 'error');
    }
  }

  function renderIssueSelect() {
    const select = document.getElementById('nl-issue-select');
    if (!select) return;
    select.innerHTML = state.newsletterIssues
      .map((issue) => {
        const when = String(issue.updatedAt || issue.createdAt || '').slice(0, 10);
        const label = `${when} · ${issue.subject || 'Untitled'} (${issue.status || 'draft'})`;
        const selected = issue.id === state.newsletterIssueId ? ' selected' : '';
        return `<option value="${escapeHtml(issue.id)}"${selected}>${escapeHtml(label)}</option>`;
      })
      .join('');
  }

  function updateIssueActions(issue) {
    const sent = issue?.status === 'sent';
    const sending = issue?.status === 'sending';
    ['nl-body', 'nl-subject', 'nl-preheader'].forEach((id) => {
      const el = document.getElementById(id);
      if (el) el.readOnly = sent;
    });
    document.getElementById('nl-delete-btn')?.classList.toggle('hidden', !issue || sent || sending);
    const sendBtn = document.getElementById('nl-send-btn');
    if (sendBtn) {
      sendBtn.disabled = !issue || sent || state.newsletterSending;
      sendBtn.textContent = sent ? 'Sent' : sending ? 'Send next 80' : 'Send to subscribers';
    }
    const testBtn = document.getElementById('nl-test-btn');
    if (testBtn) testBtn.disabled = !issue || state.newsletterSending;
  }

  function applyNewsletterIssue(issue) {
    if (!issue) return;
    state.newsletterHydrating = true;
    state.newsletterIssueId = issue.id;
    state.newsletterDirty = false;
    const subject = document.getElementById('nl-subject');
    const preheader = document.getElementById('nl-preheader');
    const body = document.getElementById('nl-body');
    if (subject) subject.value = issue.subject || '';
    if (preheader) preheader.value = issue.preheader || '';
    if (body) body.value = issue.bodyMarkdown || '';
    state.newsletterHydrating = false;
    renderIssueSelect();
    updateIssueActions(issue);
    nlStatus(issue.status === 'sent' ? 'Sent' : issue.status === 'sending' ? 'Partly sent' : 'Saved');
    refreshNewsletterPreview();
  }

  function upsertNewsletterIssue(issue) {
    if (!issue?.id) return;
    const index = state.newsletterIssues.findIndex((row) => row.id === issue.id);
    if (index === -1) state.newsletterIssues.unshift(issue);
    else state.newsletterIssues[index] = { ...state.newsletterIssues[index], ...issue };
  }

  async function loadNewsletterIssues() {
    if (!allowsCap('newsletter')) return;
    try {
      const res = await fetch('/api/newsletter-issues', { headers: authHeaders(false) });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        nlSendStatus(data.error || 'Could not load drafts.', true);
        return;
      }
      state.newsletterIssues = Array.isArray(data.issues) ? data.issues : [];
      if (!state.newsletterIssues.length) {
        const created = await fetch('/api/newsletter-issues', {
          method: 'POST',
          headers: authHeaders(true),
          body: JSON.stringify({}),
        });
        const createdData = await created.json().catch(() => ({}));
        if (!created.ok) {
          nlSendStatus(createdData.error || 'Could not start a draft.', true);
          return;
        }
        state.newsletterIssues = [createdData.issue];
      }
      const current = state.newsletterIssues.find((issue) => issue.id === state.newsletterIssueId);
      applyNewsletterIssue(current || state.newsletterIssues[0]);
    } catch (err) {
      console.error(err);
      nlSendStatus('Could not load drafts.', true);
    }
  }

  window.selectNewsletterIssue = async function selectNewsletterIssue(id) {
    if (!id || id === state.newsletterIssueId) return;
    if (state.newsletterDirty && state.newsletterIssueId) await saveNewsletterIssue({ silent: true });
    const issue = state.newsletterIssues.find((row) => row.id === id);
    if (issue) applyNewsletterIssue(issue);
  };

  window.saveNewsletterIssue = async function saveNewsletterIssue(options = {}) {
    const silent = options.silent === true;
    if (!allowsCap('newsletter')) return false;
    const issue = currentNewsletterIssue();
    if (issue?.status === 'sent') return false;
    const fields = newsletterFields();
    const id = state.newsletterIssueId;
    nlStatus('Saving…');
    try {
      const res = await fetch('/api/newsletter-issues', {
        method: id ? 'PUT' : 'POST',
        headers: authHeaders(true),
        body: JSON.stringify(id ? { id, ...fields } : fields),
      });
      const data = await res.json().catch(() => ({}));
      if (res.status === 409 && silent) {
        nlStatus('Unsaved changes');
        return false;
      }
      if (!res.ok) {
        nlStatus('Not saved');
        if (!silent) showToast(data.error || 'Could not save the draft.', 'error');
        return false;
      }
      state.newsletterDirty = false;
      state.newsletterIssueId = data.issue.id;
      upsertNewsletterIssue(data.issue);
      renderIssueSelect();
      updateIssueActions(data.issue);
      nlStatus(data.issue.status === 'sending' ? 'Partly sent' : 'Saved');
      if (!silent) showToast('Draft saved.');
      return true;
    } catch (err) {
      console.error(err);
      nlStatus('Not saved');
      if (!silent) showToast('Could not reach the server.', 'error');
      return false;
    }
  };

  window.createNewsletterIssue = async function createNewsletterIssue() {
    if (!allowsCap('newsletter')) return;
    if (state.newsletterDirty && state.newsletterIssueId) await saveNewsletterIssue({ silent: true });
    try {
      const res = await fetch('/api/newsletter-issues', {
        method: 'POST',
        headers: authHeaders(true),
        body: JSON.stringify({}),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        showToast(data.error || 'Could not start a new issue.', 'error');
        return;
      }
      upsertNewsletterIssue(data.issue);
      applyNewsletterIssue(data.issue);
    } catch (err) {
      console.error(err);
      showToast('Could not reach the server.', 'error');
    }
  };

  window.duplicateNewsletterIssue = async function duplicateNewsletterIssue() {
    if (!allowsCap('newsletter')) return;
    if (state.newsletterDirty && state.newsletterIssueId) await saveNewsletterIssue({ silent: true });
    const id = state.newsletterIssueId;
    if (!id) {
      showToast('Open an issue to duplicate.', 'info');
      return;
    }
    try {
      const res = await fetch('/api/newsletter-issues', {
        method: 'POST',
        headers: authHeaders(true),
        body: JSON.stringify({ action: 'duplicate', id }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        showToast(data.error || 'Could not duplicate that issue.', 'error');
        return;
      }
      upsertNewsletterIssue(data.issue);
      applyNewsletterIssue(data.issue);
      showToast('Duplicated as a new draft.');
    } catch (err) {
      console.error(err);
      showToast('Could not reach the server.', 'error');
    }
  };

  window.deleteNewsletterIssue = async function deleteNewsletterIssue() {
    const issue = currentNewsletterIssue();
    if (!issue || issue.status !== 'draft') return;
    if (!window.confirm('Delete this draft?')) return;
    try {
      const res = await fetch('/api/newsletter-issues', {
        method: 'DELETE',
        headers: authHeaders(true),
        body: JSON.stringify({ id: issue.id }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        showToast(data.error || 'Could not delete that draft.', 'error');
        return;
      }
      state.newsletterIssues = state.newsletterIssues.filter((row) => row.id !== issue.id);
      state.newsletterIssueId = '';
      state.newsletterDirty = false;
      if (!state.newsletterIssues.length) await loadNewsletterIssues();
      else applyNewsletterIssue(state.newsletterIssues[0]);
      showToast('Draft deleted.', 'info');
    } catch (err) {
      console.error(err);
      showToast('Could not reach the server.', 'error');
    }
  };

  window.refreshNewsletterPreview = async function refreshNewsletterPreview() {
    const frame = document.getElementById('nl-preview-frame');
    if (!frame || !allowsCap('newsletter')) return;
    const seq = ++newsletterPreviewSeq;
    try {
      const res = await fetch('/api/newsletter-issues', {
        method: 'POST',
        headers: authHeaders(true),
        body: JSON.stringify({ action: 'preview', ...newsletterFields() }),
      });
      const data = await res.json().catch(() => ({}));
      if (seq !== newsletterPreviewSeq || !res.ok) return;
      state.lastNewsletterHtml = data.html || '';
      state.lastNewsletterPlain = data.plain || '';
      frame.srcdoc = state.lastNewsletterHtml;
    } catch (err) {
      console.error(err);
    }
  };

  window.downloadNewsletterHtml = async function downloadNewsletterHtml() {
    await refreshNewsletterPreview();
    if (!state.lastNewsletterHtml) {
      showToast('Preview is not ready yet.', 'info');
      return;
    }
    const blob = new Blob([state.lastNewsletterHtml], { type: 'text/html;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `hopkins-vfw-post-425-newsletter-${new Date().toISOString().slice(0, 10)}.html`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    showToast('Newsletter HTML downloaded.');
  };

  window.copyNewsletterHtml = async function copyNewsletterHtml() {
    await refreshNewsletterPreview();
    copyText(state.lastNewsletterHtml, 'Email-ready HTML copied to clipboard.');
  };

  window.copyNewsletterPlain = async function copyNewsletterPlain() {
    await refreshNewsletterPreview();
    copyText(state.lastNewsletterPlain, 'Plain-text newsletter copied to clipboard.');
  };

  async function postNewsletterSend(mode) {
    state.newsletterSending = true;
    updateIssueActions(currentNewsletterIssue());
    try {
      const saved = await saveNewsletterIssue({ silent: true });
      if (state.newsletterDirty && saved === false) {
        return { res: { ok: false }, data: { error: 'Save the draft before sending.' } };
      }
      const res = await fetch('/api/newsletter-send', {
        method: 'POST',
        headers: authHeaders(true),
        body: JSON.stringify({
          mode,
          id: state.newsletterIssueId,
          address: state.settings.address || '',
        }),
      });
      const data = await res.json().catch(() => ({}));
      return { res, data };
    } finally {
      state.newsletterSending = false;
      updateIssueActions(currentNewsletterIssue());
    }
  }

  window.sendNewsletterTest = async function sendNewsletterTest() {
    if (!state.newsletterIssueId) return;
    nlSendStatus('Sending test…');
    try {
      const { res, data } = await postNewsletterSend('test');
      if (!res.ok) {
        nlSendStatus(data.error || 'Could not send the test.', true);
        showToast(data.error || 'Could not send the test.', 'error');
        return;
      }
      if (data.skipped) {
        nlSendStatus('Resend is not configured, so the test was not sent.', true);
        return;
      }
      nlSendStatus(data.warning || `Test sent to ${data.to}`);
      showToast(data.warning || `Test sent to ${data.to}`, data.warning ? 'info' : 'success');
    } catch (err) {
      console.error(err);
      nlSendStatus('Could not reach the server.', true);
    }
  };

  window.sendNewsletterIssue = async function sendNewsletterIssue() {
    const issue = currentNewsletterIssue();
    if (!issue || issue.status === 'sent') return;
    const question =
      issue.status === 'sending'
        ? 'Send the next 80 active subscribers?'
        : 'Send this issue to the next 80 active subscribers?';
    if (!window.confirm(question)) return;
    nlSendStatus('Sending…');
    try {
      const { res, data } = await postNewsletterSend('send');
      if (!res.ok) {
        nlSendStatus(data.error || 'Could not send.', true);
        showToast(data.error || 'Could not send.', 'error');
        return;
      }
      if (data.skipped || data.error) {
        nlSendStatus(data.error || 'Nothing was sent.', true);
        return;
      }
      upsertNewsletterIssue({
        ...issue,
        status: data.status,
        recipientCount: data.recipientCount ?? issue.recipientCount,
      });
      updateIssueActions(currentNewsletterIssue());
      renderIssueSelect();
      const invalidNote = data.invalidSkippedCount
        ? ` ${data.invalidSkippedCount} invalid address${data.invalidSkippedCount === 1 ? '' : 'es'} skipped.`
        : '';
      const remainingNote = data.remaining ? ` ${data.remaining} still waiting for the next send.` : '';
      const message = data.sentCount
        ? `Sent ${data.sentCount}.${remainingNote}${invalidNote}`
        : `No further valid recipients.${invalidNote}`;
      nlSendStatus(message, Boolean(data.invalidSkippedCount));
      showToast(message, data.sentCount ? 'success' : 'info');
    } catch (err) {
      console.error(err);
      nlSendStatus('Could not reach the server.', true);
    }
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

  function readSessionToken() {
    try {
      return sessionStorage.getItem(SESSION_KEY) || '';
    } catch {
      return '';
    }
  }

  function writeSessionToken(token) {
    state.sessionToken = token || '';
    try {
      if (token) sessionStorage.setItem(SESSION_KEY, token);
      else sessionStorage.removeItem(SESSION_KEY);
    } catch {
      /* private mode can block sessionStorage */
    }
  }

  function hasManagerAuth() {
    return Boolean(state.sessionToken || getSiteAdminToken());
  }

  function authHeaders(json) {
    const headers = {};
    if (json) headers['Content-Type'] = 'application/json';
    const token = state.sessionToken || getSiteAdminToken();
    if (token) headers.Authorization = `Bearer ${token}`;
    const email = String(state.managerEmail || '').trim().toLowerCase();
    if (email.includes('@') && !email.includes(' ')) headers['X-Manager-Email'] = email;
    return headers;
  }

  async function restoreManagerSession() {
    const token = readSessionToken();
    if (!token) return;
    state.sessionToken = token;
    try {
      const res = await fetch('/api/login', {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        clearManagerSession();
        return;
      }
      applyManagerSession({ ...data, token });
      updateManagerAuthUI();
      updateLocalSettingsOffer();
      if (allowsCap('inquiries')) loadInquiries();
    } catch (err) {
      console.error(err);
      clearManagerSession();
    }
  }

  function roleOptions(selected) {
    return rosterRoles
      .map(
        (role) =>
          `<option value="${escapeHtml(role.id)}"${role.id === selected ? ' selected' : ''}>${escapeHtml(role.label)}</option>`
      )
      .join('');
  }

  function renderRoster(rows) {
    const listEl = document.getElementById('roster-list');
    if (!listEl) return;
    const roster = Array.isArray(rows) ? rows : [];
    if (!roster.length) {
      listEl.innerHTML = '<div class="empty-state">No roster assignments yet.</div>';
      return;
    }
    listEl.innerHTML = roster
      .map((row) => {
        const email = String(row.email || '');
        const locked = Boolean(row.locked) || email.toLowerCase() === GOD_EMAIL;
        const caps = row.capabilities || {};
        const boxes = Object.keys(CAPABILITY_LABELS)
          .map((key) => {
            const checked = caps[key] ? 'checked' : '';
            const disabled = locked ? 'disabled' : '';
            return `<label><input type="checkbox" data-cap="${key}" ${checked} ${disabled}> ${escapeHtml(CAPABILITY_LABELS[key])}</label>`;
          })
          .join('');
        const passwordNote = row.hasPersonalPassword ? 'Personal password' : 'Using the Post password';
        const remove = locked
          ? ''
          : `<button type="button" class="mini-btn danger" onclick='removeRosterMember(${JSON.stringify(email)})'>Remove</button>`;
        const saveCaps = locked
          ? ''
          : `<button type="button" class="mini-btn" onclick='saveRosterCapabilities(${JSON.stringify(email)}, ${JSON.stringify(String(row.role || ''))})'>Save capabilities</button>`;
        const roleField = locked
          ? ''
          : `<div class="field"><label>Role</label><select data-roster-role>${roleOptions(String(row.role || ''))}</select></div>`;
        const detail = [row.name ? email : '', row.phone || '', row.roleLabel || row.role || '', passwordNote]
          .filter(Boolean)
          .join(' · ');
        return `
        <div class="admin-item" data-roster-row="${escapeHtml(email)}">
          <div class="roster-person">
            <div>
              <h4 style="margin:0;color:var(--vfw-black)">${escapeHtml(row.name || email)}</h4>
              <p style="margin:0.35rem 0 0;font-size:0.78rem;color:var(--vfw-gray)">${escapeHtml(detail)}</p>
            </div>
            <div class="roster-contact">
              <div class="field">
                <label>Name</label>
                <input data-roster-name type="text" maxlength="80" autocomplete="name" placeholder="Jane Doe" value="${escapeHtml(row.name || '')}">
              </div>
              <div class="field">
                <label>Cell phone</label>
                <input data-roster-phone type="tel" maxlength="32" autocomplete="tel" placeholder="(952) 555-0199" value="${escapeHtml(row.phone || '')}">
              </div>
              ${roleField}
              <button type="button" class="mini-btn" onclick='saveRosterPerson(${JSON.stringify(email)})'>Save details</button>
            </div>
            <div class="roster-caps">${boxes}</div>
            <div class="roster-alias-row">
              <input data-roster-alias type="text" maxlength="64" spellcheck="false" placeholder="alias" value="${escapeHtml(row.postAlias || '')}">
              <span class="routing-domain-suffix">@${escapeHtml(routingDomain)}</span>
              <label class="roster-forward"><input data-roster-forward type="checkbox" ${row.routingEnabled ? 'checked' : ''}> Forward mail</label>
            </div>
            <div class="roster-alerts">
              <label class="roster-forward"><input data-roster-alert="hall" type="checkbox" ${row.alertHall ? 'checked' : ''}> Hall rental alerts</label>
              <label class="roster-forward"><input data-roster-alert="membership" type="checkbox" ${row.alertMembership ? 'checked' : ''}> Membership alerts</label>
              <button type="button" class="mini-btn" onclick='saveRosterRouting(${JSON.stringify(email)})'>Save mail</button>
            </div>
            <div class="roster-password-row">
              <div class="field">
                <label>New password</label>
                <input data-roster-password="${escapeHtml(email)}" type="password" autocomplete="new-password" placeholder="At least 8 characters">
              </div>
              <div class="field">
                <label>Confirm</label>
                <input data-roster-password-confirm="${escapeHtml(email)}" type="password" autocomplete="new-password" placeholder="Repeat the new password">
              </div>
              <button type="button" class="mini-btn" onclick='setRosterPassword(${JSON.stringify(email)})'>Set password</button>
              ${saveCaps}
              ${remove}
            </div>
          </div>
        </div>`;
      })
      .join('');
  }

  function rosterRow(email) {
    return document.querySelector(`[data-roster-row="${CSS.escape(email)}"]`);
  }

  function readRowCapabilities(email) {
    const row = rosterRow(email);
    const caps = {};
    Object.keys(CAPABILITY_LABELS).forEach((key) => {
      caps[key] = Boolean(row?.querySelector(`[data-cap="${key}"]`)?.checked);
    });
    return caps;
  }

  function readFormCapabilities() {
    const caps = {};
    Object.keys(CAPABILITY_LABELS).forEach((key) => {
      caps[key] = Boolean(document.getElementById(`roster-cap-${key}`)?.checked);
    });
    return caps;
  }

  function capabilitySummary(caps) {
    const on = Object.keys(CAPABILITY_LABELS).filter((key) => caps?.[key]);
    if (!on.length) return 'No capabilities';
    return on.map((key) => CAPABILITY_LABELS[key]).join(', ');
  }

  function renderRoleSelect() {
    const select = document.getElementById('roster-role');
    if (!select) return;
    const current = select.value;
    select.innerHTML = rosterRoles
      .map((role) => `<option value="${escapeHtml(role.id)}">${escapeHtml(role.label)}</option>`)
      .join('');
    if (rosterRoles.some((role) => role.id === current)) select.value = current;
  }

  function renderCustomRoles() {
    const listEl = document.getElementById('roster-role-list');
    if (!listEl) return;
    const custom = rosterRoles.filter((role) => !role.builtin);
    if (!custom.length) {
      listEl.innerHTML = '<p class="roster-role-empty">No extra roles yet.</p>';
      return;
    }
    listEl.innerHTML = custom
      .map(
        (role) => `
        <div class="admin-item">
          <div class="roster-role-row">
            <div>
              <h4>${escapeHtml(role.label)}</h4>
              <p>${escapeHtml(capabilitySummary(role.capabilities))}</p>
            </div>
            <button type="button" class="mini-btn danger" onclick='removeRosterRole(${JSON.stringify(role.id)})'>Remove role</button>
          </div>
        </div>`
      )
      .join('');
  }

  function applyRosterPayload(data) {
    if (Array.isArray(data?.roles) && data.roles.length) rosterRoles = data.roles;
    renderRoleSelect();
    renderCustomRoles();
    if (data && Object.prototype.hasOwnProperty.call(data, 'roster')) renderRoster(data.roster);
  }

  function readNewRoleCapabilities() {
    const caps = {};
    Object.keys(CAPABILITY_LABELS).forEach((key) => {
      caps[key] = Boolean(document.getElementById(`roster-new-cap-${key}`)?.checked);
    });
    return caps;
  }

  function resetNewRoleForm() {
    const name = document.getElementById('roster-new-role');
    if (name) name.value = '';
    Object.keys(CAPABILITY_LABELS).forEach((key) => {
      const input = document.getElementById(`roster-new-cap-${key}`);
      if (input) input.checked = key === 'calendar' || key === 'inquiries' || key === 'siteInfo';
    });
  }

  window.syncRosterCapabilityDefaults = function syncRosterCapabilityDefaults() {
    const role = document.getElementById('roster-role')?.value || 'commander';
    const match = rosterRoles.find((item) => item.id === role);
    const preset = match?.capabilities || CAPABILITY_PRESETS[role] || CAPABILITY_PRESETS.commander;
    Object.keys(CAPABILITY_LABELS).forEach((key) => {
      const input = document.getElementById(`roster-cap-${key}`);
      if (input) input.checked = Boolean(preset[key]);
    });
  };

  window.loadRoster = async function loadRoster() {
    const status = document.getElementById('roster-status');
    if (!allowsCap('roster')) return;
    if (status) {
      status.classList.remove('error');
      status.textContent = 'Loading roster…';
    }
    try {
      const res = await fetch('/api/roster', { headers: authHeaders(false) });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (status) {
          status.classList.add('error');
          status.textContent = data.error || 'Could not load the roster.';
        }
        return;
      }
      if (status) status.textContent = '';
      applyRosterPayload(data);
      await loadMailRouting();
    } catch (err) {
      console.error(err);
      if (status) {
        status.classList.add('error');
        status.textContent = 'Could not reach the roster.';
      }
    }
  };

  window.saveRosterAssignment = async function saveRosterAssignment(e) {
    e.preventDefault();
    const emailInput = document.getElementById('roster-email');
    const roleInput = document.getElementById('roster-role');
    const status = document.getElementById('roster-status');
    const email = String(emailInput?.value || '').trim();
    const role = String(roleInput?.value || '');
    const password = String(document.getElementById('roster-password')?.value || '');
    const confirm = String(document.getElementById('roster-password-confirm')?.value || '');
    if (status) status.classList.remove('error');
    if (email.toLowerCase() === GOD_EMAIL) {
      if (status) {
        status.classList.add('error');
        status.textContent = 'God mode stays with kbabler@gmail.com. Change that password on the locked row.';
      }
      return;
    }
    if (password || confirm) {
      if (password.length < 8) {
        if (status) {
          status.classList.add('error');
          status.textContent = 'Password must be at least 8 characters.';
        }
        return;
      }
      if (password !== confirm) {
        if (status) {
          status.classList.add('error');
          status.textContent = 'Those passwords do not match.';
        }
        return;
      }
    }
    try {
      const res = await fetch('/api/roster', {
        method: 'PUT',
        headers: authHeaders(true),
        body: JSON.stringify({
          email,
          role,
          name: document.getElementById('roster-name')?.value || '',
          phone: document.getElementById('roster-phone')?.value || '',
          capabilities: readFormCapabilities(),
          password: password || undefined,
          postAlias: document.getElementById('roster-alias')?.value || '',
          routingEnabled: Boolean(document.getElementById('roster-forward')?.checked),
          alertHall: Boolean(document.getElementById('roster-alert-hall')?.checked),
          alertMembership: Boolean(document.getElementById('roster-alert-membership')?.checked),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (status) {
          status.classList.add('error');
          status.textContent = data.error || 'Could not save that assignment.';
        }
        return;
      }
      if (emailInput) emailInput.value = '';
      const nameInput = document.getElementById('roster-name');
      const phoneInput = document.getElementById('roster-phone');
      if (nameInput) nameInput.value = '';
      if (phoneInput) phoneInput.value = '';
      const passwordInput = document.getElementById('roster-password');
      const confirmInput = document.getElementById('roster-password-confirm');
      if (passwordInput) passwordInput.value = '';
      if (confirmInput) confirmInput.value = '';
      const aliasInput = document.getElementById('roster-alias');
      const forwardInput = document.getElementById('roster-forward');
      if (aliasInput) aliasInput.value = '';
      if (forwardInput) forwardInput.checked = true;
      const hallAlert = document.getElementById('roster-alert-hall');
      const membershipAlert = document.getElementById('roster-alert-membership');
      if (hallAlert) hallAlert.checked = false;
      if (membershipAlert) membershipAlert.checked = false;
      applyRosterPayload(data);
      await loadMailRouting();
      const label = rosterRoles.find((item) => item.id === role)?.label || role;
      if (status) status.textContent = `Assigned ${email} as ${label}.`;
    } catch (err) {
      console.error(err);
      if (status) {
        status.classList.add('error');
        status.textContent = 'Could not reach the roster.';
      }
    }
  };

  window.saveRosterPerson = async function saveRosterPerson(email) {
    const status = document.getElementById('roster-status');
    const row = rosterRow(email);
    const name = String(row?.querySelector('[data-roster-name]')?.value || '').trim();
    const phone = String(row?.querySelector('[data-roster-phone]')?.value || '').trim();
    const role = row?.querySelector('[data-roster-role]')?.value || '';
    if (status) status.classList.remove('error');
    try {
      const res = await fetch('/api/roster', {
        method: 'PUT',
        headers: authHeaders(true),
        body: JSON.stringify({
          action: 'update-person',
          email,
          name,
          phone,
          role: role || undefined,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (status) {
          status.classList.add('error');
          status.textContent = data.error || 'Could not save that person.';
        }
        return;
      }
      applyRosterPayload(data);
      const who = name || email;
      const nextLabel = rosterRoles.find((item) => item.id === role)?.label || role;
      if (data.swap?.email) {
        const otherLabel = rosterRoles.find((item) => item.id === data.swap.role)?.label || data.swap.role;
        const other = data.swap.name || data.swap.email;
        if (status) status.textContent = `${who} is now ${nextLabel}. ${other} is now ${otherLabel}.`;
      } else if (role) {
        if (status) status.textContent = `${who} is now ${nextLabel}.`;
      } else if (status) {
        status.textContent = `Updated ${who}.`;
      }
    } catch (err) {
      console.error(err);
      if (status) {
        status.classList.add('error');
        status.textContent = 'Could not reach the roster.';
      }
    }
  };

  window.saveRosterCapabilities = async function saveRosterCapabilities(email, role) {
    const status = document.getElementById('roster-status');
    if (status) status.classList.remove('error');
    try {
      const res = await fetch('/api/roster', {
        method: 'PUT',
        headers: authHeaders(true),
        body: JSON.stringify({ email, role, capabilities: readRowCapabilities(email) }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (status) {
          status.classList.add('error');
          status.textContent = data.error || 'Could not save those capabilities.';
        }
        return;
      }
      if (status) status.textContent = `Updated capabilities for ${email}.`;
      applyRosterPayload(data);
      await loadMailRouting();
    } catch (err) {
      console.error(err);
      if (status) {
        status.classList.add('error');
        status.textContent = 'Could not reach the roster.';
      }
    }
  };

  function renderMailRouting(data) {
    routingDomain = data?.domain || routingDomain;
    document.querySelectorAll('.routing-domain-suffix').forEach((el) => {
      el.textContent = `@${routingDomain}`;
    });
    const catchAll = document.getElementById('routing-catchall');
    if (catchAll && document.activeElement !== catchAll) catchAll.value = data?.catchAllEmail || '';
    const list = document.getElementById('routing-alias-list');
    const aliases = Array.isArray(data?.aliases) ? data.aliases : [];
    if (list) {
      list.innerHTML = aliases.length
        ? aliases
            .map(
              (row) => `
        <div class="admin-item">
          <div class="roster-role-row">
            <div>
              <h4>${escapeHtml(row.address || `${row.alias}@${routingDomain}`)}</h4>
              <p class="routing-alias-dest">${escapeHtml((row.emails || []).join(', ') || 'No destination')}</p>
            </div>
            <button type="button" class="mini-btn" onclick='sendRoutingTest(${JSON.stringify(String(row.alias || ''))})'>Send test</button>
          </div>
        </div>`
            )
            .join('')
        : '<p class="roster-role-empty">No aliases are forwarding yet.</p>';
    }
    const log = document.getElementById('routing-log-list');
    const logs = Array.isArray(data?.logs) ? data.logs : [];
    if (log) {
      log.innerHTML = logs.length
        ? logs
            .map((entry) => {
              const when = entry.at ? new Date(entry.at).toLocaleString() : '';
              return `<p class="routing-log-row"><strong>${escapeHtml(entry.status || '')}</strong> ${escapeHtml(when)} · ${escapeHtml(entry.alias || '—')} · ${escapeHtml(entry.from || '')} · ${escapeHtml(entry.subject || '')}</p>`;
            })
            .join('')
        : '<p class="roster-role-empty">No routed mail yet.</p>';
    }
  }

  async function loadMailRouting() {
    if (!allowsCap('roster')) return;
    try {
      const res = await fetch('/api/inbound-email-test', { headers: authHeaders(false) });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) return;
      renderMailRouting(data);
    } catch (err) {
      console.error(err);
    }
  }

  window.saveRosterRouting = async function saveRosterRouting(email) {
    const status = document.getElementById('roster-status');
    const row = rosterRow(email);
    if (status) status.classList.remove('error');
    try {
      const res = await fetch('/api/roster', {
        method: 'PUT',
        headers: authHeaders(true),
        body: JSON.stringify({
          email,
          postAlias: row?.querySelector('[data-roster-alias]')?.value || '',
          routingEnabled: Boolean(row?.querySelector('[data-roster-forward]')?.checked),
          alertHall: Boolean(row?.querySelector('[data-roster-alert="hall"]')?.checked),
          alertMembership: Boolean(row?.querySelector('[data-roster-alert="membership"]')?.checked),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (status) {
          status.classList.add('error');
          status.textContent = data.error || 'Could not save that alias.';
        }
        return;
      }
      if (status) status.textContent = `Updated mail routing for ${email}.`;
      applyRosterPayload(data);
      await loadMailRouting();
    } catch (err) {
      console.error(err);
      if (status) {
        status.classList.add('error');
        status.textContent = 'Could not reach the roster.';
      }
    }
  };

  window.saveRoutingCatchAll = async function saveRoutingCatchAll(e) {
    e.preventDefault();
    const status = document.getElementById('roster-status');
    const email = String(document.getElementById('routing-catchall')?.value || '').trim();
    if (status) status.classList.remove('error');
    try {
      const res = await fetch('/api/inbound-email-test', {
        method: 'POST',
        headers: authHeaders(true),
        body: JSON.stringify({ catchAllEmail: email }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (status) {
          status.classList.add('error');
          status.textContent = data.error || 'Could not save the catch-all.';
        }
        return;
      }
      if (status) status.textContent = `Catch-all saved as ${data.catchAllEmail || email}.`;
      renderMailRouting(data);
    } catch (err) {
      console.error(err);
      if (status) {
        status.classList.add('error');
        status.textContent = 'Could not reach the roster.';
      }
    }
  };

  window.sendRoutingTest = async function sendRoutingTest(alias) {
    const status = document.getElementById('roster-status');
    if (status) status.classList.remove('error');
    try {
      const res = await fetch('/api/inbound-email-test', {
        method: 'POST',
        headers: authHeaders(true),
        body: JSON.stringify({ alias }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (status) {
          status.classList.add('error');
          status.textContent = data.error || 'Could not send that test.';
        }
        return;
      }
      const who = (data.recipients || []).join(', ');
      if (status) {
        status.textContent = data.skipped
          ? `Resend is not configured, so the test for ${alias} was not sent. It would go to ${who}.`
          : `Sent a routing test for ${alias} to ${who}.`;
      }
      await loadMailRouting();
    } catch (err) {
      console.error(err);
      if (status) {
        status.classList.add('error');
        status.textContent = 'Could not reach the roster.';
      }
    }
  };

  window.setRosterPassword = async function setRosterPassword(email) {
    const status = document.getElementById('roster-status');
    const row = rosterRow(email);
    const password = String(row?.querySelector('[data-roster-password]')?.value || '');
    const confirm = String(row?.querySelector('[data-roster-password-confirm]')?.value || '');
    if (status) status.classList.remove('error');
    if (password.length < 8) {
      if (status) {
        status.classList.add('error');
        status.textContent = 'Password must be at least 8 characters.';
      }
      return;
    }
    if (password !== confirm) {
      if (status) {
        status.classList.add('error');
        status.textContent = 'Those passwords do not match.';
      }
      return;
    }
    try {
      const res = await fetch('/api/roster', {
        method: 'PUT',
        headers: authHeaders(true),
        body: JSON.stringify({ email, password }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (status) {
          status.classList.add('error');
          status.textContent = data.error || 'Could not change that password.';
        }
        return;
      }
      if (status) status.textContent = `Password updated for ${email}.`;
      applyRosterPayload(data);
    } catch (err) {
      console.error(err);
      if (status) {
        status.classList.add('error');
        status.textContent = 'Could not reach the roster.';
      }
    }
  };

  window.addRosterRole = async function addRosterRole(e) {
    e.preventDefault();
    const status = document.getElementById('roster-status');
    const label = String(document.getElementById('roster-new-role')?.value || '').trim();
    if (status) status.classList.remove('error');
    try {
      const res = await fetch('/api/roster', {
        method: 'PUT',
        headers: authHeaders(true),
        body: JSON.stringify({ action: 'add-role', label, capabilities: readNewRoleCapabilities() }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (status) {
          status.classList.add('error');
          status.textContent = data.error || 'Could not add that role.';
        }
        return;
      }
      applyRosterPayload(data);
      const created = rosterRoles.find((role) => role.label.toLowerCase() === label.toLowerCase());
      const select = document.getElementById('roster-role');
      if (created && select) {
        select.value = created.id;
        syncRosterCapabilityDefaults();
      }
      resetNewRoleForm();
      if (status) status.textContent = `Added ${created?.label || label}.`;
    } catch (err) {
      console.error(err);
      if (status) {
        status.classList.add('error');
        status.textContent = 'Could not reach the roster.';
      }
    }
  };

  window.removeRosterRole = async function removeRosterRole(roleId) {
    const status = document.getElementById('roster-status');
    const label = rosterRoles.find((role) => role.id === roleId)?.label || roleId;
    if (status) status.classList.remove('error');
    try {
      const res = await fetch('/api/roster', {
        method: 'PUT',
        headers: authHeaders(true),
        body: JSON.stringify({ action: 'remove-role', roleId }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (status) {
          status.classList.add('error');
          status.textContent = data.error || 'Could not remove that role.';
        }
        return;
      }
      const select = document.getElementById('roster-role');
      if (select?.value === roleId) {
        select.value = 'commander';
        syncRosterCapabilityDefaults();
      }
      applyRosterPayload(data);
      if (status) status.textContent = `Removed ${label}.`;
    } catch (err) {
      console.error(err);
      if (status) {
        status.classList.add('error');
        status.textContent = 'Could not reach the roster.';
      }
    }
  };

  window.removeRosterMember = async function removeRosterMember(email) {
    const status = document.getElementById('roster-status');
    if (String(email || '').toLowerCase() === GOD_EMAIL) {
      if (status) {
        status.classList.add('error');
        status.textContent = 'God mode cannot be removed.';
      }
      return;
    }
    try {
      const res = await fetch('/api/roster', {
        method: 'DELETE',
        headers: authHeaders(true),
        body: JSON.stringify({ email }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (status) {
          status.classList.add('error');
          status.textContent = data.error || 'Could not remove that email.';
        }
        return;
      }
      if (status) {
        status.classList.remove('error');
        status.textContent = `Removed ${email}.`;
      }
      applyRosterPayload(data);
      await loadMailRouting();
    } catch (err) {
      console.error(err);
      if (status) {
        status.classList.add('error');
        status.textContent = 'Could not reach the roster.';
      }
    }
  };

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
      state.series = (
        Array.isArray(data.series) ? data.series : state.events
      ).filter((event) => event.status !== 'CANCELLED');
      state.calendarError = false;
      const where = data.backend === 'vercel-kv' ? 'Vercel KV' : 'shared calendar';
      setCalendarSync(`Synced with the ${where}. Last save wins if two officers edit at once.`);
    } catch (err) {
      console.error(err);
      state.events = [];
      state.series = [];
      state.calendarError = true;
      setCalendarSync('Calendar is temporarily unavailable.', true);
    }
    renderPublicEvents();
    renderAdminEvents();
    renderNewsletterPicker();
    if (state.isManagerLoggedIn && allowsCap('calendar')) loadGoogleSubscription();
  }

  function googleStatus(text, isError = false) {
    const status = document.getElementById('google-calendar-status');
    if (!status) return;
    status.textContent = text || '';
    status.classList.toggle('error', isError);
  }

  async function loadGoogleSubscription() {
    try {
      const res = await fetch(`/api/events/subscribe?_=${Date.now()}`, {
        headers: authHeaders(),
        cache: 'no-store',
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) return;
      const input = document.getElementById('google-calendar-url');
      if (input && document.activeElement !== input) input.value = data.url || '';
      if (!data.subscribed) {
        googleStatus('Not subscribed.');
        return;
      }
      const when = data.syncedAt ? ` Last checked ${new Date(data.syncedAt).toLocaleString()}.` : '';
      const count = Number(data.count || 0);
      googleStatus(
        data.error
          ? `${data.error}${when}`
          : `Subscribed. ${count} event${count === 1 ? '' : 's'} from Google.${when}`,
        Boolean(data.error)
      );
    } catch (err) {
      console.error(err);
    }
  }

  window.saveGoogleSubscription = async function saveGoogleSubscription(e) {
    e.preventDefault();
    if (!allowsCap('calendar')) {
      showToast('Your account cannot change the calendar.', 'error');
      return;
    }
    const url = document.getElementById('google-calendar-url')?.value.trim() || '';
    googleStatus('Checking that Google Calendar…');
    try {
      const res = await fetch('/api/events/subscribe', {
        method: 'PUT',
        headers: authHeaders(true),
        body: JSON.stringify({ url }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        googleStatus(data.error || 'Could not subscribe.', true);
        return;
      }
      showToast('Subscribed to that Google Calendar.');
      await refreshEvents();
    } catch (err) {
      console.error(err);
      googleStatus('Could not reach the calendar.', true);
    }
  };

  window.syncGoogleSubscription = async function syncGoogleSubscription() {
    if (!allowsCap('calendar')) {
      showToast('Your account cannot change the calendar.', 'error');
      return;
    }
    googleStatus('Checking that Google Calendar…');
    try {
      const res = await fetch('/api/events/subscribe', {
        method: 'POST',
        headers: authHeaders(true),
        body: JSON.stringify({ action: 'sync' }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        googleStatus(data.error || 'Could not sync.', true);
        return;
      }
      if (!data.subscribed) {
        googleStatus('Paste a Google Calendar address first.', true);
        return;
      }
      showToast('Google Calendar updated.');
      await refreshEvents();
    } catch (err) {
      console.error(err);
      googleStatus('Could not reach the calendar.', true);
    }
  };

  window.stopGoogleSubscription = async function stopGoogleSubscription() {
    if (!allowsCap('calendar')) {
      showToast('Your account cannot change the calendar.', 'error');
      return;
    }
    try {
      const res = await fetch('/api/events/subscribe', {
        method: 'DELETE',
        headers: authHeaders(true),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        googleStatus(data.error || 'Could not stop the subscription.', true);
        return;
      }
      const input = document.getElementById('google-calendar-url');
      if (input) input.value = '';
      showToast('Google Calendar subscription stopped.', 'info');
      await refreshEvents();
    } catch (err) {
      console.error(err);
      googleStatus('Could not reach the calendar.', true);
    }
  };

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

  function subscriberStatusLabel(row) {
    return row.status === 'unsubscribed' ? 'Unsubscribed' : 'Active';
  }

  function renderNewsletterSubscribers() {
    const listEl = document.getElementById('admin-subscribers-list');
    if (!listEl) return;
    const query = String(document.getElementById('sub-search')?.value || '')
      .trim()
      .toLowerCase();
    const filter = document.getElementById('sub-filter')?.value || 'all';
    const rows = state.subscribers.filter((row) => {
      if (filter === 'active' && row.status === 'unsubscribed') return false;
      if (filter === 'unsubscribed' && row.status !== 'unsubscribed') return false;
      if (!query) return true;
      return `${row.email || ''} ${row.name || ''}`.toLowerCase().includes(query);
    });
    if (!rows.length) {
      listEl.innerHTML = '<div class="empty-state">No subscribers match.</div>';
      return;
    }
    listEl.innerHTML = rows
      .map((row) => {
        const action =
          row.status === 'unsubscribed'
            ? ''
            : `<button type="button" class="mini-btn danger" onclick='removeNewsletterSubscriber(${JSON.stringify(String(row.email || ''))})'>Unsubscribe</button>`;
        return `
        <div class="admin-item">
          <div>
            <h4 style="margin:0;color:var(--vfw-black)">${escapeHtml(row.email)}</h4>
            <p style="margin:0.35rem 0 0;font-size:0.78rem;color:var(--vfw-gray)">${escapeHtml(row.name || '')}${row.name ? ' · ' : ''}${escapeHtml(subscriberStatusLabel(row))} · ${escapeHtml(row.subscribedAt || row.createdAt || '')}</p>
          </div>
          <div class="admin-item-actions">${action}</div>
        </div>`;
      })
      .join('');
  }

  window.renderNewsletterSubscribers = renderNewsletterSubscribers;

  window.loadNewsletterSubscribers = async function loadNewsletterSubscribers() {
    const status = document.getElementById('subscribers-status');
    const listEl = document.getElementById('admin-subscribers-list');
    const badge = document.getElementById('subscriber-count-badge');
    const summary = document.getElementById('subscribers-summary');
    if (!allowsCap('newsletter')) {
      status.classList.add('error');
      status.textContent = 'Your account cannot open the newsletter.';
      listEl.innerHTML = '';
      if (badge) badge.textContent = '0';
      return;
    }

    status.classList.remove('error');
    status.textContent = 'Loading subscribers…';
    try {
      const res = await fetch('/api/newsletter', { headers: authHeaders(false) });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        status.classList.add('error');
        status.textContent = data.error || 'Could not load subscribers.';
        listEl.innerHTML = '';
        return;
      }
      state.subscribers = Array.isArray(data.subscribers) ? data.subscribers : [];
      const activeCount = Number(data.activeCount ?? state.subscribers.filter((row) => row.status !== 'unsubscribed').length);
      const unsubscribedCount = Number(data.unsubscribedCount ?? state.subscribers.length - activeCount);
      if (badge) badge.textContent = String(activeCount);
      if (summary) summary.textContent = `${activeCount} active · ${unsubscribedCount} unsubscribed`;
      status.textContent = `${state.subscribers.length} on the list (${data.backend || 'store'})`;
      renderNewsletterSubscribers();
    } catch (err) {
      console.error(err);
      status.classList.add('error');
      status.textContent = 'Network error loading subscribers.';
    }
  };

  function csvCell(value) {
    const text = String(value ?? '');
    const safe = /^[=+\-@]/.test(text) ? `'${text}` : text;
    return `"${safe.replace(/"/g, '""')}"`;
  }

  window.exportNewsletterSubscribersCsv = function exportNewsletterSubscribersCsv() {
    if (!state.subscribers.length) {
      showToast('No subscribers to export yet.', 'info');
      return;
    }
    const rows = [['email', 'name', 'status', 'subscribedAt', 'unsubscribedAt', 'source']].concat(
      state.subscribers.map((row) => [
        row.email || '',
        row.name || '',
        row.status || 'active',
        row.subscribedAt || row.createdAt || '',
        row.unsubscribedAt || '',
        row.source || '',
      ])
    );
    const csv = rows.map((cols) => cols.map(csvCell).join(',')).join('\n');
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

  window.addNewsletterSubscriber = async function addNewsletterSubscriber(event) {
    event.preventDefault();
    if (!allowsCap('newsletter')) return;
    const email = document.getElementById('sub-email')?.value || '';
    const name = document.getElementById('sub-name')?.value || '';
    const status = document.getElementById('subscribers-status');
    try {
      const res = await fetch('/api/newsletter', {
        method: 'POST',
        headers: authHeaders(true),
        body: JSON.stringify({ action: 'add', email, name }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        showToast(data.error || 'Could not add that email.', 'error');
        return;
      }
      if (status) status.classList.remove('error');
      document.getElementById('sub-email').value = '';
      document.getElementById('sub-name').value = '';
      showToast(data.reactivated ? 'Reactivated that subscriber.' : data.alreadySubscribed ? 'Already on the list.' : 'Subscriber added.');
      loadNewsletterSubscribers();
    } catch (err) {
      console.error(err);
      showToast('Could not reach the server.', 'error');
    }
  };

  window.importNewsletterSubscribers = async function importNewsletterSubscribers(input) {
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    if (!allowsCap('newsletter')) return;
    const status = document.getElementById('subscribers-status');
    try {
      const csv = await file.text();
      const res = await fetch('/api/newsletter', {
        method: 'POST',
        headers: authHeaders(true),
        body: JSON.stringify({ action: 'import', csv }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (status) {
          status.classList.add('error');
          status.textContent = data.error || 'Could not import that CSV.';
        }
        showToast(data.error || 'Could not import that CSV.', 'error');
        return;
      }
      const invalidNote = data.invalid ? ` ${data.invalid} invalid.` : '';
      const message = `Added ${data.added || 0}, reactivated ${data.reactivated || 0}, skipped ${data.skipped || 0}.${invalidNote}`;
      if (status) {
        status.classList.toggle('error', Boolean(data.invalid));
        status.textContent = message;
      }
      showToast(message, data.invalid ? 'info' : 'success');
      loadNewsletterSubscribers();
    } catch (err) {
      console.error(err);
      showToast('Could not read that CSV.', 'error');
    }
  };

  window.removeNewsletterSubscriber = async function removeNewsletterSubscriber(email) {
    if (!allowsCap('newsletter')) {
      showToast('Your account cannot open the newsletter.', 'error');
      return;
    }
    try {
      const res = await fetch('/api/newsletter', {
        method: 'DELETE',
        headers: authHeaders(true),
        body: JSON.stringify({ email }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        showToast(data.error || 'Could not unsubscribe that address.', 'error');
        return;
      }
      showToast(`Unsubscribed ${email}`, 'info');
      loadNewsletterSubscribers();
    } catch (err) {
      console.error(err);
      showToast('Network error updating that subscriber.', 'error');
    }
  };


  window.filterAdminInquiries = function filterAdminInquiries(type) {
    state.adminInquiryFilter = type;
    renderAdminInquiries();
  };

  function calendarDayLabel(events) {
    if (!events?.length) return '';
    return events.map((event) => `${event.title} (${event.time || 'All day'})`).join('; ');
  }

  window.updateInquiryStatus = async function updateInquiryStatus(id, newStatus) {
    if (!allowsCap('inquiries')) {
      showToast('Your account cannot open inquiries.', 'error');
      return;
    }
    try {
      const res = await fetch('/api/inquiries', {
        method: 'PATCH',
        headers: authHeaders(true),
        body: JSON.stringify({ id, status: newStatus }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        showToast(data.error || 'Could not update that inquiry.', 'error');
        renderAdminInquiries();
        return;
      }
      const index = state.inquiries.findIndex((item) => item.id === id);
      if (index >= 0 && data.inquiry) state.inquiries[index] = data.inquiry;
      renderAdminInquiries();
      if (data.inquiry?.type === 'Hall Rental') await refreshEvents();
      const label = data.inquiry?.type === 'Hall Rental' && newStatus === 'Completed' ? 'Booked — hall reserved' : newStatus;
      showToast(`Inquiry marked as ${label}`);
    } catch (err) {
      console.error(err);
      showToast('Could not update that inquiry.', 'error');
    }
  };

  async function loadInquiries() {
    if (!state.isManagerLoggedIn || !allowsCap('inquiries')) {
      state.inquiries = [];
      renderAdminInquiries();
      return;
    }
    try {
      const res = await fetch('/api/inquiries', { headers: authHeaders(false) });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        showToast(data.error || 'Could not load inquiries.', 'error');
        return;
      }
      state.inquiries = Array.isArray(data.inquiries) ? data.inquiries : [];
      renderAdminInquiries();
    } catch (err) {
      console.error(err);
      showToast('Could not load inquiries.', 'error');
    }
  }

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
        '<div class="empty-state">No inquiries yet. Hall rental and membership forms sent from the public page show up here for every officer.</div>';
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
        const dayLine = calendarDayLabel(inq.conflicts);
        const completedLabel = inq.type === 'Hall Rental' ? 'Booked — hall reserved' : 'Completed';
        const statusText = inq.type === 'Hall Rental' && inq.status === 'Completed' ? completedLabel : inq.status;
        const bookedNote =
          inq.type === 'Hall Rental'
            ? '<p class="inquiry-booked-note">Booked — hall reserved places “Banquet hall reserved” on the calendar. It means the booking is set, not that the night is over.</p>'
            : '';

        return `
        <div class="admin-item" style="display:block">
          <div style="display:flex;justify-content:space-between;gap:0.75rem;flex-wrap:wrap;align-items:flex-start">
            <div>
              <span class="badge ${inq.type === 'Hall Rental' ? 'badge-hall' : 'badge-music'}" style="margin-right:0.35rem">${escapeHtml(inq.type)}</span>
              <span class="badge ${statusColor}">${escapeHtml(statusText)}</span>
              <h4 style="margin:0.5rem 0 0.25rem;color:var(--vfw-black);font-size:1.1rem">${escapeHtml(inq.name)}</h4>
              <p style="margin:0;font-size:0.8rem;color:var(--vfw-gray)">${escapeHtml(inq.email)} · ${escapeHtml(inq.phone)}</p>
            </div>
            <div style="display:flex;align-items:center;gap:0.45rem">
              <label style="font-size:0.72rem;font-weight:800;color:var(--vfw-gray)">Status:</label>
              <select onchange="updateInquiryStatus('${inq.id}', this.value)" style="border:1px solid var(--line);border-radius:8px;padding:0.35rem 0.5rem;font-size:0.75rem;font-weight:800">
                <option value="New" ${inq.status === 'New' ? 'selected' : ''}>New</option>
                <option value="Contacted" ${inq.status === 'Contacted' ? 'selected' : ''}>Contacted</option>
                <option value="Completed" ${inq.status === 'Completed' ? 'selected' : ''}>${completedLabel}</option>
              </select>
            </div>
          </div>
          <div style="margin-top:0.75rem;background:#fff;border:1px solid var(--line);border-radius:10px;padding:0.7rem 0.85rem;font-size:0.8rem;color:#334155">${details}</div>
          ${dayLine ? `<p class="inquiry-date-note">Already scheduled that day: ${escapeHtml(dayLine)}</p>` : ''}
          ${bookedNote}
          ${inq.notes ? `<p style="margin:0.65rem 0 0;font-size:0.9rem;color:#334155;font-style:italic">"${escapeHtml(inq.notes)}"</p>` : ''}
        </div>`;
      })
      .join('');
  }

  const SITE_KEYS = ['announcement', 'mission', 'address', 'phone', 'hours', 'facebookUrl', 'mapLat', 'mapLng'];

  function settingsFromForm() {
    const mapLat = Number(document.getElementById('set-map-lat').value);
    const mapLng = Number(document.getElementById('set-map-lng').value);
    return {
      announcement: document.getElementById('set-announcement').value.trim(),
      mission: document.getElementById('set-mission').value.trim(),
      address: document.getElementById('set-address').value.trim(),
      phone: document.getElementById('set-phone').value.trim(),
      hours: document.getElementById('set-hours').value.trim(),
      facebookUrl: document.getElementById('set-facebook').value.trim(),
      mapLat: Number.isFinite(mapLat) ? mapLat : DEFAULT_MAP.lat,
      mapLng: Number.isFinite(mapLng) ? mapLng : DEFAULT_MAP.lng,
    };
  }

  function sameSettings(left, right) {
    if (!left || !right) return false;
    return SITE_KEYS.every((key) => {
      if (key === 'mapLat' || key === 'mapLng') return Number(left[key]).toFixed(5) === Number(right[key]).toFixed(5);
      return String(left[key] ?? '') === String(right[key] ?? '');
    });
  }

  function updateLocalSettingsOffer() {
    const box = document.getElementById('local-settings-upload');
    if (!box) return;
    const pending = state.pendingLocalSettings ? migrateSettings(state.pendingLocalSettings) : null;
    const show = Boolean(
      state.isManagerLoggedIn && allowsCap('siteInfo') && pending && !sameSettings(pending, state.settings)
    );
    box.classList.toggle('hidden', !show);
  }

  async function putSiteSettings(settings) {
    const res = await fetch('/api/site', {
      method: 'PUT',
      headers: authHeaders(true),
      body: JSON.stringify(settings),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      showToast(data.error || 'Could not save site info.', 'error');
      return null;
    }
    state.settings = migrateSettings(data.settings || settings);
    applySettingsToUI();
    return state.settings;
  }

  async function loadSharedSite() {
    try {
      const res = await fetch('/api/site');
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.settings) return;
      state.settings = migrateSettings(data.settings);
      applySettingsToUI();
    } catch (err) {
      console.warn('Site info unavailable:', err);
    }
    const pending = state.pendingLocalSettings ? migrateSettings(state.pendingLocalSettings) : null;
    if (pending && sameSettings(pending, state.settings)) {
      state.pendingLocalSettings = null;
      saveStore();
    }
    updateLocalSettingsOffer();
  }

  window.uploadLocalSiteSettings = async function uploadLocalSiteSettings() {
    if (!allowsCap('siteInfo') || !state.pendingLocalSettings) return;
    const saved = await putSiteSettings(migrateSettings(state.pendingLocalSettings));
    if (!saved) return;
    state.pendingLocalSettings = null;
    saveStore();
    updateLocalSettingsOffer();
    showToast('Hours and banner saved for every visitor.');
  };

  window.saveSiteSettings = async function saveSiteSettings(e) {
    e.preventDefault();
    if (!allowsCap('siteInfo')) {
      showToast('Your account cannot edit site info.', 'error');
      return;
    }
    const saved = await putSiteSettings(settingsFromForm());
    if (saved) showToast('Site content and hours updated for every visitor.');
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
    ['nl-subject', 'nl-preheader', 'nl-body'].forEach((id) => {
      const el = document.getElementById(id);
      if (!el) return;
      el.addEventListener('input', () => {
        if (state.newsletterHydrating) return;
        markNewsletterDirty();
      });
    });
    const compose = document.getElementById('nl-compose');
    compose?.addEventListener('dragover', (event) => event.preventDefault());
    compose?.addEventListener('drop', (event) => {
      event.preventDefault();
      const file = [...(event.dataTransfer?.files || [])].find((item) =>
        /^image\/(png|jpeg|webp)$/.test(item.type)
      );
      if (file) uploadNewsletterImage(file);
    });
    document.getElementById('nl-body')?.addEventListener('paste', (event) => {
      const file = [...(event.clipboardData?.files || [])].find((item) =>
        /^image\/(png|jpeg|webp)$/.test(item.type)
      );
      if (!file) return;
      event.preventDefault();
      uploadNewsletterImage(file);
    });
    document.getElementById('nl-image-input')?.addEventListener('change', (event) => {
      const file = event.target.files?.[0];
      event.target.value = '';
      if (file) uploadNewsletterImage(file);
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

  async function showRentalDateNote() {
    const input = document.getElementById('rental-date');
    const note = document.getElementById('rental-date-note');
    if (!input || !note) return;
    const day = input.value;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) {
      note.textContent = '';
      return;
    }
    try {
      const res = await fetch(`/api/events?from=${day}&to=${day}`);
      const data = await res.json().catch(() => ({}));
      const sameDay = Array.isArray(data.events) ? data.events.filter((event) => event.date === day) : [];
      note.textContent = sameDay.length ? `Already scheduled that day: ${calendarDayLabel(sameDay)}` : '';
    } catch {
      note.textContent = '';
    }
  }

  async function initApp() {
    const stored = loadStore();
    state.legacyCalendarUploaded = Boolean(stored?.legacyCalendarUploaded);
    state.pendingLocalSettings = stored?.settings || null;
    state.inquiries = [];
    state.settings = { ...defaultSettings };
    state.events = [];
    state.series = [];
    saveStore();

    ensureSiteAdminToken();
    applySettingsToUI();
    await loadSharedSite();
    await restoreManagerSession();
    updateLegacyUploadUi();
    initHeroRotator();
    initReveal();
    initFacebookSection();
    bindNewsletterLivePreview();
    await refreshEvents();

    const rentalDate = document.getElementById('rental-date');
    if (rentalDate) rentalDate.addEventListener('change', showRentalDateNote);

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

    initHelpTips();

    const tokenInput = document.getElementById('site-admin-token');
    if (tokenInput) {
      tokenInput.addEventListener('change', () => {
        const value = tokenInput.value.trim();
        if (value) localStorage.setItem(SITE_ADMIN_TOKEN_KEY, value);
        else localStorage.removeItem(SITE_ADMIN_TOKEN_KEY);
      });
    }
  }

  function closeHelpTips() {
    document.querySelectorAll('.help-tip-btn').forEach((button) => {
      button.setAttribute('aria-expanded', 'false');
      const panel = document.getElementById(button.getAttribute('aria-controls'));
      if (panel) panel.hidden = true;
    });
  }

  function initHelpTips() {
    document.querySelectorAll('.help-tip-btn').forEach((button) => {
      const panel = document.getElementById(button.getAttribute('aria-controls'));
      if (!panel) return;
      button.addEventListener('click', (event) => {
        event.stopPropagation();
        const open = button.getAttribute('aria-expanded') === 'true';
        closeHelpTips();
        if (!open) {
          button.setAttribute('aria-expanded', 'true');
          panel.hidden = false;
        }
      });
      panel.addEventListener('click', (event) => event.stopPropagation());
    });
    document.addEventListener('click', (event) => {
      if (event.target.closest('.help-tip')) return;
      closeHelpTips();
    });
    document.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') closeHelpTips();
    });
  }

  document.addEventListener('DOMContentLoaded', initApp);
})();
