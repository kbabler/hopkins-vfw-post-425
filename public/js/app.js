(() => {
  const STORAGE_KEY = 'hopkins-vfw-post-425-v2';
  const DEFAULT_FACEBOOK_URL = 'https://www.facebook.com/HopkinsVFWPost';

  const starterEvents = [
    {
      title: 'Friday Night Meat Raffle & Live Music',
      date: '2026-12-04',
      time: '5:30 PM – 10:00 PM',
      category: 'Raffle & Food',
      description:
        'Join us every Friday evening for our popular Hopkins VFW Meat Raffle starting at 5:30 PM, followed by local live acoustic & classic rock music in the clubroom. Open to the public!',
    },
    {
      title: 'Taco Tuesday at the Post',
      date: '2026-12-08',
      time: '5:00 PM – 8:00 PM',
      category: 'Raffle & Food',
      description:
        'Build-your-own beef or chicken tacos, taco salads, and drink specials. Bring the family and support local veterans.',
    },
    {
      title: 'Monthly Post 425 & Auxiliary Meeting',
      date: '2026-12-10',
      time: '7:00 PM – 8:30 PM',
      category: 'Post Meeting',
      description:
        'Regular monthly business meeting for VFW Post 425 and VFW Auxiliary members. Please bring your current membership card.',
    },
    {
      title: 'Holiday Toy Drive & Community Chili Cook-Off',
      date: '2026-12-12',
      time: '1:00 PM – 5:00 PM',
      category: 'Community',
      description:
        'Bring a new unwrapped toy for local Hopkins families and taste-test chili entries from Post members. Prizes awarded at 4:00 PM!',
    },
    {
      title: 'Saturday Night Band: The Excelsior Cruisers',
      date: '2026-12-19',
      time: '8:00 PM – 11:30 PM',
      category: 'Live Music',
      description:
        'Live classic rock and country favorites in the main hall. No cover charge—everyone welcome!',
    },
  ];

  const defaultSettings = {
    announcement:
      'Welcome to Hopkins VFW Post 425! Open to Veterans, Families, and Community Guests.',
    mission:
      'Your local gathering place in Hopkins, MN — weekly meat raffles, taco nights, live music, hall rentals, and support for those who served.',
    address: '100 Shady Oak Rd, Hopkins, MN 55343',
    phone: '(952) 938-9946',
    hours:
      'Mon - Thu: 12:00 PM – 10:00 PM\nFri - Sat: 11:00 AM – 12:00 AM\nSunday: 12:00 PM – 8:00 PM',
    facebookUrl: DEFAULT_FACEBOOK_URL,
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
    const payload = {
      events: state.events,
      inquiries: state.inquiries,
      settings: state.settings,
    };
    localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
  }

  function uid(prefix) {
    return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  }

  window.showToast = function showToast(message, type = 'success') {
    const container = document.getElementById('toast-container');
    const toast = document.createElement('div');
    toast.className = `toast ${type}`;
    const icon =
      type === 'error'
        ? 'fa-circle-exclamation'
        : type === 'info'
          ? 'fa-circle-info'
          : 'fa-circle-check';
    toast.innerHTML = `<i class="fa-solid ${icon}" aria-hidden="true"></i><span></span>`;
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

  function applySettingsToUI() {
    const s = state.settings;
    document.getElementById('display-announcement').textContent = s.announcement;
    document.getElementById('display-hero-mission').textContent = s.mission;
    document.getElementById('display-address').textContent = s.address;
    document.getElementById('display-phone').textContent = s.phone;
    document.getElementById('display-hours').textContent = s.hours;

    const encoded = encodeURIComponent(s.address);
    document.getElementById('directions-link').href = `https://maps.google.com/?q=${encoded}`;

    ['nav-fb-link', 'mobile-fb-link', 'footer-card-fb-link', 'bottom-fb-link'].forEach((id) => {
      const el = document.getElementById(id);
      if (el) el.href = s.facebookUrl || DEFAULT_FACEBOOK_URL;
    });

    document.getElementById('set-announcement').value = s.announcement;
    document.getElementById('set-mission').value = s.mission;
    document.getElementById('set-address').value = s.address;
    document.getElementById('set-phone').value = s.phone;
    document.getElementById('set-hours').value = s.hours;
    document.getElementById('set-facebook').value = s.facebookUrl;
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

  function filteredEvents() {
    return state.selectedCategory === 'All'
      ? state.events
      : state.events.filter((e) => e.category === state.selectedCategory);
  }

  function renderPublicEvents() {
    const filtered = filteredEvents();
    const container = document.getElementById('events-list-container');

    if (!filtered.length) {
      container.innerHTML =
        '<div class="empty-state">No upcoming events found in this category.</div>';
    } else {
      container.innerHTML = filtered
        .map(
          (ev) => `
        <button type="button" class="event-card" onclick="openEventModal('${ev.id}')">
          <div class="event-card-top">
            <span class="badge ${categoryBadgeClass(ev.category)}">${ev.category}</span>
            <span class="event-date-chip"><i class="fa-regular fa-calendar" aria-hidden="true"></i> ${formatDisplayDate(ev.date)}</span>
          </div>
          <h3>${escapeHtml(ev.title)}</h3>
          <p class="event-meta"><i class="fa-regular fa-clock" aria-hidden="true"></i> ${escapeHtml(ev.time)}</p>
          <p>${escapeHtml(ev.description || 'Join us at Hopkins VFW Post 425!')}</p>
          <div class="event-card-foot">
            <span>View Details</span>
            <i class="fa-solid fa-arrow-right" aria-hidden="true"></i>
          </div>
        </button>`
        )
        .join('');
    }

    renderMonthGrid(filtered);
  }

  function renderMonthGrid(list = null) {
    const events = list || filteredEvents();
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
    const navText = document.getElementById('nav-manager-text');
    const mobText = document.getElementById('mobile-manager-text');

    if (state.isManagerLoggedIn) {
      loginCard.classList.add('hidden');
      dashboard.classList.remove('hidden');
      document.getElementById('manager-user-badge').textContent = state.managerEmail;
      navText.textContent = 'Dashboard';
      mobText.textContent = 'Manager Dashboard';
    } else {
      loginCard.classList.remove('hidden');
      dashboard.classList.add('hidden');
      navText.textContent = 'Manager Portal';
      mobText.textContent = 'Manager Portal';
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
    ['events', 'inquiries', 'settings'].forEach((t) => {
      document.getElementById(`dash-panel-${t}`).classList.toggle('hidden', t !== tabName);
      document.getElementById(`dash-tab-${t}`).classList.toggle('active', t === tabName);
    });
  };

  window.saveEvent = function saveEvent(e) {
    e.preventDefault();
    const editId = document.getElementById('edit-event-id').value;
    const eventData = {
      title: document.getElementById('ev-title').value.trim(),
      date: document.getElementById('ev-date').value,
      time: document.getElementById('ev-time').value.trim(),
      category: document.getElementById('ev-category').value,
      description: document.getElementById('ev-desc').value.trim(),
    };

    if (editId) {
      const idx = state.events.findIndex((x) => x.id === editId);
      if (idx > -1) state.events[idx] = { id: editId, ...eventData };
      showToast('Event updated on public calendar!');
    } else {
      state.events.push({ id: uid('local'), ...eventData });
      showToast('New event published to public calendar!');
    }

    state.events.sort((a, b) => String(a.date).localeCompare(String(b.date)));
    saveStore();
    renderPublicEvents();
    renderAdminEvents();
    resetEventForm();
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

  window.deleteEvent = function deleteEvent(id) {
    state.events = state.events.filter((e) => e.id !== id);
    saveStore();
    renderPublicEvents();
    renderAdminEvents();
    showToast('Event removed from calendar.', 'info');
  };

  function renderAdminEvents() {
    const container = document.getElementById('admin-events-list');
    if (!state.events.length) {
      container.innerHTML =
        '<p class="empty-state" style="padding:1.5rem">No events scheduled yet. Use the form to add one.</p>';
      return;
    }

    container.innerHTML = state.events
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
          <button type="button" class="mini-btn" onclick="editEvent('${ev.id}')"><i class="fa-solid fa-pen"></i> Edit</button>
          <button type="button" class="mini-btn danger" onclick="deleteEvent('${ev.id}')"><i class="fa-solid fa-trash"></i></button>
        </div>
      </div>`
      )
      .join('');
  }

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
              <p style="margin:0;font-size:0.8rem;color:#64748b"><i class="fa-regular fa-envelope"></i> ${escapeHtml(inq.email)} &nbsp;|&nbsp; <i class="fa-solid fa-phone"></i> ${escapeHtml(inq.phone)}</p>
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
    state.settings = {
      announcement: document.getElementById('set-announcement').value.trim(),
      mission: document.getElementById('set-mission').value.trim(),
      address: document.getElementById('set-address').value.trim(),
      phone: document.getElementById('set-phone').value.trim(),
      hours: document.getElementById('set-hours').value.trim(),
      facebookUrl: document.getElementById('set-facebook').value.trim(),
    };
    saveStore();
    applySettingsToUI();
    showToast('Site content & hours updated live!');
  };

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

  function initApp() {
    const stored = loadStore();
    if (stored?.events?.length) {
      state.events = stored.events;
      state.inquiries = stored.inquiries || [];
      state.settings = { ...defaultSettings, ...(stored.settings || {}) };
      const fb = String(state.settings.facebookUrl || '').replace(/\/$/, '');
      if (!fb || fb === 'https://www.facebook.com' || fb === 'http://www.facebook.com') {
        state.settings.facebookUrl = DEFAULT_FACEBOOK_URL;
        saveStore();
      }
    } else {
      state.events = starterEvents.map((e, i) => ({ id: `local-${i}`, ...e }));
      saveStore();
    }

    applySettingsToUI();
    renderPublicEvents();
    renderAdminEvents();
    renderAdminInquiries();
    initReveal();

    document.getElementById('mobile-menu-btn').addEventListener('click', () => {
      document.getElementById('mobile-menu').classList.toggle('open');
    });

    document.getElementById('event-modal').addEventListener('click', (e) => {
      if (e.target.id === 'event-modal') closeEventModal();
    });
  }

  document.addEventListener('DOMContentLoaded', initApp);
})();
