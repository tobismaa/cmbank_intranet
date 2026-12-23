'use strict';

// Email links must always target the deployed application, even when the
// notification was requested from a local development server.
function publicAppLink(value, appBaseUrl) {
  const base = new URL(appBaseUrl.endsWith('/') ? appBaseUrl : `${appBaseUrl}/`);
  if (base.protocol !== 'https:') throw new Error('The public app URL must use HTTPS.');
  const fallback = new URL('login.html', base).href;
  try {
    const input = new URL(String(value || 'login.html'), base);
    if (!['http:', 'https:'].includes(input.protocol)) return fallback;
    let route = input.pathname;
    // Both Firebase root hosting and the intranet /hrms/ mount are supported.
    if (route.startsWith(base.pathname)) route = route.slice(base.pathname.length);
    route = route.replace(/^\/?hrms\//, '').replace(/^\/+/, '');
    if (!/^(?:login\.html|(?:staff|hr|admin)\/[a-z0-9-]+\.html)$/.test(route)) return fallback;
    const output = new URL(route, base);
    output.search = input.search;
    output.hash = input.hash;
    return output.href;
  } catch {
    return fallback;
  }
}

module.exports = { publicAppLink };
