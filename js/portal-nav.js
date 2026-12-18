/**
 * js/portal-nav.js
 * Shared header session hydration for public portal pages.
 */
(async function hydratePortalNav() {
  const nav = document.getElementById('nav-auth-actions');
  if (!nav) return;

  try {
    const res = await fetch('/api/auth/me', { credentials: 'same-origin' });
    const data = await res.json();
    if (!data || !data.authenticated) return;

    const isAdmin = data.user && data.user.role === 'admin';
    const isPending = Boolean(data.pending);
    const displayName = data.user.fullName || data.user.email;

    if (isPending) {
      nav.innerHTML = `
        <span class="badge badge-pending">Pending: ${escapePortalHtml(displayName)}</span>
        <a href="/pending" class="btn btn-primary btn-sm">Approval Status</a>
        <button type="button" id="portal-logout-btn" class="btn btn-sm">Logout</button>
      `;
      const heroCta = document.getElementById('hero-cta-actions');
      if (heroCta) {
        heroCta.innerHTML = `<a href="/pending" class="btn btn-primary btn-lg">View Approval Status</a>`;
      }
    } else {
      nav.innerHTML = `
        <span class="badge ${isAdmin ? 'badge-admin' : 'badge-user'}">${isAdmin ? 'Admin' : 'Doctor'}: ${escapePortalHtml(displayName)}</span>
        ${isAdmin ? '<a href="/admin" class="btn btn-accent btn-sm">Admin Console</a>' : ''}
        <a href="/rx" class="btn btn-primary btn-sm">Open RxPad</a>
        <button type="button" id="portal-logout-btn" class="btn btn-sm">Logout</button>
      `;

      const heroCta = document.getElementById('hero-cta-actions');
      if (heroCta) {
        heroCta.innerHTML = `
          <a href="/rx" class="btn btn-primary btn-lg">Open RxPad Workspace</a>
          ${isAdmin ? '<a href="/admin" class="btn btn-accent btn-lg">Open Admin Console</a>' : ''}
        `;
      }
    }

    document.getElementById('portal-logout-btn').addEventListener('click', async () => {
      await fetch('/api/auth/logout', { method: 'POST', credentials: 'same-origin' });
      window.location.reload();
    });
  } catch {
    // Ignore when unauthenticated or offline
  }
})();

function escapePortalHtml(str) {
  return String(str || '').replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[c]));
}
