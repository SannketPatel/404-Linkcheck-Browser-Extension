// Service worker — handles all URL fetch checks
// Running here avoids popup CORS/network restrictions

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg.action !== 'checkUrl') return false;

  const url = msg.url;

  checkUrl(url)
    .then(result => sendResponse(result))
    .catch(err  => sendResponse({ error: err.message }));

  return true; // keep channel open for async response
});

async function checkUrl(url) {
  // Try HEAD first (faster, no body download)
  try {
    const res = await fetch(url, {
      method: 'HEAD',
      credentials: 'omit',
      redirect: 'follow',
      cache: 'no-store'
    });

    // Some servers return 405 Method Not Allowed for HEAD — retry with GET
    if (res.status === 405 || res.status === 501) {
      return await checkWithGet(url);
    }

    return { status: res.status };
  } catch (headErr) {
    // Network error on HEAD — try GET as fallback
    try {
      return await checkWithGet(url);
    } catch (getErr) {
      return { error: getErr.message };
    }
  }
}

async function checkWithGet(url) {
  const res = await fetch(url, {
    method: 'GET',
    credentials: 'omit',
    redirect: 'follow',
    cache: 'no-store'
  });
  return { status: res.status };
}
