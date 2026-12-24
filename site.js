/**
 * Shared frontend helpers: HTML escaping, photo lightbox, and mobile bottom app bar.
 */
function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function ensureLightbox() {
  if (document.getElementById('siteLightbox')) return;
  const modal = document.createElement('div');
  modal.id = 'siteLightbox';
  modal.className =
    'fixed inset-0 z-[10000] hidden items-center justify-center bg-black/85 backdrop-blur-sm p-4';
  modal.innerHTML = `
    <button type="button" onclick="closeLightbox()" aria-label="Close image preview"
      class="absolute top-4 right-4 w-10 h-10 rounded-full bg-white/15 hover:bg-white/25 text-white text-2xl flex items-center justify-center transition">
      &times;
    </button>
    <div class="max-w-4xl w-full flex flex-col items-center gap-3" onclick="event.stopPropagation()">
      <img id="siteLightboxImg" src="" alt="" class="max-h-[80vh] w-auto max-w-full rounded-2xl shadow-2xl object-contain border border-white/15">
      <p id="siteLightboxCaption" class="text-white/90 text-sm font-medium text-center"></p>
    </div>
  `;
  modal.addEventListener('click', closeLightbox);
  document.body.appendChild(modal);
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') closeLightbox();
  });
}

function openLightbox(src, caption = '') {
  ensureLightbox();
  const modal = document.getElementById('siteLightbox');
  const img = document.getElementById('siteLightboxImg');
  const cap = document.getElementById('siteLightboxCaption');
  img.src = src;
  img.alt = caption;
  cap.textContent = caption;
  modal.classList.remove('hidden');
  modal.classList.add('flex');
}

function closeLightbox() {
  const modal = document.getElementById('siteLightbox');
  if (!modal) return;
  modal.classList.add('hidden');
  modal.classList.remove('flex');
}

function initMobileBottomNav() {
  if (document.getElementById('mobileBottomNav')) return;
  const path = window.location.pathname.toLowerCase();
  if (path.endsWith('/admin.html')) return;

  const isActive = (name) => {
    if (name === 'home') return path === '/' || path.endsWith('/index.html');
    return path.endsWith(`/${name}.html`);
  };

  const items = [
    { key: 'home', label: 'Home', href: 'index.html', icon: 'fa-home' },
    { key: 'insurance', label: 'Insurance', href: 'insurance.html', icon: 'fa-shield-alt' },
    { key: 'blog', label: 'Blog', href: 'blog.html', icon: 'fa-newspaper' },
    { key: 'donate', label: 'Donate', href: 'donate.html', icon: 'fa-hand-holding-heart' },
    { key: 'about', label: 'About', href: 'about.html', icon: 'fa-hospital-user' },
  ];

  const nav = document.createElement('nav');
  nav.id = 'mobileBottomNav';
  nav.className = 'mobile-bottom-nav fixed bottom-0 inset-x-0 z-40 lg:hidden px-2 py-2';
  nav.innerHTML = `
    <div class="max-w-md mx-auto grid grid-cols-5 gap-1">
      ${items
        .map((item) => {
          const active = isActive(item.key);
          return `
            <a href="${item.href}" class="flex flex-col items-center justify-center py-1.5 px-1 rounded-2xl transition-all ${
              active
                ? 'bg-teal-900 text-white shadow-sm'
                : 'text-slate-500 hover:text-teal-800 hover:bg-teal-50/70'
            }">
              <i class="fas ${item.icon} text-sm mb-0.5"></i>
              <span class="text-[10px] font-semibold leading-none">${item.label}</span>
            </a>`;
        })
        .join('')}
    </div>
  `;
  document.body.appendChild(nav);
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', initMobileBottomNav);
} else {
  initMobileBottomNav();
}
